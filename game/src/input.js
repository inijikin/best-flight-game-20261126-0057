// Keyboard + mouse input for Merpati Run. Arrow keys / WASD fly the plane,
// Shift / Ctrl (or +/-) work the throttle, Space boosts, P pauses, R restarts.

export function createInput(canvas) {
  const keys = new Set();
  const input = {
    turn: 0,
    pitch: 0,
    throttle: 0,
    boost: false,
    clicked: false,
    pressed: new Set(), // keys pressed since last poll, for one-shot actions
  };

  function codeOf(e) {
    return e.code;
  }

  window.addEventListener('keydown', (e) => {
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) e.preventDefault();
    if (!e.repeat) input.pressed.add(e.code);
    keys.add(e.code);
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => keys.clear());
  canvas.addEventListener('pointerdown', () => { input.clicked = true; });

  input.poll = function poll() {
    const left = keys.has('ArrowLeft') || keys.has('KeyA');
    const right = keys.has('ArrowRight') || keys.has('KeyD');
    const up = keys.has('ArrowUp') || keys.has('KeyW');
    const down = keys.has('ArrowDown') || keys.has('KeyS');
    input.turn = (right ? 1 : 0) - (left ? 1 : 0);
    input.pitch = (up ? 1 : 0) - (down ? 1 : 0);
    const upThr = keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('Equal') || keys.has('NumpadAdd');
    const dnThr = keys.has('ControlLeft') || keys.has('ControlRight') || keys.has('Minus') || keys.has('NumpadSubtract');
    input.throttle = (upThr ? 1 : 0) - (dnThr ? 1 : 0);
    input.boost = keys.has('Space');
    return input;
  };

  input.consume = function consume(code) {
    if (input.pressed.has(code)) { input.pressed.delete(code); return true; }
    return false;
  };

  input.consumeClick = function consumeClick() {
    if (input.clicked) { input.clicked = false; return true; }
    return false;
  };

  return input;
}
