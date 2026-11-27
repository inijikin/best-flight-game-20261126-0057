// Playtest for Merpati Run. Serves repo/game on localhost (built-in static
// server, no spawn), drives it in headless Chromium, checks the real rules,
// and captures the screenshots.
// Usage: node playtest.js [outdir]  (default: repo/screenshots)
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const repo = resolve(here, '.');
const outDir = process.argv[2] ? resolve(process.argv[2]) : join(repo, 'screenshots');
mkdirSync(outDir, { recursive: true });

const PORT = 8123;
const root = join(repo, 'game');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png' };
const server = createServer((req, res) => {
  let pathname = '/';
  try { pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://127.0.0.1').pathname); } catch { res.writeHead(400); res.end(); return; }
  if (pathname.endsWith('/')) pathname += 'index.html';
  const file = resolve(join(root, normalize(pathname)));
  if (file !== root && !file.startsWith(root + sep)) { res.writeHead(403); res.end(); return; }
  if (!existsSync(file) || !statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream', 'cache-control': 'no-store' });
  createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
function check(name, ok, extra = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ' — ' + extra : ''}`);
  if (!ok) failures += 1;
}

try {
  await sleep(1200);
  const browser = await chromium.launch({
    args: ['--no-sandbox', '--no-proxy-server'],
    executablePath: '/home/hatch/.cache/ms-playwright/chromium-1254/chrome-linux64/chrome',
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));

  // --- 1. Title screen ---
  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'load' });
  await sleep(600);
  let st = await page.evaluate(() => window.__merpati && window.__merpati.state);
  check('title screen shows', st === 'title', `state=${st}`);

  // --- 2. Start + controls change HUD state ---
  await page.keyboard.press('Space');
  await sleep(400);
  st = await page.evaluate(() => window.__merpati.state);
  check('Space starts flight', st === 'play', `state=${st}`);
  const before = await page.evaluate(() => {
    const w = window.__merpati;
    return { heading: w.plane.heading, y: w.plane.y, speed: w.plane.speed, fuel: w.fuel, z: w.plane.z };
  });
  await page.keyboard.down('ArrowLeft');
  await sleep(1500);
  await page.keyboard.up('ArrowLeft');
  const afterLeft = await page.evaluate(() => {
    const w = window.__merpati;
    return { heading: w.plane.heading, y: w.plane.y, x: w.plane.x };
  });
  check('left turn changes heading', afterLeft.heading < before.heading - 0.05,
    `heading ${before.heading.toFixed(2)} -> ${afterLeft.heading.toFixed(2)}`);
  await page.keyboard.down('ArrowUp');
  await sleep(1500);
  await page.keyboard.up('ArrowUp');
  const afterUp = await page.evaluate(() => window.__merpati.plane.y);
  check('climb raises altitude', afterUp > before.y + 5, `alt ${before.y.toFixed(0)} -> ${afterUp.toFixed(0)} m`);
  await page.keyboard.down('Shift');
  await sleep(1200);
  await page.keyboard.up('Shift');
  const afterThr = await page.evaluate(() => ({ t: window.__merpati.plane.throttle, s: window.__merpati.plane.speed }));
  check('throttle up raises throttle/speed', afterThr.t > 0.7 && afterThr.s > before.speed,
    `thr=${afterThr.t.toFixed(2)} speed=${afterThr.s.toFixed(0)}`);
  const fuelNow = await page.evaluate(() => window.__merpati.fuel);
  check('fuel drains over time', fuelNow < before.fuel - 0.5, `fuel ${before.fuel.toFixed(1)} -> ${fuelNow.toFixed(1)}`);

  // --- 3. Pause / resume ---
  await page.keyboard.press('KeyP');
  await sleep(200);
  st = await page.evaluate(() => window.__merpati.state);
  check('P pauses', st === 'paused');
  await page.keyboard.press('KeyP');
  await sleep(200);
  st = await page.evaluate(() => window.__merpati.state);
  check('P resumes', st === 'play');

  // --- 4. Ring pass gives score (fly the autopilot path via direct steering) ---
  // Teleport-free check: steer with the same controller the shots use by
  // holding keys toward the next ring for a while; simpler: verify the ring
  // logic directly by stepping the world in-page.
  const ringTest = await page.evaluate(() => {
    const w = window.__merpati;
    const ring = w.rings[w.nextRing];
    // Place the plane just before the ring, aimed straight through it.
    w.plane.x = ring.x; w.plane.y = ring.y; w.plane.z = ring.z - 40;
    w.plane.heading = 0; w.plane.speed = 55; w.plane.pitch = 0; w.plane.roll = 0;
    return { scoreBefore: w.score, ring: w.nextRing };
  });
  await sleep(1200);
  const ringAfter = await page.evaluate(() => ({ score: window.__merpati.score, next: window.__merpati.nextRing }));
  check('flying through a ring scores +150', ringAfter.score === ringTest.scoreBefore + 150 && ringAfter.next === ringTest.ring + 1,
    `score ${ringTest.scoreBefore} -> ${ringAfter.score}`);

  // --- 5. Crash into terrain ---
  await page.evaluate(() => {
    const w = window.__merpati;
    w.plane.y = 12; w.plane.pitch = -0.2;
  });
  await page.keyboard.down('ArrowDown');
  await sleep(1500);
  await page.keyboard.up('ArrowDown');
  st = await page.evaluate(() => ({ state: window.__merpati.state, kind: window.__merpati.endKind }));
  check('terrain impact ends flight as crashed', st.state === 'over' && st.kind === 'crashed', JSON.stringify(st));

  // --- 6. Restart works ---
  await page.keyboard.press('KeyR');
  await sleep(300);
  st = await page.evaluate(() => ({ state: window.__merpati.state, score: window.__merpati.score, fuel: window.__merpati.fuel }));
  check('R restarts fresh', st.state === 'play' && st.score === 0 && st.fuel >= 99.5, JSON.stringify(st));

  // --- 7. Landing path: put plane on the runway gently, hold down to descend ---
  await page.evaluate(() => {
    const w = window.__merpati;
    w.plane.x = 0; w.plane.y = 16; w.plane.z = 2990; w.plane.heading = 0;
    w.plane.speed = 45; w.plane.pitch = -0.05; w.plane.throttle = 0.3;
  });
  await page.keyboard.down('ArrowDown');
  await sleep(2500);
  await page.keyboard.up('ArrowDown');
  st = await page.evaluate(() => ({ state: window.__merpati.state, kind: window.__merpati.endKind, score: window.__merpati.score }));
  check('gentle runway touchdown lands', st.state === 'over' && st.kind === 'landed', JSON.stringify(st));
  await page.screenshot({ path: join(outDir, 'tmp-end-live.jpg'), type: 'jpeg', quality: 80 });

  // --- 8. Staged shots (deterministic) ---
  const shotInfo = {};
  for (const [shot, file] of [['start', '1-start.jpg'], ['play', '2-play.jpg'], ['end', '3-end.jpg'], ['approach', '4-approach.jpg']]) {
    await page.goto(`http://127.0.0.1:${PORT}/?shot=${shot}&seed=1`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.__shotReady === true, null, { timeout: 30000 });
    await sleep(150);
    const info = await page.evaluate(() => ({
      state: window.__merpati.state, kind: window.__merpati.endKind,
      score: window.__merpati.score, rings: window.__merpati.nextRing,
      z: Math.round(window.__merpati.plane.z),
    }));
    shotInfo[shot] = info;
    await page.screenshot({ path: join(outDir, file), type: 'jpeg', quality: 80 });
    console.log(`SHOT ${shot}: state=${info.state} kind=${info.kind} score=${info.score} rings=${info.rings} z=${info.z}`);
  }
  check('play shot is mid-flight with rings scored', shotInfo.play.state === 'play' && shotInfo.play.rings >= 1,
    JSON.stringify(shotInfo.play));
  check('end shot reaches an end screen', shotInfo.end.state === 'over', JSON.stringify(shotInfo.end));
  check('approach shot is live near the runway', shotInfo.approach.state === 'play' && shotInfo.approach.z >= 2600,
    JSON.stringify(shotInfo.approach));

  // --- 9. No console/page errors anywhere ---
  check('zero console/page errors', errors.length === 0, errors.slice(0, 3).join(' | '));

  await browser.close();
} finally {
  server.close();
}

console.log(failures === 0 ? 'ALL PLAYTEST CHECKS PASSED' : `${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
