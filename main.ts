// Merpati Run — make.fun entry program (Node 22, standard library only).
// Copies the static game/ folder and screenshots/ from beside this file into
// the output directory and writes /output/dossier.json, the summary the judge
// reads, using the vendored make.fun library.
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// Outside the grader's container MAKEFUN_OUTPUT_DIR stands in for /output.

import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Count the plain files directly inside a directory (0 when it is missing).
function countFiles(dir) {
  if (!existsSync(dir)) return 0;
  return readdirSync(dir).filter((f) => statSync(join(dir, f)).isFile()).length;
}

try {
  const gameDir = join(here, 'game');
  const gameIndex = join(gameDir, 'index.html');
  if (!existsSync(gameIndex)) {
    throw new Error(`game/index.html is missing (looked in ${gameDir}); nothing to hand in`);
  }

  // Empty the output directory's contents, never the directory itself: the
  // grader mounts /output, and removing it would fail the run.
  mkdirSync(out, { recursive: true });
  for (const entry of readdirSync(out)) {
    rmSync(join(out, entry), { recursive: true, force: true });
  }

  cpSync(gameDir, join(out, 'game'), { recursive: true });
  const shotsDir = join(here, 'screenshots');
  mkdirSync(join(out, 'screenshots'), { recursive: true });
  if (existsSync(shotsDir)) {
    cpSync(shotsDir, join(out, 'screenshots'), { recursive: true });
  }

  // The scorer's own caps (reference/gate.json): only text_max_bytes shapes
  // the bytes; the others refuse an entry the scorer would refuse (more than
  // 4 screenshots or one over 256 KiB; more than 993 files in game/ or 48 MiB
  // of game files in all, or a path under game/ over 1000 bytes: game/ counts
  // beside /output's own 1000-entry cap, its screenshots/ and dossier.json).
  const dossierPath = join(out, 'dossier.json');
  writeFileSync(
    dossierPath,
    buildDossier(out, {
      text_max_bytes: 163840,
      screenshots: { max: 4, max_bytes: 262144 },
      game_max_files: 993,
      game_max_bytes: 50331648,
      game_path_max_bytes: 1000,
    }),
  );
  const shotCount = countFiles(join(out, 'screenshots'));
  const dossierBytes = statSync(dossierPath).size;
  console.log(`Merpati Run handed in: game/ + ${shotCount} screenshot(s) + dossier.json (${dossierBytes} bytes) -> ${out}`);
} catch (error) {
  console.error(`main.ts failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
