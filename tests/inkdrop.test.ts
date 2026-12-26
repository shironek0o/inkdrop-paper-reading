import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { createNoteId, createBookId, type Book, type Note } from 'inkdrop-model';
import { validateBook, validateNote } from 'inkdrop-model/validators';
import type { Environment } from '@inkdropapp/types';
import { inkdrop } from '../src/inkdrop.ts';

function mockInkdrop() {
    let stored: Note;
    let editingNote: Note | undefined;
    let writes = 0;
    const books: Book[] = [];
    const api = inkdrop({
        config: { get: () => true },
        localDB: {
            isLoaded: async () => true,
            books: {
                all: async () => books,
                createId: createBookId,
                async put(book: Book) {
                    assert.equal(validateBook(book), true, JSON.stringify(validateBook.errors));
                    books.push(book);
                    return { ok: true, id: book._id };
                },
            },
            notes: {
                createId: createNoteId,
                async get(id: string | string[]) {
                    return Array.isArray(id) ? [stored].filter(Boolean) : stored;
                },
                async put(note: Note) {
                    assert.equal(validateNote(note), true, JSON.stringify(validateNote.errors));
                    stored = { ...note, _rev: 'rev-' + ++writes };
                    return { ok: true, id: note._id };
                },
            },
        },
        store: { getState: () => ({ editingNote }) },
    } as unknown as Environment);
    return {
        api,
        books,
        get: () => stored,
        edit: (body: string) => {
            editingNote = { ...stored, body };
        },
        writes: () => writes,
    };
}

test('Papers is created once at the root and reused, even with a nested namesake', async () => {
    const { api, books } = mockInkdrop();
    books.push({
        _id: createBookId(),
        parentBookId: createBookId(),
        name: 'Papers',
        createdAt: 1,
        updatedAt: 1,
    });
    const [first, second] = await Promise.all([api.ensurePapers(), api.ensurePapers()]);
    assert.equal(first, second);
    assert.equal(books.length, 2);
    assert.equal(books[1].parentBookId, null);
    assert.equal(books[1].name, 'Papers');
    books[1].name = 'PAPERS';
    assert.equal(await api.ensurePapers(), first);
    assert.equal(books.length, 2);
});

test('New notes pass the Inkdrop schema. Updates preserve tags, title, book and status.', async () => {
    const { api, get } = mockInkdrop();
    const book = createBookId();
    const id = await api.write({ book, title: 'Paper' }, 'First draft');
    assert.equal(get().share, 'private');
    Object.assign(get(), { title: 'Renamed', tags: ['tag:research'], status: 'active' });
    await api.write({ id, rev: get()._rev! }, 'Second draft');
    assert.equal(get().body, 'Second draft');
    assert.equal(get().title, 'Renamed');
    assert.deepEqual(get().tags, ['tag:research']);
    assert.equal(get().status, 'active');
    assert.equal(get().bookId, book);
});
test('Stale, public, conflicted, discarded and unsaved notes cannot be overwritten', async () => {
    const { api, get, edit, writes } = mockInkdrop();
    const book = createBookId();
    const id = await api.write({ book, title: 'First' }, 'Initial');
    const saved = { ...get() };
    await assert.rejects(api.write({ id, rev: 'wrong' }, 'Stale'), /Review/);
    for (const change of [{ share: 'public' }, { _conflicts: ['old'] }, { bookId: 'trash' }]) {
        Object.assign(get(), saved, { _conflicts: [] }, change);
        await assert.rejects(api.write({ id, rev: saved._rev! }, 'Wrong'), /Save a new note/);
    }
    Object.assign(get(), saved);
    edit('Not yet saved');
    await assert.rejects(api.write({ id, rev: saved._rev! }, 'Wrong'), /unsaved/);
    assert.equal(writes(), 1);
});
