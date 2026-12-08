// Bundles the game's ES modules for Node (PlayCanvas resolved from tools/node_modules)
// so physics and terrain code can be driven headless, without a browser or a GPU.
//   const game = await loadGame();            // this worktree's src/expedition/src
//   const old = await loadGame('/path/to/another/checkout/src/expedition/src');
import * as esbuild from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TOOLS = path.resolve(HERE, '..', '..');
export const SRC = path.resolve(TOOLS, '..', 'src', 'expedition', 'src');

let count = 0;
export async function loadGame(srcRoot = SRC) {
  const rel = (p) => JSON.stringify(path.join(srcRoot, p));
  const entry = `
    export { PlayerController } from ${rel('fps/player.js')};
    export { CollisionWorld } from ${rel('fps/solids.js')};
    export * as terrainModule from ${rel('fps/terrain.js')};
    export { Level } from ${rel('fps/level.js')};
    export { PLAYER, VIEW, ZONES, JOBS } from ${rel('fps/config.js')};
  `;
  const out = await esbuild.build({
    stdin: { contents: entry, resolveDir: srcRoot, loader: 'js' },
    bundle: true,
    format: 'esm',
    platform: 'node',
    write: false,
    logLevel: 'error',
    nodePaths: [path.join(TOOLS, 'node_modules')],
  });
  const file = path.join(os.tmpdir(), `exp-headless-${process.pid}-${count++}.mjs`);
  fs.writeFileSync(file, out.outputFiles[0].text);
  try {
    return await import(pathToFileURL(file).href);
  } finally {
    fs.unlinkSync(file);
  }
}

// Value of `--name x` on the command line, or the fallback.
export function arg(name, fallback) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : fallback;
}
