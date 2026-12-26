import type { Environment } from '@inkdropapp/types';
import type { Destination, Host } from './model.ts';

function folderNames(books: { _id: string; name: string; parentBookId?: string | null }[]) {
    const index = new Map(books.map((b) => [b._id, b]));
    return books
        .filter((b) => b._id.startsWith('book:'))
        .map((b) => {
            const names = [b.name];
            const visited = new Set([b._id]);
            let parent = b.parentBookId;
            while (parent && !visited.has(parent)) {
                visited.add(parent);
                const book = index.get(parent);
                if (!book) break;
                names.unshift(book.name);
                parent = book.parentBookId;
            }
            return { id: b._id, name: names.join(' / ') };
        })
        .sort((a, b) => a.name.localeCompare(b.name, 'zh-TW'));
}

export function inkdrop(
    env: Environment,
): Pick<
    Host,
    | 'books'
    | 'ensurePapers'
    | 'autoSave'
    | 'setAutoSave'
    | 'inspect'
    | 'newNoteId'
    | 'read'
    | 'write'
    | 'copy'
    | 'external'
    | 'save'
> {
    const { books, notes } = env.localDB;
    const autoKey = 'paper-reading.autoSave';
    async function ready() {
        if (!(await env.localDB.isLoaded())) throw new Error('Inkdrop is still loading.');
    }
    async function ensurePapers() {
        await ready();
        const root = (await books.all()).find(
            (b) => !b.parentBookId && b.name.trim().toLowerCase() === 'papers',
        );
        if (root) return root._id;
        const now = Date.now();
        const result = await books.put({
            _id: await books.createId(),
            name: 'Papers',
            parentBookId: null,
            createdAt: now,
            updatedAt: now,
        });
        if (!result.ok) throw new Error('Could not create the Papers notebook.');
        return result.id;
    }
    let creating: Promise<string> | undefined;
    async function getNote(id: string) {
        const note = await notes.get(id);
        if (
            !note?._rev ||
            !note.bookId.startsWith('book:') ||
            note.share === 'public' ||
            note._conflicts?.length
        ) {
            throw new Error(
                'This note is in the trash, public or has conflicting versions. Save a new note instead.',
            );
        }
        const editing = env.store.getState().editingNote;
        if (editing?._id === id && typeof editing.body === 'string' && editing.body !== note.body) {
            throw new Error('Inkdrop has unsaved edits. Return to Inkdrop and save them first.');
        }
        return note;
    }
    return {
        autoSave: env.config.get<boolean>(autoKey) ?? true,
        setAutoSave(value) {
            if (!env.config.set(autoKey, value)) throw new Error('Could not save settings.');
        },
        books: async () => folderNames(await books.all()),
        async newNoteId() {
            await ready();
            return notes.createId();
        },
        ensurePapers() {
            return (creating ??= ensurePapers().finally(() => {
                creating = undefined;
            }));
        },
        async inspect(id) {
            await ready();
            // A successful batch lookup omits deleted IDs. Read failures must never clear a draft.
            const rows = await notes.get([id]);
            if (!Array.isArray(rows)) throw new Error('Could not check the linked note.');
            const note = rows[0];
            if (!note) return null;
            return { book: note.bookId, body: note.body };
        },
        async read(id) {
            const note = await getNote(id);
            return { id, rev: note._rev!, title: note.title, body: note.body };
        },
        async write(to: Destination, body: string) {
            const now = Date.now();
            const note =
                'id' in to
                    ? await getNote(to.id)
                    : {
                          _id: to.newId ?? (await notes.createId()),
                          title: to.title,
                          bookId: to.book,
                          doctype: 'markdown',
                          createdAt: now,
                          tags: [],
                          status: 'none' as const,
                          share: 'private' as const,
                      };
            if ('id' in to && (!('_rev' in note) || note._rev !== to.rev)) {
                throw new Error('The Inkdrop note changed. Review the latest version.');
            }
            const result = await notes.put({ ...note, body, updatedAt: now, timestamp: now });
            if (!result.ok) throw new Error('Could not save to Inkdrop. Try again.');
            return result.id;
        },
        copy: (text) => env.clipboard.writeText(text),
        external(url) {
            if (/^https?:\/\//i.test(url)) void env.appDelegate.openExternal(url);
        },
        async save(name, text) {
            const safeName = name.replace(/[\\/:*?"<>|]/g, '-').slice(0, 72);
            const { canceled, filePath } = await env.dialog.showSaveDialog({
                defaultPath: safeName + '.md',
                filters: [{ name: 'Markdown', extensions: ['md'] }],
            });
            if (canceled || !filePath) return false;
            await env.fs.writeFile(filePath, text, 'utf8');
            return true;
        },
    };
}
