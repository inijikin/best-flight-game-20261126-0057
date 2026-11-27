// Merpati Run — entry point: game loop, screens, shot staging, HUD status line.
// Plain ES modules, no libraries. Open game/index.html in a desktop browser.

import { VIEW } from './config.js';
import { createWorld, resetWorld, stepWorld } from './world.js';
import { draw } from './render.js';
import { createInput } from './input.js';
import { stageShot } from './shots.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
canvas.width = VIEW.width;
canvas.height = VIEW.height;

function fitCanvas() {
  const scale = Math.min(window.innerWidth / VIEW.width, window.innerHeight / VIEW.height);
  canvas.style.width = `${Math.floor(VIEW.width * scale)}px`;
  canvas.style.height = `${Math.floor(VIEW.height * scale)}px`;
}
window.addEventListener('resize', fitCanvas);
fitCanvas();

const params = new URLSearchParams(window.location.search);
const shotName = params.get('shot');
const seed = Number.parseInt(params.get('seed') || '7', 10) || 7;

const input = createInput(canvas);
const world = createWorld(seed);
let lastTime = performance.now();
// Read-only handle for automated playtests (and curious pilots).
window.__merpati = world;

function setStatus(text) {
  if (statusEl.textContent !== text) statusEl.textContent = text;
}

function frame(now) {
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  input.poll();

  if (world.state === 'title') {
    if (input.consume('Space') || input.consume('Enter') || input.consumeClick()) {
      resetWorld(world);
      setStatus('Flying. Steer through the rings, then land on runway 09.');
    }
  } else if (world.state === 'play') {
    if (input.consume('KeyP') || input.consume('Escape')) {
      world.state = 'paused';
      setStatus('Paused.');
    } else {
      stepWorld(world, input, dt);
      if (world.state === 'over') {
        const kind = world.endKind === 'landed' ? 'Landed' : world.endKind === 'fuel' ? 'Out of fuel' : 'Crashed';
        setStatus(`${kind}. Score ${world.score}. Press R to fly again.`);
      }
    }
    if (input.consume('KeyR')) resetWorld(world);
  } else if (world.state === 'paused') {
    if (input.consume('KeyP') || input.consume('Escape') || input.consumeClick()) {
      world.state = 'play';
      setStatus('Flying.');
    } else if (input.consume('KeyR')) {
      resetWorld(world);
      setStatus('Flying.');
    }
  } else if (world.state === 'over') {
    if (input.consume('KeyR') || input.consume('Space') || input.consume('Enter') || input.consumeClick()) {
      resetWorld(world);
      setStatus('Flying.');
    }
  }

  draw(ctx, world);
  requestAnimationFrame(frame);
}

if (shotName) {
  // Screenshot staging: freeze the staged frame, paint once, signal ready.
  const staged = stageShot(shotName, seed);
  Object.keys(staged).forEach((k) => { world[k] = staged[k]; });
  draw(ctx, world);
  window.__shotReady = true;
} else {
  setStatus('Merpati Run. Press Space or click to fly.');
  requestAnimationFrame(frame);
}
