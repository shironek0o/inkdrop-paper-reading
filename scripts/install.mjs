import { homedir } from 'node:os';
import { join } from 'node:path';
import { access, cp, lstat, mkdir, readFile, writeFile } from 'node:fs/promises';

const root =
    process.env.INKDROP_DIR ||
    join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'inkdrop');
const dest = join(root, 'packages', 'paper-reading');
const { name, version, description, main, engines, repository } = JSON.parse(
    await readFile('package.json', 'utf8'),
);
await access('lib/reader.html');
await access(main);
const old = await lstat(dest).catch((e) => {
    if (e.code !== 'ENOENT') throw e;
});
if (old) {
    if (
        !old.isDirectory() ||
        !(await readFile(join(dest, 'package.json'), 'utf8').then(JSON.parse)).pageMargin
    ) {
        throw new Error('An unrelated package already exists at ' + dest);
    }
}
await mkdir(dest, { recursive: true });
for (const file of ['lib', 'keymaps', 'docs', 'README.md']) {
    await cp(file, join(dest, file), { recursive: true });
}
await writeFile(
    join(dest, 'package.json'),
    JSON.stringify(
        { name, version, description, main, engines, repository, pageMargin: true },
        null,
        4,
    ) + '\n',
);
console.log('Installed ' + name + ' ' + version + ' in ' + dest);
