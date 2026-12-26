import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import {
    ChevronDown,
    ChevronUp,
    Check,
    FilePlus2,
    FolderOpen,
    Highlighter,
    LoaderCircle,
    Search,
    Trash2,
    X,
    type LucideIcon,
} from 'lucide-preact';
import { colors, type Color, type Paper } from './model.ts';
import { paperPath } from './paper-icon.ts';
import type { Matches, Reader } from './pdf.ts';

export function IconButton({
    icon: Icon,
    label,
    shortcut,
    active,
    children,
    ...props
}: {
    icon: LucideIcon;
    label: string;
    shortcut?: string;
    active?: boolean;
    children?: ComponentChildren;
} & JSX.IntrinsicElements['button']) {
    return (
        <button
            type="button"
            class={'icon-btn' + (active ? ' active' : '')}
            title={label + (shortcut ? '  ' + shortcut : '')}
            aria-label={label}
            aria-pressed={active}
            {...props}
        >
            <Icon size={18} />
            {children}
        </button>
    );
}

export function MenuItem({
    icon: Icon,
    label,
    shortcut,
    action,
    disabled,
}: {
    icon: LucideIcon;
    label: string;
    shortcut?: string;
    action: () => void;
    disabled?: boolean;
}) {
    return (
        <button class="menu-item" aria-label={label} onClick={action} disabled={disabled}>
            <Icon size={17} />
            <span>{label}</span>
            {shortcut && <kbd>{shortcut}</kbd>}
        </button>
    );
}

export function Dots({ choose, active }: { choose: (color: Color) => void; active?: Color }) {
    return (
        <div class="dots">
            {(Object.keys(colors) as Color[]).map((c) => (
                <button
                    class="dot"
                    key={c}
                    onClick={() => choose(c)}
                    aria-label={colors[c] + ' highlighter'}
                    title={colors[c] + ' highlighter'}
                    aria-pressed={c === active}
                >
                    <i class={c}>{active === c && <Check size={13} />}</i>
                </button>
            ))}
        </div>
    );
}

export function Modal({
    title,
    close,
    children,
    wide = false,
}: {
    title: string;
    close: () => void;
    children: ComponentChildren;
    wide?: boolean;
}) {
    const ref = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        const dlg = ref.current!;
        dlg.showModal();
        dlg.querySelector<HTMLButtonElement>('[data-default]')?.focus();
        return () => dlg.close();
    }, []);
    return (
        <dialog
            class={'modal' + (wide ? ' wide' : '')}
            ref={ref}
            aria-label={title}
            onCancel={(e) => {
                e.preventDefault();
                close();
            }}
        >
            <div class="modal-head">
                <h2>{title}</h2>
                <IconButton icon={X} label="Close" onClick={close} />
            </div>
            {children}
        </dialog>
    );
}

export function CloseUnsaved({
    error,
    saving,
    save,
    stay,
    leave,
}: {
    error?: string;
    saving: boolean;
    save: () => Promise<boolean>;
    stay: () => void;
    leave: () => void;
}) {
    const [backup, setBackup] = useState<'idle' | 'exporting' | 'exported' | 'failed'>('idle');
    const busy = backup === 'exporting';
    const keep = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        if (!busy) keep.current?.focus({ preventScroll: true });
    }, [busy]);
    const saved = !error && !saving;
    async function exportBackup() {
        setBackup('exporting');
        try {
            setBackup((await save()) ? 'exported' : 'idle');
        } catch {
            setBackup('failed');
        }
    }
    return (
        <Modal
            title={saved ? 'Changes saved' : error ? 'Close without saving?' : 'Still saving…'}
            close={() => {
                if (!busy) stay();
            }}
        >
            <p>
                {saved
                    ? 'Your changes are now saved locally.'
                    : error ||
                      'Saving is taking longer than usual. If you close now, you may lose recent changes.'}
            </p>
            {!saved && (
                <p class="muted">
                    A Markdown backup includes your notes and quotes. It leaves out highlight positions
                    and the full translation.
                </p>
            )}
            {!saved && (
                <div class="backup-result">
                    {backup === 'failed' && (
                        <span role="alert" class="warning">
                            Backup failed. Try another location.
                        </span>
                    )}
                    {backup === 'exported' && (
                        <span role="status">Backup exported. Changes are still unsaved here.</span>
                    )}
                </div>
            )}
            <div class="actions leave-actions">
                {!saved && (
                    <>
                        <button class="discard" disabled={busy} onClick={leave}>
                            {error ? 'Discard unsaved changes' : 'Close anyway'}
                        </button>
                        <button
                            class="export-backup"
                            disabled={busy}
                            aria-busy={busy}
                            onClick={() => void exportBackup()}
                        >
                            Export backup…
                        </button>
                    </>
                )}
                <button
                    ref={keep}
                    data-default
                    class={saved ? '' : 'primary'}
                    disabled={busy}
                    onClick={stay}
                >
                    Keep open
                </button>
                {saved && (
                    <button class="primary" disabled={busy} onClick={leave}>
                        Close reader
                    </button>
                )}
            </div>
        </Modal>
    );
}

export function Empty({ open, busy }: { open: () => void; busy: boolean }) {
    return (
        <section class="empty">
            <svg
                width="56"
                height="56"
                viewBox="0 0 24 24"
                aria-hidden="true"
                fill="none"
                stroke="currentColor"
                stroke-width=".85"
                stroke-linecap="round"
                stroke-linejoin="round"
            >
                <path d={paperPath} />
            </svg>
            <h1>Open a paper</h1>
            <button class="primary open" onClick={open} disabled={busy}>
                {busy ? <LoaderCircle class="spin" /> : <FolderOpen />}
                {busy ? 'Opening…' : 'Choose PDF'}
            </button>
            <p>or drop it here</p>
        </section>
    );
}

export function LibraryMenu({
    papers,
    current,
    choose,
    open,
    remove,
}: {
    papers: Paper[];
    current: string;
    choose: (paper: Paper) => void;
    open: () => void;
    remove: (paper: Paper) => void;
}) {
    const [q, setQ] = useState('');
    const field = useRef<HTMLInputElement>(null);
    useEffect(() => field.current?.focus({ preventScroll: true }), []);
    const active = papers.find((p) => p.id === current);
    const items = papers.filter((p) =>
        (p.title + ' ' + p.fileName).toLowerCase().includes(q.trim().toLowerCase()),
    );
    return (
        <div class="popover library">
            {active && innerWidth < 460 && <strong class="current-title">{active.title}</strong>}
            <MenuItem icon={FilePlus2} label="Open PDF" shortcut="Ctrl O" action={open} />
            <hr />
            <label class="filter">
                <Search size={16} />
                <input
                    ref={field}
                    aria-label="Search recent papers"
                    value={q}
                    placeholder="Search recent papers"
                    onInput={(e) => setQ(e.currentTarget.value)}
                    onKeyDown={(e) => {
                        if (!e.isComposing && e.key === 'Enter' && items.length) choose(items[0]);
                    }}
                />
            </label>
            <div class="items">
                {items.map((p) => (
                    <div key={p.id} class="recent">
                        <button onClick={() => choose(p)} title={p.fileName}>
                            {p.id === current && <Check size={15} />}
                            <span>{p.title}</span>
                            <small>
                                Page {p.position.page} · {p.marks.length}{' '}
                                {p.marks.length === 1 ? 'highlight' : 'highlights'}
                            </small>
                        </button>
                        {p.id !== current && (
                            <IconButton
                                icon={Trash2}
                                label="Remove local copy"
                                onClick={() => remove(p)}
                            />
                        )}
                    </div>
                ))}
                {!items.length && <p class="muted">No papers found</p>}
            </div>
            {active && !q && (
                <>
                    <hr />
                    <MenuItem icon={Trash2} label="Remove local copy…" action={() => remove(active)} />
                </>
            )}
        </div>
    );
}

export function FindBar({
    reader,
    matches,
    close,
}: {
    reader: Reader;
    matches: Matches;
    close: () => void;
}) {
    const [value, setValue] = useState('');
    const field = useRef<HTMLInputElement>(null);
    useEffect(() => field.current?.focus({ preventScroll: true }), []);
    const find = (previous = false) => reader.find(value, true, previous);
    return (
        <div class="popover find">
            <Search size={16} />
            <input
                ref={field}
                aria-label="Find in paper"
                placeholder="Find in paper"
                value={value}
                onInput={(e) => {
                    setValue(e.currentTarget.value);
                    if (!e.isComposing) reader.find(e.currentTarget.value);
                }}
                onCompositionEnd={(e) => reader.find(e.currentTarget.value)}
                onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.isComposing) find(e.shiftKey);
                }}
            />
            <small aria-live="polite">
                {value &&
                    (matches.pending
                        ? 'Searching'
                        : matches.total
                          ? `${matches.current} / ${matches.total}`
                          : 'No matches')}
            </small>
            <IconButton icon={ChevronUp} label="Previous match" onClick={() => find(true)} />
            <IconButton icon={ChevronDown} label="Next match" onClick={() => find()} />
            <IconButton icon={X} label="Close search" onClick={close} />
        </div>
    );
}

export function Marks({
    marks,
    go,
    add,
    all,
}: {
    marks: Paper['marks'];
    go: (m: Paper['marks'][number]) => void;
    add: (m: Paper['marks'][number]) => void;
    all?: () => void;
}) {
    return (
        <div class="mark-list">
            {!marks.length && (
                <div class="no-marks">
                    <Highlighter size={22} />
                    <p>Select text and pick a color.</p>
                    <small>Use the highlighter to keep marking.</small>
                </div>
            )}
            {all && (
                <button class="text-button add-all" onClick={all}>
                    Add remaining quotes to notes
                </button>
            )}
            {marks.map((m) => (
                <div key={m.id} class="excerpt">
                    <button class="read-mark" onClick={() => go(m)} title="Go to source">
                        <span>
                            <i class={m.color} />
                            Page {m.fragments[0].page}
                        </span>
                        <p>{m.text || 'Figure or equation'}</p>
                    </button>
                    <button class="text-button" onClick={() => add(m)}>
                        Quote
                    </button>
                </div>
            ))}
        </div>
    );
}

export function Shortcuts({ close }: { close: () => void }) {
    return (
        <Modal title="Keyboard shortcuts" close={close}>
            <dl class="keys">
                {[
                    ['Open PDF', 'Ctrl O'],
                    ['Recent papers', 'Ctrl P'],
                    ['Find in paper', 'Ctrl F'],
                    ['Go to page', 'Ctrl G'],
                    ['Toggle notes', 'N'],
                    ['Quote selection', 'Select + N'],
                    ['Translate selection', 'Select + T'],
                    ['Highlighter', 'H'],
                    ['Choose a service', 'Select + Shift T'],
                    ['Mark an area', 'R'],
                    ['Focus mode', 'F'],
                    ['Zoom in or out', 'Ctrl + / −'],
                    ['Pan the PDF', 'Middle drag'],
                    ['Auto fit', 'Ctrl 0'],
                    ['Undo highlight', 'Ctrl Z'],
                    ['Previous position', 'Alt ←'],
                    ['Dismiss tool', 'Esc'],
                    ['Back to Inkdrop', 'Ctrl Alt P'],
                ].map(([label, key]) => (
                    <div key={label}>
                        <dt>{label}</dt>
                        <dd>
                            <kbd>{key}</kbd>
                        </dd>
                    </div>
                ))}
            </dl>
            <p class="muted">Press Esc in the editor to return to the paper.</p>
        </Modal>
    );
}
