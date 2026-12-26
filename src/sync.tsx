import { diffLines } from 'diff';
import { useEffect, useRef, useState } from 'preact/hooks';
import {
    ArrowRight,
    ArrowUpRight,
    Check,
    ChevronDown,
    CopyPlus,
    Folder,
    GitCompareArrows,
    LoaderCircle,
    RefreshCw,
    Send,
    Settings,
} from 'lucide-preact';
import { syncState, type Book, type Host, type Paper, type RemoteNote } from './model.ts';
import { AISettings } from './ai-settings.tsx';
import { preferredService } from './assistant.tsx';
import { services, type Service } from './ai.ts';
import { glossaryEntries, preferences, savePreferences, serviceKey, validPath } from './preferences.ts';
import { IconButton, Modal } from './ui.tsx';
import { type AutoSave, bookLabel, chooseNotebook, newNote, notebooks } from './notes.ts';

export function NoteFooter({
    sync,
    notebook,
    remoteChanged,
    deleted,
    mayLink,
    hasQuotes,
    open,
    settings,
    send,
}: {
    sync: AutoSave;
    notebook: string;
    remoteChanged: boolean;
    deleted: boolean;
    mayLink: boolean;
    hasQuotes: boolean;
    open: (id: string) => void;
    settings: () => void;
    send: () => void;
}) {
    const { paper, error, saving } = sync.draft;
    const { link, detached } = paper;
    const written = !!paper.body.trim();
    const conflict = remoteChanged || sync.issue === 'conflict';
    const review = link && (conflict || sync.issue || (link.body !== paper.body && !sync.scheduled));
    const action = review
        ? 'Review changes'
        : link
          ? ''
          : written
            ? detached
                ? 'Save as new note'
                : sync.scheduled
                  ? ''
                  : 'Send to Inkdrop'
            : hasQuotes
              ? 'Quote and send'
              : mayLink
                ? 'Link current note…'
                : '';
    const notice = conflict
        ? sync.enabled
            ? 'Changed in Inkdrop. Auto-save paused.'
            : 'Changed in Inkdrop.'
        : sync.issue === 'review'
          ? 'Local edits awaiting review.'
          : sync.issue
            ? 'Auto-save paused. Draft saved locally.'
            : detached
              ? 'Deleted in Inkdrop. Draft kept here.'
              : deleted
                ? 'Note deleted in Inkdrop.'
                : '';
    const status = sync.scheduled
        ? 'Saving to Inkdrop…'
        : saving
          ? 'Saving…'
          : link && link.body === paper.body
            ? 'In Inkdrop'
            : link
              ? 'Update pending'
              : sync.enabled && !written
                ? 'Auto-save on'
                : 'Saved locally';
    const name = notebook || (link ? 'Inkdrop' : 'Choose notebook');
    const leaf = name.split(' / ').at(-1)!;
    const folder = name.slice(0, name.length - leaf.length);
    return (
        <footer class={detached ? 'save-status detached' : 'save-status'}>
            <button
                class="notebook"
                aria-label={link ? 'Open note in Inkdrop' : 'Choose default notebook'}
                title={name + (link ? ' · Open note in Inkdrop' : ' · Default notebook')}
                onClick={() => (link ? open(link.id) : settings())}
            >
                <Folder />
                <span>
                    {folder && <span>{folder}</span>}
                    <span>{leaf}</span>
                </span>
                {link ? <ArrowUpRight /> : <ChevronDown />}
            </button>
            {!error && !notice && !action && <small role="status">{status}</small>}
            {action && (
                <button class="send" aria-label={action} disabled={sync.saving} onClick={send}>
                    {review ? <GitCompareArrows /> : <Send />}
                    {review ? 'Review' : action}
                </button>
            )}
            <IconButton label="Note settings" icon={Settings} onClick={settings} />
            {!error && (notice || action) && (
                <small class={conflict || sync.issue ? 'detail warning' : 'detail'} role="status">
                    {notice || status}
                </small>
            )}
        </footer>
    );
}

export function ReaderSettings({
    host,
    close,
    startAI,
}: {
    host: Host;
    close: () => void;
    startAI: boolean;
}) {
    const [ai, setAI] = useState(startAI);
    const [original] = useState(preferences);
    const [initialService] = useState(() => preferredService() || 'agy');
    const [prefs, change] = useState(original);
    const [service, select] = useState<Service>(initialService);
    const saveAI = ai || prefs !== original || service !== initialService;
    const invalid = (Object.keys(services) as Service[]).find(
        (s) => !validPath(s, prefs.paths[s]?.trim() || ''),
    );
    const problem = invalid
        ? 'Use an absolute path ending in /' + invalid + '.'
        : glossaryEntries(prefs.glossary).some((pair) => pair.length !== 2 || !pair[0] || !pair[1])
          ? 'Use one term = translation per line in your glossary.'
          : '';
    const [books, setBooks] = useState<Book[]>();
    const [book, setBook] = useState('');
    const [automatic, setAutomatic] = useState(host.autoSave);
    const [bookError, setBookError] = useState('');
    const [saveError, setSaveError] = useState('');
    const error = problem || saveError || (!ai && bookError);
    useEffect(() => {
        if (!host.setAutoSave) {
            setBookError('Quit and reopen Inkdrop to finish updating Paper Reading.');
            return;
        }
        void notebooks(host)
            .then(({ books, selected }) => {
                setBooks(books);
                setBook(selected);
            })
            .catch(() => setBookError('Cannot load notebooks. Try again when Inkdrop is ready.'));
    }, []);
    function save() {
        try {
            if (host.autoSave !== automatic) host.setAutoSave(automatic);
            host.autoSave = automatic;
            if (book) chooseNotebook(book);
            if (saveAI) {
                const paths = { ...prefs.paths };
                for (const key of Object.keys(paths) as Service[]) paths[key] = paths[key]?.trim();
                savePreferences({ ...prefs, paths });
                localStorage.setItem(serviceKey, service);
                host.clearCache();
            }
            close();
        } catch {
            setSaveError('Could not save settings. Try again.');
        }
    }
    return (
        <Modal title="Settings" close={close}>
            <nav class="tabs settings-tabs" aria-label="Settings sections">
                <button aria-pressed={!ai} onClick={() => setAI(false)}>
                    Notes
                </button>
                <button aria-pressed={ai} onClick={() => setAI(true)}>
                    AI &amp; translation
                </button>
            </nav>
            <div class="settings-body" key={ai ? 'ai' : 'notes'}>
                {ai ? (
                    <AISettings
                        host={host}
                        value={prefs}
                        change={change}
                        service={service}
                        select={select}
                    />
                ) : (
                    <>
                        <label class="field">
                            Default notebook
                            <select
                                aria-label="Default notebook"
                                disabled={!books}
                                value={book}
                                onChange={(e) => setBook(e.currentTarget.value)}
                            >
                                <option value="" disabled>
                                    {books ? 'Choose a notebook' : error ? 'Unavailable' : 'Loading…'}
                                </option>
                                {books?.map((b) => (
                                    <option key={b.id} value={b.id}>
                                        {bookLabel(b)}
                                    </option>
                                ))}
                            </select>
                            <small>For new paper notes. Existing notes stay where they are.</small>
                        </label>
                        <label class="auto-save">
                            <input
                                type="checkbox"
                                checked={automatic}
                                onChange={(e) => setAutomatic(e.currentTarget.checked)}
                            />
                            Auto-save notes to Inkdrop
                        </label>
                        <small>
                            {automatic
                                ? 'Creates a note when you write or add a quote.'
                                : 'New notes stay on this device until you choose Send to Inkdrop.'}
                        </small>
                    </>
                )}
            </div>
            {error && (
                <p class="warning" role="alert">
                    {error}
                </p>
            )}
            <div class="actions">
                <button onClick={close}>Cancel</button>
                <button class="primary" disabled={(!book && !ai) || !!problem} onClick={save}>
                    Save settings
                </button>
            </div>
        </Modal>
    );
}

function readable(body: string) {
    return body.replace(/\[(pp?\. [\d–]+)\]\(#paper-[a-f0-9-]+\)/g, '$1');
}

function Compare({ local, remote }: { local: string; remote: string }) {
    const columns = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const id = requestAnimationFrame(() => {
            const grid = columns.current;
            const mark = grid?.querySelector('mark');
            if (grid && mark) {
                const line = parseFloat(getComputedStyle(grid).lineHeight);
                grid.scrollTop = Math.floor((mark.offsetTop - grid.clientHeight / 3) / line) * line;
            }
        });
        return () => cancelAnimationFrame(id);
    }, []);
    // Terminate the last line for display so an appended paragraph doesn't mark the old line as edited.
    const lines = (text: string) => (text && !text.endsWith('\n') ? text + '\n' : text);
    const changes = diffLines(lines(local), lines(remote), { timeout: 120, stripTrailingCr: true }) ?? [
        { removed: true, added: false, value: local },
        { added: true, removed: false, value: remote },
    ];
    const segments: { same?: string; left?: string; right?: string }[] = [];
    for (const c of changes) {
        if (!c.removed && !c.added) segments.push({ same: c.value });
        else {
            if (!segments.length || segments.at(-1)?.same !== undefined) segments.push({});
            const side = c.added ? 'right' : 'left';
            segments.at(-1)![side] = c.value;
        }
    }
    return (
        <div class="versions">
            <div class="version-headings">
                <h3>Local draft</h3>
                <h3>Inkdrop</h3>
            </div>
            <div
                class="version-lines"
                ref={columns}
                tabIndex={0}
                role="region"
                aria-label="Note differences"
            >
                {segments.map((segment, i) => (
                    <div class="version-pair" key={i}>
                        {(['left', 'right'] as const).map((side) => (
                            <pre key={side}>
                                {segment.same !== undefined ? (
                                    readable(segment.same)
                                ) : (
                                    <mark>
                                        {segment[side]?.trim()
                                            ? readable(segment[side]!)
                                            : '(No matching text)'}
                                    </mark>
                                )}
                            </pre>
                        ))}
                    </div>
                ))}
            </div>
        </div>
    );
}

export type SyncAction = 'sent' | 'load' | 'connect';

export function SendNote({
    host,
    paper,
    close,
    finish,
    occupied,
}: {
    host: Host;
    paper: Paper;
    occupied: boolean;
    close: () => void;
    finish: (id: string, body: string, action: SyncAction) => Promise<void>;
}) {
    const [books, setBooks] = useState<Book[] | null>(null);
    const [book, setBook] = useState('');
    const [name, setName] = useState(paper.title.slice(0, 256));
    const [remote, setRemote] = useState<RemoteNote>();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [target, setTarget] = useState<'new' | 'existing' | 'linked'>(
        paper.link ? 'linked' : !paper.body.trim() && host.fromNote && !occupied ? 'existing' : 'new',
    );
    const copy = target === 'new';
    const connect = target === 'existing';
    const state = remote && paper.link && syncState(paper.link.body, paper.body, remote.body);
    const conflict = !copy && (state === 'conflict' || state === 'pull');
    const comparing = conflict || state === 'push';
    const clearing = state === 'push' && !paper.body.trim();
    async function load() {
        setError('');
        setRemote(undefined);
        if (copy) {
            setBooks(null);
            const { books, selected } = await notebooks(host);
            setBooks(books);
            setBook(selected);
        } else setRemote(await host.read(connect ? host.fromNote! : paper.link!.id));
    }
    function fail(e: unknown) {
        setError(String((e as Error)?.message || '') || 'Cannot access Inkdrop. Try again later.');
        setBusy(false);
    }
    useEffect(() => {
        void load().catch(fail);
    }, [target]);
    async function send() {
        setBusy(true);
        try {
            const id = copy
                ? await newNote(host, name.trim(), paper.body, book, paper.creating?.id)
                : await host.write(remote!, paper.body);
            await finish(id, paper.body, 'sent');
        } catch (e) {
            fail(e);
        }
    }
    function accept(action: SyncAction) {
        if (!remote) return;
        setBusy(true);
        void finish(remote.id, remote.body, action).catch(fail);
    }
    return (
        <Modal
            title={
                connect
                    ? 'Link current note'
                    : copy
                      ? 'Send to Inkdrop'
                      : conflict
                        ? 'Note changed in Inkdrop'
                        : 'Update Inkdrop note'
            }
            wide={comparing}
            close={() => {
                if (!busy) close();
            }}
        >
            {error ? (
                <p class="warning" role="alert">
                    {error}
                </p>
            ) : copy ? (
                <>
                    <label class="field">
                        Note title
                        <input
                            aria-label="Note title"
                            maxLength={256}
                            value={name}
                            onInput={(e) => setName(e.currentTarget.value)}
                        />
                    </label>
                    <label class="field">
                        Notebook
                        <select
                            aria-label="Notebook"
                            value={book}
                            onChange={(e) => setBook(e.currentTarget.value)}
                        >
                            <option value="" disabled>
                                {books ? 'Choose a notebook' : 'Loading…'}
                            </option>
                            {books?.map((b) => (
                                <option value={b.id} key={b.id}>
                                    {bookLabel(b)}
                                </option>
                            ))}
                        </select>
                    </label>
                    <p class="muted">
                        Create a private Markdown note with your writing and quotes. The PDF and other
                        highlights stay on this device.
                    </p>
                    {occupied && <p class="muted">This note is linked to another paper.</p>}
                </>
            ) : !remote ? (
                <p>Comparing versions…</p>
            ) : connect ? (
                <>
                    <p class="note-title">{remote.title || 'Untitled note'}</p>
                    <pre class="existing-note">{readable(remote.body) || '(Empty note)'}</pre>
                    <p class="muted">
                        {paper.body.trim()
                            ? 'Append your draft to a local copy of this note.'
                            : 'Load a local copy of this note.'}{' '}
                        The Inkdrop note will stay unchanged.
                    </p>
                </>
            ) : conflict ? (
                <>
                    <p>
                        {state === 'pull'
                            ? 'You can load the edits from Inkdrop.'
                            : 'Both copies changed. Nothing has been overwritten. You can save your draft as a new note.'}
                    </p>
                    <Compare local={paper.body} remote={remote.body} />
                    <p class="muted">
                        Your draft is backed up before loading. Export the latest backup from More.
                    </p>
                </>
            ) : (
                <>
                    <p class="note-title">{remote.title}</p>
                    {clearing ? (
                        <p class="warning">
                            Your draft is empty. Updating will clear this Inkdrop note.
                        </p>
                    ) : (
                        <p class="muted">
                            {state === 'same'
                                ? 'Both copies match.'
                                : 'Update this note with your draft. The title, tags and notebook will stay the same.'}
                        </p>
                    )}
                    {state === 'push' && <Compare local={paper.body} remote={remote.body} />}
                </>
            )}
            <div class="actions">
                {copy && !paper.link && host.fromNote && (
                    <button disabled={busy || occupied || !books} onClick={() => setTarget('existing')}>
                        Link current note…
                    </button>
                )}
                {(connect || copy) && (
                    <button disabled={busy} onClick={close}>
                        Cancel
                    </button>
                )}
                {conflict && !error && (
                    <button class="load-version" disabled={busy} onClick={() => accept('load')}>
                        Load Inkdrop version
                    </button>
                )}
                {target === 'linked' && state !== 'same' && (
                    <button
                        disabled={busy}
                        onClick={() => setTarget('new')}
                        class={conflict ? 'primary' : ''}
                    >
                        <CopyPlus />
                        Save as new note
                    </button>
                )}
                {error ? (
                    <button class="primary" onClick={() => void load().catch(fail)}>
                        <RefreshCw />
                        Retry
                    </button>
                ) : connect ? (
                    <button
                        class="primary"
                        onClick={() => accept('connect')}
                        disabled={busy || !remote}
                    >
                        {paper.body.trim() ? 'Merge locally' : 'Load locally'}
                    </button>
                ) : copy ? (
                    <button class="primary" disabled={!book || !name.trim() || busy} onClick={send}>
                        {busy ? <LoaderCircle class="spin" /> : <ArrowRight />}Create note
                    </button>
                ) : (
                    !conflict &&
                    remote && (
                        <button
                            class={clearing ? 'danger' : 'primary'}
                            disabled={busy}
                            onClick={state === 'same' ? () => accept('sent') : send}
                        >
                            {busy ? <LoaderCircle class="spin" /> : <Check />}
                            {state === 'same' ? 'Done' : clearing ? 'Clear note' : 'Update note'}
                        </button>
                    )
                )}
            </div>
        </Modal>
    );
}
