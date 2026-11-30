// Emberfall Isle — world.js
// One job: the island itself. It grows the terrain from a seed (trees, rocks,
// berry bushes, grass tufts, flint stones, ponds), owns every gatherable node
// and every structure the player builds, and answers "what is here?" and
// "can I walk through this?" for the rest of the game.

import { CONFIG } from './config.js';
import { makeRng } from './random.js';

const NODE_LABEL = {
  tree: 'Tree',
  rock: 'Rock',
  bush: 'Berry Bush',
  flint: 'Flint Stone',
  tuft: 'Grass Tuft',
};

const NODE_VERB = {
  tree: 'Chop',
  rock: 'Mine',
  bush: 'Pick',
  flint: 'Chip',
  tuft: 'Gather',
};

/** Scatter one node, keeping it off ponds, the beach and other nodes. */
function scatterNode(rng, world, kind, count) {
  let placed = 0;
  let guard = 0;
  while (placed < count && guard < count * 40) {
    guard++;
    const x = rng.range(140, CONFIG.WORLD_W - 140);
    const y = rng.range(140, CONFIG.WORLD_H - 140);
    if (world.ponds.some((p) => Math.hypot(x - p.x, y - p.y) < p.r + 70)) continue;
    if (world.nodes.some((n) => Math.hypot(x - n.x, y - n.y) < 64)) continue;
    world.nodes.push({
      kind,
      x,
      y,
      hp: CONFIG.NODE_HP[kind],
      maxHp: CONFIG.NODE_HP[kind],
      sway: rng.range(0, Math.PI * 2),
      size: rng.range(0.85, 1.2),
    });
    placed++;
  }
}

/** Build a fresh island from a seed. The clearing at the centre is the camp. */
export function generateWorld(seed) {
  const rng = makeRng(seed);
  const world = {
    seed,
    nodes: [],
    campfires: [],
    walls: [],
    torches: [],
    ponds: [],
    flowers: [],
    grassTufts: [],
    clouds: [],
  };

  // Two ponds the player walks around, never through.
  world.ponds = [
    { x: 900, y: 620, r: 150 },
    { x: 2500, y: 1750, r: 190 },
    { x: 2150, y: 520, r: 110 },
  ];

  scatterNode(rng, world, 'tree', 64);
  scatterNode(rng, world, 'rock', 30);
  scatterNode(rng, world, 'bush', 26);
  scatterNode(rng, world, 'flint', 16);
  scatterNode(rng, world, 'tuft', 70);

  // Decorative grass blades and wildflowers, cheap and plentiful.
  for (let i = 0; i < 420; i++) {
    world.grassTufts.push({
      x: rng.range(90, CONFIG.WORLD_W - 90),
      y: rng.range(90, CONFIG.WORLD_H - 90),
      lean: rng.range(-0.4, 0.4),
      len: rng.range(7, 14),
    });
  }
  for (let i = 0; i < 90; i++) {
    world.flowers.push({
      x: rng.range(110, CONFIG.WORLD_W - 110),
      y: rng.range(110, CONFIG.WORLD_H - 110),
      color: rng.pick(['#ff8fb0', '#ffd94d', '#c9a7ff', '#ffffff']),
    });
  }

  // Drifting clouds that throw soft moving shadows on the island.
  for (let i = 0; i < CONFIG.CLOUD_COUNT; i++) {
    world.clouds.push({
      x: rng.range(0, CONFIG.WORLD_W),
      y: rng.range(0, CONFIG.WORLD_H),
      speed: rng.range(6, 16),
      scale: rng.range(0.8, 1.7),
      alpha: rng.range(0.10, 0.2),
    });
  }
  return world;
}

/** The nearest living node of any kind within maxDist of (x, y), or null. */
export function nearestNode(world, x, y, maxDist) {
  let best = null;
  let bestD = maxDist;
  for (const node of world.nodes) {
    if (node.hp <= 0) continue;
    const d = Math.hypot(node.x - x, node.y - y);
    if (d < bestD) {
      bestD = d;
      best = node;
    }
  }
  return best;
}

/** What the player gets from a node, and what the node is called. */
export function nodeYield(node) {
  const yields = {
    tree: 'wood',
    rock: 'stone',
    bush: 'berry',
    flint: 'flint',
    tuft: 'fiber',
  };
  return { item: yields[node.kind], amount: CONFIG.NODE_YIELD[node.kind] };
}

export function nodeLabel(node) {
  return NODE_LABEL[node.kind];
}

export function nodeVerb(node) {
  return NODE_VERB[node.kind];
}

/** Hit a node once. Returns the yield when the node breaks, or null. */
export function hitNode(world, node, power) {
  node.hp -= power;
  if (node.hp > 0) return null;
  const out = nodeYield(node);
  if (node.kind === 'bush') {
    // A picked bush is not gone: it grows its berries back after a while.
    node.hp = 0;
    node.regrow = CONFIG.BUSH_REGROW_S;
  } else {
    world.nodes.splice(world.nodes.indexOf(node), 1);
  }
  return out;
}

/** Bushes regrow; campfire flames flicker; called once a frame. */
export function updateWorld(world, dt, time) {
  for (const node of world.nodes) {
    if (node.kind === 'bush' && node.hp <= 0 && node.regrow !== undefined) {
      node.regrow -= dt;
      if (node.regrow <= 0) {
        node.hp = node.maxHp;
        node.regrow = undefined;
      }
    }
  }
  for (const fire of world.campfires) {
    fire.flicker = 0.75 + 0.25 * Math.sin(time * 9 + fire.x * 0.13) * Math.sin(time * 5.7 + fire.y * 0.07);
  }
  for (const cloud of world.clouds) {
    cloud.x += cloud.speed * dt;
    if (cloud.x > CONFIG.WORLD_W + 320) cloud.x = -320;
  }
}

/** True when (x, y) with radius r is blocked by a wall, a pond or the shore. */
export function isBlocked(world, x, y, r) {
  if (x < 60 + r || y < 60 + r || x > CONFIG.WORLD_W - 60 - r || y > CONFIG.WORLD_H - 60 - r) return true;
  for (const pond of world.ponds) {
    if (Math.hypot(x - pond.x, y - pond.y) < pond.r + r * 0.4) return true;
  }
  for (const wall of world.walls) {
    const cx = Math.max(wall.x - 26, Math.min(x, wall.x + 26));
    const cy = Math.max(wall.y - 10, Math.min(y, wall.y + 10));
    if (Math.hypot(x - cx, y - cy) < r) return true;
  }
  return false;
}

/** The closest campfire within maxDist of (x, y), or null. */
export function nearestCampfire(world, x, y, maxDist) {
  let best = null;
  let bestD = maxDist;
  for (const fire of world.campfires) {
    const d = Math.hypot(fire.x - x, fire.y - y);
    if (d < bestD) {
      bestD = d;
      best = fire;
    }
  }
  return best;
}

/** Place a structure the player built, at world coordinates. */
export function placeCampfire(world, x, y) {
  const fire = { x, y, flicker: 1 };
  world.campfires.push(fire);
  return fire;
}

export function placeWall(world, x, y) {
  const wall = { x, y };
  world.walls.push(wall);
  return wall;
}

export function placeTorch(world, x, y) {
  const torch = { x, y, flicker: 1 };
  world.torches.push(torch);
  return torch;
}
