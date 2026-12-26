import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { createNoteId, createBookId, type Note } from 'inkdrop-model';
import { validateNote } from 'inkdrop-model/validators';
import type { Environment } from '@inkdropapp/types';
import { inkdrop } from '../src/inkdrop.ts';

function mockInkdrop() {
    let stored: Note;
    let editingNote: Note | undefined;
    let writes = 0;
    const api = inkdrop({
        localDB: {
            notes: {
                createId: createNoteId,
                async get() {
                    return stored;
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
        get: () => stored,
        edit: (body: string) => {
            editingNote = { ...stored, body };
        },
        writes: () => writes,
    };
}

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
