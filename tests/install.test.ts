import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { access, cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';

test('Inkdrop receives the repository metadata needed to resolve every README image', async (t) => {
    const temp = await mkdtemp(join(tmpdir(), 'paper-reading-install-'));
    t.after(() => rm(temp, { recursive: true, force: true }));
    for (const name of ['package.json', 'README.md', 'keymaps', 'docs'])
        await cp(name, join(temp, name), { recursive: true });
    await mkdir(join(temp, 'lib'));
    for (const name of ['reader.html', 'index.js']) await writeFile(join(temp, 'lib', name), '');
    execFileSync(process.execPath, [resolve('scripts/install.mjs')], {
        cwd: temp,
        env: { ...process.env, INKDROP_DIR: temp },
    });
    const installed = join(temp, 'packages', 'paper-reading');
    const metadata = JSON.parse(await readFile(join(installed, 'package.json'), 'utf8'));
    assert.equal(
        metadata.repository.url,
        'git+https://github.com/shironek0o/inkdrop-paper-reading.git',
    );
    const readme = await readFile(join(installed, 'README.md'), 'utf8');
    const images = Array.from(readme.matchAll(/!\[.*?\]\((docs\/[\w-]+\.png)\)/g));
    assert.ok(images.length >= 4);
    for (const [, file] of images) await access(join(installed, file));
    assert.doesNotMatch(readme, /(?<!!)\[[^\]]+\]\(docs\//);
});
