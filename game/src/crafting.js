// Emberfall Isle — crafting.js
// One job: the inventory and everything it turns into. Resources stack in
// five hotbar slots; recipes spend one resource to save another — wood for a
// wall that stops a wolf, a berry cooked at a fire that heals what hunger
// took. Every recipe exists to answer a danger, not to fill a list.

import { CONFIG } from './config.js';
import { nearestCampfire } from './world.js';

export const RESOURCE_SLOTS = ['wood', 'stone', 'berry', 'fiber', 'flint'];

export const ITEM_NAME = {
  wood: 'Wood',
  stone: 'Stone',
  berry: 'Berry',
  fiber: 'Fiber',
  flint: 'Flint',
  roasted: 'Roasted Berry',
  axe: 'Stone Axe',
  torch: 'Torch',
};

export const ITEM_ICON = {
  wood: '🪵',
  stone: '🪨',
  berry: '🫐',
  fiber: '🌾',
  flint: '🔷',
  roasted: '🍖',
  axe: '🪓',
  torch: '🔥',
};

/** A fresh, empty inventory. */
export function createInventory() {
  return { wood: 0, stone: 0, berry: 0, fiber: 0, flint: 0, roasted: 0 };
}

/** Can the player pay this recipe's cost with what they carry? */
export function canAfford(inv, recipeKey) {
  const recipe = CONFIG.RECIPES[recipeKey];
  if (!recipe) return false;
  for (const [item, amount] of Object.entries(recipe.cost)) {
    if ((inv[item] ?? 0) < amount) return false;
  }
  return true;
}

/** Which recipes are craftable right now (cost met, and fire nearby if needed). */
export function availableRecipes(inv, world, player) {
  const out = [];
  for (const key of Object.keys(CONFIG.RECIPES)) {
    const recipe = CONFIG.RECIPES[key];
    if (recipe.needsFire && !nearestCampfire(world, player.x, player.y, 190)) continue;
    out.push({ key, ...recipe, affordable: canAfford(inv, key) });
  }
  return out;
}

/**
 * Craft a recipe. Returns { ok, message } — the message is shown as a toast.
 * `owned` is the gear the player already has (axe, torch): tools are made once.
 */
export function craftRecipe(game, recipeKey) {
  const recipe = CONFIG.RECIPES[recipeKey];
  if (!recipe) return { ok: false, message: 'Unknown recipe.' };
  if (recipeKey === 'axe' && game.gear.axe) return { ok: false, message: 'You already carry a Stone Axe.' };
  if (recipeKey === 'torch' && game.gear.torch) return { ok: false, message: 'You already carry a Torch.' };
  if (recipe.needsFire && !nearestCampfire(game.world, game.player.x, game.player.y, 190)) {
    return { ok: false, message: 'Roast berries only beside a campfire.' };
  }
  if (!canAfford(game.inv, recipeKey)) {
    return { ok: false, message: `Not enough for ${recipe.name}.` };
  }
  for (const [item, amount] of Object.entries(recipe.cost)) {
    game.inv[item] -= amount;
  }
  game.score.crafted += 1;
  if (recipeKey === 'axe') {
    game.gear.axe = true;
    return { ok: true, message: 'Crafted a Stone Axe — chopping is twice as fast!' };
  }
  if (recipeKey === 'torch') {
    game.gear.torch = true;
    game.player.torchLit = true;
    return { ok: true, message: 'Crafted a Torch — press T to raise or lower it.' };
  }
  if (recipeKey === 'roast') {
    game.inv.roasted += 1;
    return { ok: true, message: 'Roasted Berry ready — warm and filling.' };
  }
  // campfire and wall are placed, not pocketed: the game enters placement mode.
  game.placing = recipeKey;
  return { ok: true, message: `Place the ${recipe.name} — click near you. Right-click to cancel.` };
}

/** Eat from the selected hotbar slot (berries and roasted berries only). */
export function eatSelected(game) {
  const slot = RESOURCE_SLOTS[game.selected];
  const player = game.player;
  if (slot === 'berry' && game.inv.berry > 0) {
    game.inv.berry -= 1;
    player.hunger = Math.min(CONFIG.HUNGER_MAX, player.hunger + CONFIG.BERRY_HUNGER);
    return 'Ate a berry. +12 hunger.';
  }
  if (slot === 'roasted' || game.selected === 5) {
    // Roasted berries sit in the sixth, bonus slot of the hotbar.
    if (game.inv.roasted > 0) {
      game.inv.roasted -= 1;
      player.hunger = Math.min(CONFIG.HUNGER_MAX, player.hunger + CONFIG.ROASTED_HUNGER);
      player.hp = Math.min(CONFIG.HEALTH_MAX, player.hp + CONFIG.ROASTED_HEAL);
      return 'Ate a Roasted Berry. +34 hunger, +8 health.';
    }
  }
  return null;
}

/** The six hotbar slots the HUD draws: five resources, then roasted berries. */
export function hotbarSlots(game) {
  const slots = RESOURCE_SLOTS.map((item) => ({ item, count: game.inv[item] ?? 0 }));
  slots.push({ item: 'roasted', count: game.inv.roasted });
  return slots;
}
