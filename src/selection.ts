import { clamp, type Box, type Fragment, type SelectionData } from './model.ts';

export type SelectionAt = SelectionData & { bounds: DOMRect; markId?: string };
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

// Read text nodes individually. A browser range spanning columns also reports
// the rectangles of their wrappers, which would paint entire blocks yellow.
export function readSelection(container: HTMLElement): SelectionAt | undefined {
    const sel = getSelection();
    if (!sel?.rangeCount || sel.isCollapsed) return;
    const range = sel.getRangeAt(0);
    const start = pageOf(range.startContainer),
        end = pageOf(range.endContainer);
    if (!start || !end || !container.contains(start) || !container.contains(end)) return;
    const fragments: Fragment[] = [];
    const texts: string[] = [];
    let bounds: DOMRect | undefined;
    for (let p = Number(start.dataset.pageNumber); p <= Number(end.dataset.pageNumber); p++) {
        const page = container.querySelector<HTMLElement>(`.page[data-page-number="${p}"]`);
        const layer = page?.querySelector('.textLayer');
        if (!page || !layer) continue;
        const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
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
            if (prev) {
                if (Math.abs(prev.y - rect.y) > Math.max(rect.height, prev.height) * 0.62) text += '\n';
                else if (rect.x - prev.right > rect.height * 0.13 && !text.endsWith(' ')) text += ' ';
            }
            text += node.textContent.slice(from, to);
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
    return { text, fragments, bounds };
}
