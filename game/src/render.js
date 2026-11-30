// Emberfall Isle — render.js
// One job: everything the player sees. The island, its creatures, the
// day-night light, the rain and fog, and a HUD drawn in the same art as the
// world — so a single screenshot shows the whole survival game at a glance.

import { CONFIG, PALETTE } from './config.js';
import { ITEM_ICON, ITEM_NAME, RESOURCE_SLOTS, hotbarSlots } from './crafting.js';
import { nodeLabel, nodeVerb } from './world.js';

const FONT = 'Trebuchet MS, Verdana, sans-serif';

// A reusable offscreen canvas for the night-lighting overlay.
let lightCanvas = null;
let lightCtx = null;
function getLightCanvas() {
  if (!lightCanvas) {
    lightCanvas = document.createElement('canvas');
    lightCanvas.width = CONFIG.VIEW_W;
    lightCanvas.height = CONFIG.VIEW_H;
    lightCtx = lightCanvas.getContext('2d');
  }
  return lightCtx;
}

/** 0 in daylight, 1 in the dead of night, ramping through dawn and dusk. */
export function darknessAt(dayT) {
  if (dayT < 0.5) return 0;
  if (dayT < 0.58) return (dayT - 0.5) / 0.08;
  if (dayT < 0.92) return 1;
  if (dayT < 1) return 1 - (dayT - 0.92) / 0.08;
  return 0;
}

export function isNight(dayT) {
  return dayT >= CONFIG.NIGHT_START && dayT < CONFIG.NIGHT_END;
}

function hash2(x, y) {
  const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return h - Math.floor(h);
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** The whole frame: world, creatures, light, weather, then the HUD. */
export function drawGame(ctx, G) {
  const { camera } = G;
  ctx.clearRect(0, 0, CONFIG.VIEW_W, CONFIG.VIEW_H);
  ctx.save();
  ctx.translate(-camera.x + G.shakeX, -camera.y + G.shakeY);

  drawTerrain(ctx, G);
  drawDrawables(ctx, G);
  drawParticles(ctx, G);
  drawFloats(ctx, G);
  ctx.restore();

  drawLighting(ctx, G);
  drawWeather(ctx, G);
  drawVignette(ctx, G);

  if (G.mode === 'title') drawTitle(ctx, G);
  else if (G.mode === 'over') drawGameOver(ctx, G);
  else drawHUD(ctx, G);
}

/** Sand ring, grass with deterministic patches, ponds, grass and flowers. */
function drawTerrain(ctx, G) {
  const W = CONFIG.WORLD_W;
  const H = CONFIG.WORLD_H;
  const B = CONFIG.BEACH;
  ctx.fillStyle = PALETTE.waterDeep;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = PALETTE.water;
  ctx.fillRect(20, 20, W - 40, H - 40);

  // Sand ring, then the grassy island.
  ctx.fillStyle = PALETTE.sand;
  roundRect(ctx, B - 60, B - 60, W - 2 * B + 120, H - 2 * B + 120, 260);
  ctx.fill();
  ctx.fillStyle = PALETTE.grass;
  roundRect(ctx, B, B, W - 2 * B, H - 2 * B, 220);
  ctx.fill();

  // Grass patches: a hash of the grid cell decides light or dark, so the
  // pattern is identical every frame and every run.
  const cell = 170;
  for (let gx = 0; gx < W / cell; gx++) {
    for (let gy = 0; gy < H / cell; gy++) {
      const h = hash2(gx, gy);
      if (h < 0.42) {
        ctx.fillStyle = h < 0.2 ? PALETTE.grassLight : PALETTE.grassDark;
        ctx.globalAlpha = 0.5;
        ctx.beginPath();
        ctx.ellipse(gx * cell + 85, gy * cell + 85, 120, 80, h * 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
  }

  // Ponds, with a pale rim and a darker heart.
  for (const pond of G.world.ponds) {
    ctx.fillStyle = '#7fb8e8';
    ctx.beginPath();
    ctx.ellipse(pond.x, pond.y, pond.r + 14, pond.r * 0.78 + 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PALETTE.water;
    ctx.beginPath();
    ctx.ellipse(pond.x, pond.y, pond.r, pond.r * 0.78, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.beginPath();
    ctx.ellipse(pond.x - pond.r * 0.3, pond.y - pond.r * 0.25, pond.r * 0.4, pond.r * 0.18, -0.4, 0, Math.PI * 2);
    ctx.fill();
  }

  // Grass blades and wildflowers.
  ctx.strokeStyle = PALETTE.grassDark;
  ctx.lineWidth = 2;
  for (const g of G.world.grassTufts) {
    ctx.beginPath();
    ctx.moveTo(g.x, g.y);
    ctx.lineTo(g.x + g.lean, g.y - g.len);
    ctx.stroke();
  }
  for (const f of G.world.flowers) {
    ctx.fillStyle = f.color;
    ctx.beginPath();
    ctx.arc(f.x, f.y, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Nodes, structures and creatures, drawn back to front by their y. */
function drawDrawables(ctx, G) {
  const items = [];
  for (const node of G.world.nodes) items.push({ y: node.y, kind: 'node', node });
  for (const fire of G.world.campfires) items.push({ y: fire.y, kind: 'fire', fire });
  for (const wall of G.world.walls) items.push({ y: wall.y, kind: 'wall', wall });
  for (const torch of G.world.torches) items.push({ y: torch.y, kind: 'torch', torch });
  for (const wolf of G.wolves) items.push({ y: wolf.y, kind: 'wolf', wolf });
  for (const rabbit of G.rabbits) items.push({ y: rabbit.y, kind: 'rabbit', rabbit });
  items.push({ y: G.player.y, kind: 'player' });
  items.sort((a, b) => a.y - b.y);

  for (const item of items) {
    if (item.kind === 'node') drawNode(ctx, item.node, G.time);
    else if (item.kind === 'fire') drawCampfire(ctx, item.fire, G.time);
    else if (item.kind === 'wall') drawWall(ctx, item.wall);
    else if (item.kind === 'torch') drawTorch(ctx, item.torch, G.time);
    else if (item.kind === 'wolf') drawWolf(ctx, item.wolf);
    else if (item.kind === 'rabbit') drawRabbit(ctx, item.rabbit);
    else drawPlayer(ctx, G);
  }

  // Placement ghost: the campfire or wall, translucent, where the click lands.
  if (G.placing) {
    const mx = G.input.mouse.worldX;
    const my = G.input.mouse.worldY;
    ctx.globalAlpha = 0.6;
    if (G.placing === 'campfire') drawCampfire(ctx, { x: mx, y: my, flicker: 1 }, G.time);
    else drawWall(ctx, { x: mx, y: my });
    ctx.globalAlpha = 1;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(mx, my, 46, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Cloud shadows drift over the island.
  for (const cloud of G.world.clouds) {
    ctx.fillStyle = `rgba(255, 255, 255, ${cloud.alpha})`;
    ctx.beginPath();
    ctx.ellipse(cloud.x, cloud.y, 190 * cloud.scale, 60 * cloud.scale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(20, 40, 20, ${cloud.alpha * 0.55})`;
    ctx.beginPath();
    ctx.ellipse(cloud.x + 40, cloud.y + 90, 170 * cloud.scale, 55 * cloud.scale, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawNode(ctx, node, time) {
  const sway = Math.sin(time * 1.4 + node.sway) * 2;
  const s = node.size;
  if (node.kind === 'tree') {
    ctx.fillStyle = PALETTE.bark;
    ctx.fillRect(node.x - 7 * s, node.y - 34 * s, 14 * s, 40 * s);
    ctx.fillStyle = PALETTE.leaf;
    ctx.beginPath();
    ctx.arc(node.x + sway, node.y - 52 * s, 30 * s, 0, Math.PI * 2);
    ctx.arc(node.x - 18 * s + sway, node.y - 34 * s, 20 * s, 0, Math.PI * 2);
    ctx.arc(node.x + 18 * s + sway, node.y - 34 * s, 20 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PALETTE.leafLight;
    ctx.beginPath();
    ctx.arc(node.x - 8 * s + sway, node.y - 58 * s, 13 * s, 0, Math.PI * 2);
    ctx.fill();
  } else if (node.kind === 'rock') {
    ctx.fillStyle = PALETTE.rockDark;
    ctx.beginPath();
    ctx.ellipse(node.x, node.y + 4, 30 * s, 20 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PALETTE.rock;
    ctx.beginPath();
    ctx.ellipse(node.x - 3, node.y - 2, 26 * s, 18 * s, -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath();
    ctx.ellipse(node.x - 10, node.y - 10, 10 * s, 6 * s, -0.4, 0, Math.PI * 2);
    ctx.fill();
  } else if (node.kind === 'bush') {
    if (node.hp <= 0) {
      // Picked bare: a small green shrub waiting to regrow.
      ctx.fillStyle = PALETTE.grassDark;
      ctx.beginPath();
      ctx.arc(node.x, node.y - 8, 16 * s, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    ctx.fillStyle = '#2f7a26';
    ctx.beginPath();
    ctx.arc(node.x, node.y - 12 * s, 22 * s, 0, Math.PI * 2);
    ctx.arc(node.x - 14 * s, node.y - 4 * s, 14 * s, 0, Math.PI * 2);
    ctx.arc(node.x + 14 * s, node.y - 4 * s, 14 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PALETTE.berry;
    for (let i = 0; i < 6; i++) {
      const a = i * 1.1 + node.sway;
      ctx.beginPath();
      ctx.arc(node.x + Math.cos(a) * 15 * s, node.y - 12 * s + Math.sin(a) * 10 * s, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (node.kind === 'flint') {
    ctx.fillStyle = PALETTE.flint;
    ctx.beginPath();
    ctx.moveTo(node.x - 14 * s, node.y + 4);
    ctx.lineTo(node.x - 2 * s, node.y - 14 * s);
    ctx.lineTo(node.x + 12 * s, node.y + 2);
    ctx.lineTo(node.x + 2 * s, node.y + 8);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(node.x - 6 * s, node.y - 2);
    ctx.lineTo(node.x - 2 * s, node.y - 10 * s);
    ctx.lineTo(node.x + 4 * s, node.y - 2);
    ctx.closePath();
    ctx.fill();
  } else if (node.kind === 'tuft') {
    ctx.strokeStyle = PALETTE.fiber;
    ctx.lineWidth = 3;
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath();
      ctx.moveTo(node.x + i * 6 * s, node.y);
      ctx.lineTo(node.x + i * 7 * s + sway, node.y - 18 * s);
      ctx.stroke();
    }
  }
  // A node being worked flashes white at the hit point.
  if (node.hp < node.maxHp && node.hp > 0) {
    const missing = node.maxHp - node.hp;
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.font = `bold 13px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('×'.repeat(missing), node.x, node.y - 78 * s);
  }
}

function drawCampfire(ctx, fire, time) {
  const f = fire.flicker ?? 1;
  ctx.fillStyle = PALETTE.rockDark;
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(fire.x + Math.cos(a) * 22, fire.y + Math.sin(a) * 12, 6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = PALETTE.bark;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(fire.x - 14, fire.y + 4);
  ctx.lineTo(fire.x + 14, fire.y - 2);
  ctx.moveTo(fire.x - 14, fire.y - 2);
  ctx.lineTo(fire.x + 14, fire.y + 4);
  ctx.stroke();
  // The flame: three licking tongues, brightest at the core.
  const fl = (h, w, color) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(fire.x - w, fire.y);
    ctx.quadraticCurveTo(fire.x - w * 0.4, fire.y - h * 0.7, fire.x + Math.sin(time * 7 + fire.x) * 3, fire.y - h);
    ctx.quadraticCurveTo(fire.x + w * 0.4, fire.y - h * 0.7, fire.x + w, fire.y);
    ctx.closePath();
    ctx.fill();
  };
  fl(34 * f, 13, '#ff7a1a');
  fl(24 * f, 9, '#ffb02e');
  fl(14 * f, 5, '#ffe98a');
}

function drawWall(ctx, wall) {
  ctx.fillStyle = '#7a5230';
  ctx.fillRect(wall.x - 28, wall.y - 26, 56, 30);
  ctx.fillStyle = '#a9743f';
  ctx.fillRect(wall.x - 26, wall.y - 24, 52, 26);
  ctx.strokeStyle = '#6b4a2b';
  ctx.lineWidth = 2;
  for (let i = -1; i <= 1; i++) {
    ctx.beginPath();
    ctx.moveTo(wall.x + i * 17, wall.y - 24);
    ctx.lineTo(wall.x + i * 17, wall.y + 2);
    ctx.stroke();
  }
  ctx.fillStyle = '#5d3d22';
  ctx.fillRect(wall.x - 30, wall.y - 28, 6, 34);
  ctx.fillRect(wall.x + 24, wall.y - 28, 6, 34);
}

function drawTorch(ctx, torch, time) {
  ctx.strokeStyle = PALETTE.bark;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(torch.x, torch.y + 8);
  ctx.lineTo(torch.x, torch.y - 14);
  ctx.stroke();
  ctx.fillStyle = '#ffb02e';
  ctx.beginPath();
  ctx.arc(torch.x, torch.y - 20 + Math.sin(time * 9 + torch.x) * 1.5, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffe98a';
  ctx.beginPath();
  ctx.arc(torch.x, torch.y - 20, 3.5, 0, Math.PI * 2);
  ctx.fill();
}

/** The survivor: a hooded figure in a teal cloak, lantern at their side. */
function drawPlayer(ctx, G) {
  const p = G.player;
  const bob = p.moving ? Math.abs(Math.sin(p.walkPhase)) * 3 : 0;
  const hurtFlash = p.hurt > 0 && Math.floor(p.hurt * 12) % 2 === 0;
  ctx.save();
  ctx.translate(p.x, p.y - bob);
  if (hurtFlash) ctx.globalAlpha = 0.55;

  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath();
  ctx.ellipse(0, 2, 16, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  // Cloak.
  ctx.fillStyle = '#2e7f7a';
  ctx.beginPath();
  ctx.moveTo(-13, 2);
  ctx.quadraticCurveTo(-15, -22, 0, -24);
  ctx.quadraticCurveTo(15, -22, 13, 2);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#ffd94d';
  ctx.fillRect(-13, -2, 26, 3);
  // Hood and face.
  ctx.fillStyle = '#2e7f7a';
  ctx.beginPath();
  ctx.arc(0, -30, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f2c89b';
  ctx.beginPath();
  ctx.arc(p.face * 3, -29, 6.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#222';
  ctx.beginPath();
  ctx.arc(p.face * 4 - 2, -30, 1.4, 0, Math.PI * 2);
  ctx.arc(p.face * 4 + 3, -30, 1.4, 0, Math.PI * 2);
  ctx.fill();

  // The axe, raised and swinging when the player works a node.
  if (G.gear.axe || p.swing > 0) {
    const swing = p.swing > 0 ? Math.sin((0.28 - p.swing) / 0.28 * Math.PI) : 0;
    const ang = -0.6 - swing * 1.5;
    ctx.save();
    ctx.translate(p.face * 12, -14);
    ctx.rotate(p.face * ang);
    ctx.strokeStyle = '#6b4a2b';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(p.face * 16, -14);
    ctx.stroke();
    ctx.fillStyle = '#b8c4cc';
    ctx.beginPath();
    ctx.moveTo(p.face * 16, -14);
    ctx.lineTo(p.face * 26, -22);
    ctx.lineTo(p.face * 26, -8);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // A lit torch in the other hand.
  if (p.torchLit) {
    ctx.strokeStyle = '#6b4a2b';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-p.face * 12, -12);
    ctx.lineTo(-p.face * 18, -26);
    ctx.stroke();
    ctx.fillStyle = '#ffb02e';
    ctx.beginPath();
    ctx.arc(-p.face * 18, -30, 6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** A wolf: grey, low-slung, red eyes — nothing else on the island looks like it. */
function drawWolf(ctx, wolf) {
  const run = Math.abs(Math.sin(wolf.walkPhase)) * 4;
  ctx.save();
  ctx.translate(wolf.x, wolf.y);
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath();
  ctx.ellipse(0, 2, 20, 7, 0, 0, Math.PI * 2);
  ctx.fill();
  // Tail.
  ctx.strokeStyle = '#5a5a60';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(-wolf.face * 20, -12);
  ctx.quadraticCurveTo(-wolf.face * 32, -18 - run, -wolf.face * 30, -6);
  ctx.stroke();
  // Body.
  ctx.fillStyle = '#6e6e75';
  ctx.beginPath();
  ctx.ellipse(0, -12, 24, 11, 0, 0, Math.PI * 2);
  ctx.fill();
  // Head, ears, snout.
  ctx.fillStyle = '#7d7d84';
  ctx.beginPath();
  ctx.arc(wolf.face * 22, -20, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(wolf.face * 16, -28);
  ctx.lineTo(wolf.face * 18, -38);
  ctx.lineTo(wolf.face * 24, -29);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#5a5a60';
  ctx.beginPath();
  ctx.ellipse(wolf.face * 32, -18, 6, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  // The red eyes.
  ctx.fillStyle = '#ff2e1f';
  ctx.beginPath();
  ctx.arc(wolf.face * 24, -22, 2.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,46,31,0.35)';
  ctx.beginPath();
  ctx.arc(wolf.face * 24, -22, 5, 0, Math.PI * 2);
  ctx.fill();
  // Legs.
  ctx.strokeStyle = '#5a5a60';
  ctx.lineWidth = 4;
  for (const lx of [-14, -4, 8, 16]) {
    ctx.beginPath();
    ctx.moveTo(lx, -6);
    ctx.lineTo(lx + (lx % 2 === 0 ? run : -run) * 0.5, 2);
    ctx.stroke();
  }
  ctx.restore();
}

/** A rabbit: small, pale, long ears — prey, not a threat. */
function drawRabbit(ctx, rabbit) {
  const hop = Math.abs(Math.sin(rabbit.hopPhase)) * 6;
  ctx.save();
  ctx.translate(rabbit.x, rabbit.y - hop);
  ctx.fillStyle = 'rgba(0,0,0,0.2)';
  ctx.beginPath();
  ctx.ellipse(0, 2 + hop, 10, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#efe6d8';
  ctx.beginPath();
  ctx.ellipse(0, -6, 11, 8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(rabbit.face * 9, -10, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#e8d8c0';
  ctx.beginPath();
  ctx.ellipse(rabbit.face * 4 - 2, -20, 2.5, 8, -0.2, 0, Math.PI * 2);
  ctx.ellipse(rabbit.face * 4 + 3, -20, 2.5, 8, 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#222';
  ctx.beginPath();
  ctx.arc(rabbit.face * 11, -11, 1.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawParticles(ctx, G) {
  for (const pt of G.particles) {
    ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
    ctx.fillStyle = pt.color;
    ctx.fillRect(pt.x - pt.size / 2, pt.y - pt.size / 2, pt.size, pt.size);
  }
  ctx.globalAlpha = 1;
}

function drawFloats(ctx, G) {
  ctx.textAlign = 'center';
  ctx.font = `bold 17px ${FONT}`;
  for (const f of G.floats) {
    ctx.globalAlpha = Math.max(0, 1 - f.age / f.life);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.lineWidth = 3;
    ctx.strokeText(f.text, f.x, f.y - f.age * 34);
    ctx.fillText(f.text, f.x, f.y - f.age * 34);
  }
  ctx.globalAlpha = 1;
}

/** Night darkens the island; fires, torches and the lantern punch holes in it. */
function drawLighting(ctx, G) {
  const dark = darknessAt(G.dayT);
  if (dark <= 0.01 && G.weather.rain <= 0) return;
  const lctx = getLightCanvas();
  lctx.clearRect(0, 0, CONFIG.VIEW_W, CONFIG.VIEW_H);
  lctx.globalCompositeOperation = 'source-over';
  const alpha = 0.62 * dark + (G.weather.rain > 0 ? 0.08 : 0);
  lctx.fillStyle = `rgba(8, 14, 42, ${Math.min(0.72, alpha)})`;
  lctx.fillRect(0, 0, CONFIG.VIEW_W, CONFIG.VIEW_H);
  lctx.globalCompositeOperation = 'destination-out';
  const cam = G.camera;
  const hole = (wx, wy, r, strength) => {
    const sx = wx - cam.x;
    const sy = wy - cam.y;
    const grad = lctx.createRadialGradient(sx, sy, 0, sx, sy, r);
    grad.addColorStop(0, `rgba(0,0,0,${strength})`);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    lctx.fillStyle = grad;
    lctx.beginPath();
    lctx.arc(sx, sy, r, 0, Math.PI * 2);
    lctx.fill();
  };
  for (const fire of G.world.campfires) hole(fire.x, fire.y, 260 * (fire.flicker ?? 1), 0.95);
  for (const torch of G.world.torches) hole(torch.x, torch.y, 120, 0.9);
  if (G.player.torchLit) hole(G.player.x, G.player.y, 190, 0.9);
  hole(G.player.x, G.player.y, 120, 0.55); // the survivor's own lantern glow
  ctx.drawImage(lightCanvas, 0, 0);
}

/** Rain streaks, dawn fog and a dusk wash. */
function drawWeather(ctx, G) {
  if (G.weather.rain > 0) {
    ctx.strokeStyle = `rgba(180, 200, 230, ${0.35 * G.weather.rain})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (const drop of G.weather.drops) {
      ctx.moveTo(drop.x, drop.y);
      ctx.lineTo(drop.x - 4, drop.y + 16);
    }
    ctx.stroke();
  }
  // Dawn fog: a pale band that drifts low over the island at first light.
  if (G.dayT < 0.12 || G.dayT > 0.96) {
    const fogA = G.dayT < 0.12 ? 0.16 * (1 - G.dayT / 0.12) : 0.16 * ((G.dayT - 0.96) / 0.04);
    ctx.fillStyle = `rgba(235, 240, 250, ${fogA})`;
    ctx.fillRect(0, CONFIG.VIEW_H * 0.55, CONFIG.VIEW_W, CONFIG.VIEW_H * 0.45);
  }
  // A warm dusk wash and a cool dawn wash.
  if (G.dayT >= 0.48 && G.dayT < 0.58) {
    ctx.fillStyle = `rgba(255, 120, 60, ${0.10 * (1 - Math.abs(G.dayT - 0.53) / 0.05)})`;
    ctx.fillRect(0, 0, CONFIG.VIEW_W, CONFIG.VIEW_H);
  }
}

/** A red pulse at the edges when the survivor is hurt or nearly dead. */
function drawVignette(ctx, G) {
  const danger = G.player.hp < 30 || G.wolves.some((w) => Math.hypot(w.x - G.player.x, w.y - G.player.y) < 170);
  if (!danger) return;
  const pulse = 0.12 + 0.08 * Math.sin(G.time * 5);
  const grad = ctx.createRadialGradient(640, 400, 300, 640, 400, 700);
  grad.addColorStop(0, 'rgba(255,0,0,0)');
  grad.addColorStop(1, `rgba(255,30,20,${pulse})`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, CONFIG.VIEW_W, CONFIG.VIEW_H);
}


// ---------------------------------------------------------------------------
// HUD, title screen and game-over screen — the same palette as the island.
// ---------------------------------------------------------------------------

function panel(ctx, x, y, w, h) {
  ctx.fillStyle = PALETTE.hudPanel;
  roundRect(ctx, x, y, w, h, 12);
  ctx.fill();
  ctx.strokeStyle = PALETTE.hudBorder;
  ctx.lineWidth = 2;
  ctx.stroke();
}

function bar(ctx, x, y, w, h, frac, fill, label, value) {
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  roundRect(ctx, x, y, w, h, 7);
  ctx.fill();
  ctx.fillStyle = fill;
  if (frac > 0.01) {
    roundRect(ctx, x + 2, y + 2, (w - 4) * Math.min(1, frac), h - 4, 5);
    ctx.fill();
  }
  ctx.fillStyle = PALETTE.hudText;
  ctx.font = `bold 13px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.fillText(label, x + 8, y + h / 2 + 5);
  ctx.textAlign = 'right';
  ctx.fillText(value, x + w - 8, y + h / 2 + 5);
  ctx.textAlign = 'left';
}

export function objectiveText(G) {
  if (G.mode !== 'playing') return '';
  if (G.world.campfires.length === 0) {
    if (G.inv.wood < 3 || G.inv.stone < 2) return 'Gather wood & stone — build a campfire before night';
    return 'Build a campfire! Press B, then craft it';
  }
  if (!G.gear.axe) return 'Craft a Stone Axe to chop faster';
  if (isNight(G.dayT)) return 'Survive the night — stay in the firelight!';
  if (G.inv.berry < 2) return 'Pick berries — hunger is always falling';
  return 'Survive! Gather, craft, and outlast the night';
}

function drawHUD(ctx, G) {
  const p = G.player;
  const night = isNight(G.dayT);

  // Top-left: health and hunger.
  panel(ctx, 16, 14, 300, 88);
  ctx.fillStyle = PALETTE.hudText;
  ctx.font = `bold 15px ${FONT}`;
  ctx.fillText('❤  HEALTH', 28, 36);
  bar(ctx, 28, 42, 276, 16, p.hp / CONFIG.HEALTH_MAX, p.hp < 30 ? '#ff3b2e' : '#e8402f', '', `${Math.ceil(p.hp)}`);
  ctx.fillStyle = PALETTE.hudText;
  ctx.font = `bold 15px ${FONT}`;
  ctx.fillText('🍖  HUNGER', 28, 78);
  bar(ctx, 28, 82, 276, 16, p.hunger / CONFIG.HUNGER_MAX, p.hunger < 25 ? '#ff9a1f' : '#f5a623', '', `${Math.ceil(p.hunger)}`);

  // Top-centre: the day dial — sun by day, moon by night.
  panel(ctx, 490, 14, 300, 78);
  ctx.fillStyle = PALETTE.hudText;
  ctx.font = `bold 17px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText(`DAY ${G.day}  •  ${night ? '🌙 NIGHT' : '☀️ DAY'}`, 640, 34);
  // The dial: a dot travels an arc from dawn (left) to dusk (right), below the text.
  const arcX = 640;
  ctx.strokeStyle = 'rgba(253,246,216,0.5)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(arcX, 70, 20, Math.PI, 0);
  ctx.stroke();
  const a = Math.PI + G.dayT * Math.PI;
  ctx.fillStyle = night ? '#f4e9c8' : '#ffd94d';
  ctx.beginPath();
  ctx.arc(arcX + Math.cos(a) * 20, 70 + Math.sin(a) * 20, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.textAlign = 'left';

  // Top-right: score and the current objective.
  panel(ctx, 964, 14, 300, 78);
  ctx.fillStyle = PALETTE.hudText;
  ctx.font = `bold 15px ${FONT}`;
  ctx.fillText(`⭐  SCORE  ${G.score.total}`, 978, 36);
  ctx.font = `14px ${FONT}`;
  ctx.fillStyle = '#ffe9a8';
  wrapText(ctx, `🎯 ${objectiveText(G)}`, 978, 58, 272, 17);

  // Toasts under the score panel.
  let ty = 104;
  ctx.font = `bold 14px ${FONT}`;
  for (const toast of G.toasts) {
    ctx.globalAlpha = Math.min(1, toast.life * 2);
    panel(ctx, 964, ty, 300, 30);
    ctx.fillStyle = PALETTE.hudText;
    ctx.fillText(toast.text.slice(0, 42), 976, ty + 20);
    ctx.globalAlpha = 1;
    ty += 36;
  }

  // Bottom: the hotbar — five resources, then roasted berries.
  const slots = hotbarSlots(G);
  const slotW = 62;
  const totalW = slots.length * slotW + (slots.length - 1) * 8;
  let sx = (CONFIG.VIEW_W - totalW) / 2;
  const sy = CONFIG.VIEW_H - 78;
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    const selected = G.selected === i;
    ctx.fillStyle = selected ? 'rgba(232, 210, 138, 0.92)' : PALETTE.hudPanel;
    roundRect(ctx, sx, sy, slotW, slotW, 10);
    ctx.fill();
    ctx.strokeStyle = selected ? '#ffffff' : PALETTE.hudBorder;
    ctx.lineWidth = selected ? 3 : 2;
    ctx.stroke();
    ctx.font = '26px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(ITEM_ICON[slot.item], sx + slotW / 2, sy + 32);
    ctx.font = `bold 13px ${FONT}`;
    ctx.fillStyle = selected ? '#222' : PALETTE.hudText;
    ctx.fillText(`${slot.count}`, sx + slotW / 2, sy + 54);
    ctx.font = `bold 11px ${FONT}`;
    ctx.fillStyle = selected ? '#444' : 'rgba(253,246,216,0.75)';
    ctx.fillText(`${i + 1}`, sx + 10, sy + 14);
    sx += slotW + 8;
  }
  ctx.textAlign = 'left';
  ctx.font = `bold 13px ${FONT}`;
  ctx.fillStyle = PALETTE.hudText;
  const gearY = CONFIG.VIEW_H - 66;
  ctx.fillText(`🪓 Axe: ${G.gear.axe ? 'YES' : 'no'}   🔥 Torch: ${G.gear.torch ? (G.player.torchLit ? 'LIT (T)' : 'off (T)') : 'no'}`, 16, gearY);
  ctx.fillStyle = 'rgba(253,246,216,0.8)';
  ctx.font = `13px ${FONT}`;
  ctx.fillText('WASD move • Click / E gather • F eat • B craft • T torch • R restart', 16, gearY + 20);

  // Interact prompt above the hotbar.
  if (G.nearNode && !G.craftOpen) {
    const label = `${nodeVerb(G.nearNode)} ${nodeLabel(G.nearNode)}  —  click it or press E`;
    ctx.font = `bold 16px ${FONT}`;
    const w = ctx.measureText(label).width + 28;
    panel(ctx, (CONFIG.VIEW_W - w) / 2, CONFIG.VIEW_H - 132, w, 34);
    ctx.fillStyle = PALETTE.hudText;
    ctx.textAlign = 'center';
    ctx.fillText(label, CONFIG.VIEW_W / 2, CONFIG.VIEW_H - 109);
    ctx.textAlign = 'left';
  }
  if (G.placing) {
    const label = `Placing ${G.placing === 'campfire' ? 'Campfire' : 'Wooden Wall'} — click to build, right-click to cancel`;
    ctx.font = `bold 16px ${FONT}`;
    const w = ctx.measureText(label).width + 28;
    panel(ctx, (CONFIG.VIEW_W - w) / 2, CONFIG.VIEW_H - 132, w, 34);
    ctx.fillStyle = '#ffe9a8';
    ctx.textAlign = 'center';
    ctx.fillText(label, CONFIG.VIEW_W / 2, CONFIG.VIEW_H - 109);
    ctx.textAlign = 'left';
  }
  if (G.craftOpen) drawCraftMenu(ctx, G);

  // Night warning banner.
  if (night && G.dayT < 0.62 && !G.craftOpen) {
    ctx.font = `bold 20px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffb3ab';
    ctx.fillText('🌙 Night falls — the wolves are out. Stay near the fire!', CONFIG.VIEW_W / 2, 116);
    ctx.textAlign = 'left';
  }
}

function wrapText(ctx, text, x, y, maxW, lineH) {
  const words = text.split(' ');
  let line = '';
  let cy = y;
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxW && line) {
      ctx.fillText(line, x, cy);
      line = word;
      cy += lineH;
    } else {
      line = test;
    }
  }
  ctx.fillText(line, x, cy);
}

function drawCraftMenu(ctx, G) {
  const recipes = [
    { key: 'axe', label: '1' },
    { key: 'torch', label: '2' },
    { key: 'campfire', label: '3' },
    { key: 'wall', label: '4' },
    { key: 'roast', label: '5' },
  ];
  const w = 420;
  const h = 34 + recipes.length * 62;
  const x = CONFIG.VIEW_W - w - 16;
  const y = 150;
  panel(ctx, x, y, w, h);
  ctx.fillStyle = PALETTE.hudText;
  ctx.font = `bold 18px ${FONT}`;
  ctx.fillText('🔨  CRAFT  (B to close)', x + 18, y + 28);
  let ry = y + 44;
  for (const { key, label } of recipes) {
    const recipe = CONFIG.RECIPES[key];
    const affordable = G.craftAffordable[key];
    const costText = Object.entries(recipe.cost)
      .map(([item, n]) => `${n} ${ITEM_NAME[item]}`)
      .join(' + ');
    ctx.fillStyle = affordable ? '#d8ffd0' : 'rgba(253,246,216,0.55)';
    ctx.font = `bold 15px ${FONT}`;
    ctx.fillText(`[${label}] ${recipe.name}`, x + 18, ry + 16);
    ctx.font = `13px ${FONT}`;
    ctx.fillStyle = affordable ? '#ffe9a8' : 'rgba(253,246,216,0.55)';
    ctx.fillText(`${costText}${recipe.needsFire ? '  •  needs campfire' : ''}`, x + 18, ry + 36);
    ctx.font = `12px ${FONT}`;
    ctx.fillStyle = 'rgba(253,246,216,0.7)';
    ctx.fillText(recipe.desc, x + 18, ry + 54);
    ry += 62;
  }
  ctx.font = `13px ${FONT}`;
  ctx.fillStyle = '#ffe9a8';
  ctx.fillText('Click a recipe or press its number. Crafting answers danger:', x + 18, y + h - 12);
}

function drawTitle(ctx, G) {
  // A soft dawn wash over the island behind the title.
  const grad = ctx.createLinearGradient(0, 0, 0, CONFIG.VIEW_H);
  grad.addColorStop(0, 'rgba(20, 30, 60, 0.25)');
  grad.addColorStop(1, 'rgba(20, 30, 60, 0.55)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, CONFIG.VIEW_W, CONFIG.VIEW_H);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd94d';
  ctx.font = `bold 84px ${FONT}`;
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 18;
  ctx.fillText('EMBERFALL ISLE', CONFIG.VIEW_W / 2, 190);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#fdf6d8';
  ctx.font = `bold 26px ${FONT}`;
  ctx.fillText('A tiny survival game — one island, one night at a time', CONFIG.VIEW_W / 2, 232);

  panel(ctx, 390, 280, 500, 300);
  ctx.fillStyle = PALETTE.hudText;
  ctx.font = `bold 19px ${FONT}`;
  ctx.fillText('HOW TO SURVIVE', 640, 314);
  ctx.font = `16px ${FONT}`;
  const lines = [
    '🌲  Chop trees, mine stone, pick berries — click or press E',
    '🔨  Press B to craft: Axe, Torch, Campfire, Wooden Wall',
    '🍖  Eat berries (F) — roast them at a campfire to heal',
    '🐺  Wolves hunt at night — firelight and walls keep them off',
    '☀️  Each dawn is a day survived. How long can you last?',
  ];
  let ly = 348;
  for (const line of lines) {
    ctx.fillText(line, 640, ly);
    ly += 34;
  }
  ctx.fillStyle = '#ffe9a8';
  ctx.font = `bold 17px ${FONT}`;
  ctx.fillText('WASD / arrows to move  •  mouse to gather & build', 640, 556);

  const blink = Math.sin(G.time * 4) > -0.2;
  if (blink) {
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold 24px ${FONT}`;
    ctx.fillText('▶  CLICK OR PRESS ENTER TO START  ◀', CONFIG.VIEW_W / 2, 640);
  }
  ctx.font = `14px ${FONT}`;
  ctx.fillStyle = 'rgba(253,246,216,0.75)';
  ctx.fillText('An original game — all art drawn in code, no files fetched, no sound borrowed.', CONFIG.VIEW_W / 2, 700);
  ctx.textAlign = 'left';
}

function drawGameOver(ctx, G) {
  ctx.fillStyle = 'rgba(8, 10, 24, 0.72)';
  ctx.fillRect(0, 0, CONFIG.VIEW_W, CONFIG.VIEW_H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ff6a5e';
  ctx.font = `bold 58px ${FONT}`;
  ctx.shadowColor = 'rgba(0,0,0,0.7)';
  ctx.shadowBlur = 16;
  ctx.fillText('YOU DID NOT SURVIVE', CONFIG.VIEW_W / 2, 300);
  ctx.fillText('THE NIGHT', CONFIG.VIEW_W / 2, 366);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#fdf6d8';
  ctx.font = `bold 26px ${FONT}`;
  ctx.fillText(`Days survived: ${G.day - 1}   •   Score: ${G.score.total}`, CONFIG.VIEW_W / 2, 430);
  ctx.font = `19px ${FONT}`;
  ctx.fillStyle = '#ffe9a8';
  ctx.fillText(`Gathered ${G.score.gathered} resources  •  Crafted ${G.score.crafted} things`, CONFIG.VIEW_W / 2, 466);
  const blink = Math.sin(G.time * 4) > -0.2;
  if (blink) {
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold 24px ${FONT}`;
    ctx.fillText('PRESS R TO TRY AGAIN', CONFIG.VIEW_W / 2, 540);
  }
  ctx.font = `14px ${FONT}`;
  ctx.fillStyle = 'rgba(253,246,216,0.7)';
  ctx.fillText('The island keeps your campfire lit. The wolves keep the night.', CONFIG.VIEW_W / 2, 600);
  ctx.textAlign = 'left';
}
