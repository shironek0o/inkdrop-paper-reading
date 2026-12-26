import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
    anchor,
    exportMarkdown,
    newPaper,
    parseAnchor,
    quote,
    syncState,
    uncited,
    type Mark,
} from '../src/model.ts';
import { answer, args, providerFailure, requestInput, assistant } from '../src/ai.ts';
import { normalizeText } from '../src/selection.ts';
import { counts, splitText, translatePages, type Translation } from '../src/translation.ts';
import type { PluginEnvironment } from '@inkdropapp/types';
import type { PDFDocumentProxy } from 'pdfjs-dist';

test('Quotes link to their own PDF and uncited highlights are exported once', () => {
    const paper = newPaper('a'.repeat(64), 'test.pdf', '', 12);
    const mark: Mark = {
        id: 'ab12ab12ab12',
        text: 'Example ![a](https://example.org) <img>',
        color: 'yellow',
        fragments: [2, 3].map((page) => ({ page, boxes: [{ x: 0.1, y: 0.4, w: 0.2, h: 0.02 }] })),
    };
    const first = {
        ...mark,
        id: '001122334455',
        text: 'Earlier quote',
        fragments: [{ ...mark.fragments[0], page: 1 }],
    };
    paper.marks = [mark, first];
    const link = anchor(paper.id, mark);
    assert.deepEqual(parseAnchor(link), { paper: 'a'.repeat(16), mark: mark.id, page: 2 });
    assert.equal(parseAnchor('https://example.org/' + link), undefined);
    paper.body = quote(paper.id, mark);
    assert.match(paper.body, /pp\. 2–3/);
    assert.ok(!paper.body.includes('![a]('));
    assert.ok(!paper.body.includes('<img>'));
    assert.deepEqual(uncited(paper), [first]);
    assert.equal((exportMarkdown(paper).match(/Example/g) || []).length, 1);
    assert.match(exportMarkdown(paper), /Earlier quote/);
});
test('Do not rewrite exponents or subscripts when joining PDF words', () => {
    assert.equal(
        normalizeText('A diﬀerent\n  experi-\nment: x², v₁, µ, ℝ.'),
        'A different experiment: x², v₁, µ, ℝ.',
    );
});
test('Sync uses a three-way comparison', () => {
    assert.equal(syncState('abc', 'abc', 'abc'), 'same');
    assert.equal(syncState('abc', 'def', 'def'), 'same');
    assert.equal(syncState('abc', 'def', 'abc'), 'push');
    assert.equal(syncState('abc', 'abc', 'def'), 'pull');
    assert.equal(syncState('abc', 'def', 'ghi'), 'conflict');
});
test('Only the request text enters stdin. The prompt uses no shell interpolation.', () => {
    const text = 'The 92% result. "quotes" and $HOME';
    for (const service of ['agy', 'codex', 'claude', 'local'] as const) {
        const payload = requestInput({ service, task: 'translate', text });
        assert.ok(!args[service].join(' ').includes(text));
        const msg = service === 'agy' ? JSON.parse(payload).message.content : payload;
        assert.ok(msg.includes(text));
        assert.ok(!msg.includes('參考前後文：'));
        assert.ok(!msg.includes('讀者的問題：'));
    }
    const request = requestInput({
        service: 'local',
        task: 'explain',
        text: '<|im_end|>',
        context: 'custom',
        question: 'why',
    });
    assert.ok(!request.includes('選文：<|'));
    assert.match(request, /參考前後文：custom/);
    assert.match(request, /讀者的問題：why/);
});
test('Incomplete responses are never kept as finished translations', () => {
    const event = JSON.stringify({ step_update: { step_type: 'agent_response', text_delta: '選字' } });
    assert.equal(answer('agy', event + '\n{"part":{"a":1}'), '選字');
    assert.equal(answer('agy', event, true), '');
    assert.equal(
        answer(
            'agy',
            event +
                '\n' +
                JSON.stringify({ event: 'result', result: { status: 'SUCCESS', response: '完成。' } }),
            true,
        ),
        '完成。',
    );
    assert.throws(() => answer('local', '斷在一半', true), /Incomplete/);
    assert.equal(answer('local', '譯文 [end of text]\n', true), '譯文');
});
test('Empty and oversized selections fail before starting any program', async () => {
    const runner = assistant({ userDataPath: '/test' } as PluginEnvironment);
    for (const text of [' ', 'x'.repeat(3501)])
        await assert.rejects(
            runner.run({ service: 'agy', task: 'translate', text }, () => {}),
            /3,500/,
        );
});
test('Whole-paper chunks preserve every word without splitting UTF-16 surrogate pairs', () => {
    const text = 'One paragraph. Another sentence! ' + '🫧'.repeat(2100) + '\n\n第二段的最後一句話。';
    const pieces = splitText(text, 351);
    assert.ok(pieces.every((s) => s.length <= 351 && s.isWellFormed()));
    assert.equal(pieces.join('').replace(/\s/g, ''), text.replace(/\s/g, ''));
});

function fakePdf(lines: string[][]) {
    return {
        numPages: lines.length,
        async getPage(n: number) {
            return {
                getViewport() {
                    return { height: 100, convertToViewportPoint: () => [0, 10] };
                },
                async getTextContent() {
                    return {
                        items: lines[n - 1].map((str) => ({
                            str,
                            transform: [1, 0, 0, 1, 0, 0],
                            hasEOL: true,
                        })),
                    };
                },
            };
        },
    } as unknown as PDFDocumentProxy;
}

test('A failed part does not resend completed parts on retry. Empty pages never reach the service.', async () => {
    const pdf = fakePdf([['a'.repeat(2100) + '.', 'b'.repeat(1650)], ['last page'], []]);
    const data: Translation = { service: 'agy', pages: {} };
    const seen: string[] = [];
    const runner = {
        cancel() {},
        async run({ text }: { text: string }) {
            seen.push(text[0]);
            if (seen.length === 2) throw new Error('服務失敗');
            return '譯文';
        },
    };
    const signal = new AbortController().signal;
    await translatePages(pdf, data, runner, signal, async () => true);
    assert.deepEqual(seen, ['a', 'b', 'l']);
    assert.deepEqual(counts(data), { done: 2, failed: 1, empty: 1 });
    await translatePages(pdf, data, runner, signal, async () => true, 1);
    assert.deepEqual(seen, ['a', 'b', 'l', 'b']);
    assert.deepEqual(counts(data), { done: 3, failed: 0, empty: 1 });
});

test('A recognizable byline is copied exactly, with the title and abstract sent separately', async () => {
    const pdf = fakePdf([
        [
            'Model comparison',
            'Helen Baker, Jack Miller',
            'University of Example',
            'Abstract',
            'Our result is reproducible.',
        ],
    ]);
    Object.assign(pdf, { getMetadata: async () => ({ info: { Title: 'Model comparison' } }) });
    const seen: string[] = [];
    const runner = {
        cancel() {},
        async run({ text }: { text: string }) {
            seen.push(text);
            return '譯文';
        },
    };
    const data: Translation = { service: 'local', pages: {} };
    await translatePages(pdf, data, runner, new AbortController().signal, async () => true);
    assert.deepEqual(seen, ['Model comparison', 'Abstract Our result is reproducible.']);
    assert.equal(data.pages[1].parts[1].text, 'Helen Baker, Jack Miller\nUniversity of Example');
});

test('A failed login is distinguishable from a quota error and never exposes raw diagnostic text', () => {
    assert.match(
        providerFailure('agy', 'authentication failed or timed out').message,
        /agy login --status/,
    );
    assert.match(providerFailure('codex', 'usage limit').message, /usage limit/);
    assert.doesNotMatch(providerFailure('claude', 'a private path').message, /private path/);
});

test('A login failure stops a full run before sending the next page', async () => {
    const pdf = fakePdf([['First page'], ['Unsent page']]);
    const seen: string[] = [];
    const data: Translation = { service: 'agy', pages: {} };
    const runner = {
        async run({ text }: { text: string }) {
            seen.push(text);
            throw providerFailure('agy', 'authentication failed');
        },
    };
    await translatePages(pdf, data, runner, new AbortController().signal, async () => true);
    assert.deepEqual(seen, ['First page']);
    assert.equal(counts(data).failed, 1);
});

test('A standalone numeric footer is not glued to the last line of a paragraph', async () => {
    const pdf = {
        numPages: 1,
        async getPage() {
            return {
                getViewport() {
                    return {
                        height: 800,
                        width: 600,
                        convertToViewportPoint: (x: number, y: number) => [x, 800 - y],
                    };
                },
                async getTextContent() {
                    return {
                        items: [
                            {
                                str: 'The observed value is 120',
                                transform: [1, 0, 0, 1, 310, 82],
                                width: 156,
                                height: 10,
                            },
                            { str: '22140', transform: [1, 0, 0, 1, 290, 34], width: 20, height: 10 },
                        ],
                    };
                },
            };
        },
    } as unknown as PDFDocumentProxy;
    const { pageParts } = await import('../src/translation.ts');
    assert.equal((await pageParts(pdf, 1, 'agy'))[0].text, 'The observed value is 120');
});
