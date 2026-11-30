// Emberfall Isle — input.js
// One job: turn the browser's keyboard and mouse events into one tidy state
// the game loop can read, with edge detection (pressed this frame) built in.

export function createInput(canvas) {
  const input = {
    keys: new Set(), // codes held down right now
    pressed: new Set(), // codes pressed since the last frame was consumed
    mouse: { x: 0, y: 0, down: false, clicked: false, worldX: 0, worldY: 0 },
    anyKey: false,
  };

  window.addEventListener('keydown', (event) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) {
      event.preventDefault();
    }
    if (!event.repeat) {
      input.keys.add(event.code);
      input.pressed.add(event.code);
      input.anyKey = true;
    }
  });
  window.addEventListener('keyup', (event) => {
    input.keys.delete(event.code);
  });
  window.addEventListener('blur', () => {
    input.keys.clear();
    input.mouse.down = false;
  });

  // Mouse position is stored in canvas pixels; the game converts it to world
  // coordinates each frame, after the camera is known.
  const trackMouse = (event) => {
    const rect = canvas.getBoundingClientRect();
    input.mouse.x = ((event.clientX - rect.left) / rect.width) * canvas.width;
    input.mouse.y = ((event.clientY - rect.top) / rect.height) * canvas.height;
  };
  canvas.addEventListener('mousemove', trackMouse);
  canvas.addEventListener('mousedown', (event) => {
    // A click counts even without a mousemove first: record where it landed.
    trackMouse(event);
    if (event.button === 0) {
      input.mouse.down = true;
      input.mouse.clicked = true;
    }
  });
  window.addEventListener('mouseup', (event) => {
    if (event.button === 0) input.mouse.down = false;
  });
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());

  /** True while the key is held. */
  input.isDown = (code) => input.keys.has(code);
  /** True only on the frame the key went down. */
  input.wasPressed = (code) => input.pressed.has(code);
  /** Movement vector from WASD / arrows, normalised. */
  input.moveVector = () => {
    let x = 0;
    let y = 0;
    if (input.keys.has('KeyA') || input.keys.has('ArrowLeft')) x -= 1;
    if (input.keys.has('KeyD') || input.keys.has('ArrowRight')) x += 1;
    if (input.keys.has('KeyW') || input.keys.has('ArrowUp')) y -= 1;
    if (input.keys.has('KeyS') || input.keys.has('ArrowDown')) y += 1;
    const len = Math.hypot(x, y);
    if (len > 0) {
      x /= len;
      y /= len;
    }
    return { x, y };
  };
  /** Clear the per-frame edges after the game has read them. */
  input.endFrame = () => {
    input.pressed.clear();
    input.mouse.clicked = false;
    input.anyKey = false;
  };
  return input;
}
