// Merpati Run — world model and flight physics.
// The valley of Lembah Arunika: gentle farm hills down the middle, a winding
// river, big mountain walls on both sides, and a flat runway strip at the end.
// Everything here is pure math from (x, z) — no assets, no network.

import { PLANE, FUEL, WORLD } from './config.js';
import { clamp, hash2, mulberry32 } from './random.js';

// The river snakes down the valley, east of the centre line.
export function riverX(z) {
  return 120 + 70 * Math.sin(z * 0.0016 + 0.8) + 30 * Math.sin(z * 0.0041 + 2.1);
}

// Height of the ground in metres at world (x, z).
export function terrainHeight(x, z) {
  const ax = Math.abs(x);
  // Rolling farm hills inside the valley.
  let h = WORLD.groundBase
    + 7 * Math.sin(x * 0.006 + 1.3) * Math.sin(z * 0.0021 + 0.5)
    + 5 * Math.sin(x * 0.013 - 0.7) * Math.sin(z * 0.0053 + 2.0);
  // Mountain walls rise steeply outside the valley corridor.
  const wall = clamp((ax - WORLD.valleyHalfWidth) / 260, 0, 1);
  const ridge = Math.pow(Math.max(0, Math.sin(z * 0.0011 + x * 0.0009 + 1.2)), 3)
    + 0.6 * Math.pow(Math.max(0, Math.sin(z * 0.0027 - x * 0.0013 + 4.0)), 2);
  h += wall * wall * (95 + 185 * ridge);
  // A few scattered peaks further out, placed on a coarse grid.
  if (ax > WORLD.valleyHalfWidth + 60) {
    const gx = Math.floor(x / 240);
    const gz = Math.floor(z / 240);
    const peak = hash2(gx, gz, 7);
    if (peak > 0.62) {
      const dx = x - (gx + 0.5) * 240;
      const dz = z - (gz + 0.5) * 240;
      const d2 = (dx * dx + dz * dz) / (240 * 240);
      h += (peak - 0.62) * 340 * Math.max(0, 1 - d2 * 2.2);
    }
  }
  // Flatten the ground around the runway so landing is fair.
  const dxr = x - WORLD.runwayX;
  const dzr = z - (WORLD.runwayZ + WORLD.runwayLength / 2);
  const nearRunway = clamp(1 - Math.max(Math.abs(dxr) / 150, Math.abs(dzr) / 220), 0, 1);
  return h * (1 - nearRunway) + WORLD.groundBase * nearRunway;
}

// Field patch colour for a ground cell, as [r, g, b].
export function fieldColor(x, z) {
  const gx = Math.floor(x / 90);
  const gz = Math.floor(z / 90);
  const v = hash2(gx, gz, 3);
  if (v < 0.22) return [186, 168, 96];   // harvested wheat
  if (v < 0.45) return [96, 138, 66];    // green field
  if (v < 0.62) return [62, 104, 52];    // dark crop
  if (v < 0.78) return [132, 148, 78];   // pale pasture
  if (v < 0.9) return [110, 96, 64];     // ploughed earth
  return [88, 128, 84];                  // orchard
}

export function makeRings(seed) {
  const rnd = mulberry32(seed ^ 0x51ab);
  const rings = [];
  for (let i = 0; i < WORLD.ringCount; i += 1) {
    const t = (i + 1) / (WORLD.ringCount + 1);
    const z = 320 + t * (WORLD.runwayZ - 620);
    const x = 150 * Math.sin(t * 5.1 + 0.6) + (rnd() - 0.5) * 40;
    const y = 70 + 55 * Math.sin(t * 3.3 + 1.1) + rnd() * 20;
    rings.push({ x, y, z, radius: WORLD.ringRadius, passed: false });
  }
  return rings;
}

export function makeClouds(seed) {
  const rnd = mulberry32(seed ^ 0xc10d);
  const clouds = [];
  for (let i = 0; i < 26; i += 1) {
    clouds.push({
      x: (rnd() - 0.5) * 1600,
      y: 190 + rnd() * 150,
      z: rnd() * 1600,
      scale: 0.7 + rnd() * 1.1,
    });
  }
  return clouds;
}

export function createWorld(seed) {
  return {
    seed,
    time: 0,
    state: 'title', // title | play | paused | over
    endKind: null,  // landed | crashed | fuel
    plane: {
      x: PLANE.startX,
      y: PLANE.startY,
      z: PLANE.startZ,
      heading: PLANE.startHeading,
      speed: PLANE.cruiseSpeed * 0.8,
      throttle: PLANE.startThrottle,
      roll: 0,
      pitch: 0,
      verticalSpeed: 0,
      boost: false,
    },
    fuel: FUEL.start,
    score: 0,
    rings: makeRings(seed),
    nextRing: 0,
    clouds: makeClouds(seed),
    distanceFlown: 0,
    message: '',
    messageTimer: 0,
  };
}

export function resetWorld(world) {
  const fresh = createWorld(world.seed);
  Object.keys(fresh).forEach((k) => { world[k] = fresh[k]; });
  world.state = 'play';
}

// Control input for one step: { turn: -1..1, pitch: -1..1, throttle: -1|0|1, boost: bool }
export const NO_INPUT = { turn: 0, pitch: 0, throttle: 0, boost: false };

export const EVENT_NONE = 0;
export const EVENT_RING = 1;
export const EVENT_OVER = 2;

// Advance the simulation by dt seconds. Returns an event bitmask.
export function stepWorld(world, input, dt) {
  if (world.state !== 'play') return EVENT_NONE;
  const p = world.plane;
  world.time += dt;

  // --- controls ---
  const targetRoll = clamp(input.turn * PLANE.maxRoll, -PLANE.maxRoll, PLANE.maxRoll);
  p.roll += clamp(targetRoll - p.roll, -PLANE.rollRate * dt, PLANE.rollRate * dt);
  const targetPitch = clamp(input.pitch * PLANE.maxPitch, -PLANE.maxPitch, PLANE.maxPitch);
  p.pitch += clamp(targetPitch - p.pitch, -PLANE.pitchRate * dt, PLANE.pitchRate * dt);
  p.throttle = clamp(p.throttle + input.throttle * 0.55 * dt, 0, 1);
  p.boost = !!input.boost && world.fuel > 0 && p.throttle > 0.25;

  // --- speed ---
  const target = PLANE.cruiseSpeed * (0.35 + 0.85 * p.throttle) + (p.boost ? PLANE.boostSpeed : 0);
  p.speed += clamp(target - p.speed, -PLANE.accel * dt * 0.7, PLANE.accel * dt);
  p.speed = clamp(p.speed, 0, PLANE.maxSpeed + PLANE.boostSpeed);

  // --- heading follows the bank ---
  p.heading += p.roll * PLANE.turnRate * dt;

  // --- position ---
  const vx = Math.sin(p.heading) * p.speed;
  const vz = Math.cos(p.heading) * p.speed;
  p.x += vx * dt;
  p.z += vz * dt;
  world.distanceFlown += p.speed * dt;

  // --- altitude ---
  let vs = p.speed * Math.sin(p.pitch) * PLANE.climbFactor;
  if (p.speed < PLANE.minSpeed) vs -= PLANE.sinkWhenSlow * (1 - p.speed / PLANE.minSpeed);
  p.verticalSpeed = vs;
  p.y += vs * dt;

  // --- fuel ---
  world.fuel -= (FUEL.baseDrain + FUEL.throttleDrain * p.throttle + (p.boost ? PLANE.boostDrain : 0)) * dt;
  if (world.fuel < 0) world.fuel = 0;

  // --- clouds drift with the world ---
  for (const c of world.clouds) {
    if (c.z < p.z - 120) { c.z += 1600; c.x = (hash2(Math.floor(c.z), 5, 11) - 0.5) * 1600; }
  }

  // --- rings ---
  let event = EVENT_NONE;
  const ring = world.rings[world.nextRing];
  if (ring && !ring.passed) {
    const dz = p.z - ring.z;
    if (dz > -8 && dz < 30) {
      const dx = p.x - ring.x;
      const dy = p.y - ring.y;
      if (Math.sqrt(dx * dx + dy * dy) < ring.radius) {
        ring.passed = true;
        world.nextRing += 1;
        world.score += WORLD.ringScore;
        world.message = `RING ${world.nextRing} / ${WORLD.ringCount}  +${WORLD.ringScore}`;
        world.messageTimer = 2.2;
        event |= EVENT_RING;
      }
    } else if (dz >= 30) {
      // Flew past the ring without going through it.
      ring.passed = true;
      world.nextRing += 1;
      world.message = 'RING MISSED';
      world.messageTimer = 1.6;
    }
  }
  if (world.messageTimer > 0) world.messageTimer -= dt;

  // --- runway / ground ---
  const ground = terrainHeight(p.x, p.z);
  const agl = p.y - ground;
  const onRunway = Math.abs(p.x - WORLD.runwayX) < WORLD.runwayHalfWidth
    && p.z > WORLD.runwayZ && p.z < WORLD.runwayZ + WORLD.runwayLength;
  if (agl <= 0.5) {
    if (onRunway && p.speed < 72 && Math.abs(p.verticalSpeed) < 12 && world.fuel >= 0) {
      return finish(world, 'landed');
    }
    return finish(world, 'crashed');
  }
  if (world.fuel <= 0 && p.speed < PLANE.minSpeed * 0.6 && agl < 25) {
    return finish(world, 'fuel');
  }
  // Out of fuel with no speed left in the air: glide down, then it ends on the ground.
  if (world.fuel <= 0) p.throttle = 0;
  return event;
}

function finish(world, kind) {
  world.state = 'over';
  world.endKind = kind;
  if (kind === 'landed') {
    const fuelBonus = Math.round(world.fuel) * 5;
    world.score += WORLD.landingBonus + fuelBonus;
    world.message = `LANDED  +${WORLD.landingBonus}  FUEL BONUS +${fuelBonus}`;
  }
  return EVENT_OVER;
}

export function distanceToRunway(world) {
  return Math.max(0, WORLD.runwayZ - world.plane.z);
}

export function headingDegrees(world) {
  const deg = (world.plane.heading * 180) / Math.PI;
  return ((deg % 360) + 360) % 360;
}
