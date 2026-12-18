// Bundles and minifies the viewer into dist/ for the public site: the script and the CSS are written into the page itself,
// so the first screen needs one request, and the page's ETag makes repeat visits a tiny 304.
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = path => fileURLToPath(new URL(path, import.meta.url));
const OUT = process.env.DIST_DIR || here('./dist/');   // the check builds into a temp folder so it never touches the live site's files
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT + 'app', { recursive: true });

const js = await build({
    entryPoints: [here('./app/app.js')], bundle: true, splitting: true, minify: true, format: 'esm', target: 'es2022',
    outdir: OUT + 'app', entryNames: '[name]-[hash]', metafile: true, legalComments: 'none',
});
const css = await build({ entryPoints: [here('./app/gazette.css')], minify: true, write: false, outdir: OUT, loader: { '.css': 'css' } });

writeFileSync(OUT + 'app/gazette.css', css.outputFiles[0].text);   // the control room links the same stylesheet
const files = Object.keys(js.metafile.outputs).filter(file => file.endsWith('.js')).map(file => file.split('/').pop());
const script = files.find(name => js.metafile.outputs[Object.keys(js.metafile.outputs).find(f => f.endsWith(name))].entryPoint);
const style = css.outputFiles[0].text;

// the page is at /, the chunks live in /app/: the first screen's code is inline, so it reaches every other chunk by absolute path
let inlineCode = readFileSync(OUT + 'app/' + script, 'utf8');
for (const name of files.filter(file => file !== script)) for (const quote of ['"', "'", '`']) inlineCode = inlineCode.split(`${quote}./${name}${quote}`).join(`${quote}/app/${name}${quote}`);
if (/["'`]\.\/[\w-]+\.js["'`]/.test(inlineCode)) throw new Error('a relative chunk import is left in the inline script');

// the data the first screen waits for starts downloading while the script is still arriving
const early = ['/api/matches', '/api/session', '/img/assets.json', '/img/map.json']
    .map(url => `<link rel="preload" as="fetch" href="${url}" crossorigin>`).join('\n');
const page = readFileSync(here('./app/index.html'), 'utf8')
    .replace('<link rel="stylesheet" href="/app/gazette.css">', `<style>${style}</style>\n${early}`)
    // a function replacement, so $-sequences inside the minified code are never read as patterns
    // the page is at /, the chunks live in /app/: the first screen's code is inline, and it fetches the rest by absolute path
    .replace('<script type="module" src="/app/app.js"></script>', () => `<script type="module">${inlineCode}</script>`);
writeFileSync(OUT + 'index.html', page);
rmSync(OUT + 'app/' + script);          // it lives inside the page now

for (const name of readdirSync(here('./app'))) {
    if (/\.(svg|png|webmanifest)$/.test(name)) copyFileSync(here('./app/' + name), OUT + 'app/' + name);
}
const kb = bytes => (bytes / 1024).toFixed(1) + ' KB';
const chunks = files.filter(name => name !== script);
console.log(`script ${kb(page.length - style.length)} and css ${kb(style.length)} inlined, page ${kb(page.length)}, ${chunks.length} lazy chunks ${kb(chunks.reduce((n, name) => n + readFileSync(OUT + 'app/' + name).length, 0))}`);
