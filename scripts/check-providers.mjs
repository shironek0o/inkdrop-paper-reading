// Run deliberately. The named CLI is sent only the fixed test sentence below.
import { spawn } from 'node:child_process';
import { access, mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { assistant, services } from '../src/ai.ts';
globalThis.window = globalThis;
const env = {
    userDataPath:
        process.env.INKDROP_DIR || (process.env.XDG_CONFIG_HOME || homedir() + '/.config') + '/inkdrop',
    fs: {
        exists: async (path) =>
            access(path).then(
                () => true,
                () => false,
            ),
        mkdir,
    },
    childProcess: {
        async start({ program, args, cwd }) {
            const child = spawn(program, args, { cwd });

            return {
                onStderr(fn) {
                    child.stderr.on('data', fn);
                    return { dispose: () => child.stderr.off('data', fn) };
                },
                onStdout(fn) {
                    child.stdout.on('data', fn);
                    return { dispose: () => child.stdout.off('data', fn) };
                },
                write: (data) => child.stdin.write(data),
                closeInput: () => child.stdin.end(),
                exited: new Promise((resolve, reject) => {
                    child.on('error', reject);
                    child.on('close', (exitCode, signal) => resolve({ exitCode, signal }));
                }),
                kill: async () => child.kill(),
            };
        },
    },
};
const list = process.argv.slice(2);
if (!list.length) throw new Error('Choose one or more of ' + Object.keys(services).join(', '));
for (const service of list) {
    if (!Object.hasOwn(services, service)) throw new Error('Unknown service');
    const start = Date.now();
    try {
        const text = 'The model achieves 92% accuracy on previously unseen examples.';
        const value = await assistant(env).run({ service, task: 'translate', text }, () => {});
        console.log(services[service], (Date.now() - start) / 1000 + 's', value);
        if (!/92/.test(value) || !/[\p{Script=Han}]/u.test(value)) process.exitCode = 1;
    } catch (e) {
        console.error(services[service], e.message);
        process.exitCode = 1;
    }
}
