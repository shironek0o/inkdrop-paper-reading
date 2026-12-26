import type { Book, Host } from './model.ts';
import type { Draft } from './storage.ts';

const notebookKey = 'paper-reading.defaultBook';
const createPapers = 'new-papers';

export async function notebooks(host: Host) {
    const books = await host.books();
    const root = books.find((b) => b.name.trim().toLowerCase() === 'papers');
    if (!root && typeof host.ensurePapers === 'function') {
        books.unshift({ id: createPapers, name: 'Papers' });
    }
    const pinned = localStorage.getItem(notebookKey) ?? createPapers;
    const selected = pinned === createPapers && root ? root.id : pinned;
    return { books, selected: books.some((b) => b.id === selected) ? selected : '' };
}

export function chooseNotebook(id: string) {
    localStorage.setItem(notebookKey, id);
}

export function bookLabel(b: Book) {
    return b.id === createPapers ? 'Papers (create on first save)' : b.name;
}

export async function newNote(
    host: Host,
    title: string,
    body: string,
    override?: string,
    newId?: string,
) {
    const { books, selected } = await notebooks(host);
    const choice = override ?? selected;
    if (!choice || !books.some((b) => b.id === choice)) {
        throw new Error('Notebook unavailable. Choose a notebook in Settings.');
    }
    const book = choice === createPapers ? await host.ensurePapers() : choice;
    // Keep following renames and moves, without making a one-off destination the default.
    if (choice === selected) chooseNotebook(book);
    return host.write({ book, title: title.slice(0, 256), newId }, body);
}

// One writer per open paper. Only editor changes schedule a write, never opening a PDF.
export class AutoSave {
    private timer = 0;
    private pending = false;
    private running?: Promise<void>;
    private localDraft: boolean;
    issue: 'conflict' | 'failed' | 'review' | null = null;
    constructor(
        private host: Host,
        readonly draft: Draft,
        private changed: () => void,
    ) {
        const { body, link } = draft.paper;
        this.localDraft = !link && !!body.trim();
        if (link?.auto && body.trim() && link.body !== body) this.issue = 'review';
    }
    get enabled() {
        const { link, detached } = this.draft.paper;
        return !!this.host.autoSave && !detached && (link ? !!link.auto : !this.localDraft);
    }
    get saving() {
        return !!this.running;
    }
    get scheduled() {
        return this.saving || (this.enabled && this.pending);
    }
    stop(reset = true) {
        clearTimeout(this.timer);
        this.pending = false;
        if (reset) {
            this.localDraft = false;
            this.issue = null;
        }
    }
    edit() {
        const { body, link, backup } = this.draft.paper;
        if (!link && !this.host.autoSave) this.localDraft = !!body.trim();
        // Undo after "Load Inkdrop version" must keep the restored draft local until review.
        if (link?.auto && backup && body === backup && body !== link.body) {
            this.stop();
            this.issue = 'review';
        }
        if (!this.enabled || this.issue) return;
        clearTimeout(this.timer);
        this.pending = true;
        this.timer = window.setTimeout(() => void this.flush(), 900);
    }
    async flush() {
        clearTimeout(this.timer);
        if (!this.enabled) this.pending = false;
        if (this.pending && !this.running) {
            this.running = this.write();
            this.changed();
        }
        await this.running;
    }
    private async write() {
        try {
            while (this.pending && this.enabled) {
                this.pending = false;
                if (!(await this.draft.flush())) return;
                const { link, body, title } = this.draft.paper;
                if (!body.trim() || body === link?.body) continue;
                let id: string;
                if (link) {
                    const remote = await this.host.read(link.id);
                    if (link !== this.draft.paper.link) return;
                    if (remote.body !== link.body && remote.body !== body) {
                        this.issue = 'conflict';
                        return;
                    }
                    id = remote.body === body ? link.id : await this.host.write(remote, body);
                } else {
                    // Persist the ID before the write. A late reply or restart can recover the same note.
                    const newId = this.draft.paper.creating?.id ?? (await this.host.newNoteId());
                    this.draft.edit({ creating: { id: newId, body } });
                    if (!(await this.draft.flush()) || !this.enabled) return;
                    id = await newNote(this.host, title, body, undefined, newId);
                }
                if (link === this.draft.paper.link)
                    this.draft.edit({ link: { id, body, auto: true }, creating: undefined });
            }
        } catch {
            this.issue = 'failed';
        } finally {
            this.pending = false;
            this.running = undefined;
            this.changed();
        }
    }
}
