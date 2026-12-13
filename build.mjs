// Builds dist/code.js (main thread) and dist/ui.html (UI with its script and CSS inlined;
// Figma loads the UI as one HTML string).
import * as esbuild from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const watch = process.argv.includes('--watch');
const common = { bundle: true, target: 'es2017', logLevel: 'info', minify: !watch };

async function buildUi() {
  const out = await esbuild.build({ ...common, entryPoints: ['src/ui/ui.ts'], write: false, format: 'iife' });
  const script = out.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  const css = await readFile('src/ui/ui.css', 'utf8');
  const html = await readFile('src/ui/ui.html', 'utf8');
  await writeFile(
    'dist/ui.html',
    html.replace('/*__STYLE__*/', () => css).replace('/*__SCRIPT__*/', () => script),
  );
  console.log('  dist/ui.html');
}

await mkdir('dist', { recursive: true });
const codeOptions = { ...common, entryPoints: ['src/code.ts'], outfile: 'dist/code.js', format: 'iife' };

if (watch) {
  const ctx = await esbuild.context(codeOptions);
  await ctx.watch();
  const uiCtx = await esbuild.context({
    ...common,
    entryPoints: ['src/ui/ui.ts'],
    write: false,
    plugins: [{ name: 'inline-ui', setup: (b) => b.onEnd(() => buildUi().catch(console.error)) }],
  });
  await uiCtx.watch();
  console.log('Watching src/ (ui.css and ui.html changes need a touch of ui.ts)…');
} else {
  await esbuild.build(codeOptions);
  await buildUi();
}
