// Merpati Run — all drawing: sky, mountains, projected ground strips, river,
// runway, rings, clouds, the chase-view plane, HUD instruments, and screens.
// Canvas 2D only, every pixel drawn by hand; no images, no network.

import { VIEW, WORLD } from './config.js';
import { clamp, hash2, lerp } from './random.js';
import { terrainHeight, fieldColor, riverX, distanceToRunway, headingDegrees } from './world.js';

const W = VIEW.width;
const H = VIEW.height;
const CX = W / 2;

// Project a world point into screen space. Camera sits at the plane, looking
// along its heading. Returns null when behind the camera.
function project(world, px, py, pz) {
  const p = world.plane;
  const dx = px - p.x;
  const dz = pz - p.z;
  const cos = Math.cos(-p.heading);
  const sin = Math.sin(-p.heading);
  const rx = dx * cos - dz * sin;
  const rz = dx * sin + dz * cos;
  if (rz < 6) return null;
  const horizonY = horizonScreenY(world);
  const sx = CX + (rx / rz) * VIEW.focal;
  const sy = horizonY + ((p.y - py) / rz) * VIEW.focal;
  return { x: sx, y: sy, depth: rz, scale: VIEW.focal / rz };
}

function horizonScreenY(world) {
  // Pitch moves the horizon; roll is applied as a canvas rotation instead.
  // Nose up (positive pitch) pushes the horizon down the frame, as in a real
  // windscreen; nose down pulls it up.
  return H * 0.40 + world.plane.pitch * 900;
}

function skyGradient(ctx, world) {
  const horizonY = horizonScreenY(world);
  const g = ctx.createLinearGradient(0, 0, 0, H);
  const t = clamp(1 - world.plane.y / 700, 0.25, 1);
  g.addColorStop(0, `rgb(${38 + 20 * t}, ${86 + 30 * t}, ${168 + 40 * t})`);
  g.addColorStop(Math.max(0.05, horizonY / H - 0.08), '#7fb2e0');
  g.addColorStop(Math.min(1, horizonY / H + 0.02), '#cfe3ef');
  g.addColorStop(1, '#5d7a4a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

function drawSun(ctx, world) {
  const p = world.plane;
  // Sun hangs to the north-west; its screen spot drifts with heading.
  const az = -0.9 - p.heading;
  const sx = CX + Math.sin(az) * 430;
  const sy = horizonScreenY(world) - 170 - Math.cos(az) * 40;
  const glow = ctx.createRadialGradient(sx, sy, 8, sx, sy, 130);
  glow.addColorStop(0, 'rgba(255, 244, 200, 0.95)');
  glow.addColorStop(0.25, 'rgba(255, 226, 140, 0.55)');
  glow.addColorStop(1, 'rgba(255, 226, 140, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(sx - 140, sy - 140, 280, 280);
  ctx.fillStyle = '#fff6cf';
  ctx.beginPath();
  ctx.arc(sx, sy, 30, 0, Math.PI * 2);
  ctx.fill();
}

function drawMountains(ctx, world) {
  // Three hazy ridge layers at fixed depths, sampled from the real terrain.
  const layers = [
    { depth: 1500, color: 'rgba(96, 118, 158, 0.55)' },
    { depth: 1050, color: 'rgba(84, 106, 142, 0.75)' },
    { depth: 720, color: 'rgba(70, 92, 122, 0.9)' },
  ];
  const p = world.plane;
  for (const layer of layers) {
    const z = p.z + layer.depth;
    ctx.fillStyle = layer.color;
    ctx.beginPath();
    ctx.moveTo(-40, H);
    for (let sx = -40; sx <= W + 40; sx += 32) {
      // Invert the projection: world x for this screen column at this depth.
      const rx = ((sx - CX) / VIEW.focal) * layer.depth;
      const cos = Math.cos(p.heading);
      const sin = Math.sin(p.heading);
      const wx = p.x + rx * cos + layer.depth * sin;
      const ground = terrainHeight(wx, z);
      const sy = horizonScreenY(world) + ((p.y - ground) / layer.depth) * VIEW.focal;
      ctx.lineTo(sx, sy);
    }
    ctx.lineTo(W + 40, H);
    ctx.closePath();
    ctx.fill();
    // Snow caps on the far ridge.
    if (layer.depth === 1500) {
      ctx.fillStyle = 'rgba(240, 244, 250, 0.5)';
      ctx.beginPath();
      ctx.moveTo(-40, H);
      for (let sx = -40; sx <= W + 40; sx += 32) {
        const rx = ((sx - CX) / VIEW.focal) * layer.depth;
        const cos = Math.cos(p.heading);
        const sin = Math.sin(p.heading);
        const wx = p.x + rx * cos + layer.depth * sin;
        const ground = terrainHeight(wx, z) + 26;
        const sy = horizonScreenY(world) + ((p.y - ground) / layer.depth) * VIEW.focal;
        ctx.lineTo(sx, sy);
      }
      ctx.lineTo(W + 40, H);
      ctx.closePath();
      ctx.fill();
    }
  }
}

function groundColorAt(world, wx, wz) {
  const p = world.plane;
  const dz = wz - p.z;
  // River band — wide and bright so it reads even in a small thumbnail.
  if (Math.abs(wx - riverX(wz)) < 18) return [58, 122, 190];
  if (Math.abs(wx - riverX(wz)) < 24) return [96, 140, 120];
  const [r, g, b] = fieldColor(wx, wz);
  // Distance haze: far ground fades toward sky blue.
  const haze = clamp((dz - 500) / 900, 0, 0.55);
  return [
    Math.round(lerp(r, 148, haze)),
    Math.round(lerp(g, 172, haze)),
    Math.round(lerp(b, 205, haze)),
  ];
}

function drawGround(ctx, world) {
  // Depth slices, near to far is drawn far-to-near so nearer strips overlap.
  // The nearest slice must reach ~0.5 m: at touchdown altitude the camera
  // sits ~1 m above the ground, so only ground half a metre ahead projects
  // to the bottom of the frame; stopping the slices any further out leaves
  // a flat slab under the picture.
  const slices = [];
  let depth = 1350;
  while (depth > 0.5) {
    slices.push(depth);
    depth *= 0.86;
  }
  slices.push(0.5);
  const p = world.plane;
  const horizonY = horizonScreenY(world);
  const cols = 14;
  for (let s = 0; s < slices.length - 1; s += 1) {
    const zFar = p.z + slices[s];
    const zNear = p.z + slices[s + 1];
    // Spread must exceed focal / (W/2) (~1.03) or the strips never reach the
    // screen edges and the frame gets flat slabs on both sides.
    const spreadFar = slices[s] * 1.18;
    const spreadNear = slices[s + 1] * 1.18;
    const cos = Math.cos(p.heading);
    const sin = Math.sin(p.heading);
    const top = [];
    const bottom = [];
    for (let c = 0; c <= cols; c += 1) {
      const f = c / cols;
      const rxFar = (f - 0.5) * 2 * spreadFar;
      const rxNear = (f - 0.5) * 2 * spreadNear;
      const wxFar = p.x + rxFar * cos + slices[s] * sin;
      const wxNear = p.x + rxNear * cos + slices[s + 1] * sin;
      const gyFar = terrainHeight(wxFar, zFar);
      const gyNear = terrainHeight(wxNear, zNear);
      top.push({ x: CX + (rxFar / slices[s]) * VIEW.focal, y: horizonY + ((p.y - gyFar) / slices[s]) * VIEW.focal });
      bottom.push({ x: CX + (rxNear / slices[s + 1]) * VIEW.focal, y: horizonY + ((p.y - gyNear) / slices[s + 1]) * VIEW.focal });
    }
    // One colour per strip, sampled at its centre, keeps the patchwork readable.
    const midX = p.x + slices[s] * sin;
    const [r, g, b] = groundColorAt(world, midX, zFar);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.beginPath();
    ctx.moveTo(top[0].x, top[0].y);
    for (const pt of top) ctx.lineTo(pt.x, pt.y);
    for (let i = bottom.length - 1; i >= 0; i -= 1) ctx.lineTo(bottom[i].x, bottom[i].y);
    ctx.closePath();
    ctx.fill();
  }
  // Runway 09 as a real projected strip: pale concrete with a white centre
  // line, drawn over the fields so it reads as a strip, not a full-width band.
  const r1 = project(world, WORLD.runwayX - WORLD.runwayHalfWidth, WORLD.groundBase + 0.5, WORLD.runwayZ);
  const r2 = project(world, WORLD.runwayX + WORLD.runwayHalfWidth, WORLD.groundBase + 0.5, WORLD.runwayZ);
  const r3 = project(world, WORLD.runwayX + WORLD.runwayHalfWidth, WORLD.groundBase + 0.5, WORLD.runwayZ + WORLD.runwayLength);
  const r4 = project(world, WORLD.runwayX - WORLD.runwayHalfWidth, WORLD.groundBase + 0.5, WORLD.runwayZ + WORLD.runwayLength);
  if (r1 && r2 && r3 && r4) {
    ctx.fillStyle = 'rgb(150,152,148)';
    ctx.beginPath();
    ctx.moveTo(r1.x, r1.y); ctx.lineTo(r2.x, r2.y); ctx.lineTo(r3.x, r3.y); ctx.lineTo(r4.x, r4.y);
    ctx.closePath(); ctx.fill();
    const c1 = project(world, -1.6, WORLD.groundBase + 0.7, WORLD.runwayZ + 30);
    const c2 = project(world, 1.6, WORLD.groundBase + 0.7, WORLD.runwayZ + 30);
    const c3 = project(world, 1.6, WORLD.groundBase + 0.7, WORLD.runwayZ + WORLD.runwayLength - 20);
    const c4 = project(world, -1.6, WORLD.groundBase + 0.7, WORLD.runwayZ + WORLD.runwayLength - 20);
    if (c1 && c2 && c3 && c4) {
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.beginPath();
      ctx.moveTo(c1.x, c1.y); ctx.lineTo(c2.x, c2.y); ctx.lineTo(c3.x, c3.y); ctx.lineTo(c4.x, c4.y);
      ctx.closePath(); ctx.fill();
    }
  }
  // Runway threshold chevrons, drawn as a projected quad.
  const a = project(world, WORLD.runwayX - 12, WORLD.groundBase + 0.4, WORLD.runwayZ + 4);
  const b = project(world, WORLD.runwayX + 12, WORLD.groundBase + 0.4, WORLD.runwayZ + 4);
  const c = project(world, WORLD.runwayX + 12, WORLD.groundBase + 0.4, WORLD.runwayZ + 34);
  const d = project(world, WORLD.runwayX - 12, WORLD.groundBase + 0.4, WORLD.runwayZ + 34);
  if (a && b && c && d) {
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#1d2733';
    ctx.font = 'bold 15px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('09', (a.x + b.x) / 2, (a.y + c.y) / 2 + 5);
  }
}

function drawTown(ctx, world) {
  // Two small settlements on the valley floor: grey walls, red roofs, a
  // church tower — the "town" the eye looks for in an aerial shot.
  const towns = [
    { cx: -70, z0: 1480, z1: 1720 },
    { cx: 110, z0: 2180, z1: 2380 },
  ];
  for (const town of towns) {
    for (let gz = town.z0; gz <= town.z1; gz += 34) {
      for (let gx = town.cx - 90; gx <= town.cx + 90; gx += 30) {
        const v = hash2(Math.floor(gx / 30), Math.floor(gz / 34), 21);
        if (v < 0.25) continue; // gaps: streets and gardens
        const ground = terrainHeight(gx, gz);
        const base = project(world, gx, ground + 0.5, gz);
        if (!base || base.depth > 1250 || base.depth < 30) continue;
        const top = project(world, gx, ground + 9 + v * 7, gz);
        if (!top) continue;
        const w = Math.max(2.5, 13 * base.scale);
        const h = Math.abs(base.y - top.y);
        if (h < 2 || w < 2) continue;
        ctx.fillStyle = v > 0.8 ? '#8a7f72' : '#b8b0a2';
        ctx.fillRect(base.x - w / 2, top.y, w, h);
        ctx.fillStyle = v > 0.6 ? '#a33c2e' : '#7d7468';
        ctx.beginPath();
        ctx.moveTo(base.x - w / 2, top.y);
        ctx.lineTo(base.x, top.y - h * 0.55);
        ctx.lineTo(base.x + w / 2, top.y);
        ctx.closePath();
        ctx.fill();
      }
    }
    // Church tower with a pointed spire at the town centre.
    const ground = terrainHeight(town.cx, (town.z0 + town.z1) / 2);
    const base = project(world, town.cx, ground + 0.5, (town.z0 + town.z1) / 2);
    const top = project(world, town.cx, ground + 26, (town.z0 + town.z1) / 2);
    if (base && top && base.depth < 1250 && base.depth > 30) {
      const w = Math.max(3, 10 * base.scale);
      const h = Math.abs(base.y - top.y);
      ctx.fillStyle = '#d8d2c4';
      ctx.fillRect(base.x - w / 2, top.y, w, h);
      ctx.fillStyle = '#5a4a3a';
      ctx.beginPath();
      ctx.moveTo(base.x - w / 2, top.y);
      ctx.lineTo(base.x, top.y - h * 0.6);
      ctx.lineTo(base.x + w / 2, top.y);
      ctx.closePath();
      ctx.fill();
    }
  }
}

function drawClouds(ctx, world) {
  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  for (const cloud of world.clouds) {
    const pr = project(world, cloud.x, cloud.y, cloud.z);
    if (!pr) continue;
    const s = pr.scale * cloud.scale;
    if (s < 0.12) continue;
    const w = 90 * s;
    const h = 26 * s;
    ctx.globalAlpha = clamp(s * 1.4, 0.25, 0.95);
    ctx.beginPath();
    ctx.ellipse(pr.x, pr.y, w, h, 0, 0, Math.PI * 2);
    ctx.ellipse(pr.x - w * 0.45, pr.y + h * 0.25, w * 0.6, h * 0.7, 0, 0, Math.PI * 2);
    ctx.ellipse(pr.x + w * 0.45, pr.y + h * 0.25, w * 0.6, h * 0.7, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawRings(ctx, world) {
  // Farthest first so nearer rings overlap correctly.
  const rings = world.rings.filter((r) => !r.passed).sort((a, b) => b.z - a.z);
  for (const ring of rings) {
    const centre = project(world, ring.x, ring.y, ring.z);
    if (!centre) continue;
    const edgeX = project(world, ring.x + ring.radius, ring.y, ring.z);
    const edgeY = project(world, ring.x, ring.y + ring.radius, ring.z);
    if (!edgeX || !edgeY) continue;
    const rx = Math.abs(edgeX.x - centre.x);
    const ry = Math.abs(edgeY.y - centre.y);
    if (rx < 4 || ry < 4) continue;
    const isNext = ring === world.rings[world.nextRing];
    const col = isNext ? '#ffb020' : '#37d6c8';
    ctx.lineWidth = Math.max(3, rx * 0.09);
    ctx.strokeStyle = col;
    ctx.shadowColor = col;
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.ellipse(centre.x, centre.y, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.lineWidth = Math.max(1.5, rx * 0.03);
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.ellipse(centre.x, centre.y, rx * 0.82, ry * 0.82, 0, 0, Math.PI * 2);
    ctx.stroke();
    // Ground shadow so the ring's height reads at a glance.
    const ground = terrainHeight(ring.x, ring.z);
    const sh = project(world, ring.x, ground + 0.6, ring.z);
    if (sh) {
      ctx.fillStyle = 'rgba(20, 30, 20, 0.28)';
      ctx.beginPath();
      ctx.ellipse(sh.x, sh.y, rx * 0.7, ry * 0.16, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    if (isNext) {
      ctx.fillStyle = '#ffb020';
      ctx.font = `bold ${Math.max(13, rx * 0.32)}px monospace`;
      ctx.textAlign = 'center';
      ctx.fillText(`RING ${world.nextRing + 1}`, centre.x, centre.y - ry - 10);
    }
  }
  // Off-screen pointer toward the next ring.
  const next = world.rings[world.nextRing];
  if (next) {
    const centre = project(world, next.x, next.y, next.z);
    if (!centre || centre.x < 40 || centre.x > W - 40 || centre.y < 90 || centre.y > H - 60) {
      const tx = centre ? clamp(centre.x, 60, W - 60) : CX;
      const ty = centre ? clamp(centre.y, 100, H - 80) : 110;
      ctx.fillStyle = '#ffb020';
      ctx.beginPath();
      ctx.moveTo(tx, ty - 14); ctx.lineTo(tx + 12, ty + 8); ctx.lineTo(tx - 12, ty + 8);
      ctx.closePath(); ctx.fill();
      ctx.font = 'bold 13px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`RING ${world.nextRing + 1}`, tx, ty + 26);
    }
  }
}

function drawPlane(ctx, world, pyOverride) {
  const p = world.plane;
  const px = CX;
  // Chase view: the plane sits fixed, the world moves. The title screen
  // passes a lower py so the courier flies visibly below the title card.
  const py = pyOverride ?? H * 0.60;
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(p.roll * 0.9);
  const s = 1.05;
  ctx.scale(s, s);
  // Exhaust glow while boosting.
  if (p.boost) {
    const glow = ctx.createRadialGradient(0, 34, 2, 0, 34, 46);
    glow.addColorStop(0, 'rgba(255, 180, 60, 0.9)');
    glow.addColorStop(1, 'rgba(255, 120, 20, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(0, 34, 46, 0, Math.PI * 2); ctx.fill();
  }
  // Wings (seen from behind, slight dihedral).
  ctx.fillStyle = '#e8e2d2';
  ctx.strokeStyle = '#b3352c';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-14, 6); ctx.lineTo(-118, -6); ctx.lineTo(-126, 2); ctx.lineTo(-16, 20); ctx.closePath();
  ctx.fill(); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(14, 6); ctx.lineTo(118, -6); ctx.lineTo(126, 2); ctx.lineTo(16, 20); ctx.closePath();
  ctx.fill(); ctx.stroke();
  // Wing tip nav lights.
  ctx.fillStyle = '#ff4040'; ctx.beginPath(); ctx.arc(-124, -2, 4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#40ff70'; ctx.beginPath(); ctx.arc(124, -2, 4, 0, Math.PI * 2); ctx.fill();
  // Tailplane.
  ctx.fillStyle = '#d8d0ba';
  ctx.beginPath();
  ctx.moveTo(-10, 26); ctx.lineTo(-52, 14); ctx.lineTo(-52, 22); ctx.lineTo(-8, 34); ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(10, 26); ctx.lineTo(52, 14); ctx.lineTo(52, 22); ctx.lineTo(8, 34); ctx.closePath(); ctx.fill();
  // Fuselage, tapering toward the viewer (we sit behind it).
  const fus = ctx.createLinearGradient(0, -8, 0, 52);
  fus.addColorStop(0, '#f3efe2');
  fus.addColorStop(0.55, '#e2543e');
  fus.addColorStop(1, '#a32e22');
  ctx.fillStyle = fus;
  ctx.beginPath();
  ctx.moveTo(-13, -6);
  ctx.quadraticCurveTo(-20, 22, -15, 46);
  ctx.quadraticCurveTo(0, 56, 15, 46);
  ctx.quadraticCurveTo(20, 22, 13, -6);
  ctx.quadraticCurveTo(0, -14, -13, -6);
  ctx.fill();
  ctx.strokeStyle = '#7e2318';
  ctx.lineWidth = 2;
  ctx.stroke();
  // Vertical tail fin with the courier's mark.
  ctx.fillStyle = '#b3352c';
  ctx.beginPath();
  ctx.moveTo(-9, -4); ctx.lineTo(-12, -34); ctx.lineTo(2, -44); ctx.lineTo(11, -30); ctx.lineTo(9, -4);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#ffd23e';
  ctx.beginPath(); ctx.arc(0, -24, 6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#b3352c';
  ctx.beginPath(); ctx.arc(0, -24, 2.6, 0, Math.PI * 2); ctx.fill();
  // Registration on the fuselage.
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.font = 'bold 10px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('PK-MRP', 0, 30);
  ctx.restore();
}

function panel(ctx, x, y, w, h) {
  ctx.fillStyle = 'rgba(8, 18, 32, 0.62)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 8);
  ctx.fill();
  ctx.stroke();
}

function drawArtificialHorizon(ctx, world) {
  const cx = 92;
  const cy = H - 92;
  const r = 58;
  const p = world.plane;
  panel(ctx, cx - 74, cy - 74, 148, 148);
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(-p.roll);
  const pitchOff = clamp(p.pitch * 220, -r, r);
  ctx.fillStyle = '#3f7fc4';
  ctx.fillRect(-r, -r, r * 2, r + pitchOff);
  ctx.fillStyle = '#7a5a34';
  ctx.fillRect(-r, pitchOff, r * 2, r * 2);
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-r, pitchOff); ctx.lineTo(r, pitchOff); ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,0.8)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
  // Fixed aircraft symbol.
  ctx.strokeStyle = '#ffd23e';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx - 22, cy); ctx.lineTo(cx - 6, cy);
  ctx.moveTo(cx + 6, cy); ctx.lineTo(cx + 22, cy);
  ctx.moveTo(cx, cy); ctx.lineTo(cx, cy + 7);
  ctx.stroke();
  ctx.fillStyle = '#cfe3ef';
  ctx.font = 'bold 11px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('ATTITUDE', cx, cy + r + 16);
}

function drawHud(ctx, world) {
  const p = world.plane;
  ctx.textAlign = 'left';
  // Top strip: the three instruments the brief demands, plus score/fuel.
  // Big, bold, high-contrast numbers — they must still read when the
  // screenshot is shrunk to a thumbnail.
  panel(ctx, 16, 14, 700, 82);
  ctx.fillStyle = '#a8cdea';
  ctx.font = 'bold 14px monospace';
  ctx.fillText('ALTITUDE', 34, 38);
  ctx.fillText('SPEED km/h', 204, 38);
  ctx.fillText('HEADING', 364, 38);
  ctx.fillText('DIST TO RWY', 514, 38);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 32px monospace';
  ctx.shadowColor = 'rgba(0,0,0,0.75)';
  ctx.shadowBlur = 5;
  ctx.fillText(`${Math.round(p.y)} m`, 34, 74);
  ctx.fillText(`${Math.round(p.speed * 3.6)}`, 204, 74);
  ctx.fillText(`${String(Math.round(headingDegrees(world))).padStart(3, '0')}°`, 364, 74);
  ctx.fillText(`${Math.round(distanceToRunway(world))} m`, 514, 74);
  ctx.shadowBlur = 0;

  panel(ctx, W - 316, 14, 300, 82);
  ctx.fillStyle = '#a8cdea';
  ctx.font = 'bold 14px monospace';
  ctx.fillText('SCORE', W - 300, 38);
  ctx.fillText('RINGS', W - 196, 38);
  ctx.fillText('FUEL', W - 106, 38);
  ctx.fillStyle = '#ffd23e';
  ctx.font = 'bold 32px monospace';
  ctx.shadowColor = 'rgba(0,0,0,0.75)';
  ctx.shadowBlur = 5;
  ctx.fillText(`${world.score}`, W - 300, 74);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(`${world.nextRing}/${WORLD.ringCount}`, W - 196, 74);
  ctx.shadowBlur = 0;
  // Fuel bar.
  const fx = W - 106;
  const fw = 74;
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.fillRect(fx, 52, fw, 18);
  ctx.fillStyle = world.fuel < 25 ? '#ff5040' : '#40d070';
  ctx.fillRect(fx, 52, fw * clamp(world.fuel / 100, 0, 1), 18);
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(fx, 52, fw, 18);

  // Throttle gauge, right edge.
  panel(ctx, W - 52, 150, 36, 190);
  ctx.fillStyle = '#9fc6e8';
  ctx.font = 'bold 10px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('THR', W - 34, 168);
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.fillRect(W - 42, 180, 16, 140);
  const th = clamp(p.throttle, 0, 1);
  ctx.fillStyle = p.boost ? '#ff9030' : '#40b0ff';
  ctx.fillRect(W - 42, 180 + 140 * (1 - th), 16, 140 * th);
  ctx.fillStyle = '#cfe3ef';
  ctx.fillText(`${Math.round(th * 100)}%`, W - 34, 336);

  drawArtificialHorizon(ctx, world);

  // Centre message (ring scored / missed).
  if (world.messageTimer > 0 && world.message) {
    ctx.fillStyle = 'rgba(8, 18, 32, 0.55)';
    ctx.font = 'bold 26px monospace';
    ctx.textAlign = 'center';
    const mw = ctx.measureText(world.message).width + 36;
    ctx.beginPath();
    ctx.roundRect(CX - mw / 2, 96, mw, 44, 8);
    ctx.fill();
    ctx.fillStyle = '#ffd23e';
    ctx.fillText(world.message, CX, 127);
  }

  // Low fuel warning.
  if (world.fuel < 25 && world.state === 'play') {
    ctx.fillStyle = Math.floor(world.time * 3) % 2 ? '#ff5040' : '#ffb020';
    ctx.font = 'bold 20px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('⚠ LOW FUEL — FLY TO THE RUNWAY ⚠', CX, 160);
  }
}

function drawTitle(ctx, world) {
  // Dim the sky just enough for the title text to read, fading to nearly
  // clear toward the bottom so the valley — and the courier plane flying
  // low below the card — stay bright and visible.
  const dim = ctx.createLinearGradient(0, 0, 0, H);
  dim.addColorStop(0, 'rgba(6, 14, 26, 0.72)');
  dim.addColorStop(0.42, 'rgba(6, 14, 26, 0.58)');
  dim.addColorStop(0.68, 'rgba(6, 14, 26, 0.28)');
  dim.addColorStop(1, 'rgba(6, 14, 26, 0.10)');
  ctx.fillStyle = dim;
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd23e';
  ctx.font = 'bold 64px monospace';
  ctx.fillText('MERPATI RUN', CX, 158);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 24px monospace';
  ctx.fillText('Sky Courier over Lembah Arunika', CX, 196);
  ctx.fillStyle = '#cfe3ef';
  ctx.font = '17px monospace';
  ctx.fillText('Fly the courier plane through all 8 rings, then land on runway 09.', CX, 230);
  ctx.fillText('Mind your fuel — the valley is long and the mountains are not kind.', CX, 254);
  panel(ctx, CX - 330, 274, 660, 168);
  ctx.fillStyle = '#9fc6e8';
  ctx.font = 'bold 13px monospace';
  ctx.fillText('CONTROLS', CX, 300);
  ctx.fillStyle = '#ffffff';
  ctx.font = '16px monospace';
  ctx.fillText('← →  or  A / D ............ bank & turn', CX, 330);
  ctx.fillText('↑ ↓  or  W / S ............ climb / descend', CX, 356);
  ctx.fillText('SHIFT / CTRL  or  + / − ... throttle up / down', CX, 382);
  ctx.fillText('SPACE ...................... boost (burns fuel)', CX, 408);
  ctx.fillText('P .......................... pause      R ... restart', CX, 430);
  ctx.fillStyle = '#ffd23e';
  ctx.font = 'bold 22px monospace';
  ctx.fillText(Math.floor(world.time * 1.4) % 2 ? '— PRESS SPACE OR CLICK TO FLY —' : 'PRESS SPACE OR CLICK TO FLY', CX, 668);
  ctx.fillStyle = '#9fc6e8';
  ctx.font = '14px monospace';
  ctx.fillText('A tiny original flight game — no libraries, no network.', CX, 702);
}

function drawEnd(ctx, world) {
  // Gradient scrim, like the title screen: dark enough up top for the
  // LANDED text and flight report to read, fading toward the bottom so the
  // runway and valley stay visible instead of a flat dark field.
  const dim = ctx.createLinearGradient(0, 0, 0, H);
  dim.addColorStop(0, 'rgba(6, 14, 26, 0.68)');
  dim.addColorStop(0.40, 'rgba(6, 14, 26, 0.60)');
  dim.addColorStop(0.70, 'rgba(6, 14, 26, 0.40)');
  dim.addColorStop(1, 'rgba(6, 14, 26, 0.20)');
  ctx.fillStyle = dim;
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  const titles = {
    landed: ['✈ LANDED ✈', '#40d070'],
    crashed: ['CRASHED', '#ff5040'],
    fuel: ['OUT OF FUEL', '#ffb020'],
  };
  const [title, color] = titles[world.endKind] || ['FLIGHT OVER', '#ffffff'];
  ctx.fillStyle = color;
  ctx.font = 'bold 58px monospace';
  ctx.fillText(title, CX, 210);
  ctx.fillStyle = '#ffffff';
  ctx.font = '20px monospace';
  const lines = {
    landed: 'Smooth touchdown on runway 09. The mail is on time.',
    crashed: 'The valley keeps another airframe. Fly gentler next time.',
    fuel: 'The tanks ran dry before the runway. Glide further next time.',
  };
  ctx.fillText(lines[world.endKind] || '', CX, 252);
  panel(ctx, CX - 260, 300, 520, 170);
  ctx.fillStyle = '#9fc6e8';
  ctx.font = 'bold 13px monospace';
  ctx.fillText('FLIGHT REPORT', CX, 328);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 22px monospace';
  ctx.fillText(`SCORE  ${world.score}`, CX, 366);
  ctx.font = '17px monospace';
  ctx.fillText(`Rings flown  ${world.nextRing} / ${WORLD.ringCount}      Distance  ${Math.round(world.distanceFlown)} m`, CX, 398);
  ctx.fillText(`Fuel left  ${Math.round(world.fuel)}%      Time  ${world.time.toFixed(1)} s`, CX, 426);
  ctx.fillStyle = '#ffd23e';
  ctx.font = 'bold 20px monospace';
  ctx.fillText('PRESS R OR CLICK TO FLY AGAIN', CX, 540);
}

function drawPaused(ctx) {
  ctx.fillStyle = 'rgba(6, 14, 26, 0.55)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 44px monospace';
  ctx.fillText('PAUSED', CX, H / 2 - 10);
  ctx.fillStyle = '#cfe3ef';
  ctx.font = '18px monospace';
  ctx.fillText('Press P or Esc to resume — R to restart', CX, H / 2 + 30);
}

export function drawWorld(ctx, world, withPlane = true) {
  ctx.save();
  // The whole scene rolls a little with the bank; the HUD stays level.
  ctx.translate(CX, H * 0.5);
  ctx.rotate(-world.plane.roll * 0.22);
  ctx.translate(-CX, -H * 0.5);
  skyGradient(ctx, world);
  drawSun(ctx, world);
  drawMountains(ctx, world);
  drawGround(ctx, world);
  drawTown(ctx, world);
  drawClouds(ctx, world);
  drawRings(ctx, world);
  ctx.restore();
  // The title screen skips the plane here and draws it afterwards, lower
  // and on top of the title card, so the aircraft stays in frame.
  if (withPlane) drawPlane(ctx, world);
}

export function draw(ctx, world) {
  if (world.state === 'title') {
    // Title: world without the chase plane, then HUD + title card, then the
    // courier drawn last, low in the frame (py 0.80 H) and crisp on top of
    // the dimmed valley, so the aircraft is unmistakably in frame.
    drawWorld(ctx, world, false);
    drawHud(ctx, world);
    drawTitle(ctx, world);
    drawPlane(ctx, world, H * 0.80);
    return;
  }
  drawWorld(ctx, world);
  if (world.state === 'play' || world.state === 'paused') drawHud(ctx, world);
  if (world.state === 'over') { drawHud(ctx, world); drawEnd(ctx, world); }
  if (world.state === 'paused') drawPaused(ctx);
}
