import { clamp, type Box, type Fragment, type SelectionData } from './model.ts';

type Column = { side: 'left' | 'right'; middle: number };
export type SelectionAt = SelectionData & { bounds: DOMRect; markId?: string; column?: Column };

export function normalizeText(raw: string) {
    return raw
        .replace(/[\uFB00-\uFB06]/g, (letter) => letter.normalize('NFKC'))
        .replace(/\u00ad/g, '')
        .replace(/(\p{Ll}{2})-\s*\n\s*(?=\p{Ll})/gu, '$1')
        .replace(/(?<=[\p{Script=Han}，。；：、])\s*\n\s*(?=\p{Script=Han})/gu, '')
        .replace(/[\s\u00a0]+/g, ' ')
        .trim();
}

export function relative(bounds: DOMRect, rect: DOMRect): Box {
    const x = clamp((rect.left - bounds.left) / bounds.width, 0, 1);
    const y = clamp((rect.top - bounds.top) / bounds.height, 0, 1);
    return {
        x,
        y,
        w: clamp((rect.right - bounds.left) / bounds.width - x, 0, 1 - x),
        h: clamp((rect.bottom - bounds.top) / bounds.height - y, 0, 1 - y),
    };
}

export function styleBox(box: Box) {
    return {
        left: box.x * 100 + '%',
        top: box.y * 100 + '%',
        width: box.w * 100 + '%',
        height: box.h * 100 + '%',
    };
}

export function mergeLines(rects: DOMRect[]) {
    const lines: DOMRect[] = [];
    for (const r of rects) {
        if (r.width < 0.4 || r.height < 1) continue;
        const last = lines.at(-1);
        if (
            last &&
            Math.abs(last.y - r.y) < Math.min(last.height, r.height) * 0.42 &&
            r.x < last.right + 0.42 * r.height &&
            r.right > last.x - 0.42 * r.height
        ) {
            const x = Math.min(last.x, r.x),
                y = Math.min(last.y, r.y);
            lines[lines.length - 1] = new DOMRect(
                x,
                y,
                Math.max(last.right, r.right) - x,
                Math.max(last.bottom, r.bottom) - y,
            );
        } else lines.push(r);
    }
    return lines;
}

function pageOf(node: Node) {
    const el = node instanceof Element ? node : node.parentElement;
    return el?.closest<HTMLElement>('.textLayer')?.closest<HTMLElement>('.page');
}

// Some PDF producers write one row across both columns before moving down.
// Trust a gutter only when the drag starts and ends on the same side and
// there are several lines of prose on both sides near the selection.
export function columnAt(layer: Element, first: DOMRect, last: DOMRect): Column | undefined {
    if (!first.height || !last.height) return;
    const sheet = layer.getBoundingClientRect();
    const middle = sheet.left + sheet.width / 2;
    const gap = sheet.width * 0.008;
    const side = (r: DOMRect) =>
        r.right < middle - gap ? 'left' : r.left > middle + gap ? 'right' : null;
    const selected = side(first);
    if (!selected || selected !== side(last)) return;
    const top = Math.min(first.top, last.top);
    const bottom = Math.max(first.bottom, last.bottom);
    const padding = Math.max(first.height, last.height) * 3;
    // A font change can split a line into many short PDF text spans.
    const rows = { left: new Map<number, number>(), right: new Map<number, number>() };
    for (const span of layer.querySelectorAll('span[role="presentation"]')) {
        if (!span.textContent?.trim()) continue;
        const r = span.getBoundingClientRect();
        if (r.bottom < top - padding || r.top > bottom + padding) continue;
        const col = side(r);
        if (!col && r.bottom > top && r.top < bottom) return;
        if (col) {
            const line = Math.round((r.top - top) / first.height);
            rows[col].set(line, (rows[col].get(line) ?? 0) + r.width);
        }
    }
    for (const widths of Object.values(rows)) {
        if ([...widths.values()].filter((w) => w >= sheet.width * 0.18).length < 2) return;
    }
    return { side: selected, middle };
}

function inColumn(r: DOMRect, column: Column) {
    return column.side === 'left' ? r.right <= column.middle : r.left >= column.middle;
}

export function oneSentence(paragraph: string, text: string) {
    const start = paragraph.indexOf(text);
    if (!text || start < 0 || start !== paragraph.lastIndexOf(text)) return '';
    const match = new Intl.Segmenter('en', { granularity: 'sentence' })
        .segment(paragraph)
        .containing(start);
    if (!match || start + text.length > match.index + match.segment.length) return '';
    const sentence = match.segment.trim();
    if (sentence.length > 500 || sentence === text || sentence.replace(/[.!?。！？]+$/, '') === text)
        return '';
    // A lowercase word or a footnote number after a period can fool Segmenter.
    if (
        /[.!?。！？][”’"')\]]*\s/u.test(sentence) ||
        /(?:^|[^\d\s][.!?])\p{N}[\p{N},–-]*\s/u.test(sentence)
    )
        return '';
    return sentence;
}

// Isolate the paragraph under the selection. A page's innerText can also contain
// a title, running headers and material from the other column.
export function selectedSentence(layer: HTMLElement, selection: SelectionAt) {
    const { column, bounds, text } = selection;
    let paragraph = '',
        active = false;
    let previous: DOMRect | undefined;
    for (const span of layer.querySelectorAll('span[role="presentation"]')) {
        const r = span.getBoundingClientRect();
        if (!span.textContent || !r.height || (column && !inColumn(r, column))) continue;
        if (previous) {
            const line = Math.abs(r.top - previous.top) > r.height * 0.6;
            if (
                r.top < previous.top - r.height ||
                r.top - previous.top > 1.7 * r.height ||
                (line && Math.abs(r.height - previous.height) > 0.2 * r.height) ||
                (!line && r.left - previous.right > 2 * r.height)
            ) {
                if (active) break;
                paragraph = '';
            } else if (line) paragraph += '\n';
            else if (r.left - previous.right > r.height * 0.13) paragraph += ' ';
        }
        if (
            r.left < bounds.right &&
            r.right > bounds.left &&
            r.top < bounds.bottom &&
            r.bottom > bounds.top
        )
            active = true;
        paragraph += span.textContent;
        previous = r;
    }
    return active ? oneSentence(normalizeText(paragraph), text) : '';
}

export function contextText(layer: HTMLElement, selection: SelectionAt) {
    const { column } = selection;
    if (!column) return normalizeText(layer.innerText);
    const spans = [...layer.querySelectorAll('span[role="presentation"]')];
    return normalizeText(
        spans
            .filter((span) => inColumn(span.getBoundingClientRect(), column))
            .map((span) => span.textContent)
            .join('\n'),
    );
}

// Read text nodes individually. A browser range spanning columns also reports
// the rectangles of their wrappers, which would paint entire blocks yellow.
export function readSelection(container: HTMLElement): SelectionAt | undefined {
    const sel = getSelection();
    if (!sel?.rangeCount || sel.isCollapsed) return;
    const range = sel.getRangeAt(0);
    const start = pageOf(range.startContainer),
        end = pageOf(range.endContainer);
    if (!start || !end || !container.contains(start) || !container.contains(end)) return;
    let column: Column | undefined;
    const fragments: Fragment[] = [];
    const texts: string[] = [];
    let bounds: DOMRect | undefined;
    for (let p = Number(start.dataset.pageNumber); p <= Number(end.dataset.pageNumber); p++) {
        const page = container.querySelector<HTMLElement>(`.page[data-page-number="${p}"]`);
        const layer = page?.querySelector('.textLayer');
        if (!page || !layer) continue;
        const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
        const runs: { rect: DOMRect; text: string; span: Element }[] = [];
        const rects: DOMRect[] = [];
        const part = document.createRange();
        let node: Node | null,
            text = '';
        let prev: DOMRect | undefined;
        while ((node = walker.nextNode())) {
            if (!range.intersectsNode(node) || !node.textContent) continue;
            const from = node === range.startContainer ? range.startOffset : 0;
            const to = node === range.endContainer ? range.endOffset : node.textContent.length;
            if (from === to) continue;
            part.setStart(node, from);
            part.setEnd(node, to);
            const rect = part.getBoundingClientRect();
            if (rect.width < 0.1 || rect.height < 1) continue;
            runs.push({ rect, text: node.textContent.slice(from, to), span: node.parentElement! });
        }
        // Chromium may put the range end on a spacer after the last word.
        // Use the first and last visible text runs, even for a backwards drag.
        if (start === end) {
            const first = runs.find((run) => run.text.trim());
            const last = runs.findLast((run) => run.text.trim());
            if (first && last)
                column = columnAt(
                    layer,
                    first.span.getBoundingClientRect(),
                    last.span.getBoundingClientRect(),
                );
        }
        for (const { rect, text: value } of runs) {
            if (column && !inColumn(rect, column)) continue;
            if (prev) {
                if (Math.abs(prev.y - rect.y) > Math.max(rect.height, prev.height) * 0.62) text += '\n';
                else if (rect.x - prev.right > rect.height * 0.13 && !text.endsWith(' ')) text += ' ';
            }
            text += value;
            rects.push(rect);
            prev = rect;
        }
        const lines = mergeLines(rects);
        if (!lines.length || !text.trim()) continue;
        const sheet = page.getBoundingClientRect();
        const boxes = lines.map((line) => relative(sheet, line)).filter((b) => b.w > 0 && b.h > 0);
        if (!boxes.length) continue;
        fragments.push({ page: p, boxes });
        texts.push(text);
        for (const r of lines) {
            const x = Math.min(r.x, bounds?.left ?? r.x),
                y = Math.min(r.y, bounds?.top ?? r.y);
            const right = Math.max(r.right, bounds?.right ?? r.right),
                bottom = Math.max(r.bottom, bounds?.bottom ?? r.bottom);
            bounds = new DOMRect(x, y, right - x, bottom - y);
        }
    }
    const text = normalizeText(texts.join('\n'));
    if (!bounds || !text) return;
    return { text, fragments, bounds, column };
}
