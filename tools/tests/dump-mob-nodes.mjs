// Prints the node tree of mob models with world positions and mesh bounds (model space, scale 1).
// Usage: node tools/tests/dump-mob-nodes.mjs fmob_wolf fmob_bear ...
import { glbNodes } from './lib/glb.mjs';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../../site/demos/expedition/assets/models/', import.meta.url));
const f = (v) => v.map((x) => x.toFixed(2)).join(',');
for (const m of process.argv.slice(2)) {
  console.log('== ' + m);
  for (const n of glbNodes(dir + m + '.glb')) {
    const t = [n.world[12], n.world[13], n.world[14]];
    console.log('  '.repeat(n.depth) + (n.name || '(root)') + ' @' + f(t) + (n.wbox ? '  box ' + f(n.wbox.min) + ' .. ' + f(n.wbox.max) : ''));
  }
}
