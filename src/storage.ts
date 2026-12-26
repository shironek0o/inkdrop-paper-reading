import { openDB, type DBSchema } from 'idb';
import { ReaderError, type Paper } from './model.ts';

interface Library extends DBSchema {
    papers: { key: string; value: Paper };
    files: { key: string; value: Blob };
}

const db = openDB<Library>('paper-reading', 1, {
    upgrade(db) {
        db.createObjectStore('papers', { keyPath: 'id' });
        db.createObjectStore('files');
    },
});

export async function library() {
    return (await (await db).getAll('papers')).sort((a, b) => b.opened - a.opened);
}

export async function pdfFile(id: string) {
    return (await db).get('files', id);
}

export async function savePaper(paper: Paper, file?: Blob) {
    const tx = (await db).transaction(['papers', 'files'], 'readwrite');
    try {
        const papers = tx.objectStore('papers');
        const previous = await papers.get(paper.id);
        if ((previous?.version ?? 0) !== paper.version) {
            throw new ReaderError(
                'This paper changed in another window. Your latest changes were not saved. Nothing was overwritten.',
            );
        }
        if (file) {
            await tx.objectStore('files').put(file, paper.id);
        }
        const version = paper.version + 1;
        await papers.put({ ...paper, version });
        return version;
    } finally {
        // An aborted transaction rejects both the pending request and tx.done.
        await tx.done;
    }
}

export async function forget({ id, version }: Paper) {
    const tx = (await db).transaction(['papers', 'files'], 'readwrite');
    const stored = await tx.objectStore('papers').get(id);
    if (stored && stored.version !== version)
        throw new ReaderError('This paper just changed. Review it before removing it.');
    await Promise.all([
        tx.objectStore('papers').delete(id),
        tx.objectStore('files').delete(id),
        tx.done,
    ]);
}

// Only one write is in flight. Edits arriving during a write form the next snapshot.
export class Draft {
    private dirty = false;
    private running?: Promise<void>;
    private timer = 0;
    get saving() {
        return this.dirty || !!this.running;
    }
    error = '';
    constructor(
        readonly paper: Paper,
        private changed: () => void,
    ) {}
    edit(change: Partial<Paper>, immediate = true) {
        Object.assign(this.paper, change);
        this.dirty = true;
        clearTimeout(this.timer);
        if (immediate) {
            this.changed();
            void this.flush();
        } else this.timer = window.setTimeout(() => void this.flush(), 300);
    }
    async flush() {
        clearTimeout(this.timer);
        if (!this.running && this.dirty) this.running = this.write();
        await this.running;
        return !this.error;
    }
    private async write() {
        try {
            do {
                this.dirty = false;
                this.paper.version = await savePaper(structuredClone(this.paper));
                this.error = '';
            } while (this.dirty);
        } catch (e) {
            this.dirty = true;
            this.error =
                e instanceof ReaderError ? e.message : 'Could not save locally. Check free space.';
        } finally {
            this.running = undefined;
            this.changed();
        }
    }
}
