import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
await build({
  entryPoints: ['site/tunnel.js'],
  bundle: true,
  format: 'iife',
  minify: true,
  outfile: 'docs/tunnel.js',
  target: 'es2021',
  banner: {
    js:
      '/*! ' + readFileSync(new URL('../node_modules/three/LICENSE', import.meta.url), 'utf8') + ' */',
  },
});
