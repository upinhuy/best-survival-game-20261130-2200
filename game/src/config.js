// Emberfall Isle — config.js
// One job: every tunable number for the game, in one place, so the rest of the
// code reads like the design instead of a pile of magic numbers.

export const CONFIG = {
  // Canvas the game draws into (CSS scales it to the window).
  VIEW_W: 1280,
  VIEW_H: 800,

  // The island, in world pixels.
  WORLD_W: 3400,
  WORLD_H: 2400,
  BEACH: 150, // sand ring thickness around the island edge

  // A full day lasts 90 seconds. dayT runs 0..1; night is roughly 0.55..0.95.
  DAY_LENGTH: 90,
  NIGHT_START: 0.55,
  NIGHT_END: 0.95,

  // The survivor.
  PLAYER_SPEED: 215,
  PLAYER_RADIUS: 18,
  INTERACT_RANGE: 110, // how close a node must be to chop / mine / pick it
  CLICK_RANGE: 170, // how far from the player a mouse click may target a node

  // Needs. Hunger drains over about four minutes; faster at night.
  HUNGER_MAX: 100,
  HUNGER_DRAIN_DAY: 100 / 260,
  HUNGER_DRAIN_NIGHT: 100 / 170,
  HEALTH_MAX: 100,
  STARVE_DPS: 2.2,
  CAMPFIRE_HEAL_DPS: 2.0, // slow healing near a lit campfire at night
  BERRY_HUNGER: 12,
  ROASTED_HUNGER: 34,
  ROASTED_HEAL: 8,

  // Gathering. Node hits to break; an axe halves the hits on wood.
  NODE_HP: { tree: 3, rock: 4, bush: 1, flint: 2, tuft: 1 },
  NODE_YIELD: { tree: 2, rock: 2, bush: 3, flint: 1, tuft: 2 },
  BUSH_REGROW_S: 55,

  // Wolves.
  WOLF_SPEED: 132,
  WOLF_SPEED_NIGHT: 148,
  WOLF_BITE: 9,
  WOLF_BITE_COOLDOWN: 1.1,
  WOLF_HP: 3,
  WOLF_SPAWN_PER_NIGHT: 2, // plus one more for every day survived
  CAMPFIRE_REPEL: 170, // wolves will not step inside a campfire's glow
  TORCH_REPEL: 110, // a lit torch keeps them at arm's length

  // Crafting costs are paid in the resources the player gathered.
  RECIPES: {
    axe: { name: 'Stone Axe', cost: { wood: 2, stone: 1 }, desc: 'Chop trees twice as fast.' },
    torch: { name: 'Torch', cost: { wood: 1, fiber: 1 }, desc: 'Light that scares wolves off. Press T.' },
    campfire: { name: 'Campfire', cost: { wood: 3, stone: 2 }, desc: 'Cook berries, heal at night, repel wolves.' },
    wall: { name: 'Wooden Wall', cost: { wood: 2 }, desc: 'Blocks wolves. Place it between you and them.' },
    roast: { name: 'Roast Berry', cost: { berry: 1 }, needsFire: true, desc: 'Cook a berry at a campfire: +34 hunger, +8 health.' },
  },

  // Weather.
  RAIN_CHANCE_PER_DAY: 0.45,
  CLOUD_COUNT: 9,

  // Scoring: surviving is worth the most, gathering feeds it.
  SCORE_PER_DAY: 100,
  SCORE_PER_GATHER: 2,
  SCORE_PER_CRAFT: 5,
};

// Colours of the island's own palette, shared by the world and the HUD.
export const PALETTE = {
  grassLight: '#7ec850',
  grass: '#5da83c',
  grassDark: '#4a8f33',
  sand: '#e8d28a',
  sandDark: '#d9bf6e',
  water: '#3f8fd2',
  waterDeep: '#2f6fb0',
  bark: '#6b4a2b',
  leaf: '#3f8f2f',
  leafLight: '#5cb53f',
  rock: '#8d8d94',
  rockDark: '#6e6e75',
  berry: '#d93a5e',
  flint: '#b8c4cc',
  fiber: '#cfe08a',
  wood: '#a9743f',
  nightTint: 'rgba(8, 14, 42, 0.62)',
  duskTint: 'rgba(64, 32, 64, 0.28)',
  dawnTint: 'rgba(255, 190, 120, 0.10)',
  hudPanel: 'rgba(20, 26, 18, 0.72)',
  hudBorder: '#e8d28a',
  hudText: '#fdf6d8',
  danger: '#ff5a4e',
};
