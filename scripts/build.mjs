import { build } from 'esbuild-wasm';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { themeScript } from '../src/theme.ts';

const result = await build({
  entryPoints: ['src/app.ts'],
  bundle: true,
  write: false,
  format: 'iife',
  target: ['es2022'],
  minify: true,
  legalComments: 'none'
});
const css = await readFile(new URL('../src/styles.css', import.meta.url), 'utf8');
const license = await readFile(new URL('../LICENSE', import.meta.url), 'utf8');
const js = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = `<!doctype html>
<!--
${license}
-->
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>NEXUS Matrix Viewer</title><script>${themeScript}</script>
<style id="app-styles">${css}</style><style id="state-colors"></style></head>
<body><div id="app"></div><script>${js}</script></body></html>`;
await mkdir('dist', { recursive: true });
await writeFile('dist/nex-viewer.html', html);
console.log(`Built dist\\nex-viewer.html (${Buffer.byteLength(html).toLocaleString()} bytes, no external assets).`);
