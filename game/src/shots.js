// Emberfall Isle — shots.js
// One job: the four scripted scenes the screenshots are taken from. Each one
// builds a real game state — a seeded island, a real campfire, real wolves,
// a real inventory — then freezes it, so the screenshot is a true render of
// the game's own code, not a staged picture.

import { CONFIG } from './config.js';
import { generateWorld, placeCampfire, placeWall } from './world.js';
import { createPlayer, createWolf, createRabbit } from './creatures.js';
import { createInventory } from './crafting.js';

/** The clearing at the island's heart, where every shot is staged. */
const CAMP = { x: 1700, y: 1200 };

/** Clear nodes around a point so a built structure never overlaps a tree. */
function clearNodes(world, x, y, r) {
  world.nodes = world.nodes.filter((n) => Math.hypot(n.x - x, n.y - y) > r);
}

function baseScene(G, seed, dayT, day) {
  G.world = generateWorld(seed);
  G.player = createPlayer(CAMP.x, CAMP.y);
  G.inv = createInventory();
  G.gear = { axe: false, torch: false };
  G.wolves = [];
  G.rabbits = [];
  G.particles = [];
  G.floats = [];
  G.toasts = [];
  G.day = day;
  G.dayT = dayT;
  G.time = 0;
  G.score = { gathered: 0, crafted: 0, total: 0 };
  G.weather = { rain: 0, drops: [] };
  G.craftOpen = false;
  G.placing = null;
  G.nearNode = null;
  G.selected = 0;
  G.mode = 'playing';
  // A few rabbits hopping in the clearing, for life and scale.
  G.rabbits.push(createRabbit(CAMP.x - 260, CAMP.y + 130));
  G.rabbits.push(createRabbit(CAMP.x + 300, CAMP.y - 160));
  G.rabbits.push(createRabbit(CAMP.x - 120, CAMP.y - 260));
  clearNodes(G.world, CAMP.x, CAMP.y, 130);
}

function frameCameraOn(G, x, y, lookX = 0, lookY = 0) {
  G.camera.x = Math.max(0, Math.min(CONFIG.WORLD_W - CONFIG.VIEW_W, x - CONFIG.VIEW_W / 2 + lookX));
  G.camera.y = Math.max(0, Math.min(CONFIG.WORLD_H - CONFIG.VIEW_H, y - CONFIG.VIEW_H / 2 + lookY));
  G.shakeX = 0;
  G.shakeY = 0;
}

function addFloat(G, x, y, text) {
  G.floats.push({ x, y, text, age: 0, life: 1.4 });
}

function burst(G, x, y, color, n) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    G.particles.push({
      x, y,
      vx: Math.cos(a) * 90, vy: Math.sin(a) * 90 - 40,
      life: 0.7, maxLife: 0.7, size: 5, color,
    });
  }
}

/** Build one of the four scenes: 'title' | 'day' | 'night' | 'over'. */
export function setupShotScene(G, kind, seed = 7) {
  if (kind === 'title') {
    baseScene(G, seed, 0.06, 1);
    G.mode = 'title';
    placeCampfire(G.world, CAMP.x + 130, CAMP.y + 60);
    frameCameraOn(G, CAMP.x, CAMP.y);
    return;
  }

  if (kind === 'day') {
    baseScene(G, seed, 0.32, 1);
    // A camp already built, walls already raised: this is mid-game, day one.
    placeCampfire(G.world, CAMP.x + 90, CAMP.y - 40);
    placeWall(G.world, CAMP.x - 170, CAMP.y - 120);
    placeWall(G.world, CAMP.x - 170, CAMP.y + 40);
    clearNodes(G.world, CAMP.x + 90, CAMP.y - 40, 100);
    G.inv = { wood: 8, stone: 5, berry: 4, fiber: 3, flint: 2, roasted: 1 };
    G.gear = { axe: true, torch: true };
    G.score = { gathered: 14, crafted: 2, total: 38 };
    // Mid-swing at a tree right in front of the player, chips flying.
    const tree = G.world.nodes.find((n) => n.kind === 'tree' && Math.hypot(n.x - CAMP.x, n.y - CAMP.y) < 320);
    if (tree) {
      tree.x = CAMP.x + 110;
      tree.y = CAMP.y + 90;
      tree.hp = 1;
      G.player.swing = 0.2;
      G.player.swingTarget = tree;
      G.nearNode = tree;
      burst(G, tree.x, tree.y - 30, '#7ec850', 10);
      addFloat(G, tree.x, tree.y - 60, '+2 Wood');
    }
    // One wolf already prowling at the edge of the frame: the threat is real.
    const wolf = createWolf(CAMP.x + 430, CAMP.y - 170, 1);
    wolf.state = 'hunt';
    G.wolves.push(wolf);
    G.player.face = 1;
    frameCameraOn(G, CAMP.x, CAMP.y, 60, 0);
    return;
  }

  if (kind === 'night') {
    baseScene(G, seed, 0.72, 2);
    placeCampfire(G.world, CAMP.x + 60, CAMP.y - 30);
    placeWall(G.world, CAMP.x - 150, CAMP.y - 110);
    placeWall(G.world, CAMP.x - 150, CAMP.y + 60);
    clearNodes(G.world, CAMP.x + 60, CAMP.y - 30, 100);
    G.inv = { wood: 5, stone: 3, berry: 2, fiber: 1, flint: 1, roasted: 2 };
    G.gear = { axe: true, torch: true };
    G.player.torchLit = true;
    G.player.hp = 76;
    G.player.hunger = 58;
    G.score = { gathered: 31, crafted: 4, total: 182 };
    G.selected = 2; // berries on the hotbar, ready to eat
    // Three wolves circling the firelight, red eyes in the dark.
    const spots = [
      [CAMP.x + 260, CAMP.y - 190],
      [CAMP.x - 240, CAMP.y + 200],
      [CAMP.x + 300, CAMP.y + 150],
    ];
    for (const [x, y] of spots) {
      const wolf = createWolf(x, y, 2);
      wolf.state = 'circle';
      G.wolves.push(wolf);
    }
    // A light drizzle, to show the weather.
    G.weather.rain = 0.45;
    for (let i = 0; i < 70; i++) {
      G.weather.drops.push({ x: (i * 173) % CONFIG.VIEW_W, y: (i * 97) % CONFIG.VIEW_H });
    }
    G.toasts.push({ text: '🌙 Night falls — the wolves are out!', life: 4 });
    frameCameraOn(G, CAMP.x, CAMP.y, 40, 0);
    return;
  }

  // 'over': the run ended on the third night.
  baseScene(G, seed, 0.78, 4);
  placeCampfire(G.world, CAMP.x + 60, CAMP.y - 30);
  placeWall(G.world, CAMP.x - 150, CAMP.y - 110);
  clearNodes(G.world, CAMP.x + 60, CAMP.y - 30, 100);
  G.inv = { wood: 2, stone: 1, berry: 0, fiber: 0, flint: 0, roasted: 0 };
  G.gear = { axe: true, torch: true };
  G.player.hp = 0;
  G.player.hunger = 0;
  G.score = { gathered: 41, crafted: 6, total: 412 };
  const wolf = createWolf(CAMP.x + 150, CAMP.y + 90, 3);
  wolf.state = 'hunt';
  G.wolves.push(wolf);
  G.mode = 'over';
  frameCameraOn(G, CAMP.x, CAMP.y);
}
