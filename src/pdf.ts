import {
    AnnotationEditorType,
    AnnotationMode,
    getDocument,
    GlobalWorkerOptions,
    type PDFDocumentProxy,
} from 'pdfjs-dist';
import {
    EventBus,
    PDFViewer,
    PDFLinkService,
    PDFFindController,
    FindState,
} from 'pdfjs-dist/web/pdf_viewer.mjs';
import 'pdfjs-dist/web/pdf_viewer.css';
import { ReaderError, clamp, type Mark, type Paper, type Location, type Zoom } from './model.ts';
import { columnAt, styleBox, type SelectionAt } from './selection.ts';

const workerUrl = URL.createObjectURL(new Blob([PDF_WORKER], { type: 'text/javascript' }));
const workers = new WeakMap<PDFDocumentProxy, Worker>();
export function terminateWorker(pdf: PDFDocumentProxy) {
    workers.get(pdf)?.terminate();
    workers.delete(pdf);
}

export async function release(pdf: PDFDocumentProxy) {
    try {
        await pdf.loadingTask.destroy();
    } finally {
        terminateWorker(pdf);
    }
}

class LocalAssets {
    async fetch({ filename }: { filename: string }) {
        if (!Object.hasOwn(PDF_ASSETS, filename)) throw new Error('Missing PDF resource');
        return Uint8Array.fromBase64(PDF_ASSETS[filename]);
    }
}

export async function loadPdf(data: Uint8Array) {
    const worker = new Worker(workerUrl);
    const failed = new Promise<never>((_, reject) => {
        worker.onerror = () => reject(new ReaderError('PDF reader failed to start. Reload Inkdrop.'));
    });
    GlobalWorkerOptions.workerPort = worker;
    const task = getDocument({
        data,
        useWorkerFetch: false,
        BinaryDataFactory: LocalAssets,
        disableWorkerRendering: true,
    });
    try {
        const pdf = await Promise.race([task.promise, failed]);
        workers.set(pdf, worker);
        await Promise.race([pdf.getPage(1), failed]);
        worker.onerror = null;
        return pdf;
    } catch (e) {
        void task.destroy().catch(() => {});
        worker.terminate();
        throw e;
    }
}

export async function getTitle(pdf: PDFDocumentProxy) {
    const metadata = await pdf.getMetadata().catch(() => null);
    const title = (metadata?.info as { Title?: string })?.Title?.replace(/\s+/g, ' ').trim() ?? '';
    return /^(untitled|microsoft word|arxiv:|untitled document|latex)/i.test(title) ? '' : title;
}

export type Matches = { current: number; total: number; pending?: boolean };
type Events = {
    page: (page: number) => void;
    scale: (factor: number) => void;
    matches: (counts: Matches) => void;
    scroll: () => void;
    external: (url: string) => void;
    error: (message: string) => void;
};

export class Reader {
    private bus = new EventBus();
    private viewer: PDFViewer;
    private links: PDFLinkService;
    private abort = new AbortController();
    private resize: ResizeObserver;
    private viewportWidth = 0;
    private panelOpen = false;
    private marks: Mark[] = [];
    private zoom: Zoom = 'auto';
    private ready = false;
    private naturalWidth = 816;

    constructor(
        private container: HTMLDivElement,
        private events: Events,
    ) {
        const eventBus = this.bus;
        const links = (this.links = new PDFLinkService({ eventBus, ignoreDestinationZoom: true }));
        const find = new PDFFindController({ eventBus, linkService: links, delay: 140 });
        const options = {
            container,
            eventBus,
            linkService: links,
            findController: find,
            removePageBorders: true,
            annotationMode: AnnotationMode.ENABLE,
            annotationEditorMode: AnnotationEditorType.DISABLE,
            enableAutoLinking: false,
            enableSelectionRendering: false,
            abortSignal: this.abort.signal,
        };
        this.viewer = new PDFViewer(options);
        links.setViewer(this.viewer);
        eventBus.on('pagechanging', ({ pageNumber }: { pageNumber: number }) =>
            events.page(pageNumber),
        );
        eventBus.on('scalechanging', ({ scale }: { scale: number }) => events.scale(scale));
        eventBus.on('pagerendered', ({ pageNumber, error }: { pageNumber: number; error: unknown }) => {
            if (error) events.error(`Could not display page ${pageNumber}.`);
            this.draw(pageNumber);
        });
        eventBus.on('updatefindmatchescount', ({ matchesCount }: { matchesCount: Matches }) =>
            events.matches(matchesCount),
        );
        eventBus.on(
            'updatefindcontrolstate',
            ({ matchesCount, state }: { matchesCount: Matches; state: number }) => {
                events.matches({ ...matchesCount, pending: state === FindState.PENDING });
            },
        );
        container.addEventListener(
            'scroll',
            () => {
                if (this.ready) events.scroll();
            },
            { signal: this.abort.signal },
        );
        container.addEventListener(
            'click',
            (e) => {
                const a = (e.target as Element).closest('a');
                if (!a) return;
                e.preventDefault();
                if (/^https?:\/\//i.test(a.href) && !a.classList.contains('internalLink')) {
                    e.stopPropagation();
                    events.external(a.href);
                }
            },
            { signal: this.abort.signal, capture: true },
        );
        this.resize = new ResizeObserver(() => {
            // A manual zoom can add a horizontal scrollbar, changing only the height.
            if (this.ready && container.offsetWidth !== this.viewportWidth)
                this.applyZoom(this.where());
        });
        this.resize.observe(container);
    }
    async show(pdf: PDFDocumentProxy, paper: Paper) {
        this.ready = false;
        this.marks = paper.marks;
        this.naturalWidth = (await pdf.getPage(1)).getViewport({ scale: 4 / 3 }).width;
        const loaded = new Promise<void>((resolve) =>
            this.bus.on('pagesinit', () => resolve(), { once: true }),
        );
        this.links.setDocument(pdf);
        this.viewer.setDocument(pdf);
        await loaded;
        this.zoom = paper.zoom;
        this.panelOpen = !!paper.panel;
        this.applyZoom(paper.position);
        if (paper.position.page === 1 && paper.position.top === 0) this.container.scrollTop = 0;
        this.ready = true;
        this.events.page(this.viewer.currentPageNumber);
    }
    clear() {
        this.ready = false;
        this.marks = [];
        this.viewer.setDocument(null);
    }
    destroy() {
        this.clear();
        this.resize.disconnect();
        this.abort.abort();
    }
    private page(n: number): HTMLElement | undefined {
        return this.viewer.getPageView(n - 1)?.div;
    }
    where(): Location {
        const n = this.viewer.currentPageNumber;
        const page = this.page(n);
        if (!page) return { page: 1, top: 0, left: 0 };
        const rect = page.getBoundingClientRect(),
            area = this.container.getBoundingClientRect();
        return {
            page: n,
            top: (area.top - rect.top) / rect.height,
            left: this.container.scrollLeft / rect.width,
        };
    }
    restore(loc: Location) {
        const page = this.page(loc.page);
        if (!page) return;
        const rect = page.getBoundingClientRect();
        this.container.scrollTop +=
            rect.top - this.container.getBoundingClientRect().top + rect.height * loc.top;
        this.container.scrollLeft = rect.width * loc.left;
        this.viewer.update();
    }
    setZoom(zoom: Zoom, pointer?: WheelEvent) {
        const page = (pointer?.target as Element | null)?.closest('.page');
        const before = page?.getBoundingClientRect();
        this.zoom = zoom;
        this.applyZoom(this.where(), true);
        // Keep the passage under the mouse in place when zooming with the wheel.
        if (pointer && page && before) {
            const after = page.getBoundingClientRect();
            const { clientX: x, clientY: y } = pointer;
            this.container.scrollBy(
                after.left - x + (x - before.left) * (after.width / before.width),
                after.top - y + (y - before.top) * (after.height / before.height),
            );
        }
    }
    textZoom() {
        const page = this.page(this.viewer.currentPageNumber);
        if (!page) return;
        const rect = page.getBoundingClientRect();
        let left = rect.right,
            right = rect.left;
        for (const span of page.querySelectorAll('.textLayer span')) {
            if (!span.textContent?.trim()) continue;
            const box = span.getBoundingClientRect();
            if (!box.width || !box.height || box.height > 3 * box.width) continue;
            left = Math.min(left, box.left);
            right = Math.max(right, box.right);
        }
        if (right <= left) return;
        return {
            textWidth: (right - left) / this.viewer.currentScale,
            center: ((left + right) / 2 - rect.left) / rect.width,
        };
    }
    setPanelOpen(open: boolean) {
        if (!this.ready || this.panelOpen === open) return;
        this.panelOpen = open;
        this.applyZoom(this.where());
    }
    private applyZoom(at: Location, manual = false) {
        const width = this.container.clientWidth - (this.container.closest('.docked') ? 16 : 32);
        const zoom = this.zoom;
        // Fit beside or above the notes without changing the user's preferred zoom.
        this.viewportWidth = this.container.offsetWidth;
        let target: number;
        if (typeof zoom === 'number')
            target = this.panelOpen && !manual ? Math.min(zoom, width / this.naturalWidth) : zoom;
        else if (typeof zoom === 'object') target = (this.container.clientWidth - 16) / zoom.textWidth;
        else target = (zoom === 'width' ? width : Math.min(width, 984)) / this.naturalWidth;
        this.viewer.currentScale = clamp(target, 0.28, 4);
        const rect = this.page(at.page)?.getBoundingClientRect();
        this.restore(typeof zoom === 'object' && rect ? { ...at, left: this.textOffset(rect) } : at);
        this.events.scale(this.viewer.currentScale);
    }
    private textOffset(rect: DOMRect) {
        return typeof this.zoom === 'object'
            ? this.zoom.center - this.container.clientWidth / (2 * rect.width)
            : 0;
    }
    go(n: number, mark?: Mark, y?: number) {
        const page = clamp(n, 1, this.viewer.pagesCount);
        const rect = this.page(page)?.getBoundingClientRect();
        if (!rect) return;
        const box = mark?.fragments.find((f) => f.page === page)?.boxes[0];
        const margin = box || y !== undefined ? Math.min(this.container.clientHeight * 0.28, 180) : 16;
        this.restore({
            page,
            top: (box?.y ?? y ?? 0) - margin / rect.height,
            left: box ? Math.max(0, box.x - 0.06) : this.textOffset(rect),
        });
        if (y !== undefined) {
            const line = document.createElement('div');
            line.className = 'part-marker';
            line.style.top = y * 100 + '%';
            this.page(page)?.append(line);
            setTimeout(() => line.remove(), 1100);
        }
        if (mark) {
            this.draw(page);
            this.page(page)
                ?.querySelectorAll(`[data-id="${mark.id}"]`)
                .forEach((el) => {
                    el.classList.remove('flash');
                    requestAnimationFrame(() => el.classList.add('flash'));
                });
        }
    }
    reveal(mark: Mark) {
        const n = mark.fragments[0].page;
        const el = this.page(n)?.querySelector(`[data-id="${mark.id}"]`);
        if (!el) return;
        const rect = el.getBoundingClientRect(),
            area = this.container.getBoundingClientRect();
        if (rect.top > area.bottom - 26 || rect.bottom < area.top) this.go(n, mark);
    }
    find(query: string, again = false, previous = false) {
        if (!query) {
            this.bus.dispatch('findbarclose', { source: this });
            this.events.matches({ total: 0, current: 0 });
            return;
        }
        this.bus.dispatch('find', {
            source: this,
            type: again ? 'again' : '',
            query,
            highlightAll: true,
            findPrevious: previous,
            caseSensitive: false,
            entireWord: false,
            matchDiacritics: false,
        });
    }
    paint(marks: Mark[]) {
        const changed = new Set(
            [...this.marks, ...marks].flatMap((m) => m.fragments.map((f) => f.page)),
        );
        this.marks = marks;
        for (const n of changed) this.draw(n);
    }
    private draw(n: number) {
        const page = this.page(n);
        if (!page) return;
        page.querySelector('.highlights')?.remove();
        const layer = document.createElement('div');
        layer.className = 'highlights';
        for (const mark of this.marks) {
            const fragment = mark.fragments.find((f) => f.page === n);
            for (const box of fragment?.boxes || []) {
                const el = document.createElement('i');
                el.className = `mark ${mark.color}${mark.text ? '' : ' region'}`;
                el.dataset.id = mark.id;
                Object.assign(el.style, styleBox(box));
                layer.append(el);
            }
        }
        if (layer.childElementCount) page.append(layer);
    }
    showSelection(selection: SelectionAt | null) {
        this.container.querySelectorAll('.picked').forEach((el) => el.remove());
        this.container.classList.toggle('selected', !!selection);
        if (!selection) return;
        for (const { page, boxes } of selection.fragments) {
            const marked = this.marks.flatMap(
                (m) => m.fragments.find((f) => f.page === page)?.boxes ?? [],
            );
            for (const box of boxes) {
                const overlap = marked.some(
                    (b) =>
                        Math.min(box.y + box.h, b.y + b.h) - Math.max(box.y, b.y) >
                            Math.min(b.h, box.h) * 0.3 &&
                        Math.min(box.x + box.w, b.x + b.w) > Math.max(box.x, b.x),
                );
                const el = document.createElement('i');
                el.className = 'picked' + (overlap ? ' overlap' : '');
                Object.assign(el.style, styleBox(box));
                this.page(page)?.append(el);
            }
        }
    }
    markAt(x: number, y: number): SelectionAt | undefined {
        const page = document.elementFromPoint(x, y)?.closest<HTMLElement>('.page');
        if (!page) return;
        const bounds = page.getBoundingClientRect(),
            nx = (x - bounds.x) / bounds.width,
            ny = (y - bounds.y) / bounds.height;
        const n = Number(page.dataset.pageNumber);
        for (const mark of this.marks.toReversed()) {
            const box = mark.fragments
                .find((f) => f.page === n)
                ?.boxes.find((b) => nx >= b.x && nx <= b.x + b.w && ny >= b.y && ny <= b.y + b.h);
            if (!box) continue;
            const rect = new DOMRect(
                bounds.left + box.x * bounds.width,
                bounds.top + box.y * bounds.height,
                box.w * bounds.width,
                box.h * bounds.height,
            );
            const layer = page.querySelector('.textLayer');
            return {
                text: mark.text,
                fragments: mark.fragments,
                markId: mark.id,
                bounds: rect,
                column: mark.text && layer ? columnAt(layer, rect, rect) : undefined,
            };
        }
    }
}
