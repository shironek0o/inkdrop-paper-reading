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
): Pick<Host, 'books' | 'read' | 'write' | 'copy' | 'external' | 'save'> {
    const { books, notes } = env.localDB;
    async function getNote(id: string) {
        const note = await notes.get(id);
        if (
            !note._rev ||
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
        books: async () => folderNames(await books.all()),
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
                          _id: await notes.createId(),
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
