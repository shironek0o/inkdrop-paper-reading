import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { assistant, errorMessage, providerFailure, requestInput, shortTerm } from '../src/ai.ts';
import { defaults, termsFor, validPath } from '../src/preferences.ts';
import { oneSentence } from '../src/selection.ts';
import type { PluginEnvironment } from '@inkdropapp/types';

test('Short phrases get the chosen style while sentences and whole-paper text stay faithful', () => {
    const request = { service: 'agy', text: 'agentic paradigm', task: 'translate' } as const;
    const plain = JSON.parse(requestInput(request)).message.content;
    assert.match(plain, /白話/);
    assert.ok(plain.endsWith('選文：agentic paradigm'));
    assert.doesNotMatch(plain, /參考前後文：|代理式典範/);
    const academic = requestInput({ ...request, preferences: { ...defaults, style: 'academic' } });
    assert.doesNotMatch(academic, /白話/);
    assert.match(academic, /台灣學界/);
    assert.doesNotMatch(requestInput({ ...request, passage: true }), /白話/);
    assert.equal(shortTerm('The model performs well.'), false);
    assert.equal(shortTerm('This selection is too long to be a short phrase'), false);
    assert.equal(shortTerm('a'.repeat(81)), false);
});

test('Only matching glossary terms enter the request, never entries from a question or context', () => {
    const glossary =
        'AI = 人工智慧\nPolicy = 策略\npolicy gradient = 策略梯度\nunused = private\nC++ = 語言\n';
    assert.equal(termsFor('training', glossary), '');
    assert.equal(
        termsFor('A POLICY gradient on training data', glossary),
        'Policy = 策略\npolicy gradient = 策略梯度',
    );
    assert.equal(termsFor('C++.', glossary), 'C++ = 語言');
    for (const service of ['agy', 'codex', 'claude', 'local'] as const) {
        const input = requestInput({
            service,
            task: 'translate',
            text: 'AI training',
            context: 'A policy.',
            question: 'C++?',
            preferences: { ...defaults, glossary },
        });
        assert.match(input, /AI = 人工智慧/);
        assert.doesNotMatch(input, /unused|private|梯度|策略|語言/);
    }
});

test('Sentence context excludes adjacent sentences and refuses ambiguous or oversized matches', () => {
    const term = 'agentic paradigm';
    const sentence = 'We propose an agentic paradigm for learning.';
    assert.equal(oneSentence('Private. ' + sentence + ' Unrelated.', term), sentence);
    assert.equal(oneSentence('Private. An agent plans. Next.', 'An agent'), 'An agent plans.');
    assert.equal(
        oneSentence('First! We reached 91.2% accuracy. More?', 'accuracy'),
        'We reached 91.2% accuracy.',
    );
    assert.equal(oneSentence('回顧。這是一種方法。結論。', '方法'), '這是一種方法。');
    assert.equal(oneSentence('The agent picks a policy. A second policy fails.', 'policy'), '');
    assert.equal(oneSentence('The agent acts. Another thing.', 'acts. Another'), '');
    assert.equal(oneSentence('a'.repeat(505) + term, term), '');
    assert.equal(oneSentence('Private. ' + term + '.', term), '');
    for (const citation of ['12', '²', '12,15', '3–5']) {
        const result = oneSentence('Earlier private material.' + citation + ' ' + sentence, term);
        assert.ok(!result || result === sentence);
    }
    assert.equal(oneSentence('Private. A test.', 'missing'), '');
});

test('A local agent path is a single executable. Invalid paths and missing programs fail before launch', async () => {
    assert.equal(validPath('agy', ''), true);
    assert.equal(validPath('agy', '/opt/user tools/agy'), true);
    for (const path of [
        'agy --help',
        './agy',
        '/bin/sh',
        '/tmp/agy --help',
        '/tmp/claude',
        '/home/x/\n/agy',
    ]) {
        assert.equal(validPath('agy', path), false);
    }
    const runner = assistant({
        userDataPath: '/home/example/.config/inkdrop',
        fs: { exists: async (path: string) => path === '/home/example/.local/bin/agy' },
        childProcess: { start: () => assert.fail('should not spawn') },
    } as unknown as PluginEnvironment);
    assert.equal(await runner.program('agy'), '/home/example/.local/bin/agy');
    assert.equal(await runner.program('codex'), 'codex');
    assert.equal(
        await runner.program('local'),
        '/home/example/.config/inkdrop/paper-reading-local/read-local',
    );
    for (const path of ['/tmp/claude', '/missing/agy']) {
        await assert.rejects(
            runner.run(
                {
                    service: 'agy',
                    task: 'translate',
                    text: 'Example',
                    preferences: { ...defaults, paths: { agy: path } },
                },
                () => {},
            ),
            /path/,
        );
    }
    assert.match(errorMessage({ code: 'ERR_PROGRAM_NOT_ALLOWED' }), /permission/);
    assert.match(errorMessage({ code: 'ENOENT' }), /path/);
    assert.match(providerFailure('agy', 'not signed in').message, /agy login/);
    assert.match(providerFailure('agy', 'keyring locked').message, /keyring/);
    assert.match(
        providerFailure('claude', 'Not logged in · Please run /login').message,
        /claude auth login/,
    );
    assert.match(providerFailure('agy', 'Model not available').message, /model/);
});
