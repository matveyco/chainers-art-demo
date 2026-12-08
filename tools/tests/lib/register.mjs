// Lets the game's ES modules be imported by node tests: the bare 'playcanvas'
// specifier is resolved from tools/node_modules (the build's dependencies).
// Usage: node --import ./tools/tests/lib/register.mjs tools/tests/<test>.mjs
import { register } from 'node:module';

register('./resolve-hook.mjs', import.meta.url);
