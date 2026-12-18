// Rebuilds vendor/firebase.js and copies the Figtree fonts. Run: npm install && npm run build
import { build } from 'esbuild';
import { cpSync, mkdirSync } from 'node:fs';

await build({
  entryPoints: ['tools/firebase-entry.js'],
  bundle: true,
  format: 'esm',
  minify: true,
  target: ['safari15'],
  outfile: 'vendor/firebase.js',
  legalComments: 'eof',
});

mkdirSync('fonts', { recursive: true });
for (const w of [400, 600, 800]) {
  for (const s of ['latin', 'latin-ext']) {
    cpSync(`node_modules/@fontsource/figtree/files/figtree-${s}-${w}-normal.woff2`, `fonts/figtree-${s}-${w}.woff2`);
  }
}
console.log('vendor/firebase.js and fonts/ are ready');
