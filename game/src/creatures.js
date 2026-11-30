// Emberfall Isle — creatures.js
// One job: every living thing that moves. The survivor (movement, facing,
// swinging, hurt knockback), the grey wolves that hunt at night, and the
// rabbits that hop away — each drawn so you can tell it apart at a glance.

import { CONFIG } from './config.js';
import { isBlocked, nearestCampfire } from './world.js';

/** The survivor, standing at the island's central clearing. */
export function createPlayer(x, y) {
  return {
    x,
    y,
    vx: 0,
    vy: 0,
    face: 1, // -1 left, 1 right
    walkPhase: 0,
    moving: false,
    hp: CONFIG.HEALTH_MAX,
    hunger: CONFIG.HUNGER_MAX,
    swing: 0, // seconds left of the axe-swing animation
    swingTarget: null, // node being hit, for the swing's aim
    hurt: 0, // seconds left of the hurt flash / knockback
    torchLit: false,
  };
}

/** A wolf, grey with red eyes, that hunts the player after dark. */
export function createWolf(x, y, day) {
  return {
    kind: 'wolf',
    x,
    y,
    vx: 0,
    vy: 0,
    face: -1,
    hp: CONFIG.WOLF_HP,
    speed: CONFIG.WOLF_SPEED_NIGHT + day * 4,
    biteCooldown: 0,
    walkPhase: Math.random() * 6,
    state: 'hunt', // hunt | circle | flee
    stateT: 0,
  };
}

/** A rabbit, small and pale, that hops away from anything bigger than it. */
export function createRabbit(x, y) {
  return {
    kind: 'rabbit',
    x,
    y,
    vx: 0,
    vy: 0,
    face: 1,
    hopPhase: Math.random() * 6,
    idleT: Math.random() * 3,
    tx: x,
    ty: y,
  };
}

/** Move the player with the keyboard, sliding along walls and ponds. */
export function updatePlayer(player, input, world, dt) {
  const mv = input.moveVector();
  player.moving = mv.x !== 0 || mv.y !== 0;
  const speed = CONFIG.PLAYER_SPEED;
  const nx = player.x + mv.x * speed * dt;
  const ny = player.y + mv.y * speed * dt;
  if (!isBlocked(world, nx, player.y, CONFIG.PLAYER_RADIUS)) player.x = nx;
  if (!isBlocked(world, player.x, ny, CONFIG.PLAYER_RADIUS)) player.y = ny;
  if (mv.x !== 0) player.face = mv.x > 0 ? 1 : -1;
  if (player.moving) player.walkPhase += dt * 11;
  if (player.swing > 0) player.swing -= dt;
  if (player.hurt > 0) player.hurt -= dt;
}

/** A wolf circles a campfire's glow, hunts in the open, and flees a torch. */
export function updateWolf(wolf, player, world, dt, isNight) {
  const dPlayer = Math.hypot(player.x - wolf.x, player.y - wolf.y);
  const fire = nearestCampfire(world, wolf.x, wolf.y, CONFIG.CAMPFIRE_REPEL);
  const torchNear =
    player.torchLit && dPlayer < CONFIG.TORCH_REPEL + 60;

  wolf.stateT -= dt;
  if (wolf.biteCooldown > 0) wolf.biteCooldown -= dt;

  // A wolf will not step into a campfire's glow, and a lit torch drives it off.
  if (fire) {
    wolf.state = 'circle';
  } else if (torchNear && wolf.stateT <= 0) {
    wolf.state = 'flee';
    wolf.stateT = 1.6;
  } else if (wolf.state === 'flee' && wolf.stateT <= 0) {
    wolf.state = 'hunt';
  } else if (wolf.state !== 'flee' && !fire) {
    wolf.state = 'hunt';
  }

  let tx = player.x;
  let ty = player.y;
  let speed = wolf.speed;
  if (wolf.state === 'circle' && fire) {
    // Pace around the fire's edge, looking for a way in.
    const ang = Math.atan2(wolf.y - fire.y, wolf.x - fire.x) + dt * 0.7;
    tx = fire.x + Math.cos(ang) * (CONFIG.CAMPFIRE_REPEL + 12);
    ty = fire.y + Math.sin(ang) * (CONFIG.CAMPFIRE_REPEL + 12);
    speed = wolf.speed * 0.55;
  } else if (wolf.state === 'flee') {
    tx = wolf.x + (wolf.x - player.x);
    ty = wolf.y + (wolf.y - player.y);
    speed = wolf.speed * 1.15;
  }

  const dx = tx - wolf.x;
  const dy = ty - wolf.y;
  const len = Math.hypot(dx, dy);
  if (len > 4) {
    wolf.x += (dx / len) * speed * dt;
    wolf.y += (dy / len) * speed * dt;
    if (dx !== 0) wolf.face = dx > 0 ? 1 : -1;
    wolf.walkPhase += dt * 10;
  }
  // Wolves step around walls instead of through them.
  if (isBlocked(world, wolf.x, wolf.y, 14)) {
    wolf.x -= (dx / Math.max(len, 1)) * speed * dt * 2;
    wolf.y -= (dy / Math.max(len, 1)) * speed * dt * 2;
  }
  return dPlayer;
}

/** A rabbit hops to a new tuft of grass when the player comes close. */
export function updateRabbit(rabbit, player, world, dt) {
  rabbit.hopPhase += dt * 6;
  rabbit.idleT -= dt;
  const d = Math.hypot(player.x - rabbit.x, player.y - rabbit.y);
  if (d < 120 && rabbit.idleT <= 0) {
    // Hop away from the player.
    const ang = Math.atan2(rabbit.y - player.y, rabbit.x - player.x) + (Math.random() - 0.5);
    rabbit.tx = rabbit.x + Math.cos(ang) * 220;
    rabbit.ty = rabbit.y + Math.sin(ang) * 220;
    rabbit.idleT = 1.4;
  } else if (rabbit.idleT <= 0 && Math.random() < 0.01) {
    rabbit.tx = rabbit.x + (Math.random() - 0.5) * 260;
    rabbit.ty = rabbit.y + (Math.random() - 0.5) * 260;
    rabbit.idleT = 2 + Math.random() * 3;
  }
  const dx = rabbit.tx - rabbit.x;
  const dy = rabbit.ty - rabbit.y;
  const len = Math.hypot(dx, dy);
  if (len > 8) {
    const hop = Math.abs(Math.sin(rabbit.hopPhase)) * 0.7 + 0.3;
    rabbit.x += (dx / len) * 95 * hop * dt;
    rabbit.y += (dy / len) * 95 * hop * dt;
    if (dx !== 0) rabbit.face = dx > 0 ? 1 : -1;
  }
}
