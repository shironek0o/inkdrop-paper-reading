import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { Check, ChevronDown, Copy, NotebookPen, RotateCw, Square, X } from 'lucide-preact';
import { errorMessage, services, type Service, type Task } from './ai.ts';
import { clamp, literal, type Host } from './model.ts';
import { contextText, type SelectionAt } from './selection.ts';
import { IconButton } from './ui.tsx';

export function Float({
    selection,
    card = false,
    children,
}: {
    selection: SelectionAt;
    card?: boolean;
    children: ComponentChildren;
}) {
    const { bounds: area, column } = selection;
    const ref = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const el = ref.current!;
        const view = document.querySelector('.pdf-area')!.getBoundingClientRect();
        const top = view.top + 8;
        const bottom = (view.height < 240 ? innerHeight : view.bottom) - 8;
        const right = view.width >= el.offsetWidth + 20 ? view.right : innerWidth;
        const place = () => {
            const above = area.top - top - 10,
                below = bottom - area.bottom - 10;
            const w = el.offsetWidth;
            const desired = card
                ? Math.min(Math.max(164, el.scrollHeight + 2), 300, bottom - top)
                : el.offsetHeight;
            let x = clamp(area.x + (area.width - w) / 2, 10, right - w - 10);
            let y: number;
            // Leave the rest of the active column visible for reading.
            if (
                column &&
                (column.side === 'left' ? view.right - column.middle : column.middle - view.left) >
                    w + 36
            ) {
                x = column.side === 'left' ? column.middle + 24 : column.middle - w - 24;
                if (card) el.style.maxHeight = Math.min(480, bottom - top) + 'px';
                y = area.top;
            } else if (above >= desired && (!card || below < desired)) {
                if (card) el.style.maxHeight = Math.min(480, above) + 'px';
                y = area.top - el.offsetHeight - 10;
            } else if (below >= desired) {
                if (card) el.style.maxHeight = Math.min(480, below) + 'px';
                y = area.bottom + 10;
            } else if (area.right + w + 20 < right || area.left > w + 20) {
                if (card) el.style.maxHeight = Math.min(480, bottom - top) + 'px';
                x = area.right + w + 20 < right ? area.right + 10 : area.left - w - 10;
                y = area.top;
            } else {
                // On small screens leave as much of a long selection visible as possible.
                if (card)
                    el.style.maxHeight =
                        Math.min(480, Math.max(above, below, (bottom - top) * 0.52)) + 'px';
                y = above > below ? top : bottom - el.offsetHeight;
            }
            el.style.left = x + 'px';
            el.style.top = clamp(y, top, bottom - el.offsetHeight) + 'px';
        };
        const observer = new ResizeObserver(place);
        observer.observe(el);
        place();
        return () => observer.disconnect();
    }, [area, card, column]);
    return (
        <div
            ref={ref}
            class={'float popover ' + (card ? 'ai-card' : 'selection-bar')}
            onMouseDown={(e) => {
                if (!card) e.preventDefault();
            }}
        >
            {children}
        </div>
    );
}

function surrounding(selected: SelectionAt) {
    if (selected.fragments.length !== 1) return '';
    const first = selected.fragments[0];
    const layer = document.querySelector<HTMLElement>(
        `.page[data-page-number="${first.page}"] .textLayer`,
    );
    if (!layer) return '';
    const text = contextText(layer, selected);
    const start = text.indexOf(selected.text);
    if (start < 0 || text.lastIndexOf(selected.text) !== start) return '';
    const end = start + selected.text.length;
    const before = text.slice(Math.max(0, start - 380), start);
    const after = text.slice(end, end + 380);
    return (
        before.slice(Math.max(0, before.lastIndexOf('. ', before.length - 3) + 1)).trimStart() +
        selected.text +
        after.split(/(?<=[.?!])\s/)[0]
    );
}

const preference = 'paper-reading.service';

export function preferredService() {
    const saved = localStorage.getItem(preference) as Service | null;
    return saved && Object.hasOwn(services, saved) ? saved : null;
}

export function Providers({ service, select }: { service: Service; select: (s: Service) => void }) {
    return (
        <div class="providers">
            {(Object.keys(services) as Service[]).map((s) => (
                <button key={s} onClick={() => select(s)} aria-pressed={service === s}>
                    <strong>{services[s]}</strong>
                    <small>{s === 'local' ? 'On device' : 'Cloud'}</small>
                    {service === s && <Check size={16} />}
                </button>
            ))}
        </div>
    );
}

export function Assistant({
    host,
    selected,
    close,
    add,
    tell,
    choose,
}: {
    choose: boolean;
    host: Host;
    selected: SelectionAt;
    close: () => void;
    add: (extra: string) => void;
    tell: (text: string) => void;
}) {
    const initial = preferredService();
    const [service, setService] = useState<Service>(initial || 'agy');
    const [task, setTask] = useState<Task>('translate');
    const [status, setStatus] = useState<
        'first' | 'choose' | 'waiting' | 'done' | 'stopped' | 'failed' | 'ask'
    >(choose ? 'choose' : initial ? 'waiting' : 'first');
    const [output, setOutput] = useState('');
    const [error, setError] = useState('');
    const [question, setQuestion] = useState('');
    const [context, setContext] = useState('');
    const request = useRef(0);
    const label = task === 'translate' ? 'Translate' : 'Explain';
    const name = services[service];
    const online = service !== 'local';
    const busy = status === 'waiting';
    function stop() {
        request.current++;
        host.assistant.cancel();
    }
    async function run(next: Task, ask = '', excerpt = '') {
        setTask(next);
        setStatus('waiting');
        setOutput('');
        setError('');
        const id = ++request.current;
        setQuestion(ask);
        setContext('');
        try {
            const result = await host.assistant.run(
                { service, task: next, text: selected.text, context: excerpt, question: ask },
                (value) => {
                    if (id === request.current) setOutput(value);
                },
            );
            if (id === request.current) {
                setOutput(result);
                setStatus('done');
                localStorage.setItem(preference, service);
            }
        } catch (e) {
            if (id !== request.current) return;
            setError(errorMessage(e));
            setStatus('failed');
        }
    }
    useLayoutEffect(() => {
        if (status === 'first' || status === 'ask')
            document
                .querySelector<HTMLElement>('.ai-card .primary,.ai-card textarea')
                ?.focus({ preventScroll: true });
    }, [status]);
    useEffect(() => {
        if (initial && !choose) void run('translate');
        return stop;
    }, []);
    const reviewQuestion = status === 'choose' && !!question.trim();
    const around =
        (status === 'choose' && !reviewQuestion) || status === 'ask' ? surrounding(selected) : '';
    const attach = around && around !== selected.text && (
        <>
            <label class="context">
                <input
                    type="checkbox"
                    checked={!!context}
                    onChange={() => setContext(context ? '' : around)}
                />
                Include context
            </label>
            {context && <blockquote>{context}</blockquote>}
        </>
    );
    return (
        <Float selection={selected} card>
            <div class="card-head">
                {status === 'first' ? (
                    <h3>Translate selection</h3>
                ) : status === 'choose' ? (
                    <h3>Choose a service</h3>
                ) : (
                    <button
                        class="switch"
                        disabled={busy}
                        onClick={() => {
                            setContext('');
                            setStatus('choose');
                        }}
                    >
                        {name} · {online ? 'Cloud' : 'On device'}
                        <ChevronDown size={14} />
                    </button>
                )}
                <IconButton icon={X} label="Close translation" onClick={close} />
            </div>
            {status === 'first' ? (
                <>
                    <p>
                        Send only the selected text to Gemini (agy) for a Traditional Chinese
                        translation.
                    </p>
                    <div class="actions">
                        <button onClick={() => setStatus('choose')}>Change service</button>
                        <button class="primary" onClick={() => void run('translate')}>
                            Translate
                        </button>
                    </div>
                </>
            ) : status === 'choose' ? (
                <>
                    <Providers service={service} select={setService} />
                    {attach}
                    <p class="caption">
                        Inkdrop may ask for permission. Your choice is saved after a successful reply.
                    </p>
                    <div class="actions">
                        <button
                            class="primary"
                            onClick={() => {
                                if (reviewQuestion) {
                                    setOutput('');
                                    setStatus('ask');
                                } else void run(task, '', context);
                            }}
                        >
                            {reviewQuestion
                                ? 'Review question'
                                : context && online
                                  ? 'Send selection and context'
                                  : choose || !initial
                                    ? label
                                    : label + ' again'}
                        </button>
                    </div>
                </>
            ) : status === 'ask' ? (
                <>
                    <textarea
                        value={question}
                        maxLength={500}
                        placeholder="Why does this assumption matter?"
                        aria-label="Ask about the selection"
                        onInput={(e) => setQuestion(e.currentTarget.value)}
                        onKeyDown={(e) => {
                            if (!e.isComposing && e.key === 'Enter' && !e.shiftKey && question.trim()) {
                                e.preventDefault();
                                void run('explain', question, context);
                            }
                        }}
                    />
                    {attach}
                    <p class="caption">
                        Only your question, selection and any checked context are sent.
                    </p>
                    <div class="actions">
                        <button
                            onClick={() => {
                                setQuestion('');
                                setContext('');
                                setStatus(output ? 'done' : 'choose');
                            }}
                        >
                            Cancel
                        </button>
                        <button
                            class="primary"
                            disabled={!question.trim()}
                            onClick={() => void run('explain', question, context)}
                        >
                            Send question
                        </button>
                    </div>
                </>
            ) : status === 'failed' ? (
                <>
                    <p class="warning" role="alert">
                        {error}
                    </p>
                    <div class="actions">
                        <button onClick={() => setStatus('choose')}>Change service</button>
                        <button
                            class="primary"
                            onClick={() => void run(task, task === 'explain' ? question : '')}
                        >
                            <RotateCw />
                            Retry
                        </button>
                    </div>
                </>
            ) : (
                <>
                    <div class={'reply ' + task} aria-live="polite">
                        {output ||
                            (busy ? (task === 'translate' ? 'Translating…' : 'Explaining…') : '')}
                    </div>
                    {busy ? (
                        <div class="actions">
                            <button
                                onClick={() => {
                                    stop();
                                    setStatus('stopped');
                                }}
                            >
                                <Square />
                                Stop
                            </button>
                        </div>
                    ) : status === 'stopped' ? (
                        <div class="actions">
                            <small>Incomplete</small>
                            <button onClick={() => void run(task, task === 'explain' ? question : '')}>
                                <RotateCw />
                                Retry
                            </button>
                        </div>
                    ) : (
                        <>
                            {task === 'explain' && (
                                <p class="caption">AI explanation. Check it against the paper.</p>
                            )}
                            <div class="card-actions">
                                <button
                                    onClick={() =>
                                        add(
                                            `AI ${task === 'translate' ? 'translation' : 'explanation'} (${name})\n\n${literal(output)}`,
                                        )
                                    }
                                >
                                    <NotebookPen />
                                    Add to notes
                                </button>
                                <IconButton
                                    icon={Copy}
                                    label="Copy answer"
                                    onClick={() => {
                                        host.copy(output);
                                        tell('Copied');
                                    }}
                                />
                                <span />
                                <button
                                    onClick={() =>
                                        void run(task === 'translate' ? 'explain' : 'translate')
                                    }
                                >
                                    {task === 'translate' ? 'Explain' : 'Translate'}
                                </button>
                                <button
                                    title="Ask about the selection"
                                    onClick={() => {
                                        setQuestion('');
                                        setStatus('ask');
                                    }}
                                >
                                    Ask
                                </button>
                            </div>
                        </>
                    )}
                </>
            )}
        </Float>
    );
}
