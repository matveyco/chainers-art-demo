import { pathToFileURL } from 'node:url';

const PLAYCANVAS = new URL('../../node_modules/playcanvas/build/playcanvas/src/index.js', import.meta.url).href;

export async function resolve(specifier, context, next) {
  if (specifier === 'playcanvas') return { url: PLAYCANVAS, shortCircuit: true };
  return next(specifier, context);
}

export { pathToFileURL };
