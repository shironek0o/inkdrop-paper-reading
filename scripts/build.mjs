import { build, transform } from 'esbuild';
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';

const pdf = 'node_modules/pdfjs-dist';
await mkdir('lib', { recursive: true });
const base = {
    bundle: true,
    target: 'chrome138',
    platform: 'browser',
    legalComments: 'inline',
    logLevel: 'info',
};
await build({
    ...base,
    entryPoints: ['src/index.ts'],
    // Use Inkdrop's copy of the CodeMirror history annotation for native edits.
    external: ['react', '@codemirror/commands'],
    format: 'cjs',
    outfile: 'lib/index.js',
});
const assets = {};
for (const dir of ['cmaps', 'standard_fonts', 'wasm']) {
    for (const name of await readdir(pdf + '/' + dir)) {
        if (!/\.(bcmap|ttf|pfb|wasm)$/.test(name) || name.includes('quickjs')) continue;
        assets[name] = (await readFile(pdf + '/' + dir + '/' + name)).toString('base64');
    }
}
const worker = (
    await transform(await readFile(pdf + '/build/pdf.worker.min.mjs', 'utf8'), {
        format: 'iife',
        target: 'chrome138',
        minify: true,
    })
).code;
const reader = await build({
    ...base,
    entryPoints: ['src/app.tsx'],
    format: 'esm',
    outfile: 'lib/reader.js',
    write: false,
    minify: true,
    metafile: true,
    define: { PDF_WORKER: JSON.stringify(worker), PDF_ASSETS: JSON.stringify(assets) },
    loader: { '.svg': 'dataurl', '.gif': 'dataurl' },
});
const get = (suffix) => reader.outputFiles.find((f) => f.path.endsWith(suffix)).text;
const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; connect-src blob:; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:; worker-src blob:; style-src 'unsafe-inline'; font-src data: blob:; img-src data: blob:; base-uri 'none'; form-action 'none'">
<title>Paper Reading</title>
<style>${get('.css')}</style>
</head>
<body><div id="app"></div>
<script type="module">${get('.js').replace(/<\/script/gi, '<\\/script')}</script>
</body>
</html>`;
await writeFile('lib/reader.html', html);
await mkdir('lib/licenses', { recursive: true });
for (const dir of ['cmaps', 'standard_fonts', 'wasm']) {
    for (const f of await readdir(pdf + '/' + dir)) {
        if (f.startsWith('LICENSE'))
            await copyFile(pdf + '/' + dir + '/' + f, 'lib/licenses/' + dir + '-' + f);
    }
}
const packages = new Set();
for (const input of Object.keys(reader.metafile.inputs)) {
    const match = /^node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(input);
    if (match) packages.add(match[1]);
}
for (const name of packages) {
    const path = 'node_modules/' + name;
    const license = (await readdir(path)).find((f) => /^license(\.md|\.txt)?$/i.test(f));
    if (license)
        await copyFile(path + '/' + license, 'lib/licenses/' + name.replace('/', '-') + '.txt');
}
