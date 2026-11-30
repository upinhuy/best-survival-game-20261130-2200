// Emberfall Isle — main.js
// One job: the game loop and the rules that tie the modules together. It owns
// the shared game state, advances the day, spends hunger, spawns the wolves,
// answers every click and key, and hands each frame to render.js.

import { CONFIG } from './config.js';
import { createInput } from './input.js';
import {
  generateWorld, nearestNode, hitNode, nodeLabel, updateWorld, isBlocked,
  nearestCampfire, placeCampfire, placeWall,
} from './world.js';
import {
  createPlayer, createWolf, createRabbit, updatePlayer, updateWolf, updateRabbit,
} from './creatures.js';
import {
  createInventory, craftRecipe, availableRecipes, eatSelected, RESOURCE_SLOTS,
} from './crafting.js';
import { drawGame, isNight, darknessAt } from './render.js';
import { setupShotScene } from './shots.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
canvas.width = CONFIG.VIEW_W;
canvas.height = CONFIG.VIEW_H;

const params = new URLSearchParams(location.search);
const seedParam = Number.parseInt(params.get('seed') ?? '20261130', 10);
const SEED = Number.isFinite(seedParam) ? seedParam : 20261130;
const SHOT = params.get('shot'); // title | day | night | over — a frozen scene

const input = createInput(canvas);

/** A brand-new run: a fresh island, a fed survivor, an empty pack. */
function newGame(seed) {
  const world = generateWorld(seed);
  const player = createPlayer(CONFIG.WORLD_W / 2, CONFIG.WORLD_H / 2);
  const rabbits = [];
  for (let i = 0; i < 5; i++) {
    rabbits.push(createRabbit(
      CONFIG.WORLD_W / 2 + (Math.random() - 0.5) * 900,
      CONFIG.WORLD_H / 2 + (Math.random() - 0.5) * 700,
    ));
  }
  return {
    mode: 'title',
    time: 0,
    day: 1,
    dayT: 0.08, // morning of the first day
    world,
    player,
    inv: createInventory(),
    gear: { axe: false, torch: false },
    selected: 0,
    wolves: [],
    rabbits,
    particles: [],
    floats: [],
    toasts: [],
    score: { gathered: 0, crafted: 0, total: 0 },
    camera: { x: CONFIG.WORLD_W / 2 - CONFIG.VIEW_W / 2, y: CONFIG.WORLD_H / 2 - CONFIG.VIEW_H / 2 },
    shake: 0,
    shakeX: 0,
    shakeY: 0,
    weather: { rain: 0, drops: [] },
    craftOpen: false,
    placing: null,
    nearNode: null,
    craftAffordable: {},
    input,
    nightWolvesSpawned: 0,
    spawnTimer: 0,
    rainRolledDay: 1,
  };
}

let G = newGame(SEED);
// The parent window and the console can inspect the live state while testing.
window.__emberfall = G;

// ---------------------------------------------------------------------------
// Small helpers: floats, particles, toasts, score.
// ---------------------------------------------------------------------------

function addFloat(x, y, text) {
  G.floats.push({ x, y, text, age: 0, life: 1.3 });
  if (G.floats.length > 24) G.floats.shift();
}

function burst(x, y, color, n, speed = 120) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const s = speed * (0.5 + Math.random() * 0.8);
    G.particles.push({
      x, y,
      vx: Math.cos(a) * s, vy: Math.sin(a) * s - 50,
      life: 0.6 + Math.random() * 0.3, maxLife: 0.9, size: 3 + Math.random() * 4, color,
    });
  }
  if (G.particles.length > 300) G.particles.splice(0, G.particles.length - 300);
}

function toast(text) {
  G.toasts.push({ text, life: 4 });
  if (G.toasts.length > 3) G.toasts.shift();
}

function recomputeScore() {
  G.score.total = (G.day - 1) * CONFIG.SCORE_PER_DAY
    + G.score.gathered * CONFIG.SCORE_PER_GATHER
    + G.score.crafted * CONFIG.SCORE_PER_CRAFT;
}

function damagePlayer(amount, fromX, fromY) {
  const p = G.player;
  p.hp -= amount;
  p.hurt = 0.6;
  G.shake = 11;
  const dx = p.x - fromX;
  const dy = p.y - fromY;
  const len = Math.hypot(dx, dy) || 1;
  const nx = p.x + (dx / len) * 30;
  const ny = p.y + (dy / len) * 30;
  if (!isBlocked(G.world, nx, p.y, CONFIG.PLAYER_RADIUS)) p.x = nx;
  if (!isBlocked(G.world, p.x, ny, CONFIG.PLAYER_RADIUS)) p.y = ny;
  burst(p.x, p.y - 14, '#ff5a4e', 12, 160);
  addFloat(p.x, p.y - 50, `-${amount} HP`);
  if (p.hp <= 0) {
    p.hp = 0;
    G.mode = 'over';
    G.craftOpen = false;
    G.placing = null;
    recomputeScore();
  }
}

// ---------------------------------------------------------------------------
// Gathering, fighting back, building.
// ---------------------------------------------------------------------------

function swingAt(node) {
  const p = G.player;
  p.swing = 0.28;
  p.swingTarget = node;
  const power = node.kind === 'tree' && G.gear.axe ? 2 : 1;
  const yieldOut = hitNode(G.world, node, power);
  const chipColor = { tree: '#7ec850', rock: '#8d8d94', bush: '#d93a5e', flint: '#b8c4cc', tuft: '#cfe08a' }[node.kind];
  burst(node.x, node.y - 24, chipColor, 8);
  if (yieldOut) {
    G.inv[yieldOut.item] += yieldOut.amount;
    G.score.gathered += yieldOut.amount;
    recomputeScore();
    addFloat(node.x, node.y - 64, `+${yieldOut.amount} ${yieldOut.item === 'wood' ? 'Wood' : yieldOut.item === 'stone' ? 'Stone' : yieldOut.item === 'berry' ? 'Berry' : yieldOut.item === 'fiber' ? 'Fiber' : 'Flint'}`);
    if (node.kind === 'bush') toast('Berries picked — bushes regrow in about a minute.');
  }
}

function attackWolf(wolf) {
  const p = G.player;
  p.swing = 0.28;
  wolf.hp -= 1;
  const dx = wolf.x - p.x;
  const dy = wolf.y - p.y;
  const len = Math.hypot(dx, dy) || 1;
  wolf.x += (dx / len) * 60;
  wolf.y += (dy / len) * 60;
  burst(wolf.x, wolf.y - 14, '#ff5a4e', 10, 150);
  if (wolf.hp <= 0) {
    G.wolves.splice(G.wolves.indexOf(wolf), 1);
    burst(wolf.x, wolf.y - 10, '#6e6e75', 18, 180);
    addFloat(wolf.x, wolf.y - 50, 'Wolf driven off!');
    G.score.gathered += 5;
    recomputeScore();
  } else {
    addFloat(wolf.x, wolf.y - 50, 'Hit!');
  }
}

function tryPlace(kind) {
  const mx = input.mouse.worldX;
  const my = input.mouse.worldY;
  const p = G.player;
  if (Math.hypot(mx - p.x, my - p.y) > 240) {
    toast('Too far away — build closer to yourself.');
    return;
  }
  if (isBlocked(G.world, mx, my, 30)) {
    toast('No room to build there.');
    return;
  }
  if (kind === 'campfire') {
    placeCampfire(G.world, mx, my);
    toast('Campfire lit — cook berries here, heal at night, wolves keep away.');
  } else {
    placeWall(G.world, mx, my);
    toast('Wooden Wall raised — wolves cannot pass it.');
  }
  G.placing = null;
}

// ---------------------------------------------------------------------------
// Input: one frame of keys and clicks, read after the world has moved.
// ---------------------------------------------------------------------------

function handleInput() {
  const p = G.player;

  if (G.mode === 'title') {
    if (input.wasPressed('Enter') || input.wasPressed('Space') || input.mouse.clicked) {
      G.mode = 'playing';
      toast('Day 1 — gather wood and stone before nightfall!');
    }
    return;
  }
  if (G.mode === 'over') {
    if (input.wasPressed('KeyR') || input.wasPressed('Enter')) {
      G = newGame((Math.random() * 1e9) | 0);
      window.__emberfall = G;
      G.mode = 'playing';
    }
    return;
  }

  // Hotbar 1-6 (or craft-menu 1-5 while the menu is open).
  for (let i = 0; i < 6; i++) {
    if (!input.wasPressed(`Digit${i + 1}`)) continue;
    if (G.craftOpen && i < 5) {
      const key = ['axe', 'torch', 'campfire', 'wall', 'roast'][i];
      const result = craftRecipe(G, key);
      if (result.ok) {
        recomputeScore();
        toast(result.message);
        if (G.placing) G.craftOpen = false;
      } else {
        toast(result.message);
      }
    } else {
      G.selected = i;
    }
  }
  if (input.wasPressed('KeyB') || input.wasPressed('KeyC')) {
    G.craftOpen = !G.craftOpen;
    if (G.craftOpen) G.placing = null;
  }
  if (input.wasPressed('Escape')) {
    G.craftOpen = false;
    G.placing = null;
  }
  if (input.wasPressed('KeyF')) {
    const message = eatSelected(G);
    if (message) {
      toast(message);
      burst(p.x, p.y - 20, '#ffd94d', 6, 80);
    } else {
      toast('Nothing to eat in this slot — pick berries first.');
    }
  }
  if (input.wasPressed('KeyT') && G.gear.torch) {
    p.torchLit = !p.torchLit;
    toast(p.torchLit ? 'Torch raised — its light scares wolves.' : 'Torch lowered.');
  }
  if (input.wasPressed('KeyE') && G.nearNode) swingAt(G.nearNode);

  // Right-click cancels placement or closes the menu.
  if (G.rightClicked) {
    G.rightClicked = false;
    if (G.placing) G.placing = null;
    else G.craftOpen = false;
  }

  if (!input.mouse.clicked) return;

  // A click inside the open craft menu crafts that recipe.
  if (G.craftOpen) {
    const menu = craftMenuGeometry();
    if (input.mouse.x >= menu.x && input.mouse.x <= menu.x + menu.w
      && input.mouse.y >= menu.y && input.mouse.y <= menu.y + menu.h) {
      const row = Math.floor((input.mouse.y - (menu.y + 44)) / 62);
      const keys = ['axe', 'torch', 'campfire', 'wall', 'roast'];
      if (row >= 0 && row < keys.length) {
        const result = craftRecipe(G, keys[row]);
        recomputeScore();
        toast(result.message);
        if (G.placing) G.craftOpen = false;
      }
      return;
    }
    // A click outside the menu only closes it; it gathers nothing.
    G.craftOpen = false;
    return;
  }

  if (G.placing) {
    tryPlace(G.placing);
    return;
  }

  // A click on a wolf within reach swings the axe at it.
  const mw = { x: input.mouse.worldX, y: input.mouse.worldY };
  const wolf = G.wolves.find((w) => Math.hypot(w.x - mw.x, w.y - mw.y) < 46
    && Math.hypot(w.x - p.x, w.y - p.y) < 150);
  if (wolf) {
    attackWolf(wolf);
    return;
  }

  // Otherwise the click gathers: the node under the cursor, or the nearest one.
  let node = G.world.nodes.find((n) => n.hp > 0 && Math.hypot(n.x - mw.x, n.y - mw.y) < 55
    && Math.hypot(n.x - p.x, n.y - p.y) < CONFIG.CLICK_RANGE);
  if (!node) node = nearestNode(G.world, p.x, p.y, CONFIG.INTERACT_RANGE);
  if (node) swingAt(node);
}

/** The craft menu's rectangle, shared with render.js's drawing of it. */
function craftMenuGeometry() {
  return { x: CONFIG.VIEW_W - 420 - 16, y: 150, w: 420, h: 34 + 5 * 62 };
}

// ---------------------------------------------------------------------------
// The update: a day passes, hunger falls, wolves come out after dark.
// ---------------------------------------------------------------------------

function spawnWolf() {
  const p = G.player;
  const ang = Math.random() * Math.PI * 2;
  const dist = 720;
  const x = Math.max(120, Math.min(CONFIG.WORLD_W - 120, p.x + Math.cos(ang) * dist));
  const y = Math.max(120, Math.min(CONFIG.WORLD_H - 120, p.y + Math.sin(ang) * dist));
  G.wolves.push(createWolf(x, y, G.day));
  G.nightWolvesSpawned += 1;
}

function update(dt) {
  const p = G.player;

  // Title and game-over screens still animate (clouds drift, text blinks),
  // and they still listen: Enter or a click starts, R restarts after a loss.
  if (G.mode !== 'playing') {
    G.time += dt;
    updateWorld(G.world, dt, G.time);
    handleInput();
    return;
  }

  G.time += dt;

  // The day turns: dawn, noon, dusk, night, dawn again.
  G.dayT += dt / CONFIG.DAY_LENGTH;
  if (G.dayT >= 1) {
    G.dayT -= 1;
    G.day += 1;
    G.nightWolvesSpawned = 0;
    G.spawnTimer = 0;
    recomputeScore();
    toast(`☀️ Day ${G.day} — you survived the night! (+${CONFIG.SCORE_PER_DAY})`);
    if (G.day === 2) toast('Nights get hungrier: more wolves from now on.');
  }
  const night = isNight(G.dayT);

  // Weather: each new day may bring rain.
  if (G.rainRolledDay !== G.day) {
    G.rainRolledDay = G.day;
    G.weather.rain = Math.random() < CONFIG.RAIN_CHANCE_PER_DAY ? 0.4 + Math.random() * 0.5 : 0;
    if (G.weather.rain > 0) toast('🌧️ Rain moves in — the island turns grey.');
  }
  if (G.weather.rain > 0) {
    if (G.weather.drops.length < 90) {
      G.weather.drops.push({ x: Math.random() * CONFIG.VIEW_W, y: Math.random() * CONFIG.VIEW_H });
    }
    for (const drop of G.weather.drops) {
      drop.y += 640 * dt;
      drop.x -= 60 * dt;
      if (drop.y > CONFIG.VIEW_H) {
        drop.y = -20;
        drop.x = Math.random() * (CONFIG.VIEW_W + 100);
      }
    }
  } else {
    G.weather.drops.length = 0;
  }

  // Hunger always falls; at night it falls faster. Starving hurts.
  const drain = night ? CONFIG.HUNGER_DRAIN_NIGHT : CONFIG.HUNGER_DRAIN_DAY;
  p.hunger = Math.max(0, p.hunger - drain * dt);
  if (p.hunger <= 0) {
    p.hp -= CONFIG.STARVE_DPS * dt;
    if (Math.floor(G.time * 2) !== Math.floor((G.time - dt) * 2)) addFloat(p.x, p.y - 50, 'Starving…');
  }
  // A campfire's warmth slowly heals a survivor who stays in its light.
  if (night && nearestCampfire(G.world, p.x, p.y, 210)) {
    p.hp = Math.min(CONFIG.HEALTH_MAX, p.hp + CONFIG.CAMPFIRE_HEAL_DPS * dt);
  }
  if (p.hp <= 0) {
    p.hp = 0;
    G.mode = 'over';
    G.craftOpen = false;
    G.placing = null;
    recomputeScore();
    return;
  }

  // The wolves come out after dark, a few more each night.
  if (night) {
    const target = CONFIG.WOLF_SPAWN_PER_NIGHT + (G.day - 1);
    G.spawnTimer -= dt;
    if (G.nightWolvesSpawned < target && G.spawnTimer <= 0) {
      spawnWolf();
      G.spawnTimer = 4;
    }
  }

  updatePlayer(p, input, G.world, dt);
  for (const wolf of [...G.wolves]) {
    const dPlayer = updateWolf(wolf, p, G.world, dt, night);
    if (dPlayer < 36 && wolf.biteCooldown <= 0 && wolf.state !== 'flee') {
      wolf.biteCooldown = CONFIG.WOLF_BITE_COOLDOWN;
      damagePlayer(CONFIG.WOLF_BITE, wolf.x, wolf.y);
      if (G.mode !== 'playing') return;
    }
  }
  for (const rabbit of G.rabbits) updateRabbit(rabbit, p, G.world, dt);
  updateWorld(G.world, dt, G.time);

  // Particles, floating text, toasts.
  for (const pt of G.particles) {
    pt.life -= dt;
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.vy += 260 * dt;
  }
  G.particles = G.particles.filter((pt) => pt.life > 0);
  for (const f of G.floats) f.age += dt;
  G.floats = G.floats.filter((f) => f.age < f.life);
  for (const t of G.toasts) t.life -= dt;
  G.toasts = G.toasts.filter((t) => t.life > 0);

  // The camera follows the survivor, leaning toward the mouse and the run.
  const mv = input.moveVector();
  const lookX = mv.x * 46 + Math.max(-60, Math.min(60, (input.mouse.x - CONFIG.VIEW_W / 2) * 0.12));
  const lookY = mv.y * 46 + Math.max(-60, Math.min(60, (input.mouse.y - CONFIG.VIEW_H / 2) * 0.12));
  const tx = Math.max(0, Math.min(CONFIG.WORLD_W - CONFIG.VIEW_W, p.x - CONFIG.VIEW_W / 2 + lookX));
  const ty = Math.max(0, Math.min(CONFIG.WORLD_H - CONFIG.VIEW_H, p.y - CONFIG.VIEW_H / 2 + lookY));
  G.camera.x += (tx - G.camera.x) * Math.min(1, dt * 5);
  G.camera.y += (ty - G.camera.y) * Math.min(1, dt * 5);
  input.mouse.worldX = G.camera.x + input.mouse.x;
  input.mouse.worldY = G.camera.y + input.mouse.y;

  // The nearest gatherable node, for the prompt and the E key.
  G.nearNode = nearestNode(G.world, p.x, p.y, CONFIG.INTERACT_RANGE);
  G.craftAffordable = {};
  for (const recipe of availableRecipes(G.inv, G.world, p)) {
    G.craftAffordable[recipe.key] = recipe.affordable;
  }

  // Screen shake decays.
  if (G.shake > 0) {
    G.shake = Math.max(0, G.shake - dt * 26);
    G.shakeX = (Math.random() - 0.5) * G.shake;
    G.shakeY = (Math.random() - 0.5) * G.shake;
  } else {
    G.shakeX = 0;
    G.shakeY = 0;
  }

  handleInput();
}

// Right-click cancels placement; the input module only tracks the left button.
canvas.addEventListener('mousedown', (event) => {
  if (event.button === 2) G.rightClicked = true;
});

// ---------------------------------------------------------------------------
// Boot: a frozen screenshot scene, or the live game loop.
// ---------------------------------------------------------------------------

if (SHOT) {
  setupShotScene(G, SHOT, SEED === 20261130 ? 7 : SEED);
  input.mouse.worldX = G.camera.x + CONFIG.VIEW_W / 2;
  input.mouse.worldY = G.camera.y + CONFIG.VIEW_H / 2;
  drawGame(ctx, G);
} else {
  let last = performance.now();
  const frame = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    update(dt);
    drawGame(ctx, G);
    input.endFrame();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
