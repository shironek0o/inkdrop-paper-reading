import type { PDFDocumentProxy } from 'pdfjs-dist';
import { errorMessage, services, type Service } from './ai.ts';
import { literal, type Host, type Paper } from './model.ts';
import type { Preferences } from './preferences.ts';
import { normalizeText } from './selection.ts';

type Part = { text: string; y: number; original?: boolean };
type Page = { parts: Part[]; done: boolean; error?: string };
export type Translation = { service: Service; pages: Record<number, Page> };

export function splitText(text: string, limit: number) {
    const parts: string[] = [];
    let rest = text.trim();
    while (rest.length > limit) {
        const head = rest.slice(0, limit);
        const ends = Array.from(head.matchAll(/[.!?](?=\s)|[。！？]|\n\n/gu));
        const last = ends.at(-1);
        let end = last ? last.index + 1 : 0;
        if (end < limit / 2) end = Math.max(head.lastIndexOf(' '), head.lastIndexOf('\n'));
        if (end < limit / 2) end = limit - (/[\uD800-\uDBFF]$/.test(head) ? 1 : 0);
        parts.push(rest.slice(0, end).trim());
        rest = rest.slice(end).trimStart();
    }
    if (rest) parts.push(rest);
    return parts;
}

// Keep the PDF's text stream order. Sorting by vertical position alone
// interleaves the left and right columns of most conference papers.
export async function pageParts(pdf: PDFDocumentProxy, n: number, service: Service) {
    const page = await pdf.getPage(n);
    const view = page.getViewport({ scale: 1 });
    const { items } = await page.getTextContent({ disableNormalization: true });
    const starts: { offset: number; y: number; line: string }[] = [];
    let text = '',
        line = '',
        first = true;
    let y = 0;
    function endLine() {
        if (!line.trim()) return;
        const next = normalizeText(line);
        const joined = /\p{Ll}{2}-$/u.test(text) && /^\p{Ll}/u.test(next);
        if (joined) text = text.slice(0, -1);
        else if (text) text += /[.!?。！？]$/.test(text) ? '\n\n' : ' ';
        starts.push({ offset: text.length, y, line: next });
        text += next;
        first = true;
        line = '';
    }
    for (const item of items) {
        if (!('str' in item)) continue;
        const [x, baseline] = view.convertToViewportPoint(item.transform[4], item.transform[5]);
        // Conference PDFs often append a page number without a line break.
        if (
            baseline > view.height * 0.93 &&
            Math.abs(x + item.width / 2 - view.width / 2) < view.width * 0.03 &&
            /^\d{1,6}$/.test(item.str.trim())
        )
            continue;
        if (!first && Math.abs(y * view.height - baseline) > Math.max(15, item.height * 1.6)) endLine();
        if (first && item.str.trim()) {
            y = baseline / view.height;
            first = false;
        }
        line += item.str;
        if (item.hasEOL) endLine();
    }
    endLine();
    const result: Part[] = [];
    let at = 0;
    // Keep names and affiliations verbatim only when the document title
    // and a standalone Abstract heading identify the byline unambiguously.
    const abstract = starts.findIndex((s) => /^abstract[.:]?$/i.test(s.line));
    if (n === 1 && abstract > 1 && abstract < 25) {
        const meta = await pdf.getMetadata().catch(() => null);
        const title = normalizeText((meta?.info as { Title?: string })?.Title || '');
        const end = starts.findIndex((s) => s.offset >= title.length);
        if (
            title &&
            title.length < 500 &&
            text.startsWith(title) &&
            end > 0 &&
            end < abstract &&
            text.slice(0, starts[end].offset).trim() === title
        ) {
            result.push({ text: title, y: starts[0].y });
            result.push({
                text: starts
                    .slice(end, abstract)
                    .map((s) => s.line)
                    .join('\n'),
                y: starts[end].y,
                original: true,
            });
            at = starts[abstract].offset;
        }
    }
    for (const part of splitText(text.slice(at), service === 'local' ? 1400 : 3000)) {
        const offset = text.indexOf(part, at);
        at = offset + part.length;
        const y = starts.findLast((s) => s.offset <= offset)?.y ?? 0;
        result.push({ text: part, y });
    }
    return result;
}

export function counts(data: Translation) {
    const pages = Object.values(data.pages);
    const done = pages.filter((page) => page.done);
    return {
        done: done.length,
        empty: done.filter((page) => !page.parts.length).length,
        failed: pages.filter((page) => page.error).length,
    };
}

export async function translatePages(
    pdf: PDFDocumentProxy,
    data: Translation,
    runner: Pick<Host['full'], 'run'>,
    signal: AbortSignal,
    save: (page: number) => Promise<boolean>,
    retry?: number,
    preferences?: Preferences,
) {
    const { service, pages } = data;
    let failures = 0;
    for (let n = retry ?? 1; n <= (retry ?? pdf.numPages) && !signal.aborted; n++) {
        if (pages[n]?.done) continue;
        const page = (pages[n] ??= { parts: [], done: false });
        delete page.error;
        if (!(await save(n))) return;
        try {
            const parts = await pageParts(pdf, n, service);
            for (const part of parts.slice(page.parts.length)) {
                if (signal.aborted) return;
                const text = part.original
                    ? part.text
                    : await runner.run(
                          { service, task: 'translate', text: part.text, preferences, passage: true },
                          () => {},
                      );
                if (signal.aborted) return;
                page.parts.push({ ...part, text });
                if (!(await save(n))) return;
            }
            if (signal.aborted) return;
            page.done = true;
            failures = 0;
        } catch (e) {
            if (signal.aborted) return;
            page.error = errorMessage(e);
            const { name, code } = e as { name?: string; code?: string };
            if (
                name === 'ServiceUnavailable' ||
                code === 'ERR_PROGRAM_NOT_ALLOWED' ||
                code === 'ENOENT'
            )
                failures = 2;
            else failures++;
        }
        if (!(await save(n)) || failures >= 2) return;
    }
}

export function exportTranslation(paper: Paper) {
    const { service, pages } = paper.translation!;
    const text = [
        '# ' + literal(paper.title),
        'Traditional Chinese translation (' + services[service] + ')',
    ];
    for (let i = 1; i <= paper.pageCount; i++) {
        const page = pages[i];
        text.push('## Page ' + i);
        if (page?.parts.length) text.push(...page.parts.map((p) => literal(p.text)));
        if (!page?.done) text.push('(Incomplete)');
        else if (!page.parts.length) text.push('(No selectable text)');
    }
    return text.join('\n\n') + '\n';
}
