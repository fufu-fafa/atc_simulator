// Builds dist/atc-simulator.apk: dist/index.html in a small Android app (packages/android) that works offline.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
await import('./build.mjs');
const dir = 'packages/android', page = readFileSync('dist/index.html', 'utf8');
// The app has no internet access, so the font comes with it.
const link = /<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com[^>]*>/;
if (!link.test(page)) throw new Error('font link not found');
const face = (weight, file) => `@font-face{font-family:B612;font-weight:${weight};src:url(fonts/${file})}`;
// The desk beside the map needs 430 px of height. A phone with less shows the page a little smaller, as the Roblox screens do.
const view = '<meta name="viewport" content="width=device-width,initial-scale=1">';
if (!page.includes(view)) throw new Error('viewport not found');
const fitted = `${view}\n<script>{const l=Math.max(screen.width,screen.height),s=Math.min(screen.width,screen.height);if(s<430)document.querySelector('meta[name=viewport]').content='width='+Math.round(l*430/s)}</script>`;
writeFileSync(`${dir}/app/src/main/assets/index.html`, page.replace(view, () => fitted).replace(link, `<style>${face(400, 'B612-Regular.ttf')}${face(700, 'B612-Bold.ttf')}</style>`));
// Gradle does not run on the very newest Java, so use the one inside Android Studio where there is one.
const studio = '/Applications/Android Studio.app/Contents/jbr/Contents/Home', env = { ...process.env };
if (existsSync(studio)) env.JAVA_HOME = studio;
const gradle = (...args) => execFileSync('./gradlew', args, { cwd: dir, env, stdio: 'inherit' });
try { gradle('assembleRelease'); } finally { gradle('--stop'); }
copyFileSync(`${dir}/app/build/outputs/apk/release/app-release.apk`, 'dist/atc-simulator.apk');
console.log(`dist/atc-simulator.apk ${(readFileSync('dist/atc-simulator.apk').length / 1024).toFixed(0)} KB`);
