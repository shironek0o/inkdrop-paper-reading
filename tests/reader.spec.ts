import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test, expect, type Page, type FrameLocator } from '@playwright/test';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { buildSync } from 'esbuild';

declare global {
    interface Window {
        fixture: {
            inputs: { program: string; input: string; args: string[] }[];
            files: { name: string; text: string }[];
            db: Record<
                string,
                {
                    _id: string;
                    body: string;
                    _rev: string;
                    title: string;
                    bookId: string;
                    share: string;
                }
            >;
            editing?: { _id: string; body: string };
            books: { _id: string; name: string; parentBookId?: string | null }[];
            notify(id: string): void;
            autoSave: boolean;
            loading?: boolean;
            readFailure?: boolean;
            pauseWrite?: boolean;
            resumeWrite?: () => void;
            opened?: string;
            error: string;
            copy: string;
            url?: string;
            closed: number;
            pauseOnRequest?: number;
            fail: boolean;
            partial?: string;
            exportResult?: 'fail' | 'cancel' | 'success' | 'pending';
            cancelExport?: () => void;
            reply: string;
        };
    }
}

const sentence = 'Exactly these words need translating.';
const privateText = 'The confidential appendix must remain local.';
async function examplePdf(title = 'A quiet reading test') {
    const pdf = await PDFDocument.create();
    pdf.setTitle(title);
    const font = await pdf.embedFont(StandardFonts.TimesRoman);
    for (const [i, lines] of [
        ['Abstract', sentence, privateText, 'The final sentence on the first page.'],
        [
            'Discussion',
            'A different example on the second page.',
            'The observation has a small effect.',
        ],
        ['Conclusion', 'The third page contains a summary.'],
        [],
    ].entries()) {
        const page = pdf.addPage([612, 792]);
        if (i === 3) page.drawRectangle({ x: 120, y: 400, width: 60, height: 50 });
        lines.forEach((line, j) =>
            page.drawText(line, { x: 70, y: 710 - j * 36, font, size: j === 0 ? 21 : 14 }),
        );
    }
    return { name: title + '.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) };
}
const button = (r: FrameLocator, name: string) => r.getByRole('button', { name, exact: true });
const testReact = buildSync({
    entryPoints: ['preact'],
    format: 'iife',
    globalName: 'testReact',
    bundle: true,
    write: false,
}).outputFiles[0].text;
async function launch(page: Page, automatic = false, dock = false) {
    if (dock) {
        const editor = buildSync({
            stdin: {
                contents: `export { EditorView, keymap } from '@codemirror/view';
                    export { history, historyKeymap, isolateHistory, undo } from '@codemirror/commands';`,
                resolveDir: process.cwd(),
            },
            format: 'iife',
            globalName: 'testEditor',
            bundle: true,
            write: false,
        });
        // CodeMirror checks document styles on import, after <html> exists.
        await page.addInitScript({
            content:
                'window.loadTestEditor = () => {' +
                editor.outputFiles[0].text +
                ';return testEditor;};',
        });
    }
    await page.addInitScript({ content: testReact + ';window.testReact = testReact;' });
    await page.exposeFunction('readReader', () => readFile('lib/reader.html', 'utf8'));
    await page.goto(pathToFileURL(resolve('tests/host.html')).href);
    if (!automatic) await page.evaluate(() => (window.fixture.autoSave = false));
    await page.locator('.paper-reading-button').click();
    const r = page.frameLocator('#paper-reading iframe');
    await expect(button(r, 'Choose PDF')).toBeEnabled();
    return r;
}
async function open(page: Page, automatic = false, dock = false) {
    const r = await launch(page, automatic, dock);
    await r.locator('input[type=file]').setInputFiles(await examplePdf());
    await expect(r.getByText(sentence, { exact: true })).toBeVisible();
    return r;
}
async function select(page: Page, r: FrameLocator, line = sentence, end = line, reverse = false) {
    const bounds = async (text: string) =>
        (await r.locator('.textLayer').getByText(text, { exact: true }).first().boundingBox())!;
    const left = await bounds(line);
    const right = end === line ? left : await bounds(end);
    // Chromium floors mouse coordinates. Start on the first pixel inside the glyph.
    const first: [number, number] = [Math.ceil(left.x) + 0.1, left.y + left.height / 2];
    const last: [number, number] = [right.x + right.width - 0.5, right.y + right.height / 2];
    await page.mouse.move(...(reverse ? last : first));
    await page.mouse.down();
    await page.mouse.move(...(reverse ? first : last), { steps: 14 });
    await page.mouse.up();
    await expect(r.locator('.selection-bar')).toBeVisible();
}
async function goTo(page: Page, r: FrameLocator, n: number) {
    const field = r.getByLabel('Go to page');
    await page.keyboard.press('Control+g');
    await expect(field).toBeFocused();
    await field.fill(String(n));
    await field.press('Enter');
    await expect(field).toHaveValue(String(n));
}
test('The sidebar and toolbar open one small English dialog. X, Esc and the backdrop all return to Inkdrop', async ({
    page,
}) => {
    await page.setViewportSize({ width: 1270, height: 1386 });
    const r = await launch(page);
    const dialog = page.locator('#paper-reading');
    const sidebar = page.getByRole('button', { name: 'Papers' });
    const toolbar = page.getByRole('button', { name: 'Open Paper Reading' });
    await expect(dialog).toHaveCSS('width', '480px');
    await expect(dialog).toHaveCSS('height', '340px');
    await expect(dialog).toHaveCSS('-webkit-app-region', 'no-drag');
    await expect(dialog.locator('iframe')).toHaveCSS('-webkit-app-region', 'no-drag');
    await expect(r.locator('html')).toHaveAttribute('lang', 'en');
    await expect(r.getByRole('heading', { name: 'Open a paper' })).toBeVisible();
    await button(r, 'Back to Inkdrop').click();
    await expect(dialog).toHaveCount(0);
    await expect(toolbar).toBeFocused();
    // Inkdrop sizes and spaces sidebar icons through its svg-icon class.
    await expect(sidebar.locator('svg')).toHaveClass(/\bsvg-icon\b/);
    await expect(sidebar.locator('svg')).toHaveAttribute('height', '1em');
    await expect(toolbar.locator('svg')).toHaveAttribute('height', '18');
    await sidebar.click();
    await expect(button(r, 'Choose PDF')).toBeEnabled();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(sidebar).toBeFocused();
    await toolbar.click();
    await expect(button(r, 'Choose PDF')).toBeEnabled();
    await page.mouse.click(180, 150);
    await expect(dialog).toHaveCount(0);
    expect(await page.evaluate(() => window.fixture.inputs)).toHaveLength(0);
});

test('Mouse-only reading, expand, restore and close preserve the page and draft', async ({ page }) => {
    const r = await open(page);
    const dialog = page.locator('#paper-reading');
    await expect(dialog).toHaveCSS('width', '1318px');
    await expect(dialog).toHaveCSS('height', '720px');
    await page.mouse.click(8, 214);
    await expect(dialog).toBeVisible();
    await button(r, 'Next page').click();
    await expect(r.getByLabel('Go to page')).toHaveValue('2');
    await button(r, 'Show notes').click();
    await r.locator('.cm-content').fill('One short note');
    await button(r, 'Expand reader').click();
    await expect(dialog).toHaveCSS('width', '1366px');
    await button(r, 'Restore window').click();
    await expect(dialog).toHaveCSS('width', '1318px');
    await expect(r.getByLabel('Go to page')).toHaveValue('2');
    await button(r, 'Expand reader').click();
    await button(r, 'Back to Inkdrop').click();
    await expect(dialog).toHaveCount(0);
    await page.getByRole('button', { name: 'Papers' }).click();
    await expect(r.getByLabel('Go to page')).toHaveValue('2');
    await expect(r.locator('.cm-content')).toHaveText('One short note');
    await expect(dialog).toHaveCSS('width', '1318px');
    await button(r, 'More').click();
    await button(r, 'Focus mode').click();
    await page.mouse.move(705, 434);
    await expect(button(r, 'Back to Inkdrop')).toBeVisible();
    await expect(button(r, 'Exit focus')).toBeVisible();
    await button(r, 'Exit focus').click();
    await expect(button(r, 'Exit focus')).toHaveCount(0);
    await button(r, 'Back to Inkdrop').hover();
    await expect(button(r, 'Back to Inkdrop')).toHaveAttribute(
        'title',
        'Close reader · Back to Inkdrop',
    );
    await button(r, 'Back to Inkdrop').click();
    await expect(dialog).toHaveCount(0);
});

test('A wrapped hint keeps the empty note caret on the first line', async ({ page }) => {
    const r = await open(page);
    await button(r, 'Show notes').click();
    const editor = r.locator('.cm-content');
    const hint = editor.locator('.cm-placeholder');
    await expect(editor).toBeFocused();
    const { lineHeight, firstBox } = await hint.evaluate((el) => ({
        lineHeight: parseFloat(getComputedStyle(el).lineHeight),
        firstBox: el.getClientRects()[0].height,
    }));
    const box = (await hint.boundingBox())!;
    expect(box.height).toBeGreaterThan(1.5 * lineHeight);
    // Chromium sizes the native caret against the first box of the empty-line widget.
    expect(firstBox).toBeLessThanOrEqual(lineHeight + 1);
    for (const y of [box.y + 5, box.y + lineHeight + 5, box.y + box.height + 35]) {
        await page.mouse.click(box.x + 8, y);
        await page.keyboard.insertText('筆記');
        await expect(editor).toHaveText('筆記');
        await page.keyboard.press('Enter');
        await expect(editor.locator('.cm-line')).toHaveCount(2);
        await page.keyboard.press('Control+a');
        await page.keyboard.press('Backspace');
        await expect(hint).toBeVisible();
    }
});

test('Opening notes at 170% fits the entire page and restores the reading position and zoom', async ({
    page,
}) => {
    await page.setViewportSize({ width: 1594, height: 1386 });
    const r = await open(page);
    await r.locator('.zoom').click();
    await button(r, '150%').click();
    await page.keyboard.press('Control+=');
    await page.keyboard.press('Control+=');
    const zoom = r.locator('.zoom');
    await expect(zoom).toHaveText('170%');
    await goTo(page, r, 2);
    const view = r.locator('.pdf-area');
    const second = r.locator('.page[data-page-number="2"]');
    await view.evaluate((el) => (el.scrollTop += 256));
    const position = () =>
        second.evaluate((el) => {
            const rect = el.getBoundingClientRect();
            const viewport = el.closest('.pdf-area')!;
            return (viewport.getBoundingClientRect().top - rect.top) / rect.height;
        });
    const top = await position();
    const overflow = () => view.evaluate((el) => el.scrollWidth - el.clientWidth);
    await button(r, 'Show notes').click();
    await expect.poll(overflow).toBe(0);
    await expect(zoom).not.toHaveText('170%');
    await expect.poll(position).toBeCloseTo(top, 2);
    const divider = (await r.getByRole('separator').boundingBox())!;
    const x = divider.x + divider.width / 2;
    await page.mouse.move(x, divider.y + 24);
    await page.mouse.down();
    await page.mouse.move(x - 142, divider.y + 24, { steps: 5 });
    await page.mouse.up();
    await expect.poll(overflow).toBe(0);
    await expect.poll(position).toBeCloseTo(top, 2);
    await button(r, 'Back to Inkdrop').click();
    await page.locator('.paper-reading-button').click();
    await expect(button(r, 'Hide notes')).toBeVisible();
    await expect.poll(overflow).toBe(0);
    await button(r, 'Hide notes').click();
    await expect(zoom).toHaveText('170%');
    await expect.poll(position).toBeCloseTo(top, 2);
    await button(r, 'Show notes').click();
    await expect.poll(overflow).toBe(0);
    await page.setViewportSize({ width: 830, height: 930 });
    await expect(r.getByRole('separator')).toHaveAttribute('aria-orientation', 'horizontal');
    await expect.poll(overflow).toBe(0);
    await button(r, 'Hide notes').click();
    await expect(zoom).toHaveText('170%');
    await button(r, 'Show notes').click();
    await expect.poll(overflow).toBe(0);
    await zoom.click();
    await button(r, '200%').click();
    await expect(zoom).toHaveText('200%');
    await zoom.click();
    await button(r, 'Fit width').click();
    await expect.poll(overflow).toBe(0);
});

test('Switching papers with different panel layouts does not copy the previous reading position', async ({
    page,
}) => {
    const r = await open(page, true);
    await r.locator('.zoom').click();
    await button(r, '200%').click();
    await button(r, 'Show notes').click();
    await r.getByLabel('Go to page').fill('2');
    await r.getByLabel('Go to page').press('Enter');
    const area = r.locator('.pdf-area');
    await area.evaluate((el) => (el.scrollTop += 230));
    const before = await area.evaluate((el) => el.scrollTop);
    await r.locator('input[type=file]').setInputFiles(await examplePdf('A different paper'));
    await expect(button(r, 'Recent papers')).toContainText('A different paper');
    await expect(r.locator('.pending')).toHaveCount(0);
    await expect(r.getByLabel('Go to page')).toHaveValue('1');
    await expect.poll(() => area.evaluate((el) => el.scrollTop)).toBeLessThan(2);
    await button(r, 'Recent papers').click();
    await r.getByText('A quiet reading test', { exact: true }).click();
    await expect(button(r, 'Hide notes')).toBeVisible();
    await expect(r.locator('.pending')).toHaveCount(0);
    await expect(r.getByLabel('Go to page')).toHaveValue('2');
    await expect
        .poll(() => area.evaluate((el, previous) => Math.abs(el.scrollTop - previous), before))
        .toBeLessThan(4);
});

async function sendDraft(page: Page, r: FrameLocator, body: string) {
    await button(r, 'Show notes').click();
    await r.locator('.cm-content').fill(body);
    await button(r, 'Send to Inkdrop').click();
    await r.getByLabel('Notebook', { exact: true }).selectOption('book:1');
    await button(r, 'Create note').click();
    await expect(r.locator('.save-status')).toContainText('In Inkdrop');
}

test('A trashed note stops appearing in the reader when the paper reopens', async ({ page }) => {
    const r = await open(page);
    await sendDraft(page, r, 'A deleted note.');
    await button(r, 'Back to Inkdrop').click();
    await page.evaluate(() => (window.fixture.db['note:1'].bookId = 'trash'));
    await page.locator('.paper-reading-button').click();
    await expect(r.getByText(sentence, { exact: true })).toBeVisible();
    await expect(r.locator('.cm-content')).not.toContainText('A deleted note.');
    await expect(button(r, 'Open note in Inkdrop')).toHaveCount(0);
    await expect(r.locator('.save-status')).not.toContainText('In Inkdrop');
    expect(await page.evaluate(() => window.fixture.db['note:1'].bookId)).toBe('trash');
});

test('A live deletion clears only the linked text and leaves its highlights and PDF intact', async ({
    page,
}) => {
    const r = await open(page);
    await select(page, r);
    await button(r, 'Yellow highlighter').click();
    await sendDraft(page, r, 'Do not bring this back');
    await page.evaluate(() => {
        window.fixture.notify('note:unrelated');
        window.fixture.db['note:1'].share = 'public';
        window.fixture.notify('note:1');
    });
    await expect(r.locator('.cm-content')).toHaveText('Do not bring this back');
    await page.evaluate(() => {
        delete window.fixture.db['note:1'];
        window.fixture.notify('note:1');
    });
    await expect(button(r, 'Open note in Inkdrop')).toHaveCount(0);
    await expect(r.locator('.cm-content')).not.toContainText('Do not bring this back');
    await r.locator('.cm-content').click();
    await page.keyboard.press('Control+z');
    await expect(r.locator('.cm-content')).not.toContainText('Do not bring this back');
    await expect(r.locator('.mark')).toHaveCount(1);
    await expect(r.getByText(sentence, { exact: true })).toBeVisible();
});

test('Read failures preserve the link. Deleting a note with local edits leaves a draft without recreating the note', async ({
    page,
}) => {
    const r = await open(page);
    await sendDraft(page, r, 'Saved text');
    await r.locator('.cm-content').fill('Unsaved changes');
    await button(r, 'Back to Inkdrop').click();
    await page.evaluate(() => {
        window.fixture.readFailure = true;
        window.fixture.db['note:1'].bookId = 'trash';
    });
    await page.locator('.paper-reading-button').click();
    await expect(r.locator('.cm-content')).toHaveText('Unsaved changes');
    await expect(button(r, 'Open note in Inkdrop')).toBeVisible();
    await button(r, 'Back to Inkdrop').click();
    await page.evaluate(() => {
        window.fixture.readFailure = false;
        window.fixture.loading = true;
    });
    await page.locator('.paper-reading-button').click();
    await expect(button(r, 'Open note in Inkdrop')).toBeVisible();
    await page.evaluate(() => {
        window.fixture.loading = false;
        window.fixture.notify('note:1');
    });
    await expect(button(r, 'Open note in Inkdrop')).toHaveCount(0);
    await expect(r.locator('.cm-content')).toHaveText('Unsaved changes');
    await r.locator('.cm-content').fill('Keep this local');
    await button(r, 'Back to Inkdrop').click();
    expect(await page.evaluate(() => Object.keys(window.fixture.db))).toEqual(['note:1']);
    expect(await page.evaluate(() => window.fixture.db['note:1'].body)).toBe('Saved text');
    await page.locator('.paper-reading-button').click();
    await expect(r.locator('.cm-content')).toHaveText('Keep this local');
});

test('First writing creates a single note in Papers. Edits during creation and closing reach the same note', async ({
    page,
}) => {
    const r = await open(page, true);
    await button(r, 'Show notes').click();
    const status = r.locator('.save-status');
    await expect(status).toContainText('Papers');
    await expect(status).toContainText('Auto-save on');
    const editor = r.locator('.cm-content');
    await editor.fill('  ');
    await button(r, 'Back to Inkdrop').click();
    expect(await page.evaluate(() => window.fixture.books)).toHaveLength(2);
    expect(await page.evaluate(() => window.fixture.db)).toEqual({});
    await page.locator('.paper-reading-button').click();
    await page.evaluate(() => (window.fixture.pauseWrite = true));
    await editor.fill('An idea');
    await expect.poll(() => page.evaluate(() => !!window.fixture.resumeWrite)).toBe(true);
    await editor.fill('A better idea');
    await page.evaluate(() => {
        window.fixture.pauseWrite = false;
        window.fixture.resumeWrite!();
    });
    await expect(status).toContainText('In Inkdrop');
    await expect(editor).toBeFocused();
    await expect
        .poll(() => page.evaluate(() => window.fixture.db['note:1'].body))
        .toBe('A better idea');
    await editor.fill('Latest, just before leaving.');
    await button(r, 'Back to Inkdrop').click();
    await expect(page.locator('#paper-reading')).toHaveCount(0);
    const { db, books } = await page.evaluate(() => ({
        db: window.fixture.db,
        books: window.fixture.books,
    }));
    expect(books).toHaveLength(3);
    expect(books[2]).toMatchObject({ name: 'Papers', parentBookId: null });
    expect(Object.keys(db)).toEqual(['note:1']);
    expect(db['note:1']).toMatchObject({
        bookId: books[2]._id,
        title: 'A quiet reading test',
        body: 'Latest, just before leaving.',
        share: 'private',
    });
});

test('Settings bind an existing notebook by id, follow renames, and leave existing notes in place', async ({
    page,
}) => {
    const r = await launch(page, true);
    await button(r, 'Settings').click();
    const picker = r.getByLabel('Default notebook', { exact: true });
    await expect(picker).toHaveValue('new-papers');
    await picker.selectOption({ label: '研究 / 閱讀' });
    await button(r, 'Save settings').click();
    await r.locator('input[type=file]').setInputFiles(await examplePdf());
    await select(page, r);
    await button(r, 'Add note').click();
    const status = r.locator('.save-status');
    await expect(status).toContainText('In Inkdrop');
    await expect(status).toContainText('研究 / 閱讀');
    expect(await page.evaluate(() => window.fixture.db['note:1'].body)).toContain(sentence);
    await button(r, 'Back to Inkdrop').click();
    await page.evaluate(() => (window.fixture.books[1].name = 'Reading'));
    await page.locator('.paper-reading-button').click();
    await expect(status).toContainText('研究 / Reading');
    await button(r, 'More').click();
    await button(r, 'Settings').click();
    await expect(picker).toHaveValue('book:2');
    await picker.selectOption('book:1');
    await button(r, 'Save settings').click();
    await r.locator('.cm-content').fill('Keep this note in the original notebook.');
    await r.locator('input[type=file]').setInputFiles(await examplePdf('A second paper'));
    await expect(button(r, 'Recent papers')).toContainText('A second paper');
    await button(r, 'Show notes').click();
    await r.locator('.cm-content').fill('Second note.');
    await expect(status).toContainText('In Inkdrop');
    const db = await page.evaluate(() => window.fixture.db);
    expect(db['note:1']).toMatchObject({
        bookId: 'book:2',
        body: 'Keep this note in the original notebook.',
    });
    expect(db['note:2']).toMatchObject({ bookId: 'book:1', body: 'Second note.' });
    expect(await page.evaluate(() => window.fixture.books)).toHaveLength(2);
});

test('A missing default notebook pauses automatic creation until the user chooses a destination', async ({
    page,
}) => {
    const r = await open(page, true);
    await button(r, 'Show notes').click();
    const status = r.locator('.save-status');
    await button(r, 'Note settings').click();
    await r.getByLabel('Default notebook', { exact: true }).selectOption('book:2');
    await button(r, 'Save settings').click();
    await page.evaluate(() => window.fixture.books.pop());
    await r.locator('.cm-content').fill('Wait until I choose another notebook.');
    await expect(status).toContainText('Auto-save paused');
    expect(await page.evaluate(() => window.fixture.db)).toEqual({});
    await button(r, 'Send to Inkdrop').click();
    await expect(r.getByLabel('Notebook', { exact: true })).toHaveValue('');
    await expect(button(r, 'Create note')).toBeDisabled();
    await r.getByLabel('Notebook', { exact: true }).selectOption('book:1');
    await button(r, 'Create note').click();
    await expect(status).toContainText('In Inkdrop');
    await button(r, 'Note settings').click();
    await expect(r.getByLabel('Default notebook', { exact: true })).toHaveValue('');
});

test('The auto-save switch persists, and manual creation defaults to Papers even with an empty library', async ({
    page,
}) => {
    const r = await open(page, true);
    await page.evaluate(() => (window.fixture.books = []));
    await button(r, 'More').click();
    await button(r, 'Settings').click();
    const check = r.getByRole('checkbox', { name: 'Auto-save notes to Inkdrop' });
    await expect(check).toBeChecked();
    await check.uncheck();
    await button(r, 'Save settings').click();
    await button(r, 'Show notes').click();
    await r.locator('.cm-content').fill('Local only for now.');
    await button(r, 'Back to Inkdrop').click();
    await expect(page.locator('#paper-reading')).toHaveCount(0);
    expect(await page.evaluate(() => window.fixture.db)).toEqual({});
    expect(await page.evaluate(() => window.fixture.books)).toHaveLength(0);
    await page.locator('.paper-reading-button').click();
    await button(r, 'Note settings').click();
    await expect(check).not.toBeChecked();
    await button(r, 'Cancel').click();
    await button(r, 'Send to Inkdrop').click();
    await expect(r.getByLabel('Notebook', { exact: true })).toHaveValue('new-papers');
    await button(r, 'Create note').click();
    await expect(r.locator('.save-status')).toContainText('In Inkdrop');
    expect(await page.evaluate(() => window.fixture.books[0].name)).toBe('Papers');
});

test('Auto-save pauses on remote changes and never clears a note or recreates a deleted draft', async ({
    page,
}) => {
    const r = await open(page, true);
    await button(r, 'Show notes').click();
    const editor = r.locator('.cm-content');
    const status = r.locator('.save-status');
    await editor.fill('Base');
    await expect(status).toContainText('In Inkdrop');
    await editor.fill('');
    await button(r, 'Back to Inkdrop').click();
    await expect(page.locator('#paper-reading')).toHaveCount(0);
    expect(await page.evaluate(() => window.fixture.db['note:1'].body)).toBe('Base');
    await page.locator('.paper-reading-button').click();
    await editor.fill('Only in reader');
    await page.evaluate(() => {
        Object.assign(window.fixture.db['note:1'], { body: 'Only in Inkdrop', _rev: 'external' });
    });
    await expect(status).toContainText('Changed in Inkdrop');
    await button(r, 'Review changes').click();
    await expect(r.locator('.versions')).toContainText('Only in Inkdrop');
    await expect(button(r, 'Update note')).toHaveCount(0);
    await button(r, 'Close').click();
    await page.evaluate(() => {
        window.fixture.db['note:1'].bookId = 'trash';
        window.fixture.notify('note:1');
    });
    await expect(status).toContainText('Draft kept here');
    await expect(button(r, 'Save as new note')).toBeVisible();
    await editor.fill('Keep me local');
    await button(r, 'Back to Inkdrop').click();
    await expect(page.locator('#paper-reading')).toHaveCount(0);
    const db = await page.evaluate(() => window.fixture.db);
    expect(Object.keys(db)).toEqual(['note:1']);
    expect(db['note:1']).toMatchObject({ body: 'Only in Inkdrop', bookId: 'trash' });
});

test('Enabling automatic saves leaves an existing local draft alone until explicitly sent', async ({
    page,
}) => {
    const r = await open(page);
    await button(r, 'Show notes').click();
    const editor = r.locator('.cm-content');
    await editor.fill('Original local draft');
    await button(r, 'Back to Inkdrop').click();
    await expect(page.locator('#paper-reading')).toHaveCount(0);
    await page.evaluate(() => (window.fixture.autoSave = true));
    await page.locator('.paper-reading-button').click();
    await expect(editor).toHaveText('Original local draft');
    await editor.fill('An edit to the old draft');
    await button(r, 'Back to Inkdrop').click();
    await expect(page.locator('#paper-reading')).toHaveCount(0);
    expect(await page.evaluate(() => window.fixture.db)).toEqual({});
    await page.locator('.paper-reading-button').click();
    await expect(button(r, 'Send to Inkdrop')).toBeEnabled();
    await button(r, 'Send to Inkdrop').click();
    await button(r, 'Create note').click();
    await expect(r.locator('.save-status')).toContainText('In Inkdrop');
    await button(r, 'Open note in Inkdrop').click();
    await expect(page.locator('#paper-reading')).toHaveCount(0);
    expect(await page.evaluate(() => window.fixture.opened)).toBe('note:1');
});

test('A failed automatic update can be reviewed on reopen without losing local work', async ({
    page,
}) => {
    const r = await open(page, true);
    await button(r, 'Show notes').click();
    const editor = r.locator('.cm-content');
    await editor.fill('First version');
    await expect(r.locator('.save-status')).toContainText('In Inkdrop');
    await page.evaluate(() => (window.fixture.readFailure = true));
    await editor.fill('Pending work');
    await expect(r.locator('.save-status')).toContainText('Auto-save paused');
    await button(r, 'Back to Inkdrop').click();
    await expect(page.locator('#paper-reading')).toHaveCount(0);
    expect(await page.evaluate(() => window.fixture.db['note:1'].body)).toBe('First version');
    await page.evaluate(() => (window.fixture.readFailure = false));
    await page.locator('.paper-reading-button').click();
    await expect(editor).toHaveText('Pending work');
    await button(r, 'Review changes').click();
    await expect(r.locator('.versions')).toContainText('First version');
    await button(r, 'Update note').click();
    await expect(r.locator('.save-status')).toContainText('In Inkdrop');
    expect(await page.evaluate(() => window.fixture.db['note:1'].body)).toBe('Pending work');
});

test('Undoing a loaded version keeps the earlier draft local until reviewed', async ({ page }) => {
    const r = await open(page, true);
    await button(r, 'Show notes').click();
    const editor = r.locator('.cm-content');
    await editor.fill('Earlier work');
    await expect(r.locator('.save-status')).toContainText('In Inkdrop');
    await page.evaluate(() => {
        Object.assign(window.fixture.db['note:1'], { body: 'New work in Inkdrop', _rev: 'new' });
        window.fixture.notify('note:1');
    });
    await button(r, 'Review changes').click();
    await button(r, 'Load Inkdrop version').click();
    await expect(editor).toHaveText('New work in Inkdrop');
    await editor.click();
    await page.keyboard.press('Control+z');
    await expect(editor).toHaveText('Earlier work');
    await button(r, 'Back to Inkdrop').click();
    await expect(page.locator('#paper-reading')).toHaveCount(0);
    expect(await page.evaluate(() => window.fixture.db['note:1'].body)).toBe('New work in Inkdrop');
    await page.locator('.paper-reading-button').click();
    await expect(editor).toHaveText('Earlier work');
    await expect(button(r, 'Review changes')).toBeEnabled();
});

test('Switching on auto-save mid-draft still requires a manual first send', async ({ page }) => {
    const r = await open(page);
    await button(r, 'Show notes').click();
    const editor = r.locator('.cm-content');
    await editor.fill('Personal draft');
    await button(r, 'Note settings').click();
    await r.getByRole('checkbox', { name: 'Auto-save notes to Inkdrop' }).check();
    await button(r, 'Save settings').click();
    await editor.fill('Personal draft updated');
    await button(r, 'Back to Inkdrop').click();
    await expect(page.locator('#paper-reading')).toHaveCount(0);
    expect(await page.evaluate(() => window.fixture.db)).toEqual({});
});

test('An interrupted first save recovers its link even if the write finishes after the reader closes', async ({
    page,
}) => {
    const r = await open(page, true);
    await button(r, 'Show notes').click();
    await page.evaluate(() => (window.fixture.pauseWrite = true));
    await r.locator('.cm-content').fill('Only one copy');
    await expect.poll(() => page.evaluate(() => !!window.fixture.resumeWrite)).toBe(true);
    await button(r, 'Back to Inkdrop').click();
    await expect(button(r, 'Close anyway')).toBeVisible({ timeout: 8000 });
    await button(r, 'Close anyway').click();
    await expect(page.locator('#paper-reading')).toHaveCount(0);
    await page.evaluate(() => {
        window.fixture.pauseWrite = false;
        window.fixture.resumeWrite!();
    });
    await expect.poll(() => page.evaluate(() => Object.keys(window.fixture.db))).toEqual(['note:1']);
    await page.locator('.paper-reading-button').click();
    await expect(r.locator('.save-status')).toContainText('In Inkdrop');
    await r.locator('.cm-content').fill('Same note, revised.');
    await button(r, 'Back to Inkdrop').click();
    await expect(page.locator('#paper-reading')).toHaveCount(0);
    const db = await page.evaluate(() => window.fixture.db);
    expect(Object.keys(db)).toEqual(['note:1']);
    expect(db['note:1'].body).toBe('Same note, revised.');
});

async function selectPhrase(page: Page, r: FrameLocator) {
    const line = r.locator('.textLayer').getByText(sentence, { exact: true });
    const box = (await line.boundingBox())!;
    const [start, end] = await line.evaluate((el) => {
        const range = document.createRange();
        const first = el.textContent!.indexOf('these words');
        range.setStart(el.firstChild!, first);
        range.setEnd(el.firstChild!, first + 'these words'.length);
        const rect = range.getBoundingClientRect();
        return [
            rect.left - el.getBoundingClientRect().left,
            rect.right - el.getBoundingClientRect().left,
        ];
    });
    await page.mouse.move(box.x + start + 1, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + end - 1, box.y + box.height / 2, { steps: 10 });
    await page.mouse.up();
    await expect(button(r, 'Translate')).toBeVisible();
}

test('AI settings test the selected command with a fixed sample, persist the path and share only matching terms', async ({
    page,
}) => {
    const r = await launch(page);
    const calls = () => page.evaluate(() => window.fixture.inputs);
    await button(r, 'Settings').click();
    await button(r, 'AI & translation').click();
    await expect(r.getByLabel('Default service')).toHaveValue('agy');
    await r.getByLabel('Gemini model').selectOption('gemini-4-neon-medium');
    await r.locator('.command-path summary').click();
    const path = r.getByLabel('Executable path', { exact: true });
    await path.fill('agy --help');
    await expect(button(r, 'Save settings')).toBeDisabled();
    await expect(button(r, 'Test connection')).toBeDisabled();
    await path.fill('/opt/demo cli/agy');
    await r.locator('summary').filter({ hasText: 'Personal glossary' }).click();
    const glossary = r.getByLabel('Personal glossary', { exact: true });
    await glossary.fill('unfinished');
    await expect(button(r, 'Save settings')).toBeDisabled();
    await glossary.fill('these words = 這幾個字\nmodel = 固定術語\nunused = secret');
    await r.getByLabel('Short translations').selectOption('academic');
    expect(await calls()).toHaveLength(0);
    await page.evaluate(() => (window.fixture.reply = '準確率為 92%。'));
    await button(r, 'Test connection').click();
    await expect(r.locator('.sample')).toContainText('92%');
    const first = (await calls())[0];
    expect(first.program).toBe('/opt/demo cli/agy');
    expect(first.args).toContain('gemini-4-neon-medium');
    expect(first.input).toContain('The model achieved 92% accuracy.');
    expect(first.input).not.toMatch(/固定術語|這幾個字|secret/);
    await page.evaluate(() => (window.fixture.reply = '另一個結果為 92%。'));
    await button(r, 'Test connection').click();
    await expect(r.locator('.sample')).toContainText('另一個結果');
    await button(r, 'Save settings').click();
    await button(r, 'Back to Inkdrop').click();
    await page.locator('.paper-reading-button').click();
    await r.locator('input[type=file]').setInputFiles(await examplePdf());
    await expect(r.getByText(sentence, { exact: true })).toBeVisible();
    await selectPhrase(page, r);
    await button(r, 'Translate').click();
    await expect(r.locator('.reply')).toContainText('另一個結果');
    const request = (await calls())[2];
    expect(request.program).toBe(first.program);
    expect(request.args).toEqual(first.args);
    expect(request.input).toContain('these words = 這幾個字');
    expect(request.input).not.toMatch(/白話|固定術語|secret|confidential/);
    await r.locator('button.switch').click();
    await button(r, 'AI settings').click();
    await expect(r.getByLabel('Gemini model')).toHaveValue('gemini-4-neon-medium');
    await button(r, 'Cancel').click();
    await expect(button(r, 'Translate')).toBeVisible();
    expect(await calls()).toHaveLength(3);
});

test('Sentence retry previews just one sentence, cancel sends nothing, and a manual retranslation bypasses cache', async ({
    page,
}) => {
    const r = await open(page);
    const calls = () =>
        page.evaluate(() => window.fixture.inputs.map((i) => JSON.parse(i.input).message.content));
    await selectPhrase(page, r);
    await button(r, 'Translate').click();
    await button(r, 'Translate').click();
    await expect(button(r, 'Retry with sentence')).toBeVisible();
    const first = (await calls())[0];
    expect(first).toMatch(/選文：these words$/);
    expect(first).not.toMatch(/參考前後文：|confidential|Exactly/);
    await button(r, 'Retry with sentence').click();
    await expect(r.locator('.ai-card blockquote')).toHaveText(sentence);
    await expect(r.locator('.reply')).toContainText('譯文');
    await button(r, 'Cancel').click();
    await button(r, 'Retry with sentence').click();
    expect(await calls()).toHaveLength(1);
    await button(r, 'Send sentence').click();
    await expect(r.getByText('Used sentence context')).toBeVisible();
    const second = (await calls())[1];
    expect(second).toContain('參考前後文：' + sentence);
    expect(second).toMatch(/選文：these words$/);
    expect(second).not.toContain(privateText);
    await page.evaluate(() => (window.fixture.reply = '重新翻譯的答案'));
    await r.locator('.switch').click();
    await expect(r.getByLabel('Include surrounding sentence')).not.toBeChecked();
    await button(r, 'Translate again').click();
    await expect(r.locator('.reply')).toHaveText('重新翻譯的答案');
    expect(await calls()).toEqual([first, second, first]);
});

test('Retry keeps the approved context for the same agent and sending a question twice asks the agent twice', async ({
    page,
}) => {
    const r = await open(page);
    await selectPhrase(page, r);
    await button(r, 'Translate').click();
    await button(r, 'Translate').click();
    await button(r, 'Retry with sentence').click();
    await page.evaluate(() => (window.fixture.fail = true));
    await button(r, 'Send sentence').click();
    await expect(r.locator('.ai-card [role=alert]')).toBeVisible();
    await page.evaluate(() => (window.fixture.fail = false));
    await button(r, 'Retry').click();
    await expect(r.getByText('Used sentence context')).toBeVisible();
    for (const reply of ['第一個回答', '另一個回答']) {
        await button(r, 'Ask').click();
        await r.getByLabel('Ask about the selection').fill('What does this mean?');
        await expect(r.getByLabel('Include surrounding sentence')).not.toBeChecked();
        await page.evaluate((value) => (window.fixture.reply = value), reply);
        await button(r, 'Send question').click();
        await expect(r.locator('.reply')).toHaveText(reply);
    }
    const inputs = await page.evaluate(() => window.fixture.inputs.map((item) => item.input));
    expect(inputs).toHaveLength(5);
    expect(inputs[1]).toContain(sentence);
    expect(inputs[2]).toBe(inputs[1]);
    expect(inputs[3]).not.toContain('參考前後文：');
    expect(inputs[4]).toBe(inputs[3]);
});

test('Optional automatic context is limited to short selections, and Selection only disables context in Ask', async ({
    page,
}) => {
    const r = await open(page);
    const configure = async (mode: string) => {
        await button(r, 'More').click();
        await button(r, 'Settings').click();
        await button(r, 'AI & translation').click();
        await r.getByLabel('Sentence context', { exact: true }).selectOption(mode);
        await button(r, 'Save settings').click();
    };
    await configure('auto');
    await selectPhrase(page, r);
    await button(r, 'Translate').click();
    await expect(r.getByText('Used sentence context')).toBeVisible();
    const input = await page.evaluate(() => window.fixture.inputs[0].input);
    expect(input).toContain(sentence);
    expect(input).not.toContain(privateText);
    await button(r, 'Explain').click();
    await expect(r.locator('.reply.explain')).toContainText('譯文');
    await button(r, 'Translate').click();
    await expect(r.getByText('Used sentence context')).toBeVisible();
    await page.keyboard.press('Escape');
    await select(page, r);
    await button(r, 'Translate').click();
    await expect(r.locator('.reply')).toContainText('譯文');
    expect(await page.evaluate(() => window.fixture.inputs.at(-1)!.input)).not.toContain(
        '參考前後文：',
    );
    await page.keyboard.press('Escape');
    await configure('off');
    await selectPhrase(page, r);
    await button(r, 'Translate').click();
    await expect(r.locator('.reply')).toContainText('譯文');
    await expect(button(r, 'Retry with sentence')).toHaveCount(0);
    expect(await page.evaluate(() => window.fixture.inputs.at(-1)!.input)).not.toContain(
        '參考前後文：',
    );
    await button(r, 'Ask').click();
    await expect(r.locator('.ai-card input[type=checkbox]')).toHaveCount(0);
});

test('Narrow connection settings handle failure, cancellation and switching away without sending paper data', async ({
    page,
}) => {
    await page.setViewportSize({ width: 374, height: 700 });
    const r = await launch(page);
    await button(r, 'Settings').click();
    await button(r, 'AI & translation').click();
    await r.getByLabel('Default service').selectOption('claude');
    await page.evaluate(() => (window.fixture.fail = true));
    await button(r, 'Test connection').click();
    await expect(r.getByRole('alert')).toContainText('Claude Code');
    await page.evaluate(() => {
        window.fixture.fail = false;
        window.fixture.pauseOnRequest = 2;
    });
    await button(r, 'Test connection').click();
    await expect.poll(() => page.evaluate(() => window.fixture.inputs.length)).toBe(2);
    await button(r, 'Stop test').click();
    await expect.poll(() => page.evaluate(() => window.fixture.closed)).toBeGreaterThan(0);
    await r.getByLabel('Default service').selectOption('local');
    await expect(r.getByText('Text stays on this device.', { exact: false })).toBeVisible();
    await expect(r.getByLabel('Gemini model')).toHaveCount(0);
    await expect(r.locator('.modal')).toBeInViewport();
    expect(await r.locator('.settings-body').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
        true,
    );
    await button(r, 'Cancel').click();
    await button(r, 'Settings').click();
    await button(r, 'AI & translation').click();
    await expect(r.getByLabel('Default service')).toHaveValue('agy');
    expect(await page.evaluate(() => window.fixture.inputs.map((i) => i.program))).toEqual([
        'claude',
        'claude',
    ]);
});

test('Only an explicit selection goes to Gemini, and changing the service waits for consent', async ({
    page,
}) => {
    const r = await open(page);
    await page.keyboard.press('t');
    await page.keyboard.press('Shift+t');
    const initialZoom = await r.locator('.zoom').innerText();
    await expect(r.locator('.ai-card, .whole-head, dialog')).toHaveCount(0);
    expect(await page.evaluate(() => window.fixture.inputs)).toHaveLength(0);
    await select(page, r);
    const selectedLine = (await r
        .locator('.textLayer')
        .getByText(sentence, { exact: true })
        .boundingBox())!;
    const bottom = selectedLine.y + selectedLine.height;
    const toolbar = (await r.locator('.selection-bar').boundingBox())!;
    expect(toolbar.y + toolbar.height).toBeLessThan(selectedLine.y);
    await page.keyboard.press('t');
    await expect(r.getByText(/only the selected text/)).toBeVisible();
    expect(await page.evaluate(() => window.fixture.inputs)).toHaveLength(0);
    await button(r, 'Translate').click();
    await expect(r.locator('.reply')).toHaveText('這是測試段落的譯文。');
    expect((await r.locator('.ai-card').boundingBox())!.y).toBeGreaterThan(bottom);
    const first = await page.evaluate(() => window.fixture.inputs[0]);
    expect(first.program).toBe('agy');
    expect(first.args).toContain('gemini-4-neon-low');
    expect(first.args.join(' ')).not.toContain(sentence);
    expect(JSON.parse(first.input).message.content.split('選文：').at(-1)).toBe(sentence);
    expect(first.input).not.toContain(privateText);
    await r.locator('button.switch').click();
    await r.locator('.providers button').filter({ hasText: 'Codex' }).click();
    expect(await page.evaluate(() => window.fixture.inputs)).toHaveLength(1);
    await button(r, 'Translate again').click();
    await expect(button(r, 'Add to notes')).toBeVisible();
    expect(await page.evaluate(() => window.fixture.inputs[1].program)).toBe('codex');
    await button(r, 'Add to notes').click();
    await expect(r.locator('.cm-content')).toContainText('AI translation (Codex)');
    await page.keyboard.press('Escape');
    await button(r, 'Hide notes').click();
    await expect(r.locator('.zoom')).toHaveText(initialZoom);
    await select(page, r, privateText);
    await page.keyboard.press('t');
    await expect(r.locator('.reply')).toHaveText('這是測試段落的譯文。');
    expect(await page.evaluate(() => window.fixture.inputs[2].program)).toBe('codex');
});

test('Interleaved columns keep selection, copy, translation and notes in the intended column', async ({
    page,
}) => {
    const r = await launch(page);
    const pdf = await PDFDocument.create();
    const sheet = pdf.addPage([612, 792]);
    const font = await pdf.embedFont(StandardFonts.TimesRoman);
    const left = [
        'We observed three main effects.',
        'The first was easy to reproduce.',
        'The second required more time.',
        'We verified both findings.',
    ];
    const right = [
        'The sample was collected earlier.',
        'Control data remained private.',
        'A different analysis was needed.',
        'The model is an approximation.',
    ];
    const bold = await pdf.embedFont(StandardFonts.TimesRomanBold);
    const wide = 'This section spans the full width of the page to introduce the next example.';
    // Write across each row so the native DOM range includes the opposite column.
    for (const [i, text] of left.entries()) {
        const y = 680 - 21 * i;
        sheet.drawText(text, { x: 50, y, font, size: 14 });
        // Different fonts make PDF.js split the other lines into separate words.
        if (i === 0) sheet.drawText(right[i], { x: 325, y, font, size: 14 });
        else {
            let x = 325;
            for (const [j, word] of right[i].split(' ').entries()) {
                const typeface = j % 2 ? font : bold;
                sheet.drawText(word, { x, y, font: typeface, size: 14 });
                x += typeface.widthOfTextAtSize(word + ' ', 14);
            }
        }
    }
    sheet.drawText(wide, { x: 50, y: 530, font, size: 14 });
    await r.locator('input[type=file]').setInputFiles({
        name: 'Two columns.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from(await pdf.save()),
    });
    await expect(r.getByText(left[0], { exact: true })).toBeVisible();
    const fromLeft = left.slice(0, 3).join(' ');
    const fromRight = right.slice(0, 3).join(' ');

    await select(page, r, left[0], left[2]);
    await expect(r.locator('.picked')).toHaveCount(3);
    await page.keyboard.press('Control+c');
    expect(await page.evaluate(() => window.fixture.copy)).toBe(fromLeft);
    await button(r, 'Translate').click();
    await button(r, 'Translate').click();
    await expect(r.locator('.reply')).toBeVisible();
    const input = await page.evaluate(() => window.fixture.inputs[0].input);
    expect(JSON.parse(input).message.content.split('選文：').at(-1)).toBe(fromLeft);
    const sheetBox = (await r.locator('.page').boundingBox())!;
    expect((await r.locator('.ai-card').boundingBox())!.x).toBeGreaterThan(
        sheetBox.x + sheetBox.width / 2,
    );
    await button(r, 'Ask').click();
    await r.getByRole('checkbox', { name: 'Include context' }).check();
    await expect(r.locator('blockquote')).toContainText(left[3]);
    await expect(r.locator('blockquote')).not.toContainText(right[0]);
    await page.keyboard.press('Escape');

    await select(page, r, right[0], 'needed.', true);
    const bar = (await r.locator('.selection-bar').boundingBox())!;
    expect(bar.x + bar.width).toBeLessThan(sheetBox.x + sheetBox.width / 2);
    await button(r, 'Copy selection').click();
    expect(await page.evaluate(() => window.fixture.copy)).toBe(fromRight);
    await select(page, r, left[0], right[0]);
    await button(r, 'Copy selection').click();
    expect(await page.evaluate(() => window.fixture.copy)).toBe(left[0] + ' ' + right[0]);
    await select(page, r, wide);
    await button(r, 'Copy selection').click();
    expect(await page.evaluate(() => window.fixture.copy)).toBe(wide);
    await select(page, r, right[0], 'needed.');
    await button(r, 'Add note').click();
    await expect(r.locator('.cm-content')).toContainText(fromRight);
    await expect(r.locator('.cm-content')).not.toContainText(left[1]);
    await expect(r.locator('.mark.yellow')).toHaveCount(3);
    expect(await page.evaluate(() => window.fixture.inputs.length)).toBe(1);
});

test('Small scrolls keep the translation attached. Closing the translation keeps the selected text for notes', async ({
    page,
}) => {
    const r = await open(page);
    await select(page, r);
    await button(r, 'Translate').click();
    await button(r, 'Translate').click();
    await expect(r.locator('.reply')).toBeVisible();
    const card = r.locator('.ai-card');
    const before = (await card.boundingBox())!;
    await r.locator('.pdf-area').evaluate((el) => (el.scrollTop += 38));
    await expect
        .poll(async () => Math.round((await card.boundingBox())?.y ?? -1))
        .toBe(Math.round(before.y) - 38);
    await button(r, 'Close translation').click();
    await expect(r.locator('.ai-card')).toHaveCount(0);
    await button(r, 'Add note').click();
    await expect(r.locator('.cm-content')).toContainText(sentence);
    await page.keyboard.press('Escape');
    await select(page, r, privateText);
    await button(r, 'Translate').click();
    await expect(r.locator('.reply')).toBeVisible();
    await r.locator('.pdf-area').evaluate((el) => (el.scrollTop += 620));
    await expect(card).toHaveCount(0);
    await expect(r.locator('.picked')).toHaveCount(0);
    expect(await page.evaluate(() => window.fixture.inputs)).toHaveLength(2);
});

test('Releasing the mouse over notes keeps only the last PDF selection', async ({ page }) => {
    const r = await open(page);
    await button(r, 'Show notes').click();
    const editor = r.locator('.cm-content');
    await editor.fill('Private notes stay out of the translation.');
    await expect(r.locator('.save-status')).toContainText('Saved locally');
    const line = (await r.locator('.textLayer').getByText(sentence, { exact: true }).boundingBox())!;
    const notes = (await editor.boundingBox())!;
    const y = line.y + line.height / 2;
    await page.mouse.move(line.x + 0.5, y);
    await page.mouse.down();
    await page.mouse.move(line.x + line.width - 0.4, y, { steps: 12 });
    await page.mouse.move(notes.x + 35, y, { steps: 14 });
    await page.mouse.up();
    await expect(r.locator('.selection-bar')).toBeVisible();
    await expect(r.locator('.picked')).toHaveCount(1);
    await button(r, 'Translate').click();
    await button(r, 'Translate').click();
    await expect(r.locator('.reply')).toBeVisible();
    const data = await page.evaluate(() => window.fixture.inputs[0].input);
    expect(JSON.parse(data).message.content.split('選文：').at(-1)).toBe(sentence);
    await button(r, 'Close translation').click();
    await button(r, 'Add note').click();
    await expect(editor).toContainText(sentence);
    await expect(editor).not.toContainText(privateText);
});

test('Changing service after a failed question keeps it for review and does not resend context', async ({
    page,
}) => {
    const r = await open(page);
    await select(page, r);
    await button(r, 'Translate').click();
    await button(r, 'Translate').click();
    await button(r, 'Ask').click();
    const question = 'Why is this distinction important?';
    const field = r.getByLabel('Ask about the selection');
    await field.fill(question);
    await r.getByRole('checkbox', { name: 'Include context' }).check();
    await page.evaluate(() => (window.fixture.fail = true));
    await button(r, 'Send question').click();
    await button(r, 'Change service').click();
    await r.locator('.providers button').filter({ hasText: 'Codex' }).click();
    await button(r, 'Review question').click();
    await expect(field).toHaveValue(question);
    await expect(r.getByRole('checkbox', { name: 'Include context' })).not.toBeChecked();
    expect(await page.evaluate(() => window.fixture.inputs)).toHaveLength(2);
    await page.evaluate(() => (window.fixture.fail = false));
    await button(r, 'Send question').click();
    await expect(button(r, 'Add to notes')).toBeVisible();
    const last = await page.evaluate(() => window.fixture.inputs[2]);
    expect(last.program).toBe('codex');
    expect(last.input).toContain(question);
    expect(last.input).toContain(sentence);
    expect(last.input).not.toContain(privateText);
});

for (const failed of [false, true]) {
    const source = failed ? 'an incomplete response' : 'the previous service’s translation';
    test(`Cancelling a question after switching services never relabels ${source}`, async ({
        page,
    }) => {
        const r = await open(page);
        await select(page, r);
        await button(r, 'Translate').click();
        if (failed) {
            await button(r, 'Change service').click();
            await r.locator('.providers button').filter({ hasText: 'Codex' }).click();
        }
        await button(r, 'Translate').click();
        await button(r, 'Ask').click();
        const field = r.getByLabel('Ask about the selection');
        await field.fill('Can you explain the main result?');
        if (failed) {
            await page.evaluate(() => {
                window.fixture.partial = 'This answer was interrupted';
                window.fixture.fail = true;
            });
            await button(r, 'Send question').click();
            await button(r, 'Change service').click();
        } else await r.locator('button.switch').click();
        await r
            .locator('.providers button')
            .filter({ hasText: failed ? 'Claude Code' : 'Codex' })
            .click();
        await button(r, 'Review question').click();
        await button(r, 'Cancel').click();
        await expect(r.locator('.providers')).toBeVisible();
        await expect(r.locator('.reply')).toHaveCount(0);
        await expect(button(r, 'Add to notes')).toHaveCount(0);
        expect(await page.evaluate(() => window.fixture.inputs)).toHaveLength(failed ? 2 : 1);
    });
}

test('Dragging the PDF scrollbar keeps the active translation', async ({ page }) => {
    const r = await open(page);
    await select(page, r);
    await page.evaluate(() => (window.fixture.pauseOnRequest = 1));
    await button(r, 'Translate').click();
    await button(r, 'Translate').click();
    await expect(button(r, 'Stop')).toBeVisible();
    const view = r.locator('.pdf-area');
    const box = (await view.boundingBox())!;
    const x = box.x + box.width - 4;
    const y = box.y + 24;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 5, { steps: 4 });
    await page.mouse.up();
    await expect.poll(() => view.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await expect(button(r, 'Stop')).toBeVisible();
    expect(await page.evaluate(() => window.fixture.closed)).toBe(0);
    expect(await page.evaluate(() => window.fixture.inputs)).toHaveLength(1);
    await button(r, 'Stop').click();
});

test('Back to Inkdrop saves the draft even if the PDF worker stops responding', async ({ page }) => {
    const r = await open(page);
    await button(r, 'Show notes').click();
    const editor = r.locator('.cm-content');
    await editor.evaluate(() => {
        Worker.prototype.postMessage = () => {};
    });
    await editor.fill('Still saved with a frozen PDF worker.');
    await button(r, 'Back to Inkdrop').click();
    await expect(page.locator('#paper-reading')).toHaveCount(0);
    await page.locator('.paper-reading-button').click();
    await expect(editor).toHaveText('Still saved with a frozen PDF worker.');
});

test('Back to Inkdrop still works if importing the next PDF stalls', async ({ page }) => {
    const r = await open(page);
    await button(r, 'Show notes').click();
    await r.locator('.cm-content').fill('Saved before opening a second paper.');
    await expect(r.locator('.save-status')).toContainText('Saved locally');
    const fileInput = r.locator('input[type=file]');
    await fileInput.evaluate(() => {
        File.prototype.arrayBuffer = () => new Promise<ArrayBuffer>(() => {});
    });
    await fileInput.setInputFiles(await examplePdf('Slow PDF'));
    await expect(r.locator('.pending')).toBeVisible();
    await button(r, 'Back to Inkdrop').click();
    await expect(page.locator('#paper-reading')).toHaveCount(0);
    await page.getByRole('button', { name: 'Papers' }).click();
    await expect(r.locator('.cm-content')).toHaveText('Saved before opening a second paper.');
});

test('Opening, highlighting, typing and reopening keep the original position and note', async ({
    page,
}) => {
    const r = await open(page);
    await select(page, r);
    await page.keyboard.press('n');
    await expect(r.locator('.cm-content')).toBeFocused();
    await page.keyboard.insertText('## 讀者想法\n不要自動送出。');
    await expect(r.locator('.editor')).toContainText('讀者想法');
    await expect(r.locator('.mark.yellow')).toHaveCount(1);
    const from = await r.locator('.mark').evaluate((el) => el.getBoundingClientRect().y);
    await page.keyboard.press('Escape');
    await goTo(page, r, 2);
    await button(r, 'Back to Inkdrop').click();
    await expect(page.locator('#paper-reading')).toHaveCount(0);
    await page.locator('.paper-reading-button').click();
    await expect(r.getByLabel('Go to page')).toHaveValue('2');
    await expect(r.locator('.editor')).toContainText('不要自動送出');
    expect(await page.evaluate(() => window.fixture.db)).toEqual({});
    await r.locator('.page-label').click();
    await expect(r.getByLabel('Go to page')).toHaveValue('1');
    await expect(r.locator('.mark')).toBeInViewport();
    await button(r, 'Back to page 2').click();
    await expect(r.getByLabel('Go to page')).toHaveValue('2');
    await goTo(page, r, 1);
    await expect
        .poll(() =>
            r.locator('.mark').evaluate((el, y) => Math.abs(el.getBoundingClientRect().y - y), from),
        )
        .toBeLessThan(2);
    const mark = await r.locator('.mark').boundingBox();
    await page.mouse.click(mark!.x + 8, mark!.y + 6);
    await button(r, 'Green highlighter').click();
    await expect(r.locator('.mark.green')).toHaveCount(1);
    await page.keyboard.press('Control+z');
    await expect(r.locator('.mark.yellow')).toHaveCount(1);
    await page.keyboard.press('Control+y');
    await expect(r.locator('.mark.green')).toHaveCount(1);
});

test('Writing is deliberate, conflicting versions can be kept separately and page links reopen the PDF', async ({
    page,
}) => {
    const r = await open(page);
    await select(page, r);
    await button(r, 'Add note').click();
    await expect(r.locator('.cm-content')).toBeFocused();
    await page.keyboard.insertText('First idea.');
    await button(r, 'Send to Inkdrop').click();
    await expect(r.getByLabel('Notebook', { exact: true })).toHaveValue('new-papers');
    await expect(button(r, 'Create note')).toBeEnabled();
    await r.getByLabel('Notebook', { exact: true }).selectOption({ label: '研究 / 閱讀' });
    await button(r, 'Create note').click();
    await expect(r.locator('.save-status')).toContainText('In Inkdrop');
    const stored = await page.evaluate(() => window.fixture.db['note:1']);
    expect(stored.bookId).toBe('book:2');
    expect(stored.body).toContain(sentence);
    expect(stored.body).not.toContain(privateText);
    expect(stored.share).toBe('private');
    await r.locator('.cm-content').click();
    await page.keyboard.press('Control+End');
    await page.keyboard.insertText(' Local change.');
    await page.evaluate(() =>
        Object.assign(window.fixture.db['note:1'], { body: 'Separate remote edits', _rev: 'new-rev' }),
    );
    await button(r, 'Review changes').click();
    await expect(r.locator('.versions')).toContainText('Separate remote edits');
    await expect(r.locator('.versions')).toContainText('Local change.');
    await expect(button(r, 'Update note')).toHaveCount(0);
    await button(r, 'Save as new note').click();
    await button(r, 'Create note').click();
    await expect(r.locator('dialog')).toHaveCount(0);
    const db = await page.evaluate(() => window.fixture.db);
    expect(db['note:1'].body).toBe('Separate remote edits');
    expect(db['note:2'].body).toContain('Local change.');
    await button(r, 'Back to Inkdrop').click();
    await page
        .locator('#citation')
        .evaluate(
            (a, href) => a.setAttribute('href', href),
            /\((#paper-[a-f\d-]+)\)/.exec(stored.body)![1],
        );
    await page.locator('#citation').click();
    await expect(r.locator('.mark')).toBeInViewport();
});

test('Whole translation is manual and resumes only missing pages across sessions', async ({ page }) => {
    const r = await open(page);
    const calls = () =>
        page.evaluate(() => window.fixture.inputs.map((v) => JSON.parse(v.input).message.content));
    await button(r, 'More').click();
    await button(r, 'Translate entire paper…').click();
    await expect(r.locator('dialog')).toContainText('4 pages');
    await expect(r.locator('dialog')).toContainText('sent page by page');
    expect(await calls()).toEqual([]);
    await page.evaluate(() => (window.fixture.pauseOnRequest = 2));
    await button(r, 'Start translation').click();
    await expect.poll(calls).toHaveLength(2);
    await button(r, 'Stop').click();
    await expect(r.locator('.whole-head')).toContainText('Paused · 1 / 4');
    await expect.poll(() => page.evaluate(() => window.fixture.closed)).toBeGreaterThan(0);
    await button(r, 'Back to Inkdrop').click();
    await expect(page.locator('#paper-reading')).toHaveCount(0);
    await page.locator('.paper-reading-button').click();
    await expect(r.locator('.whole-head')).toContainText('Paused · 1 / 4');
    expect(await calls()).toHaveLength(2);
    await button(r, 'Resume').click();
    await expect(r.locator('.whole-head')).toContainText('Complete · 4 / 4');
    const sent = await calls();
    expect(sent).toHaveLength(4);
    expect(sent.filter((s: string) => s.includes(sentence))).toHaveLength(1);
    expect(sent[2]).toContain('second page');
    expect(sent[3]).toContain('third page');
    await expect(r.locator('.whole-options')).toContainText('1 page without text');
    await button(r, 'Export translation').click();
    const exported = await page.evaluate(() => window.fixture.files[0].text);
    expect(exported).toContain('Page 3');
    expect(exported).toContain('測試段落的譯文');
    await button(r, 'Back to notes').click();
    await expect(r.locator('.cm-content')).not.toContainText('測試段落的譯文');
    expect(await page.evaluate(() => window.fixture.db)).toEqual({});
});

test('Search, continuous marking, region mode and narrow notes work without shrinking text', async ({
    page,
}) => {
    await page.setViewportSize({ width: 840, height: 720 });
    const r = await open(page);
    await page.keyboard.press('Control+f');
    await r.getByRole('textbox', { name: 'Find in paper' }).fill('observation');
    await expect(r.locator('.find small')).toHaveText('1 / 1');
    await expect(r.getByLabel('Go to page')).toHaveValue('2');
    await page.keyboard.press('Escape');
    await goTo(page, r, 1);
    await page.keyboard.press('h');
    await expect(button(r, 'Turn off highlighter')).toBeVisible();
    const pos = (await r.getByText(sentence, { exact: true }).boundingBox())!;
    await page.mouse.move(pos.x + 2, pos.y + 6);
    await page.mouse.down();
    await page.mouse.move(pos.x + pos.width - 1, pos.y + 6, { steps: 12 });
    await page.mouse.up();
    await expect(r.locator('.mark')).toHaveCount(1);
    await expect(r.locator('.float')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.keyboard.press('r');
    await page.mouse.move(180, 320);
    await page.mouse.down();
    await page.mouse.move(380, 404, { steps: 6 });
    await page.mouse.up();
    await expect(button(r, 'Translate')).toHaveCount(0);
    const width = (await r.locator('.page').first().boundingBox())!.width;
    await button(r, 'Add note').click();
    await expect(r.locator('.editor')).toContainText('Figure or equation');
    await expect(r.locator('.region')).toHaveCount(1);
    expect((await r.locator('.page').first().boundingBox())!.width).toBe(width);
    await button(r, 'Highlights 2').click();
    await expect(r.locator('.excerpt')).toHaveCount(2);
    await button(r, 'Add remaining quotes to notes').click();
    await expect(r.locator('.page-label')).toHaveCount(2);
    const handle = r.getByRole('separator', { name: 'Resize notes' });
    await expect(handle).toHaveAttribute('aria-orientation', 'horizontal');
    const edge = (await handle.boundingBox())!;
    await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2);
    await page.mouse.down();
    await page.mouse.move(edge.x + edge.width / 2, edge.y - 78, { steps: 5 });
    await page.mouse.up();
    await expect.poll(async () => (await handle.boundingBox())!.y).toBeLessThan(edge.y - 52);
    expect((await r.locator('.page').first().boundingBox())!.width).toBe(width);
    await page.setViewportSize({ width: 400, height: 720 });
    await button(r, 'Find in paper').click();
    await r.getByRole('textbox', { name: 'Find in paper' }).fill(sentence);
    await expect(r.locator('.find small')).toHaveText('1 / 1');
    await expect(r.locator('.find')).toBeInViewport({ ratio: 1 });
    await button(r, 'Next match').click();
    await button(r, 'Previous match').click();
    await button(r, 'Close search').click();
    await expect(r.locator('.find')).toHaveCount(0);
});

test('Shift T and the arrow open a chooser without sending. Context must be checked explicitly each time.', async ({
    page,
}) => {
    const r = await open(page);
    await select(page, r);
    await page.keyboard.press('Shift+t');
    await expect(r.locator('.providers')).toBeVisible();
    const context = r.getByRole('checkbox', { name: 'Include context' });
    await expect(context).not.toBeChecked();
    await context.check();
    await expect(r.locator('blockquote')).toContainText('confidential');
    expect(await page.evaluate(() => window.fixture.inputs)).toHaveLength(0);
    await button(r, 'Send selection and context').click();
    await expect(r.locator('.reply')).toContainText('譯文');
    expect(await page.evaluate(() => window.fixture.inputs[0].input)).toContain('confidential');
    await page.keyboard.press('Escape');
    await select(page, r);
    await button(r, 'Translation service').click();
    await expect(context).not.toBeChecked();
    expect(await page.evaluate(() => window.fixture.inputs)).toHaveLength(1);
    await r.locator('.providers button').filter({ hasText: 'Claude Code' }).click();
    await page.evaluate(() => (window.fixture.fail = true));
    await button(r, 'Translate').click();
    await expect(r.locator('.ai-card .warning')).toContainText('Claude Code');
    expect(await page.evaluate(() => window.fixture.inputs[1].input)).not.toContain(privateText);
    await page.evaluate(() => (window.fixture.fail = false));
    await button(r, 'Retry').click();
    await expect(r.locator('.reply')).toContainText('譯文');
    expect(await page.evaluate(() => window.fixture.inputs.map((i) => i.program))).toEqual([
        'agy',
        'claude',
        'claude',
    ]);
    await button(r, 'Ask').click();
    await r.getByLabel('Ask about the selection').fill('取消的問題');
    await context.check();
    await button(r, 'Cancel').click();
    await button(r, 'Explain').click();
    await expect(r.locator('.reply')).toContainText('譯文');
    const explanation = await page.evaluate(() => window.fixture.inputs.at(-1)!.input);
    expect(explanation).toContain(sentence);
    expect(explanation).not.toContain(privateText);
    expect(explanation).not.toContain('取消的問題');
    await button(r, 'Ask').click();
    await expect(context).not.toBeChecked();
    await r.getByLabel('Ask about the selection').fill('這是什麼假設？');
    await button(r, 'Send question').click();
    await expect(r.locator('.reply')).toContainText('譯文');
    const last = await page.evaluate(() => window.fixture.inputs.at(-1)!.input);
    expect(last).toContain('這是什麼假設？');
    expect(last).not.toContain(privateText);
    await button(r, 'Ask').click();
    await context.check();
    await r.getByLabel('Ask about the selection').fill('跟下一句有什麼關係？');
    await r.getByLabel('Ask about the selection').press('Enter');
    await expect(r.locator('.reply')).toContainText('譯文');
    const withContext = await page.evaluate(() => window.fixture.inputs.at(-1)!.input);
    expect(withContext).toContain(privateText);
    expect(withContext).toContain('跟下一句有什麼關係？');
});

async function blockLocalWrites(r: FrameLocator, abort = false) {
    await r.locator('.cm-content').evaluate((_, abort) => {
        const put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function (...args: Parameters<typeof put>) {
            if (this.name !== 'papers' || sessionStorage.getItem('retry')) return put.apply(this, args);
            if (!abort) throw new DOMException('Quota', 'QuotaExceededError');
            const request = put.apply(this, args);
            this.transaction.abort();
            return request;
        };
    }, abort);
}

test('A failed save offers a safe exit and a Markdown backup without losing the previous version', async ({
    page,
}) => {
    const r = await open(page);
    await button(r, 'Show notes').click();
    const editor = r.locator('.cm-content');
    await editor.fill('Last saved version.');
    await expect(r.locator('.save-status')).toContainText('Saved locally');
    await blockLocalWrites(r);
    await editor.fill('Unsaved edits.');
    await expect(r.locator('.inline-error')).toBeVisible();
    await button(r, 'Back to Inkdrop').click();
    const modal = r.getByRole('dialog', { name: 'Close without saving?' });
    await expect(modal.getByRole('button', { name: 'Keep open' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(editor).toHaveText('Unsaved edits.');
    await page.setViewportSize({ width: 440, height: 720 });
    await page.keyboard.press('Control+Alt+p');
    await expect(modal).toBeVisible();
    await expect(button(r, 'Keep open')).toBeFocused();
    await expect(button(r, 'Keep open')).toHaveCSS('outline-style', 'solid');
    const backup = modal.getByRole('button', { name: 'Export backup…' });
    const original = (await backup.boundingBox())!;
    const discard = (await button(r, 'Discard unsaved changes').boundingBox())!;
    expect(discard.y - original.y - original.height).toBeGreaterThanOrEqual(16);
    await page.evaluate(() => (window.fixture.exportResult = 'pending'));
    await backup.click();
    await expect(backup).toBeDisabled();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(modal).toBeVisible();
    await page.evaluate(() => window.fixture.cancelExport!());
    await expect(button(r, 'Keep open')).toBeFocused();
    await expect(modal.getByRole('status')).toHaveCount(0);
    await page.evaluate(() => (window.fixture.exportResult = 'fail'));
    await backup.click();
    await expect(modal.getByRole('alert')).toContainText('Backup failed');
    expect(await backup.boundingBox()).toEqual(original);
    expect(await page.evaluate(() => window.fixture.files)).toHaveLength(0);
    await page.evaluate(() => (window.fixture.exportResult = 'success'));
    await backup.click();
    await expect(modal.getByRole('status')).toContainText('Backup exported');
    expect(await page.evaluate(() => window.fixture.files[0].text)).toContain('Unsaved edits.');
    expect(await backup.boundingBox()).toEqual(original);
    await page.mouse.click(original.x + original.width / 2, original.y + original.height / 2);
    await expect.poll(() => page.evaluate(() => window.fixture.files.length)).toBe(2);
    await expect(modal).toBeVisible();
    await expect(button(r, 'Keep open')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(backup).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(button(r, 'Keep open')).toBeFocused();
    await button(r, 'Discard unsaved changes').click();
    await expect(page.locator('#paper-reading')).toHaveCount(0);
    await page.getByRole('button', { name: 'Papers' }).click();
    await expect(editor).toHaveText('Last saved version.');
});

test('A stale draft can be closed without overwriting changes saved in another window', async ({
    page,
}) => {
    const r = await open(page);
    await button(r, 'Show notes').click();
    const editor = r.locator('.cm-content');
    await editor.fill('First version.');
    await expect(r.locator('.save-status')).toContainText('Saved locally');
    await editor.evaluate(
        () =>
            new Promise<void>((resolve, reject) => {
                const open = indexedDB.open('paper-reading');
                open.onerror = () => reject(open.error);
                open.onsuccess = () => {
                    const db = open.result;
                    const tx = db.transaction('papers', 'readwrite');
                    const store = tx.objectStore('papers');
                    const latest = store.getAll();
                    latest.onsuccess = () => {
                        const paper = latest.result[0];
                        store.put({ ...paper, version: paper.version + 1, body: 'Newer version.' });
                    };
                    tx.oncomplete = () => {
                        db.close();
                        resolve();
                    };
                    tx.onabort = () => reject(tx.error);
                };
            }),
    );
    await editor.fill('Unsynced version.');
    await expect(r.locator('.inline-error')).toContainText('another window');
    await button(r, 'Back to Inkdrop').click();
    await expect(r.locator('dialog')).toContainText('Nothing was overwritten');
    await button(r, 'Discard unsaved changes').click();
    await expect(page.locator('#paper-reading')).toHaveCount(0);
    await page.locator('.paper-reading-button').click();
    await expect(editor).toHaveText('Newer version.');
});

test('An unresponsive local save does not trap the reader', async ({ page }) => {
    const r = await open(page);
    await button(r, 'Show notes').click();
    const editor = r.locator('.cm-content');
    await expect(r.locator('.save-status')).toContainText('Saved locally');
    await editor.evaluate(() => {
        const put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function (...args: Parameters<typeof put>) {
            if (this.name !== 'papers') return put.apply(this, args);
            const pending = this.get('unresponsive');
            pending.onsuccess = (event) => event.stopImmediatePropagation();
            return pending;
        };
    });
    await editor.fill('Pending change.');
    await button(r, 'Back to Inkdrop').click();
    await expect(button(r, 'Keep open')).toBeFocused({ timeout: 8000 });
    await expect(r.locator('dialog')).toContainText('Still saving');
    await button(r, 'Close anyway').click();
    await expect(page.locator('#paper-reading')).toHaveCount(0);
});

test('A local write failure never remounts a scrolled editor or destroys the selection', async ({
    page,
}) => {
    const r = await open(page);
    await button(r, 'Show notes').click();
    const editor = r.locator('.editor .cm-content');
    await expect(editor).toBeFocused();
    await page.keyboard.insertText(Array.from({ length: 200 }, (_, i) => 'Line ' + i).join('\n'));
    await page.keyboard.press('Control+Home');
    for (let i = 0; i < 3; i++) await page.keyboard.press('PageDown');
    await expect
        .poll(() => r.locator('.cm-scroller').evaluate((el) => el.scrollTop))
        .toBeGreaterThan(400);
    const state = () =>
        editor.evaluate((el) => ({
            text: el.textContent,
            top: el.parentElement!.scrollTop,
            focus: document.activeElement === el,
            offset: getSelection()!.focusOffset,
        }));
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await blockLocalWrites(r, true);
    await page.keyboard.insertText('測試儲存');
    await expect(r.locator('.inline-error')).toBeVisible();
    const before = await state();
    expect(before.text).toContain('測試儲存');
    expect(before.focus).toBe(true);
    await editor.evaluate(() => sessionStorage.setItem('retry', '1'));
    await button(r, 'Retry').click();
    await expect(r.locator('.inline-error')).toHaveCount(0);
    const after = await state();
    expect(after.top).toBe(before.top);
    expect(after.offset).toBe(before.offset);
    expect(after.focus).toEqual(true);
    await button(r, 'More').click();
    await button(r, 'Export Markdown').click();
    const saved = await page.evaluate(() => window.fixture.files[0].text);
    expect(saved).toContain('測試儲存');
    expect(saved).toContain('Line 199');
    expect(errors).toEqual([]);
});
test('Importing remote changes leaves a durable backup and a single undo step', async ({ page }) => {
    const r = await open(page);
    await button(r, 'Show notes').click();
    await expect(r.locator('.cm-content')).toBeFocused();
    await page.keyboard.insertText('Keep this first draft.');
    await button(r, 'Send to Inkdrop').click();
    await r.getByLabel('Notebook', { exact: true }).selectOption('book:1');
    await button(r, 'Create note').click();
    await expect(button(r, 'Open note in Inkdrop')).toBeVisible();
    await expect(button(r, 'Review changes')).toHaveCount(0);
    await page.evaluate(() => {
        window.fixture.db['note:1'].body = 'Another draft.';
        window.fixture.notify('note:1');
    });
    await button(r, 'Review changes').click();
    await expect(r.locator('.versions mark').first()).toContainText('Keep this first draft.');
    await button(r, 'Load Inkdrop version').click();
    await expect(r.locator('.cm-content')).toContainText('Another draft.');
    await r.locator('.cm-content').click();
    await page.keyboard.press('Control+z');
    await expect(r.locator('.cm-content')).toContainText('Keep this first draft.');
    await button(r, 'Back to Inkdrop').click();
    await page.locator('.paper-reading-button').click();
    await button(r, 'More').click();
    await button(r, 'Export draft backup').click();
    expect(await page.evaluate(() => window.fixture.files[0].text)).toBe('Keep this first draft.');
    expect(await page.evaluate(() => window.fixture.db['note:1'].body)).toBe('Another draft.');
});

test('Invalid input and a damaged PDF do not replace the open paper', async ({ page }) => {
    const r = await open(page);
    const input = r.locator('input[type=file]');
    for (const [name, body] of [
        ['report.txt', 'Read me'],
        ['wrong.pdf', 'Not a PDF'],
        ['broken.pdf', '%PDF-1.4 broken xref'],
    ]) {
        await input.setInputFiles({ name, mimeType: 'application/pdf', buffer: Buffer.from(body) });
        await expect(r.getByRole('alert')).toContainText('PDF');
        await button(r, 'Dismiss error').click();
        await expect(r.getByText(sentence, { exact: true })).toBeVisible();
    }
    await page.keyboard.press('f');
    await expect(r.locator('.focus')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(r.locator('.focus')).toHaveCount(0);
});
test('Connecting an existing open note is local until an explicit update. Removing the last paper preserves Inkdrop.', async ({
    page,
}) => {
    const r = await launch(page);
    await button(r, 'Back to Inkdrop').click();
    const existing = Array.from({ length: 40 }, (_, i) => 'Existing content. Line ' + i).join('\n');
    await page.evaluate((body) => {
        window.fixture.db['note:one'] = {
            _id: 'note:one',
            title: 'Existing research',
            body,
            share: 'private',
            bookId: 'book:2',
            _rev: 'first',
        };
        window.fixture.editing = { _id: 'note:one', body };
    }, existing);
    await page.locator('.paper-reading-button').click();
    await button(r, 'Choose PDF').waitFor();
    await r.locator('input[type=file]').setInputFiles(await examplePdf());
    await button(r, 'Show notes').click();
    await expect(r.locator('.cm-content')).toBeFocused();
    await button(r, 'Link current note…').click();
    await expect(button(r, 'Load locally')).toBeEnabled();
    await expect(r.locator('dialog')).not.toContainText('Append');
    await button(r, 'Cancel').click();
    await r.locator('.cm-content').click();
    await page.keyboard.insertText('Add this after.');
    await button(r, 'Send to Inkdrop').click();
    await button(r, 'Link current note…').click();
    await expect(r.locator('.existing-note')).toHaveText(existing);
    await button(r, 'Merge locally').click();
    await expect(r.locator('.cm-content')).toContainText('Add this after.');
    await expect(r.locator('.cm-content')).toContainText('Existing content.');
    expect(await page.evaluate(() => window.fixture.db['note:one'].body)).toBe(existing);
    await button(r, 'Review changes').click();
    await expect(r.locator('.versions mark').first()).toContainText('Add this after.');
    await expect(r.locator('.versions mark').first()).not.toContainText('Existing content.');
    const row = r.locator('.version-pair').filter({ hasText: 'Existing content.' });
    await expect(row.locator('pre')).toHaveCount(2);
    const grid = r.getByRole('region', { name: 'Note differences' });
    await expect.poll(() => grid.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    const tops = () =>
        row
            .locator('pre')
            .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().top));
    const before = await tops();
    expect(before[0]).toBe(before[1]);
    await grid.evaluate((el) => (el.scrollTop = 0));
    const after = await tops();
    expect(after[0]).toBe(after[1]);
    expect(after[0]).toBeGreaterThan(before[0]);
    await button(r, 'Update note').click();
    await expect(r.locator('dialog')).toHaveCount(0);
    const stored = await page.evaluate(() => window.fixture.db['note:one'].body);
    expect(stored).toBe(existing + '\n\nAdd this after.');
    await r.locator('.cm-content').click();
    await page.keyboard.press('Control+End');
    await page.keyboard.insertText(' Pending.');
    await button(r, 'Recent papers').click();
    await button(r, 'Remove local copy…').click();
    await expect(button(r, 'Cancel')).toBeFocused();
    await button(r, 'Export notes').click();
    expect(await page.evaluate(() => window.fixture.files[0].text)).toContain('Pending.');
    await button(r, 'Remove copy').click();
    await expect(button(r, 'Choose PDF')).toBeEnabled();
    await button(r, 'Back to Inkdrop').click();
    await page.locator('.paper-reading-button').click();
    await expect(button(r, 'Choose PDF')).toBeEnabled();
    expect(await page.evaluate(() => window.fixture.db['note:one'].body)).toBe(stored);
});
test('A dropped PDF can be marked and reopened after deleting the original test fixture', async ({
    page,
}, info) => {
    const { writeFile, unlink } = await import('node:fs/promises');
    const r = await launch(page);
    const fixture = await examplePdf('A movable document');
    const path = info.outputPath('movable.pdf');
    await writeFile(path, fixture.buffer);
    await r.locator('input[type=file]').evaluate((input) =>
        input.addEventListener(
            'change',
            (e) => {
                e.stopImmediatePropagation();
                const dataTransfer = new DataTransfer();
                dataTransfer.items.add((input as HTMLInputElement).files![0]);
                document
                    .querySelector('main')!
                    .dispatchEvent(
                        new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }),
                    );
            },
            { once: true, capture: true },
        ),
    );
    await r.locator('input[type=file]').setInputFiles(path);
    await expect(r.getByText(sentence, { exact: true })).toBeVisible();
    await select(page, r);
    await page.keyboard.press('3');
    await expect(r.locator('.mark.blue')).toHaveCount(1);
    await button(r, 'Back to Inkdrop').click();
    await expect(page.locator('#paper-reading')).toHaveCount(0);
    await unlink(path);
    await page.locator('.paper-reading-button').click();
    await expect(r.locator('.mark.blue')).toHaveCount(1);
    await expect(r.getByText(sentence, { exact: true })).toBeVisible();
});

test('Middle drag pans a zoomed PDF, releases outside it, and leaves left drag for selection', async ({
    page,
}) => {
    const r = await open(page, true, true);
    await r.locator('.zoom').click();
    await button(r, '200%').click();
    const pdf = r.locator('.pdf-area');
    const area = (await pdf.boundingBox())!;
    const x = area.x + area.width * 0.7,
        y = area.y + area.height * 0.6;
    const position = () => pdf.evaluate((el) => [el.scrollLeft, el.scrollTop]);
    await page.mouse.move(x, y);
    await page.mouse.down({ button: 'middle' });
    await page.mouse.move(x - 140, y - 105, { steps: 5 });
    await expect.poll(position).toEqual([140, 105]);
    await page.mouse.move(area.x - 45, y - 120, { steps: 5 });
    await page.mouse.up({ button: 'middle' });
    await expect(pdf).not.toHaveClass(/panning/);
    const at = await position();
    expect(at[0]).toBeGreaterThan(140);
    await page.mouse.move(x, y, { steps: 3 });
    expect(await position()).toEqual(at);
    await expect(r.locator('.selection-bar')).toHaveCount(0);
    await button(r, 'More').click();
    await button(r, 'Hand tool').click();
    await page.mouse.move(x - 100, y - 100);
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 5 });
    await page.mouse.up();
    await expect.poll(position).toEqual([at[0] - 100, at[1] - 100]);
    await button(r, 'Turn off hand tool').click();
    await r.locator('.zoom').click();
    await button(r, 'Fit width').click();
    await select(page, r);
    await button(r, 'Yellow highlighter').click();
    await expect(r.locator('.selection-bar')).toHaveCount(0);
});

test('The native dock resizes, swaps sides, stacks when narrow and restores without reloading the PDF', async ({
    page,
}) => {
    const r = await open(page, true, true);
    const shell = page.locator('#paper-reading');
    const native = page.locator('.editor-layout');
    const grip = page.getByRole('separator', { name: 'Resize paper' });
    const before = (await shell.boundingBox())!;
    await expect(shell).toHaveAttribute('data-side', 'right');
    expect(await shell.evaluate((el) => el.matches(':modal'))).toBe(false);
    expect(before.x).toBeCloseTo((await native.boundingBox())!.width, 0);
    const editor = native.locator('.cm-content');
    await editor.press('End');
    await page.keyboard.insertText(' Added while reading.');
    await expect(editor).toContainText('Added while reading.');
    const resize = async (offset: number) => {
        const handle = (await grip.boundingBox())!;
        await page.mouse.move(handle.x + 3, handle.y + 100);
        await page.mouse.down();
        await page.mouse.move(handle.x + 3 + offset, handle.y + 100, { steps: 5 });
        await page.mouse.up();
    };
    await resize(120);
    await expect
        .poll(async () => (await shell.boundingBox())!.width)
        .toBeCloseTo(before.width - 120, 0);
    await button(r, 'More').click();
    await button(r, 'Swap sides').click();
    await expect(shell).toHaveAttribute('data-side', 'left');
    expect((await shell.boundingBox())!.x).toBe(0);
    expect((await native.boundingBox())!.x).toBeCloseTo(before.width - 120, 0);
    await button(r, 'Expand reader').click();
    await expect.poll(() => shell.evaluate((el) => el.matches(':modal'))).toBe(true);
    await expect(button(r, 'Restore window')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect.poll(() => shell.evaluate((el) => el.matches(':modal'))).toBe(false);
    await expect(editor).toContainText('Added while reading.');
    await page.setViewportSize({ width: 620, height: 840 });
    await expect(grip).toHaveAttribute('aria-orientation', 'horizontal');
    await expect.poll(async () => (await shell.boundingBox())!.width).toBe(620);
    await expect(shell).toHaveAttribute('data-side', 'top');
    expect((await native.boundingBox())!.y).toBeCloseTo((await shell.boundingBox())!.height, 0);
    await button(r, 'More').click();
    await button(r, 'Swap sides').click();
    await expect(shell).toHaveAttribute('data-side', 'bottom');
    expect((await shell.boundingBox())!.y).toBeCloseTo((await native.boundingBox())!.height, 0);
    expect((await shell.boundingBox())!.height).toBeGreaterThan(230);
    await button(r, 'More').click();
    await button(r, 'Swap sides').click();
    await page.setViewportSize({ width: 1366, height: 768 });
    await expect
        .poll(async () => (await shell.boundingBox())!.width)
        .toBeCloseTo(before.width - 120, 0);
    await button(r, 'Back to Inkdrop').click();
    await expect(shell).toHaveCount(0);
    expect((await native.boundingBox())!.width).toBe(1366);
    await page.locator('.paper-reading-button').click();
    await expect(r.getByText(sentence, { exact: true })).toBeVisible();
    await expect(shell).toHaveAttribute('data-side', 'left');
    await expect
        .poll(async () => (await shell.boundingBox())!.width)
        .toBeCloseTo(before.width - 120, 0);
    await grip.dblclick();
    await expect.poll(async () => (await shell.boundingBox())!.width).toBeCloseTo(before.width, 0);
});

test('Docked Add note saves to Papers without changing the native editor, and current-note inserts are explicit and undoable', async ({
    page,
}) => {
    const r = await open(page, true, true);
    const native = page.locator('.editor-layout .cm-content');
    await native.press('Home');
    for (let i = 0; i < 14; ++i) await page.keyboard.press('ArrowRight');
    await select(page, r);
    await button(r, 'Add note').click();
    await expect(r.getByRole('status')).toContainText('Saved to paper note');
    const body = await page.evaluate(() => Object.values(window.fixture.db)[0]);
    expect(body.body).toContain(sentence);
    expect(body.bookId).toBe('book:3');
    await expect(native).toHaveText('First thought. Last thought.');
    await expect(r.locator('aside')).toBeHidden();
    await button(r, 'Open').click();
    expect(await page.evaluate(() => window.fixture.opened)).toBe(body._id);
    await expect(r.locator('.pdf-area')).toBeVisible();
    await select(page, r, privateText);
    await button(r, 'Note destination').click();
    await r.getByRole('button', { name: /Current note Append to Research ideas/ }).click();
    await expect(native).toContainText(privateText);
    const inserted = await page.evaluate(() => window.fixture.editing!.body);
    expect(inserted).toMatch(
        /^First thought\. Last thought\.\n\n> \[p\. 1\]\(#paper-.*\) The confidential appendix must remain local\.\n\n$/,
    );
    expect(await page.evaluate(() => Object.values(window.fixture.db)[0].body)).toBe(body.body);
    await expect(r.locator('.pdf-area')).toBeFocused();
    await page.keyboard.press('h');
    await expect(button(r, 'Turn off highlighter')).toBeVisible();
    await page.keyboard.press('h');
    await expect(r.getByRole('status')).toContainText('Research ideas');
    await button(r, 'Undo').click();
    await expect(native).toHaveText('First thought. Last thought.');
    await expect(r.locator('.pdf-area')).toBeFocused();
    await goTo(page, r, 2);
    await page
        .locator('#citation')
        .evaluate((a, href) => a.setAttribute('href', href), body.body.match(/#paper-[\da-f-]+/)![0]);
    await page.locator('#citation').click();
    await expect(r.getByLabel('Go to page')).toHaveValue('1');
    await expect(page.locator('#paper-reading')).toHaveCount(1);
});

test('An outdated or unavailable current note never receives a quote', async ({ page }) => {
    const r = await open(page, true, true);
    await select(page, r);
    await button(r, 'Note destination').click();
    await page.locator('.editor-layout .cm-content').click();
    await expect(r.locator('.quote-choices')).toHaveCount(0);
    await button(r, 'Note destination').click();
    await page.evaluate(() => (window.fixture.editing!._id = 'note:new'));
    await r.getByRole('button', { name: /Current note/ }).click();
    await expect(r.getByRole('alert')).toContainText('note changed');
    await expect(page.locator('.editor-layout .cm-content')).toHaveText('First thought. Last thought.');
    await button(r, 'Dismiss error').click();
    await page.evaluate(() => (window.fixture.editing = undefined));
    await select(page, r);
    await button(r, 'Note destination').click();
    await expect(r.getByRole('button', { name: /Current note/ })).toBeDisabled();
    expect(await page.evaluate(() => window.fixture.db)).toEqual({});
});

test('Fit text centers the current page text, Ctrl-wheel holds the pointer and Fit width resets the view', async ({
    page,
}) => {
    await page.setViewportSize({ width: 1024, height: 850 });
    const r = await open(page, true, true);
    const pdf = r.locator('.pdf-area');
    const surface = r.locator('.page').first();
    await surface.locator('.textLayer').evaluate((el) => {
        const tag = document.createElement('span');
        tag.className = 'markedContent';
        tag.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;overflow:hidden';
        tag.textContent = 'tag';
        el.append(tag);
    });
    const view = (await pdf.boundingBox())!;
    const zoom = r.locator('.zoom');
    await zoom.click();
    await button(r, 'Fit text').click();
    await expect.poll(() => pdf.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    const first = r.getByText(sentence, { exact: true }).first();
    const box = (await first.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(view.x + 5);
    expect(box.x + box.width).toBeLessThanOrEqual(view.x + view.width);
    const x = box.x + box.width * 0.6,
        y = box.y + box.height / 2;
    const normalized = async () => {
        const rect = (await surface.boundingBox())!;
        return [(x - rect.x) / rect.width, (y - rect.y) / rect.height];
    };
    const prev = await normalized();
    const original = await zoom.innerText();
    await page.setViewportSize({ width: 880, height: 850 });
    await expect(zoom).not.toHaveText(original);
    await page.setViewportSize({ width: 1024, height: 850 });
    await expect(zoom).toHaveText(original);
    await page.mouse.move(x, y);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -90);
    await page.keyboard.up('Control');
    await expect(zoom).not.toHaveText(original);
    const next = await normalized();
    expect(Math.abs(prev[0] - next[0])).toBeLessThan(0.003);
    expect(Math.abs(prev[1] - next[1])).toBeLessThan(0.003);
    await zoom.click();
    await button(r, 'Fit width').click();
    await expect.poll(() => pdf.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    await goTo(page, r, 4);
    await zoom.click();
    await button(r, 'Fit text').click();
    await expect(r.getByRole('status')).toHaveText('No selectable text on this page.');
});

test('Docked quotes use the linked editor buffer without overwriting an unsaved idea', async ({
    page,
}) => {
    const r = await open(page, true, true);
    const native = page.locator('.editor-layout .cm-content');
    await select(page, r);
    await button(r, 'Add note').click();
    await expect(r.getByRole('status')).toContainText('Saved to paper note');
    const before = await page.evaluate(() => {
        const note = Object.values(window.fixture.db)[0];
        window.fixture.editing = { ...note };
        return note.body;
    });
    await native.fill(before + 'Unsaved idea.');
    await native.press('Control+End');
    await select(page, r, privateText);
    await button(r, 'Add note').click();
    await expect(r.getByRole('status')).toContainText('A quiet reading test');
    await expect(r.locator('.pdf-area')).toBeFocused();
    await button(r, 'Go to note').click();
    await expect(native).toBeFocused();
    await expect(native).toContainText('Unsaved idea.');
    await expect(native).toContainText(privateText);
    expect(await page.evaluate(() => Object.values(window.fixture.db)[0].body)).toBe(before);
    await page.keyboard.insertText('Detail');
    await page.keyboard.press('Control+z');
    await expect(native).not.toContainText('Detail');
    await expect(native).toContainText(privateText);
    await page.evaluate(() => {
        const f = window.fixture;
        const note = f.db[f.editing!._id];
        note.body = f.editing!.body;
        f.notify(note._id);
    });
    await button(r, 'Show notes').click();
    await expect(r.locator('.cm-content')).toContainText('Unsaved idea.');
    await expect(r.locator('.cm-content')).toContainText(privateText);
});

test('Small dock controls remain clickable and leave room for the scrollbar on either side', async ({
    page,
}) => {
    await page.setViewportSize({ width: 920, height: 810 });
    const r = await open(page, true, true);
    await button(r, 'More').click();
    await button(r, 'Swap sides').click();
    const grip = page.getByRole('separator', { name: 'Resize paper' });
    const handle = (await grip.boundingBox())!;
    await page.mouse.move(handle.x + 2, handle.y + 60);
    await page.mouse.down();
    await page.mouse.move(handle.x - 310, handle.y + 55, { steps: 4 });
    await page.mouse.up();
    const frame = page.locator('#paper-reading iframe');
    const rect = (await frame.boundingBox())!;
    expect(rect.width).toBeLessThan(360);
    expect(rect.x + rect.width).toBeLessThanOrEqual((await grip.boundingBox())!.x);
    const fits = () =>
        r.locator('.topbar').evaluate((el) =>
            Array.from(el.querySelectorAll('button'))
                .filter((btn) => btn.offsetWidth)
                .every((btn) => {
                    const box = btn.getBoundingClientRect();
                    return (
                        box.left >= 0 &&
                        box.right <= innerWidth &&
                        btn.contains(
                            document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2),
                        )
                    );
                }),
        );
    await expect.poll(fits).toBe(true);
    await button(r, 'Highlighter').click();
    await expect.poll(fits).toBe(true);
    await button(r, 'Turn off highlighter').click();
    await button(r, 'More').click();
    await button(r, 'Hand tool').click();
    await expect.poll(fits).toBe(true);
    await button(r, 'Turn off hand tool').click();
    await select(page, r);
    const bar = (await r.locator('.selection-bar').boundingBox())!;
    expect(bar.x).toBeGreaterThan(rect.x);
    expect(bar.x + bar.width).toBeLessThan(rect.x + rect.width);
    await button(r, 'Note destination').click();
    await expect(r.getByText(/Papers · Default/)).toBeVisible();
    await expect(
        r.getByRole('button', { name: /Current note Append to Research ideas/ }),
    ).toBeEnabled();
});

test('A draft that followed native edits appends quotes after the updated text', async ({ page }) => {
    const r = await open(page, true, true);
    await select(page, r);
    await button(r, 'Add note').click();
    await expect(r.getByRole('status')).toContainText('Saved to paper note');
    const edited = await page.evaluate(() => {
        const f = window.fixture;
        const note = Object.values(f.db)[0];
        note.body = 'An idea that I just added in my original notebook. '.repeat(5) + note.body;
        note._rev = 'new';
        f.notify(note._id);
        return note.body;
    });
    await expect(r.locator('.cm-content')).toContainText('An idea that I just added');
    await select(page, r, privateText);
    await button(r, 'Add note').click();
    await expect
        .poll(() => page.evaluate(() => Object.values(window.fixture.db)[0].body))
        .toContain(privateText);
    expect(
        (await page.evaluate(() => Object.values(window.fixture.db)[0].body)).startsWith(edited),
    ).toBe(true);
});

test('An expanded reader adds to the visible paper draft, never to a hidden native buffer', async ({
    page,
}) => {
    const r = await open(page, true, true);
    await select(page, r);
    await button(r, 'Add note').click();
    await expect(r.getByRole('status')).toContainText('Saved to paper note');
    const before = await page.evaluate(() => {
        const note = Object.values(window.fixture.db)[0];
        window.fixture.editing = { ...note };
        return note.body;
    });
    const editor = page.locator('.editor-layout .cm-content');
    await editor.fill(before);
    await button(r, 'Expand reader').click();
    await select(page, r, privateText);
    await button(r, 'Add note').click();
    await expect(r.locator('.cm-content')).toBeVisible();
    await expect(r.locator('.cm-content')).toContainText(privateText);
    await expect(editor).not.toContainText(privateText);
});

test('Undo for a current-note quote cannot undo a later edit', async ({ page }) => {
    const r = await open(page, true, true);
    await select(page, r);
    await button(r, 'Note destination').click();
    await r.getByRole('button', { name: /Current note/ }).click();
    const native = page.locator('.editor-layout .cm-content');
    await native.press('Control+End');
    await page.keyboard.insertText('Written after the quote.');
    await button(r, 'Undo').click();
    await expect(r.getByRole('status')).toContainText('Note changed');
    await expect(native).toContainText(sentence);
    await expect(native).toContainText('Written after the quote.');
});

test('Middle drag on a PDF link pans without opening it or replacing the active highlighter', async ({
    page,
}) => {
    const r = await open(page, true, true);
    await r.locator('.zoom').click();
    await button(r, '200%').click();
    await button(r, 'Highlighter').click();
    const surface = r.locator('.page').first();
    await surface.evaluate((el) => {
        const a = document.createElement('a');
        a.style.cssText =
            'position:absolute;left:300px;top:350px;z-index:20;width:120px;height:40px;pointer-events:auto';
        a.textContent = 'Test PDF link';
        a.href = 'https://example.invalid/demo';
        el.append(a);
    });
    const link = r.getByText('Test PDF link');
    const rect = (await link.boundingBox())!;
    const tabs = page.context().pages().length;
    await page.mouse.move(rect.x + 20, rect.y + 16);
    await page.mouse.down({ button: 'middle' });
    await page.mouse.move(rect.x - 80, rect.y - 64, { steps: 6 });
    await page.mouse.up({ button: 'middle' });
    await expect
        .poll(() => r.locator('.pdf-area').evaluate((e) => [e.scrollLeft, e.scrollTop]))
        .toEqual([100, 80]);
    await expect(button(r, 'Turn off highlighter')).toBeVisible();
    await expect(r.locator('.selection-bar')).toHaveCount(0);
    expect(await page.evaluate(() => window.fixture.url)).toBeUndefined();
    expect(page.context().pages()).toHaveLength(tabs);
    await button(r, 'Turn off highlighter').click();
    await link.click();
    expect(await page.evaluate(() => window.fixture.url)).toBe('https://example.invalid/demo');
});
