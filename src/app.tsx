import { render } from 'preact';
import { setupDialog } from './window.ts';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { EditorView } from '@codemirror/view';
import {
    ArrowLeft,
    ArrowLeftRight,
    Check,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    Copy,
    Download,
    Ellipsis,
    FilePlus2,
    FileText,
    Focus,
    Hand,
    Highlighter,
    Keyboard,
    Languages,
    Maximize2,
    Minimize2,
    Minus,
    NotebookPen,
    PanelRight,
    PanelTopOpen,
    Plus,
    Redo2,
    Scan,
    Search,
    Settings,
    Trash2,
    Undo2,
    X,
} from 'lucide-preact';
import {
    anchor,
    clamp,
    colors,
    exportMarkdown,
    inReadingOrder,
    newPaper,
    ReaderError,
    quote,
    uncited,
    type Color,
    type CurrentNote,
    type InsertedQuote,
    type Host,
    type Jump,
    type Location,
    type Mark,
    type Paper,
    type Zoom,
} from './model.ts';
import { Draft, forget, library, pdfFile, savePaper } from './storage.ts';
import { Reader, getTitle, loadPdf, release, terminateWorker, type Matches } from './pdf.ts';
import { readSelection, relative, type SelectionAt } from './selection.ts';
import { createEditor } from './editor.ts';
import { insert } from './insert.ts';
import { Assistant, Float, preferredService } from './assistant.tsx';
import {
    CloseUnsaved,
    Dots,
    Empty,
    FindBar,
    IconButton,
    LibraryMenu,
    Marks,
    MenuItem,
    Modal,
    Shortcuts,
} from './ui.tsx';
import { AutoSave, notebooks } from './notes.ts';
import { NoteFooter, ReaderSettings, SendNote, type SyncAction } from './sync.tsx';
import { ConfirmWhole, TranslationPanel } from './whole.tsx';
import { translatePages, exportTranslation } from './translation.ts';
import { preferences } from './preferences.ts';
import { services, type Service } from './ai.ts';
import './style.css';

type Menu = 'library' | 'zoom' | 'more' | 'find' | 'pen' | null;
type Dialog = 'settings' | 'ai' | 'whole' | 'help' | 'send' | 'remove' | 'unsaved' | null;
type Mode = 'read' | 'pen' | 'area' | 'pan';
type ToastAction = 'undo' | 'open' | InsertedQuote;

function App({ host }: { host: Host }) {
    const scroller = useRef<HTMLDivElement>(null);
    const input = useRef<HTMLInputElement>(null);
    const note = useRef<HTMLDivElement>(null);
    const pageInput = useRef<HTMLInputElement>(null);
    const viewer = useRef<Reader>(null);
    const pdf = useRef<PDFDocumentProxy>(null);
    const editor = useRef<EditorView>(null);
    const [editorVersion, resetEditor] = useState(0);
    const [linkedBook, setLinkedBook] = useState('');
    const [remoteChanged, setRemoteChanged] = useState(false);
    const [deleted, setDeleted] = useState(false);
    const draft = useRef<Draft>(null);
    const auto = useRef<AutoSave>(null);
    const [notebook, setNotebook] = useState('');
    const older = useRef<Mark[][]>([]),
        newer = useRef<Mark[][]>([]);
    const [papers, setPapers] = useState<Paper[]>([]);
    const [busy, setBusy] = useState(true);
    const [error, setError] = useState('');
    const [menu, setMenu] = useState<Menu>(null);
    const [dialog, setDialog] = useState<Dialog>(null);
    const [removing, setRemoving] = useState<Paper | null>(null);
    const [mode, setMode] = useState<Mode>('read');
    const [color, setColor] = useState<Color>('yellow');
    const [focus, setFocus] = useState(false);
    const [expanded, setExpanded] = useState(false);
    const [peek, setPeek] = useState(false);
    const [page, setPage] = useState(1);
    const [factor, setFactor] = useState(1);
    const [matches, setMatches] = useState<Matches>({ current: 0, total: 0 });
    const [selected, setSelected] = useState<SelectionAt | null>(null);
    const [translating, setTranslating] = useState<'quick' | 'choose' | null>(null);
    const [running, setRunning] = useState(0);
    const fullJob = useRef<AbortController>(null);
    const [drag, setDrag] = useState(false);
    const [back, setBack] = useState<Location | null>(null);
    const [toast, setToast] = useState('');
    const timer = useRef(0);
    const [, refresh] = useState(0);
    const redraw = () => refresh((v) => v + 1);
    const paper = draft.current?.paper;
    const [toastAction, setToastAction] = useState<ToastAction>();
    const [target, setTarget] = useState<CurrentNote | null>();
    const choosingNote = target !== undefined;
    const docked = !!host.dock && !expanded;
    const [dark, setDark] = useState(localStorage.getItem('paper-reading.theme') || 'host');
    const isDark = dark === 'host' ? host.dark : dark === 'dark';
    const [viewportWidth, setViewportWidth] = useState(innerWidth);
    const region = useRef<{ page: HTMLElement; x: number; y: number; preview: HTMLDivElement } | null>(
        null,
    );
    const textDrag = useRef<{ id: number; range?: Range } | null>(null);
    const pan = useRef<{ id: number; x: number; y: number } | null>(null);
    const moving = useRef(false);
    const closing = useRef(false);
    const closeTarget = useRef<string | undefined>(undefined);

    useLayoutEffect(() => {
        host.setMode(
            paper ? (expanded ? 'expanded' : 'reader') : dialog === 'settings' ? 'settings' : 'welcome',
        );
    }, [paper, expanded, dialog === 'settings']);

    function message(text: string, action?: ToastAction) {
        setToast(text);
        setToastAction(action);
        clearTimeout(timer.current);
        timer.current = window.setTimeout(
            () => {
                setToast('');
                setToastAction(undefined);
            },
            action ? 5000 : 2300,
        );
    }
    function closeSelection() {
        setSelected(null);
        setTranslating(null);
        setTarget(undefined);
        const node = getSelection()?.anchorNode;
        if (node && scroller.current?.contains(node)) getSelection()?.removeAllRanges();
    }
    function showMenu(next: Menu = null) {
        if (menu === 'find') viewer.current?.find('');
        setMenu(next === menu ? null : next);
    }
    function panel(which: Paper['panel']) {
        draft.current?.edit({ panel: which });
        if (which === 'notes') requestAnimationFrame(() => editor.current?.focus());
        else scroller.current?.focus({ preventScroll: true });
    }
    function openInInkdrop(id: string) {
        if (!host.dock) return void close(id);
        setToast('');
        setExpanded(false);
        panel(null);
        host.dock.open(id);
    }
    function showFocus() {
        setFocus((s) => !s);
        setPeek(false);
        showMenu();
        scroller.current?.focus({ preventScroll: true });
    }
    function toggleTool(next: Mode) {
        setMode(mode === next ? 'read' : next);
        showMenu();
        closeSelection();
        scroller.current?.focus({ preventScroll: true });
    }
    async function checkpoint() {
        const current = draft.current;
        if (!current) return true;
        if (!busy) current.edit({ position: viewer.current!.where() }, false);
        await auto.current?.flush();
        return current.flush();
    }
    async function close(noteId?: string) {
        if (dialog || closing.current) return;
        closing.current = true;
        stopWhole();
        closeTarget.current = noteId;
        // A blocked IndexedDB transaction must not trap the user in the modal.
        let timer = 0;
        const timeout = new Promise<false>((resolve) => {
            timer = window.setTimeout(() => resolve(false), 4000);
        });
        const saved = await Promise.race([checkpoint(), timeout]);
        clearTimeout(timer);
        if (!saved) {
            closing.current = false;
            setDialog('unsaved');
            return;
        }
        finishClose();
    }
    function finishClose() {
        closing.current = true;
        try {
            viewer.current?.destroy();
            // The entire frame is going away. A stalled PDF worker must not block the exit.
            if (pdf.current) terminateWorker(pdf.current);
        } finally {
            host.close(closeTarget.current);
        }
    }
    function pick() {
        showMenu();
        input.current?.click();
    }
    async function open(source: Paper | File, jump?: Jump) {
        showMenu();
        closeSelection();
        setError('');
        stopWhole();
        if (!(await checkpoint())) return;
        setBusy(true);
        let next: PDFDocumentProxy | undefined;
        try {
            const file = source instanceof File ? source : undefined;
            if (file && !/\.pdf$/i.test(file.name)) throw new ReaderError('Choose a PDF file.');
            const blob = source instanceof File ? source : await pdfFile(source.id);
            if (!blob)
                throw new ReaderError(
                    'Local PDF missing. Open the original file again to restore your notes and highlights.',
                );
            const bytes = await blob.arrayBuffer();
            if (!new TextDecoder().decode(bytes.slice(0, 1024)).includes('%PDF-'))
                throw new ReaderError('This file is not a valid PDF. Check the file and try again.');
            const id =
                source instanceof File
                    ? new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)).toHex()
                    : source.id;
            const saved = (await library()).find((p) => p.id === id);
            // A Blob made from a File may still point at its path. Snapshot the
            // bytes before PDF.js transfers their ArrayBuffer to its worker.
            const snapshot = file ? new Blob([bytes], { type: 'application/pdf' }) : undefined;
            next = await loadPdf(new Uint8Array(bytes));
            const data = saved ?? newPaper(id, file!.name, await getTitle(next), next.numPages);
            // The native editor is already beside the PDF. Only open a second editor on request.
            if (docked && data.panel === 'notes') data.panel = null;
            data.opened = Date.now();
            data.version = await savePaper(data, snapshot);
            const old = pdf.current;
            // Resizing the panel for the next paper must not save a scroll event from the old PDF.
            if (old) viewer.current!.clear();
            pdf.current = next;
            const active = new Draft(data, redraw);
            draft.current = active;
            auto.current = new AutoSave(host, active, redraw);
            setDeleted(false);
            older.current = [];
            newer.current = [];
            setPapers(await library());
            setPage(data.position.page);
            setMode('read');
            setBack(null);
            setToast('');
            setSelected(null);
            redraw();
            await new Promise(requestAnimationFrame);
            await viewer.current!.show(next, data);
            if (old) void release(old);
            if (jump) jumpTo(jump);
            scroller.current?.focus({ preventScroll: true });
        } catch (e) {
            if (next && next !== pdf.current) void release(next);
            console.error('paper-reading open', e);
            const err = e as Error;
            setError(
                err.name === 'PasswordException'
                    ? 'This PDF is password protected. Open an unlocked copy.'
                    : err.name === 'QuotaExceededError'
                      ? 'Free up some local storage and try again.'
                      : err instanceof ReaderError
                        ? err.message
                        : 'Could not open this PDF. Check the file and try again.',
            );
        } finally {
            setBusy(false);
        }
    }

    useLayoutEffect(() => {
        const reader = (viewer.current = new Reader(scroller.current!, {
            page: setPage,
            scale: setFactor,
            matches: setMatches,
            error: setError,
            external: host.external,
            scroll: () => {
                const current = draft.current;
                if (current) current.edit({ position: reader.where() }, false);
            },
        }));
        void library()
            .then((list) => {
                setPapers(list);
                if (host.jump) {
                    const linked = list.find((p) => p.id.startsWith(host.jump!.paper));
                    if (linked) return open(linked, host.jump);
                    setError('This paper is not on this device. Open the original PDF.');
                } else if (list.length) {
                    const linked = host.fromNote && list.find((p) => p.link?.id === host.fromNote);
                    return open(linked || list[0]);
                }
                setBusy(false);
            })
            .catch(() => {
                setBusy(false);
                setError('Cannot access local papers. Check storage in Inkdrop.');
            });
        function resize() {
            setViewportWidth(innerWidth);
            closeSelection();
        }
        function currentNote() {
            if (!host.dock) return;
            host.fromNote = host.dock.current()?.id;
            redraw();
        }
        // Close the picker before a different Inkdrop note can become its destination.
        const dismissTarget = () => setTarget(undefined);
        window.addEventListener('blur', dismissTarget);
        window.addEventListener('focus', currentNote);
        window.addEventListener('resize', resize);
        return () => {
            reader.destroy();
            window.removeEventListener('focus', currentNote);
            window.removeEventListener('blur', dismissTarget);
            window.removeEventListener('resize', resize);
        };
    }, []);

    useLayoutEffect(() => {
        viewer.current?.setPanelOpen(!!paper?.panel);
    }, [paper?.panel]);

    useLayoutEffect(() => {
        viewer.current?.showSelection(selected);
    }, [selected?.fragments]);

    // Keep a translation on its passage without restarting the request on scroll.
    useLayoutEffect(() => {
        if (!selected) return;
        const view = scroller.current!;
        const { scrollLeft, scrollTop } = view;
        const { bounds: origin, column } = selected;
        const follow = () => {
            if (!translating) return closeSelection();
            const dx = scrollLeft - view.scrollLeft;
            const dy = scrollTop - view.scrollTop;
            const bounds = new DOMRect(origin.x + dx, origin.y + dy, origin.width, origin.height);
            const clip = view.getBoundingClientRect();
            if (
                bounds.bottom <= clip.top ||
                bounds.top >= clip.bottom ||
                bounds.right <= clip.left ||
                bounds.left >= clip.right
            )
                return closeSelection();
            setSelected({
                ...selected,
                bounds,
                column: column && { ...column, middle: column.middle + dx },
            });
        };
        view.addEventListener('scroll', follow);
        return () => view.removeEventListener('scroll', follow);
    }, [selected?.fragments, translating]);

    useLayoutEffect(() => {
        if (!paper || !note.current) return;
        const current = draft.current!;
        const view = (editor.current = createEditor(
            note.current,
            paper,
            (body, cursor) => {
                if (current !== draft.current) return;
                const changed = body !== current.paper.body;
                current.edit({ body, cursor }, changed);
                if (changed) {
                    setDeleted(false);
                    auto.current?.edit();
                }
            },
            jumpTo,
        ));
        return () => view.destroy();
    }, [paper, editorVersion]);

    useLayoutEffect(() => {
        const current = draft.current;
        const link = current?.paper.link ?? current?.paper.creating;
        setRemoteChanged(false);
        if (!current || !link || !host.inspect) {
            setLinkedBook('');
            return;
        }
        let latest = 0;
        const check = async () => {
            const request = ++latest;
            const remote = await host.inspect(link.id);
            if (
                request !== latest ||
                current !== draft.current ||
                (current.paper.link ?? current.paper.creating) !== link
            )
                return;
            if (current.paper.creating) {
                if (!remote || auto.current?.saving || dialog === 'send') return;
                if (remote.book !== 'trash') {
                    auto.current?.stop();
                    current.edit({ link: { ...link, auto: true }, creating: undefined });
                    return;
                }
            }
            if (remote && remote.book !== 'trash') {
                setLinkedBook(remote.book);
                // Follow edits in the other pane only while this copy is clean.
                if (
                    docked &&
                    auto.current?.enabled &&
                    current.paper.link?.auto &&
                    remote.body !== link.body &&
                    current.paper.body === link.body &&
                    !auto.current?.scheduled &&
                    !editor.current?.hasFocus &&
                    dialog !== 'send'
                ) {
                    current.edit({
                        body: remote.body,
                        cursor: remote.body.length,
                        link: { ...current.paper.link, body: remote.body },
                    });
                    resetEditor((v) => v + 1);
                    return;
                }
                setRemoteChanged(remote.body !== link.body);
                return;
            }
            if (host.fromNote === link.id) host.fromNote = undefined;
            auto.current?.stop();
            const unsent = current.paper.body !== link.body && !!current.paper.body.trim();
            current.edit({
                link: undefined,
                creating: undefined,
                ...(unsent ? { detached: true } : { body: '', cursor: 0 }),
            });
            // Drop the deleted note's undo history without moving focus to the editor.
            if (!unsent) resetEditor((v) => v + 1);
            setDialog((d) => (d === 'send' ? null : d));
            setDeleted(true);
        };
        // A failed read isn't evidence of deletion. Recheck on focus or the next change.
        const refresh = () => void check().catch(() => {});
        window.noteChanged = (id) => {
            if (id === link.id) refresh();
        };
        window.addEventListener('focus', refresh);
        refresh();
        return () => {
            latest++;
            window.noteChanged = undefined;
            window.removeEventListener('focus', refresh);
        };
    }, [paper, paper?.link, paper?.creating, docked, dialog === 'send']);

    useLayoutEffect(() => {
        if (!paper || (!paper.panel && !choosingNote) || dialog === 'settings') return;
        let active = true;
        void notebooks(host)
            .then(({ books, selected }) => {
                if (!active) return;
                const id = paper.link ? linkedBook : selected;
                setNotebook(books.find((b) => b.id === id)?.name ?? (id ? 'Notebook unavailable' : ''));
            })
            .catch(() => {
                if (active) setNotebook('');
            });
        return () => {
            active = false;
        };
    }, [paper, paper?.panel, paper?.link?.id, linkedBook, choosingNote, dialog === 'settings']);

    useLayoutEffect(() => {
        if (pageInput.current && pageInput.current !== document.activeElement)
            pageInput.current.value = String(page);
    }, [page, paper]);

    function jumpTo(target: Jump) {
        const current = draft.current?.paper;
        if (!current || !current.id.startsWith(target.paper)) {
            const linked = papers.find((p) => p.id.startsWith(target.paper));
            if (linked) void open(linked, target);
            else message('This quote belongs to a different paper.');
            return;
        }
        jump(
            target.page,
            current.marks.find((m) => m.id === target.mark),
        );
    }
    function jump(n: number, m?: Mark, y?: number) {
        const reader = viewer.current!;
        setBack(reader.where());
        reader.go(n, m, y);
        scroller.current?.focus({ preventScroll: true });
    }
    function previous() {
        if (back) viewer.current!.restore(back);
        setBack(null);
    }
    function zoom(value: Zoom, pointer?: WheelEvent) {
        showMenu();
        closeSelection();
        draft.current?.edit({ zoom: value });
        viewer.current?.setZoom(value, pointer);
    }
    function scale(delta: number, pointer?: WheelEvent) {
        zoom(clamp(Math.round((factor + delta) * 10) / 10, 0.3, 4), pointer);
    }
    function fitText() {
        const value = viewer.current?.textZoom();
        if (value) zoom(value);
        else {
            showMenu();
            message('No selectable text on this page.');
        }
    }
    function change(marks: Mark[], history = true) {
        const current = draft.current!;
        if (history) {
            older.current = [...older.current.slice(-49), current.paper.marks];
            newer.current = [];
        }
        current.edit({ marks });
        viewer.current?.paint(marks);
    }
    function undo(redo = false) {
        const stack = redo ? newer : older;
        const last = stack.current.pop();
        if (!last) return;
        (redo ? older : newer).current.push(draft.current!.paper.marks);
        change(last, false);
        closeSelection();
        setToast('');
    }
    function existingMark(sel: SelectionAt) {
        return draft.current!.paper.marks.find(
            (m) =>
                m.id === sel.markId ||
                (m.text === sel.text && JSON.stringify(m.fragments) === JSON.stringify(sel.fragments)),
        );
    }
    function makeMark(sel: SelectionAt, color: Color): Mark {
        return {
            text: sel.text,
            fragments: sel.fragments,
            id: crypto.randomUUID().replaceAll('-', '').slice(0, 12),
            color,
        };
    }
    function highlight(sel: SelectionAt, c: Color = color) {
        const data = draft.current!.paper;
        const existing = existingMark(sel);
        if (existing) {
            if (existing.color === c) return existing;
            const updated = { ...existing, color: c };
            change(data.marks.map((m) => (m === existing ? updated : m)));
            return updated;
        }
        const mark = makeMark(sel, c);
        change([...data.marks, mark]);
        return mark;
    }
    function apply(c: Color, sel = selected!) {
        setColor(c);
        highlight(sel, c);
        closeSelection();
    }
    function removeMark() {
        change(paper!.marks.filter((m) => m.id !== selected!.markId));
        closeSelection();
        message('Highlight removed', 'undo');
    }
    async function saveQuote(current: Draft) {
        const sync = auto.current!;
        await sync.flush();
        if (!(await current.flush()) || current !== draft.current) return;
        const { link, body } = current.paper;
        message(link?.body === body ? 'Saved to paper note' : 'Saved to local draft', 'open');
    }
    function addMarks(marks: Mark[], extra = '', background = false) {
        const current = draft.current!.paper;
        const view = editor.current!;
        const content = marks.map((m) => quote(current.id, m)).join('\n\n');
        const index = marks.length === 1 ? current.body.indexOf(anchor(current.id, marks[0])) : -1;
        if (!background) panel('notes');
        closeSelection();
        if (background) {
            if (index === -1 || extra) {
                const text = [index === -1 ? content : '', extra].filter(Boolean).join('\n\n');
                insert(view, text, 'background');
            }
            scroller.current?.focus({ preventScroll: true });
            void saveQuote(draft.current!);
            return;
        }
        if (index >= 0) {
            const line = view.state.doc.lineAt(index);
            const at =
                line.number < view.state.doc.lines
                    ? view.state.doc.line(line.number + 1).from
                    : line.to;
            view.dispatch({ selection: { anchor: at }, scrollIntoView: true });
            if (extra) insert(view, extra);
            else if (at === line.to)
                view.dispatch({
                    changes: { from: at, insert: '\n\n' },
                    selection: { anchor: at + 2 },
                    scrollIntoView: true,
                });
        } else insert(view, content + (extra ? '\n\n' + extra : ''));
        requestAnimationFrame(() => {
            view.dispatch({ scrollIntoView: true });
            if (innerWidth <= 1000 && marks.length === 1) viewer.current?.reveal(marks[0]);
        });
    }
    function cite(extra = '', destination?: string) {
        if (!selected) return;
        const existing = existingMark(selected);
        const active = docked ? host.dock?.current() : undefined;
        const link = paper!.link;
        // When the paper note itself is being edited, keep Inkdrop's unsaved buffer and undo history.
        const live =
            active?.editable &&
            active.id === link?.id &&
            auto.current?.enabled &&
            !auto.current.scheduled &&
            paper!.body === link.body;
        if (host.dock && (destination || live)) {
            const mark = existing ?? makeMark(selected, color);
            const id = destination ?? active!.id;
            const text = quote(paper!.id, mark) + (extra ? '\n\n' + extra : '');
            let receipt: InsertedQuote;
            try {
                receipt = host.dock.insert(id, text);
            } catch (e) {
                setError((e as Error).message);
                setTarget(undefined);
                return;
            }
            if (!existing) change([...paper!.marks, mark]);
            closeSelection();
            scroller.current?.focus({ preventScroll: true });
            message('Added to ' + receipt.title, receipt);
            return;
        }
        const m = existing ?? highlight(selected);
        addMarks([m], extra, docked && paper!.panel !== 'notes');
    }
    function pointerDown(e: PointerEvent) {
        if ((e.button !== 0 && e.button !== 1) || !paper || busy) return;
        const view = scroller.current!;
        if (e.target === view) {
            const rect = view.getBoundingClientRect();
            const x = e.clientX - rect.left - view.clientLeft;
            const y = e.clientY - rect.top - view.clientTop;
            if (x < 0 || x >= view.clientWidth || y < 0 || y >= view.clientHeight) return;
        }
        setMenu((prev) => (prev === 'find' ? prev : null));
        closeSelection();
        if (e.button === 1 || mode === 'pan') {
            e.preventDefault();
            view.setPointerCapture(e.pointerId);
            view.classList.add('panning');
            pan.current = {
                id: e.pointerId,
                x: e.clientX + view.scrollLeft,
                y: e.clientY + view.scrollTop,
            };
            return;
        }
        if (mode !== 'area') {
            textDrag.current = { id: e.pointerId };
            return;
        }
        const el = (e.target as Element).closest<HTMLElement>('.page');
        if (!el) return;
        e.preventDefault();
        scroller.current!.setPointerCapture(e.pointerId);
        const preview = document.createElement('div');
        preview.className = 'area-preview';
        el.append(preview);
        region.current = { x: e.clientX, y: e.clientY, page: el, preview };
    }
    function pointerOut(e: PointerEvent) {
        const drag = textDrag.current;
        if (!drag || drag.id !== e.pointerId) return;
        const layer = (e.target as Element).closest('.textLayer');
        if (!layer || (e.relatedTarget instanceof Node && layer.contains(e.relatedTarget))) return;
        // Chromium can extend a PDF range into the notes as the drag leaves the page.
        const sel = getSelection();
        if (sel?.rangeCount && !sel.isCollapsed) drag.range = sel.getRangeAt(0).cloneRange();
    }
    function endPan() {
        if (!pan.current) return;
        const view = scroller.current!;
        const { id } = pan.current;
        pan.current = null;
        view.classList.remove('panning');
        if (view.hasPointerCapture(id)) view.releasePointerCapture(id);
    }
    function pointerCancel() {
        endPan();
        textDrag.current = null;
        region.current?.preview.remove();
        region.current = null;
    }
    function pointerMove(e: PointerEvent) {
        const grab = pan.current;
        if (grab?.id === e.pointerId) {
            scroller.current!.scrollTo(grab.x - e.clientX, grab.y - e.clientY);
            return;
        }
        const area = region.current;
        if (!area) return;
        const r = area.page.getBoundingClientRect();
        const x = clamp(e.clientX, r.left, r.right),
            y = clamp(e.clientY, r.top, r.bottom);
        Object.assign(area.preview.style, {
            left: Math.min(x, area.x) - r.left + 'px',
            top: Math.min(y, area.y) - r.top + 'px',
            width: Math.abs(x - area.x) + 'px',
            height: Math.abs(y - area.y) + 'px',
        });
    }
    function pointerUp(e: PointerEvent) {
        if (pan.current?.id === e.pointerId) return endPan();
        const drag = textDrag.current;
        if (!region.current && drag?.id !== e.pointerId) return;
        textDrag.current = null;
        if (!paper || busy || e.button !== 0) return;
        const { clientX: x, clientY: y } = e;
        const area = region.current;
        if (area) {
            const bounds = area.preview.getBoundingClientRect();
            area.preview.remove();
            region.current = null;
            setMode('read');
            if (bounds.width < 5 || bounds.height < 5) return;
            const box = relative(area.page.getBoundingClientRect(), bounds);
            setSelected({
                text: '',
                fragments: [{ page: Number(area.page.dataset.pageNumber), boxes: [box] }],
                bounds,
            });
            return;
        }
        if (!(e.target as Element).closest('.textLayer')) {
            if (drag?.range) {
                const sel = getSelection();
                sel?.removeAllRanges();
                sel?.addRange(drag.range);
            } else if (!scroller.current?.contains(e.target as Node)) return closeSelection();
        }
        setTimeout(() => {
            const sel = readSelection(scroller.current!);
            if (sel && mode === 'pen') apply(color, sel);
            else if (sel) setSelected(sel);
            else if (getSelection()?.isCollapsed) setSelected(viewer.current?.markAt(x, y) ?? null);
        }, 0);
    }
    function stopWhole() {
        fullJob.current?.abort();
        fullJob.current = null;
        host.full?.cancel();
        setRunning(0);
    }
    async function startWhole(service: Service, retry?: number) {
        if (fullJob.current) return;
        const current = draft.current!;
        const data =
            current.paper.translation?.service === service
                ? current.paper.translation
                : { service, pages: {} };
        const job = (fullJob.current = new AbortController());
        setDialog(null);
        current.edit({ translation: data, panel: 'translation' });
        try {
            await translatePages(
                pdf.current!,
                data,
                host.full,
                job.signal,
                async (n) => {
                    if (job.signal.aborted) return false;
                    setRunning(n);
                    current.edit({ translation: data });
                    return current.flush();
                },
                retry,
                preferences(),
            );
        } finally {
            if (job === fullJob.current) {
                fullJob.current = null;
                setRunning(0);
            }
        }
    }
    async function exportWhole() {
        if (!paper?.translation) return;
        try {
            if (await host.save(paper.title + ' - Traditional Chinese', exportTranslation(paper)))
                message('Translation exported');
        } catch {
            setError('Could not export the translation. Try a different folder.');
        }
    }
    async function exportNote(source = paper) {
        if (!source) return;
        showMenu();
        try {
            if (await host.save(source.title, exportMarkdown(source))) message('Markdown exported');
        } catch {
            setError('Could not export your notes. Try a different folder.');
        }
    }
    async function removeCopy() {
        if (!removing || busy) return;
        setBusy(true);
        const active = removing === paper;
        try {
            if (active) {
                stopWhole();
                if (!(await checkpoint())) return;
            }
            await forget(removing);
            if (active) {
                viewer.current!.clear();
                const old = pdf.current;
                draft.current = null;
                auto.current = null;
                pdf.current = null;
                older.current = [];
                newer.current = [];
                setFocus(false);
                setExpanded(false);
                setBack(null);
                setMode('read');
                setToast('');
                if (old) await release(old);
            }
            host.clearCache?.();
            const updated = await library();
            setPapers(updated);
            if (active && updated.length) await open(updated[0]);
        } catch (e) {
            setError(
                e instanceof ReaderError
                    ? (e as Error).message
                    : 'Could not remove the local copy. Try again.',
            );
        } finally {
            setDialog(null);
            setRemoving(null);
            setBusy(false);
        }
    }
    async function exportBackup() {
        if (!paper?.backup) return;
        showMenu();
        try {
            if (await host.save(paper.title + ' - Draft backup', paper.backup))
                message('Backup exported');
        } catch {
            setError('Could not export the backup. Try a different folder.');
        }
    }
    async function syncDone(id: string, body: string, action: SyncAction) {
        const current = draft.current!;
        if (action === 'connect') {
            const local = current.paper.body;
            const combined = local === body ? local : [body, local].filter(Boolean).join('\n\n');
            panel('notes');
            if (combined !== local) insert(editor.current!, combined, 'replace');
        }
        if (action === 'load') {
            if (current.paper.body) {
                current.edit({ backup: current.paper.body });
                if (!(await current.flush()))
                    throw new ReaderError('Backup failed. Your draft is unchanged.');
            }
            panel('notes');
            insert(editor.current!, body, 'replace');
        }
        auto.current?.stop();
        setDeleted(false);
        const previous = current.paper.link;
        const automatic = previous?.id === id ? previous.auto : action === 'sent';
        current.edit({ link: { id, body, auto: automatic }, creating: undefined, detached: false });
        setDialog(null);
        if (await current.flush())
            message(
                action === 'connect'
                    ? 'Saved locally. Inkdrop has not changed.'
                    : action === 'load'
                      ? 'Loaded from Inkdrop. Press Ctrl+Z to undo.'
                      : 'Saved to Inkdrop',
            );
    }
    function cancel() {
        if (choosingNote) setTarget(undefined);
        else if (selected) closeSelection();
        else if (menu) showMenu();
        else if (mode !== 'read') {
            region.current?.preview.remove();
            region.current = null;
            setMode('read');
        } else if (editor.current?.hasFocus) scroller.current?.focus({ preventScroll: true });
        else if (focus) setFocus(false);
        else if (expanded && host.dock) setExpanded(false);
        else if (back) setBack(null);
        else scroller.current?.focus({ preventScroll: true });
    }
    function pageNumber() {
        const field = pageInput.current;
        if (!field || !paper) return;
        const n = Number(field.value);
        if (Number.isInteger(n) && n >= 1 && n <= paper.pageCount) viewer.current!.go(n);
        else {
            field.value = String(page);
            message(`Enter a page from 1 to ${paper.pageCount}.`);
        }
        field.blur();
    }
    function keydown(e: KeyboardEvent) {
        if (e.isComposing || e.keyCode === 229) return;
        if (dialog) {
            // Repeated native Escape presses can force a busy dialog closed despite onCancel.
            if (e.key === 'Escape') {
                e.preventDefault();
                document.querySelector<HTMLDialogElement>('dialog[open]')?.requestClose();
            }
            return;
        }
        const key = e.key.toLowerCase(),
            ctrl = e.ctrlKey || e.metaKey;
        const editing = (e.target as Element)?.closest(
            'input,textarea,select,[contenteditable="true"]',
        );
        if (key === 'escape') {
            if (e.target === pageInput.current) pageInput.current!.value = String(page);
            e.preventDefault();
            if (!paper && !menu) void close();
            else cancel();
            return;
        }
        if (ctrl && e.altKey && key === 'p') {
            e.preventDefault();
            void close();
            return;
        }
        if (busy) return;
        if (ctrl && key === 'o') {
            e.preventDefault();
            pick();
            return;
        }
        if (!paper) return;
        if (ctrl && key === 's') {
            e.preventDefault();
            void checkpoint().then((ok) => {
                if (ok) message(paper.link?.body === paper.body ? 'Saved to Inkdrop' : 'Saved locally');
            });
            return;
        }
        if (ctrl && key === 'f') {
            e.preventDefault();
            closeSelection();
            setMenu('find');
            requestAnimationFrame(() =>
                document.querySelector<HTMLInputElement>('.find input')?.select(),
            );
            return;
        }
        if (editing || translating) return;
        if (ctrl) {
            if (key === 'p') showMenu('library');
            else if (key === 'g') {
                setPeek(true);
                requestAnimationFrame(() => pageInput.current?.select());
            } else if (key === '=' || key === '+') scale(0.1);
            else if (key === '-') scale(-0.1);
            else if (key === '0') zoom('auto');
            else if (key === 'z') undo(e.shiftKey);
            else if (key === 'y') undo(true);
            else if (key === 'c' && selected?.text) host.copy(selected.text);
            else return;
        } else if (e.altKey && key === 'arrowleft') previous();
        else if (e.altKey) return;
        else if (key === 'h') selected ? apply(color) : toggleTool('pen');
        else if (key === 'r') toggleTool('area');
        else if (key === 'n') selected ? cite() : panel(paper.panel === 'notes' ? null : 'notes');
        else if (key === 'f') showFocus();
        else if (key === 't' && selected?.text) setTranslating(e.shiftKey ? 'choose' : 'quick');
        else if (key === '?') setDialog('help');
        else if (key === 'delete' && selected?.markId) removeMark();
        else if (['1', '2', '3'].includes(key) && selected)
            apply((Object.keys(colors) as Color[])[Number(key) - 1]);
        else if (key === 'arrowright' || key === 'arrowleft')
            viewer.current!.go(page + (key === 'arrowright' ? 1 : -1));
        else return;
        e.preventDefault();
    }
    useLayoutEffect(() => {
        window.closeReader = () => close();
        window.jumpReader = (target) => {
            if (busy || dialog) return;
            showMenu();
            closeSelection();
            jumpTo(target);
        };
        document.addEventListener('keydown', keydown);
        function copy(e: ClipboardEvent) {
            const anchor = getSelection()?.anchorNode;
            if (selected?.text && anchor && scroller.current?.contains(anchor) && e.clipboardData) {
                e.clipboardData.setData('text/plain', selected.text);
                e.preventDefault();
            }
        }
        document.addEventListener('copy', copy);
        function outside(e: PointerEvent) {
            const target = e.target as Element;
            if (dialog === 'ai' && target.closest('.modal')) return;
            if (!target.closest('.popover,.menu-host')) showMenu();
            if (!target.closest('.float,.pdf-area')) closeSelection();
        }
        document.addEventListener('pointerdown', outside, true);
        document.addEventListener('pointerup', pointerUp, true);
        document.addEventListener('pointercancel', pointerCancel, true);
        window.addEventListener('blur', endPan);
        function wheel(e: WheelEvent) {
            if (e.ctrlKey || e.metaKey) {
                e.preventDefault();
                scale(e.deltaY > 0 ? -0.1 : 0.1, e);
            }
        }
        const container = scroller.current!;
        container.addEventListener('wheel', wheel, { passive: false });
        return () => {
            document.removeEventListener('keydown', keydown);
            document.removeEventListener('copy', copy);
            document.removeEventListener('pointerdown', outside, true);
            document.removeEventListener('pointerup', pointerUp, true);
            document.removeEventListener('pointercancel', pointerCancel, true);
            window.removeEventListener('blur', endPan);
            container.removeEventListener('wheel', wheel);
        };
    });

    const narrow = viewportWidth <= 1000;
    const panelWidth = clamp(
        paper?.width ?? 340,
        290,
        Math.min(540, Math.max(290, viewportWidth * 0.44)),
    );
    const list = paper ? inReadingOrder(paper.marks) : [];
    const rest = paper ? uncited(paper) : [];
    const linked = paper?.link;
    const occupied =
        !!host.fromNote && papers.some((p) => p.id !== paper?.id && p.link?.id === host.fromNote);
    const mayLink = host.fromNote && !occupied && !linked;
    const sync = auto.current;
    function settings() {
        showMenu();
        setDialog('settings');
    }
    const failed = draft.current?.error;
    const saveError = failed && (
        <section
            key="save-error"
            onMouseDown={(e) => e.preventDefault()}
            class={paper?.panel ? 'inline-error' : 'alert'}
            role="alert"
        >
            <span>{failed}</span>
            <button onClick={() => void draft.current!.flush()}>Retry</button>
            <button onClick={() => void exportNote()}>Export backup…</button>
        </section>
    );
    return (
        <main
            data-theme={isDark ? 'dark' : 'light'}
            class={`${docked ? 'docked' : ''} ${focus ? 'focus' : ''} ${peek || menu || mode !== 'read' ? 'peek' : ''} ${mode}`}
            onDragOver={(e) => {
                if (e.dataTransfer?.types.includes('Files')) {
                    e.preventDefault();
                    setDrag(true);
                }
            }}
            onDragLeave={(e) => {
                if (!e.relatedTarget) setDrag(false);
            }}
            onDropCapture={(e) => {
                if (!e.dataTransfer?.types.includes('Files')) return;
                e.preventDefault();
                e.stopPropagation();
                setDrag(false);
                if (dialog || busy) return;
                const files = e.dataTransfer?.files;
                if (files?.length === 1) void open(files[0]);
                else setError('Drop one PDF at a time.');
            }}
            onMouseMove={(e) => {
                if (focus) {
                    if (e.clientY < 46) setPeek(true);
                    else if (e.clientY > 60) setPeek(false);
                }
            }}
        >
            <input
                type="file"
                hidden
                accept=".pdf,application/pdf"
                ref={input}
                onChange={(e) => {
                    const next = e.currentTarget.files?.[0];
                    e.currentTarget.value = '';
                    if (next) void open(next);
                }}
            />
            <header class={paper ? 'topbar' : 'topbar welcome'}>
                <div class="bar-left">
                    {paper && (
                        <div class="menu-host title-host">
                            <button
                                class="title"
                                onClick={() => showMenu('library')}
                                title={paper.title}
                                aria-label="Recent papers"
                                aria-expanded={menu === 'library'}
                            >
                                {viewportWidth < 460 ? (
                                    <FileText size={18} />
                                ) : (
                                    <span>{paper.title}</span>
                                )}
                                <ChevronDown size={14} />
                            </button>
                            {menu === 'library' && (
                                <LibraryMenu
                                    papers={papers.map((p) => (p.id === paper.id ? paper : p))}
                                    current={paper.id}
                                    choose={(p) => {
                                        if (p.id === paper.id) showMenu();
                                        else void open(p);
                                    }}
                                    open={pick}
                                    remove={(p) => {
                                        setRemoving(p);
                                        setDialog('remove');
                                        showMenu();
                                    }}
                                />
                            )}
                        </div>
                    )}
                </div>
                {paper && (
                    <>
                        <div class="pager">
                            <IconButton
                                icon={ChevronLeft}
                                label="Previous page"
                                disabled={page <= 1}
                                onClick={() => viewer.current!.go(page - 1)}
                            />
                            <div class="folio">
                                <input
                                    ref={pageInput}
                                    type="text"
                                    inputMode="numeric"
                                    aria-label="Go to page"
                                    title="Go to page  Ctrl G"
                                    onFocus={(e) => e.currentTarget.select()}
                                    onKeyDown={(e) => {
                                        if (!e.isComposing && e.key === 'Enter') pageNumber();
                                    }}
                                    onBlur={(e) => (e.currentTarget.value = String(page))}
                                />
                                <span>/ {paper.pageCount}</span>
                            </div>
                            <IconButton
                                icon={ChevronRight}
                                label="Next page"
                                disabled={page >= paper.pageCount}
                                onClick={() => viewer.current!.go(page + 1)}
                            />
                            <div class="menu-host zoom-host">
                                <button
                                    class="zoom"
                                    title="Zoom · Ctrl + wheel · Middle-drag to pan"
                                    onClick={() => showMenu('zoom')}
                                >
                                    {Math.round(factor * 100)}%<ChevronDown size={13} />
                                </button>
                                {menu === 'zoom' && (
                                    <div class="popover zoom-menu">
                                        <div class="zoom-step">
                                            <IconButton
                                                icon={Minus}
                                                label="Zoom out"
                                                onClick={() => scale(-0.1)}
                                            />
                                            {Math.round(factor * 100)}%
                                            <IconButton
                                                icon={Plus}
                                                label="Zoom in"
                                                onClick={() => scale(0.1)}
                                            />
                                        </div>
                                        <button class="menu-item" onClick={fitText}>
                                            Fit text{' '}
                                            {typeof paper.zoom === 'object' && <Check size={15} />}
                                        </button>
                                        {(
                                            [
                                                ['auto', 'Auto fit'],
                                                ['width', 'Fit width'],
                                                [1, '100%'],
                                                [1.5, '150%'],
                                                [2, '200%'],
                                            ] as const
                                        ).map(([z, label]) => (
                                            <button key={z} class="menu-item" onClick={() => zoom(z)}>
                                                {label}
                                                {(typeof paper.zoom === 'number' && factor < paper.zoom
                                                    ? z === 'width'
                                                    : paper.zoom === z) && <Check size={15} />}
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>
                        <div class="bar-right">
                            <div class="menu-host">
                                <IconButton
                                    icon={Search}
                                    label="Find in paper"
                                    shortcut="Ctrl F"
                                    active={menu === 'find'}
                                    onClick={() => showMenu('find')}
                                />
                                {menu === 'find' && (
                                    <FindBar
                                        matches={matches}
                                        reader={viewer.current!}
                                        close={() => showMenu()}
                                    />
                                )}
                            </div>
                            {mode === 'pan' && (
                                <IconButton
                                    icon={Hand}
                                    label="Turn off hand tool"
                                    active
                                    onClick={() => toggleTool('pan')}
                                />
                            )}
                            {mode === 'area' && (
                                <button
                                    class="active area-tool"
                                    aria-label="Select area"
                                    onClick={() => toggleTool('area')}
                                >
                                    <Scan />
                                    {viewportWidth > 600 && 'Select area'}
                                </button>
                            )}
                            <div class="menu-host pen-host">
                                <IconButton
                                    icon={Highlighter}
                                    label={mode === 'pen' ? 'Turn off highlighter' : 'Highlighter'}
                                    shortcut="H"
                                    active={mode === 'pen'}
                                    onClick={() => toggleTool('pen')}
                                />
                                {mode === 'pen' && (
                                    <button
                                        class="ink-color"
                                        aria-label="Choose color"
                                        onClick={() => showMenu('pen')}
                                    >
                                        <i class={color} />
                                        <ChevronDown size={12} />
                                    </button>
                                )}
                                {menu === 'pen' && (
                                    <div class="popover nib">
                                        <Dots
                                            active={color}
                                            choose={(c) => {
                                                setColor(c);
                                                showMenu();
                                            }}
                                        />
                                    </div>
                                )}
                            </div>
                            <IconButton
                                icon={PanelRight}
                                label={paper.panel ? 'Hide notes' : 'Show notes'}
                                shortcut="N"
                                active={!!paper.panel}
                                onClick={() => panel(paper.panel ? null : 'notes')}
                            />
                            <div class="menu-host">
                                <IconButton
                                    icon={Ellipsis}
                                    label="More"
                                    active={menu === 'more'}
                                    onClick={() => showMenu('more')}
                                />
                                {menu === 'more' && (
                                    <div class="popover more">
                                        <MenuItem
                                            icon={FilePlus2}
                                            label="Open PDF"
                                            shortcut="Ctrl O"
                                            action={pick}
                                        />
                                        {docked && (
                                            <MenuItem
                                                icon={ArrowLeftRight}
                                                label="Swap sides"
                                                action={() => {
                                                    host.dock!.move();
                                                    showMenu();
                                                }}
                                            />
                                        )}
                                        {docked && linked && (
                                            <MenuItem
                                                icon={NotebookPen}
                                                label="Open paper note"
                                                action={() => {
                                                    showMenu();
                                                    openInInkdrop(linked.id);
                                                }}
                                            />
                                        )}
                                        <MenuItem
                                            icon={Focus}
                                            label={focus ? 'Exit focus mode' : 'Focus mode'}
                                            shortcut="F"
                                            action={showFocus}
                                        />
                                        <MenuItem
                                            icon={Hand}
                                            label={mode === 'pan' ? 'Turn off hand tool' : 'Hand tool'}
                                            shortcut="Middle drag"
                                            action={() => toggleTool('pan')}
                                        />
                                        <MenuItem
                                            icon={Scan}
                                            label="Mark a figure or equation"
                                            shortcut="R"
                                            action={() => toggleTool('area')}
                                        />
                                        <MenuItem
                                            icon={Undo2}
                                            label="Undo highlight"
                                            shortcut="Ctrl Z"
                                            disabled={!older.current.length}
                                            action={() => {
                                                undo();
                                                showMenu();
                                            }}
                                        />
                                        <MenuItem
                                            icon={Redo2}
                                            label="Redo highlight"
                                            shortcut="Ctrl Y"
                                            disabled={!newer.current.length}
                                            action={() => {
                                                undo(true);
                                                showMenu();
                                            }}
                                        />
                                        <hr />
                                        <MenuItem
                                            icon={Languages}
                                            label={
                                                paper.translation
                                                    ? 'View translation'
                                                    : 'Translate entire paper…'
                                            }
                                            action={() => {
                                                showMenu();
                                                if (paper.translation) panel('translation');
                                                else setDialog('whole');
                                            }}
                                        />
                                        <MenuItem
                                            icon={Download}
                                            label="Export Markdown"
                                            action={() => void exportNote()}
                                        />
                                        {paper.backup && (
                                            <MenuItem
                                                icon={Download}
                                                label="Export draft backup"
                                                action={() => void exportBackup()}
                                            />
                                        )}
                                        <MenuItem icon={Settings} label="Settings" action={settings} />
                                        <MenuItem
                                            icon={Keyboard}
                                            label="Keyboard shortcuts"
                                            shortcut="?"
                                            action={() => {
                                                showMenu();
                                                setDialog('help');
                                            }}
                                        />
                                        <hr />
                                        <small class="theme-heading">Appearance</small>
                                        <div class="themes">
                                            {[
                                                ['host', 'Inkdrop'],
                                                ['light', 'Light'],
                                                ['dark', 'Dark'],
                                            ].map(([k, label]) => (
                                                <button
                                                    key={k}
                                                    aria-pressed={dark === k}
                                                    onClick={() => {
                                                        setDark(k);
                                                        localStorage.setItem('paper-reading.theme', k);
                                                    }}
                                                >
                                                    {label}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    </>
                )}
                <div class="window-controls">
                    {!paper && <IconButton icon={Settings} label="Settings" onClick={settings} />}
                    {focus && (
                        <IconButton
                            icon={PanelTopOpen}
                            label="Exit focus"
                            shortcut="F"
                            onClick={showFocus}
                        >
                            <span>Exit focus</span>
                        </IconButton>
                    )}
                    {paper && (
                        <IconButton
                            icon={expanded ? Minimize2 : Maximize2}
                            label={expanded ? 'Restore window' : 'Expand reader'}
                            onClick={() => setExpanded(!expanded)}
                        />
                    )}
                    <IconButton
                        icon={X}
                        label="Back to Inkdrop"
                        title="Close reader · Back to Inkdrop"
                        onClick={() => void close()}
                    />
                </div>
            </header>
            <div class="workspace">
                <section class="paper-space">
                    <div
                        class="pdf-area"
                        tabIndex={0}
                        ref={scroller}
                        aria-label="Original PDF"
                        onPointerDown={(e) => pointerDown(e as PointerEvent)}
                        onPointerOut={(e) => pointerOut(e as PointerEvent)}
                        onPointerMove={(e) => pointerMove(e as PointerEvent)}
                        onLostPointerCapture={endPan}
                        onAuxClick={(e) => {
                            if (e.button === 1) e.preventDefault();
                        }}
                    >
                        <div class="pdfViewer" />
                    </div>
                    {!paper && <Empty open={pick} busy={busy} />}
                    {back && (
                        <button key={back.page + '-' + back.top} class="return" onClick={previous}>
                            <ArrowLeft />
                            Back to page {back.page}
                        </button>
                    )}
                </section>
                {paper && (
                    <aside
                        class={!paper.panel ? 'closed' : ''}
                        style={{
                            width: panelWidth + 'px',
                            '--drawer-height': (paper.drawerHeight ?? 40) + '%',
                        }}
                    >
                        <div
                            class="resize"
                            role="separator"
                            aria-label="Resize notes"
                            aria-orientation={narrow ? 'horizontal' : 'vertical'}
                            onPointerDown={(e) => {
                                moving.current = true;
                                e.currentTarget.setPointerCapture(e.pointerId);
                            }}
                            onPointerUp={() => {
                                moving.current = false;
                            }}
                            onPointerCancel={() => {
                                moving.current = false;
                            }}
                            onPointerMove={(e) => {
                                if (moving.current) {
                                    draft.current!.edit(
                                        narrow
                                            ? {
                                                  drawerHeight: clamp(
                                                      (100 * (innerHeight - e.clientY)) /
                                                          e.currentTarget.closest('.workspace')!
                                                              .clientHeight,
                                                      28,
                                                      65,
                                                  ),
                                              }
                                            : { width: clamp(innerWidth - e.clientX, 290, 540) },
                                        false,
                                    );
                                    redraw();
                                }
                            }}
                        />
                        <div class="tabs">
                            <button
                                aria-pressed={paper.panel === 'notes'}
                                onClick={() => panel('notes')}
                            >
                                Notes
                            </button>
                            <button
                                aria-pressed={paper.panel === 'marks'}
                                onClick={() => panel('marks')}
                            >
                                Highlights <small>{list.length}</small>
                            </button>
                            {paper.translation && (
                                <button
                                    aria-pressed={paper.panel === 'translation'}
                                    onClick={() => panel('translation')}
                                >
                                    Translation
                                </button>
                            )}
                            <span />
                        </div>
                        {paper.panel && saveError}
                        <div
                            key="note-editor"
                            class="editor"
                            hidden={paper.panel !== 'notes'}
                            ref={note}
                        />
                        {paper.panel === 'marks' && (
                            <Marks
                                marks={list}
                                go={(m) => jump(m.fragments[0].page, m)}
                                add={(m) => addMarks([m])}
                                all={rest.length ? () => addMarks(rest) : undefined}
                            />
                        )}
                        {paper.panel === 'translation' && paper.translation ? (
                            <TranslationPanel
                                paper={paper}
                                page={page}
                                running={running}
                                stop={stopWhole}
                                start={(n) => void startWhole(paper.translation!.service, n)}
                                change={() => setDialog('whole')}
                                save={() => void exportWhole()}
                                go={(n, y) => jump(n, undefined, y)}
                                notes={() => panel('notes')}
                            />
                        ) : (
                            <NoteFooter
                                sync={sync!}
                                notebook={notebook}
                                remoteChanged={remoteChanged}
                                deleted={deleted}
                                mayLink={!!mayLink}
                                hasQuotes={!!rest.length}
                                open={openInInkdrop}
                                settings={settings}
                                send={() => {
                                    if (!paper.body.trim() && rest.length) addMarks(rest);
                                    sync?.stop(false);
                                    setToast('');
                                    setDialog('send');
                                }}
                            />
                        )}
                    </aside>
                )}
            </div>
            {selected &&
                paper &&
                (translating ? (
                    <Assistant
                        choose={translating === 'choose'}
                        settings={() => {
                            setTranslating(null);
                            setDialog('ai');
                        }}
                        host={host}
                        selected={selected}
                        add={cite}
                        tell={message}
                        close={() => {
                            setTranslating(null);
                            scroller.current?.focus({ preventScroll: true });
                        }}
                    />
                ) : choosingNote ? (
                    <Float selection={selected}>
                        <div class="quote-choices">
                            <div>
                                <strong>Add to</strong>
                                <IconButton
                                    icon={X}
                                    label="Back to selection"
                                    onClick={() => setTarget(undefined)}
                                />
                            </div>
                            <button onClick={() => cite()}>
                                <NotebookPen />
                                <span>
                                    Paper note{' '}
                                    <small>
                                        {sync?.enabled ? notebook || 'Inkdrop' : 'Local draft'} ·
                                        Default
                                    </small>
                                </span>
                            </button>
                            <button
                                disabled={!target?.editable}
                                onClick={() => target && cite('', target.id)}
                            >
                                <FileText />
                                <span>
                                    Current note{' '}
                                    <small>
                                        {target?.editable
                                            ? 'Append to ' + target.title
                                            : 'Open an editable private note in Inkdrop'}
                                    </small>
                                </span>
                            </button>
                        </div>
                    </Float>
                ) : (
                    <Float selection={selected}>
                        <Dots
                            choose={apply}
                            active={paper.marks.find((m) => m.id === selected.markId)?.color}
                        />
                        <span class="divider" />
                        {selected.text && (
                            <div class="split-action">
                                <button
                                    onClick={() => setTranslating('quick')}
                                    title={
                                        'Translate selection · ' +
                                        services[preferredService() || 'agy'] +
                                        '  T'
                                    }
                                >
                                    <Languages />
                                    Translate
                                </button>
                                <button
                                    aria-label="Translation service"
                                    title="Choose a service  Shift T"
                                    onClick={() => setTranslating('choose')}
                                >
                                    <ChevronDown size={13} />
                                </button>
                            </div>
                        )}
                        <div class={docked ? 'split-action' : ''}>
                            <button onClick={() => cite()} title="Add to paper note  N">
                                <NotebookPen />
                                Add note
                            </button>
                            {docked && (
                                <button
                                    aria-label="Note destination"
                                    title="Choose where to insert this quote"
                                    onClick={() => setTarget(host.dock!.current() ?? null)}
                                >
                                    <ChevronDown size={13} />
                                </button>
                            )}
                        </div>
                        {selected.text && (
                            <IconButton
                                icon={Copy}
                                label="Copy selection"
                                onClick={() => {
                                    host.copy(selected.text);
                                    closeSelection();
                                    message('Selection copied');
                                }}
                            />
                        )}
                        {selected.markId && (
                            <IconButton icon={Trash2} label="Remove highlight" onClick={removeMark} />
                        )}
                    </Float>
                ))}
            {drag && (
                <div class="drop">
                    <FilePlus2 />
                    Drop PDF to open
                </div>
            )}
            {busy && paper && <div class="pending">Opening…</div>}
            {toast && !dialog && (
                <div class="toast" role="status">
                    <span title={toast}>{toast}</span>
                    {typeof toastAction === 'object' && (
                        <>
                            <button
                                onClick={() => {
                                    message(
                                        toastAction.undo()
                                            ? 'Quote removed'
                                            : 'Note changed. Use Undo in Inkdrop.',
                                    );
                                    scroller.current?.focus({ preventScroll: true });
                                }}
                            >
                                Undo
                            </button>
                            <button
                                onClick={() => {
                                    setToast('');
                                    toastAction.show();
                                }}
                            >
                                Go to note
                            </button>
                        </>
                    )}
                    {toastAction === 'undo' && <button onClick={() => undo()}>Undo</button>}
                    {toastAction === 'open' && paper && (
                        <button
                            onClick={() => {
                                setToast('');
                                if (linked && linked.body === paper.body) openInInkdrop(linked.id);
                                else panel('notes');
                            }}
                        >
                            Open
                        </button>
                    )}
                </div>
            )}
            {error && (
                <div class="alert" role="alert">
                    {error}
                    <IconButton icon={X} label="Dismiss error" onClick={() => setError('')} />
                </div>
            )}
            {!paper?.panel && saveError}
            {dialog === 'unsaved' && paper && (
                <CloseUnsaved
                    error={failed}
                    saving={!!draft.current?.saving || !!sync?.saving}
                    save={() => host.save(paper.title + ' - Backup', exportMarkdown(paper))}
                    stay={() => setDialog(null)}
                    leave={finishClose}
                />
            )}
            {dialog === 'whole' && paper && (
                <ConfirmWhole
                    paper={paper}
                    close={() => setDialog(null)}
                    start={(s) => void startWhole(s)}
                />
            )}
            {(dialog === 'settings' || dialog === 'ai') && (
                <ReaderSettings startAI={dialog === 'ai'} host={host} close={() => setDialog(null)} />
            )}
            {dialog === 'help' && <Shortcuts close={() => setDialog(null)} />}
            {dialog === 'send' && paper && (
                <SendNote
                    paper={paper}
                    host={host}
                    occupied={occupied}
                    finish={syncDone}
                    close={() => setDialog(null)}
                />
            )}
            {dialog === 'remove' && removing && (
                <Modal title="Remove local copy?" close={() => setDialog(null)}>
                    <p class="note-title">{removing.title}</p>
                    <p>
                        This removes the local PDF, translation, highlights, drafts and backup. The
                        original file and Inkdrop note will stay intact.
                    </p>
                    {removing.body && removing.link?.body !== removing.body && (
                        <p class="warning">You will lose changes that have not been sent to Inkdrop.</p>
                    )}
                    <div class="actions">
                        {(removing.marks.length > 0 ||
                            (removing.body && removing.link?.body !== removing.body)) && (
                            <button
                                disabled={busy}
                                class="text-button"
                                onClick={() => void exportNote(removing)}
                            >
                                Export notes
                            </button>
                        )}
                        <button data-default disabled={busy} onClick={() => setDialog(null)}>
                            Cancel
                        </button>
                        <button class="danger" disabled={busy} onClick={() => void removeCopy()}>
                            Remove copy
                        </button>
                    </div>
                </Modal>
            )}
        </main>
    );
}

window.launchReader = (host) => {
    // Inkdrop can keep the 1.0 entry point in memory while loading the new reader from disk.
    if (!host.setMode) {
        const frame = window.frameElement!;
        const dialog = frame.closest<HTMLDialogElement>('#paper-reading')!;
        dialog.removeAttribute('style');
        frame.setAttribute('title', 'Paper Reading');
        host.setMode = setupDialog(dialog, () => void window.closeReader?.());
    }
    render(<App host={host} />, document.getElementById('app')!);
};
