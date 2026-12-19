// Builds dist/index.html: the whole game as one readable page.
import { build } from 'vite';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const out = await build({ configFile: false, logLevel: 'warn', build: { write: false, minify: false, target: 'es2022', lib: { entry: 'packages/app/src/main.ts', formats: ['es'], fileName: 'app' } } });
const code = [out].flat()[0].output.find(o => o.type === 'chunk').code.replaceAll('</script', '<\\/script');
const tag = '<script type="module" src="./src/main.ts"></script>', html = readFileSync('packages/app/index.html', 'utf8');
if (!html.includes(tag)) throw new Error('script tag not found');
mkdirSync('dist', { recursive: true }); writeFileSync('dist/index.html', html.replace(tag, () => `<script type="module">\n${code}</script>`));
console.log(`dist/index.html ${(readFileSync('dist/index.html').length / 1024).toFixed(0)} KB`);
