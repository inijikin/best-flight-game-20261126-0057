// Deterministic screenshot staging for ?shot=start|play|end&seed=N.
// Each scene plays the real rules forward from a fresh world, steered by a
// simple autopilot, so the frame is what a short real flight looks like and
// the same seed always gives the same frame. Sets window.__shotReady when
// the frame is painted.

import { SHOT, WORLD } from './config.js';
import { createWorld, stepWorld, EVENT_OVER, NO_INPUT } from './world.js';
import { angleDiff, clamp } from './random.js';

const STEP = 1 / 60;

// Autopilot: point the nose at the next ring (or the runway when the rings
// are done), hold a sensible altitude, keep the throttle near cruise.
function autopilot(world, skill) {
  const p = world.plane;
  const ring = world.rings[world.nextRing];
  let targetX;
  let targetY;
  let targetZ;
  if (ring) {
    targetX = ring.x;
    targetY = ring.y;
    targetZ = ring.z;
  } else {
    // Past the rings: chase a point 150 m ahead on the centreline and ride
    // a 3-degree glideslope down to mid-runway (target z 3080). The short
    // lookahead pulls the plane onto the centreline within a few seconds,
    // so the runway sits in the middle of the frame on final — the old far
    // aim point (0, 3080) left the plane ~40 m left of the line and the
    // runway off to the right. Aiming at the slope, not at a fixed
    // altitude, keeps the descent going all the way to the concrete
    // instead of levelling off above it.
    const aimZ = Math.min(p.z + 150, 3080);
    targetX = 0;
    targetZ = aimZ;
    targetY = 10.2 + Math.max(0, 3080 - aimZ) * 0.075;
  }
  const dx = targetX - p.x;
  const dz = Math.max(20, targetZ - p.z);
  const wantHeading = Math.atan2(dx, dz);
  const headingErr = angleDiff(p.heading, wantHeading);
  // Bank toward the target, but only as hard as `skill` allows; a clumsy
  // pilot (end scene) banks late and shallow.
  const wantRoll = clamp(headingErr * 1.6, -0.62, 0.62) * skill;
  const turn = clamp((wantRoll - p.roll) * 4, -1, 1);
  // Pitch toward the target altitude, eased by skill. The landing phase
  // uses a much tighter loop (divisor 60) so the glideslope is tracked
  // firmly; the ring phase is gentler (divisor 220).
  const altErr = targetY - p.y;
  const pitchDiv = ring ? 220 : 45;
  const wantPitch = clamp(altErr / pitchDiv, -0.24, 0.24);
  const pitch = clamp((wantPitch - p.pitch) * 4, -1, 1) * skill + (1 - skill) * 0.2;
  // Throttle: ease off near the runway so the landing is gentle, but keep
  // enough power (about 0.4) that the wings keep flying. (Distance to the
  // runway itself — the aim point is only 150 m ahead, so it is always
  // "near" by that measure.)
  const nearRunway = !ring && (WORLD.runwayZ - p.z) < 500;
  const throttle = nearRunway ? (p.throttle > 0.42 ? -1 : 0) : 0;
  return { turn, pitch: clamp(pitch, -1, 1), throttle, boost: false };
}

function runSteps(world, seconds, skill) {
  const steps = Math.floor(seconds / STEP);
  for (let i = 0; i < steps; i += 1) {
    const event = stepWorld(world, autopilot(world, skill), STEP);
    if (event & EVENT_OVER) return true;
  }
  return world.state === 'over';
}

// Stage `name` into `world` and return the screen the frame should show.
export function stageShot(name, seed) {
  const world = createWorld(seed);
  if (name !== 'play' && name !== 'end' && name !== 'approach') {
    // Title: a short level attract flight behind the title card.
    world.state = 'play';
    runSteps(world, SHOT.startSeconds, 0.85);
    world.state = 'title';
    world.time = 0;
    return world;
  }
  world.state = 'play';
  if (name === 'play') {
    // Freeze while the next ring is 140-175 m ahead: big enough to read as
    // the goal, small enough that the town, fields and mountains stay
    // visible behind it. (The old 24 s freeze caught the ring ~40 m out,
    // where it filled the whole frame.) Wait for the third ring: on the
    // approach to ring 2 the plane flies directly over the river, which
    // fills the lower frame with flat blue; approaching ring 3 it is over
    // the fields instead.
    const maxSteps = Math.floor(40 / STEP);
    for (let i = 0; i < maxSteps; i += 1) {
      const event = stepWorld(world, autopilot(world, 0.9), STEP);
      if (event & EVENT_OVER) break;
      const ring = world.rings[world.nextRing];
      if (ring && world.nextRing >= 2) {
        const dz = ring.z - world.plane.z;
        if (dz >= 140 && dz <= 175) break;
      }
    }
  } else if (name === 'approach') {
    // Runway approach: fly the whole route and freeze ~120 m short of the
    // threshold, runway big in frame, rings behind, fuel still in the green.
    const steps = Math.floor(SHOT.endLimitSeconds / STEP);
    for (let i = 0; i < steps; i += 1) {
      const event = stepWorld(world, autopilot(world, 0.92), STEP);
      if (event & EVENT_OVER) break;
      if (world.plane.z >= WORLD.runwayZ - 120) break;
    }
  } else {
    // End: fly the whole route with a decent pilot; it lands on runway 09.
    // If anything goes wrong it still ends — crashed or out of fuel — which
    // is also a real end screen.
    runSteps(world, SHOT.endLimitSeconds, 0.92);
    if (world.state !== 'over') {
      // Force a gentle end rather than an endless flight.
      world.state = 'over';
      world.endKind = 'fuel';
      world.fuel = 0;
    }
  }
  return world;
}

export { NO_INPUT };
