export const colors = { yellow: 'Yellow', green: 'Green', blue: 'Blue' };
export type Color = keyof typeof colors;
export type Box = { x: number; y: number; w: number; h: number };
export type Fragment = { page: number; boxes: Box[] };
export type SelectionData = { text: string; fragments: Fragment[] };
export type Mark = SelectionData & { id: string; color: Color };
export type Location = { page: number; top: number; left: number };
export type Zoom = 'auto' | 'width' | number | { textWidth: number; center: number };

export type Paper = {
    id: string;
    title: string;
    fileName: string;
    pageCount: number;
    opened: number;
    version: number;
    position: Location;
    zoom: Zoom;
    panel: 'notes' | 'marks' | 'translation' | null;
    translation?: import('./translation.ts').Translation;
    width: number;
    drawerHeight?: number;
    body: string;
    cursor: number;
    marks: Mark[];
    link?: { id: string; body: string; auto?: boolean };
    creating?: { id: string; body: string };
    // Don't recreate a deleted note from unsent edits.
    detached?: boolean;
    backup?: string;
};

export type Book = { id: string; name: string };
export type RemoteNote = { id: string; rev: string; title: string; body: string };
export type Destination = { book: string; title: string; newId?: string } | { id: string; rev: string };
export type Jump = { paper: string; mark: string; page: number };
export class ReaderError extends Error {
    name = 'ReaderError';
}

export type CurrentNote = { id: string; title: string; editable: boolean };
export type InsertedQuote = { title: string; undo(): boolean; show(): void };

export type Host = {
    setMode(mode: 'welcome' | 'reader' | 'expanded' | 'settings'): void;
    dock?: {
        move(): void;
        current(): CurrentNote | undefined;
        insert(id: string, text: string): InsertedQuote;
        open(id: string): void;
    };
    assistant: ReturnType<typeof import('./ai.ts').assistant>;
    full: Host['assistant'];
    clearCache(): void;
    dark: boolean;
    fromNote?: string;
    jump?: Jump;
    books(): Promise<Book[]>;
    ensurePapers(): Promise<string>;
    autoSave: boolean;
    setAutoSave(value: boolean): void;
    inspect(id: string): Promise<{ book: string; body: string } | null>;
    newNoteId(): Promise<string>;
    read(id: string): Promise<RemoteNote>;
    write(to: Destination, body: string): Promise<string>;
    copy(text: string): void;
    external(url: string): void;
    save(name: string, text: string): Promise<boolean>;
    close(noteId?: string): void;
};

declare global {
    interface Window {
        launchReader: (host: Host) => void;
        closeReader?: () => Promise<void>;
        jumpReader?: (jump: Jump) => void;
        noteChanged?: (id: string) => void;
    }
}

export function newPaper(id: string, fileName: string, title: string, pageCount: number): Paper {
    return {
        id,
        fileName,
        title: title.trim() || fileName.replace(/\.pdf$/i, ''),
        pageCount,
        opened: Date.now(),
        version: 0,
        position: { page: 1, top: 0, left: 0 },
        zoom: 'auto',
        panel: null,
        width: 340,
        body: '',
        cursor: 0,
        marks: [],
    };
}

export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

// A short, valid Markdown anchor keeps notes readable without the plugin.
export function anchor(paperId: string, mark: Mark) {
    return `#paper-${paperId.slice(0, 16)}-${mark.id}-${mark.fragments[0].page}`;
}

export function parseAnchor(value: string): Jump | undefined {
    const hit = /^#paper-([\da-f]{16})-([\da-f]{12})-(\d{1,6})$/.exec(value);
    if (hit) return { paper: hit[1], mark: hit[2], page: Number(hit[3]) };
}

// Keep imported text literal in a Markdown preview, especially remote images and HTML.
export function literal(text: string) {
    return text
        .replace(/\\/g, '\\\\')
        .replace(/([\[\]`*_<>~|])/g, '\\$1')
        .replace(/^(\s*)([#>+-])(?=\s)/gm, '$1\\$2');
}

export function quote(paperId: string, mark: Mark) {
    const first = mark.fragments[0].page;
    const last = mark.fragments.at(-1)!.page;
    const pages = first === last ? `p. ${first}` : `pp. ${first}–${last}`;
    const text = literal(mark.text) || 'Figure or equation';
    return `> [${pages}](${anchor(paperId, mark)}) ${text.replace(/\n/g, '\n> ')}`;
}

export function inReadingOrder(marks: Mark[]) {
    return marks.toSorted((a, b) => {
        const x = a.fragments[0],
            y = b.fragments[0];
        return x.page - y.page || x.boxes[0].y - y.boxes[0].y || x.boxes[0].x - y.boxes[0].x;
    });
}

export function uncited(paper: Paper) {
    return inReadingOrder(paper.marks).filter((mark) => !paper.body.includes(anchor(paper.id, mark)));
}

export function exportMarkdown(paper: Paper) {
    const rest = uncited(paper);
    return (
        [
            '# ' + literal(paper.title),
            paper.body.trim(),
            rest.length
                ? '## Other highlights\n\n' + rest.map((m) => quote(paper.id, m)).join('\n\n')
                : '',
        ]
            .filter(Boolean)
            .join('\n\n') + '\n'
    );
}

export function syncState(base: string, local: string, remote: string) {
    if (local === remote) return 'same';
    if (remote === base) return 'push';
    return local === base ? 'pull' : 'conflict';
}
