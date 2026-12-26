import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { Check, ChevronDown, Copy, NotebookPen, RotateCw, Settings, Square, X } from 'lucide-preact';
import { destinations, errorMessage, services, shortTerm, type Service, type Task } from './ai.ts';
import { clamp, literal, type Host } from './model.ts';
import { preferences, serviceKey } from './preferences.ts';
import { contextText, selectedSentence, type SelectionAt } from './selection.ts';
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

function surrounding(selected: SelectionAt, sentenceOnly = false) {
    if (selected.fragments.length !== 1) return '';
    const first = selected.fragments[0];
    const layer = document.querySelector<HTMLElement>(
        `.page[data-page-number="${first.page}"] .textLayer`,
    );
    if (!layer) return '';
    if (sentenceOnly) return selectedSentence(layer, selected);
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

export function preferredService() {
    const saved = localStorage.getItem(serviceKey) as Service | null;
    return saved && Object.hasOwn(services, saved) ? saved : null;
}

export function Providers({ service, select }: { service: Service; select: (s: Service) => void }) {
    return (
        <div class="providers">
            {(Object.keys(services) as Service[]).map((s) => (
                <button key={s} onClick={() => select(s)} aria-pressed={service === s}>
                    <strong>{services[s]}</strong>
                    <small>{s === 'local' ? destinations[s] : 'Local CLI · ' + destinations[s]}</small>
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
    settings,
}: {
    settings: () => void;
    choose: boolean;
    host: Host;
    selected: SelectionAt;
    close: () => void;
    add: (extra: string) => void;
    tell: (text: string) => void;
}) {
    const initial = preferredService();
    const [prefs] = useState(preferences);
    const [sentence] = useState(() =>
        prefs.sentence !== 'off' && shortTerm(selected.text) ? surrounding(selected, true) : '',
    );
    const autoSentence = prefs.sentence === 'auto' ? sentence : '';
    const [sentContext, setSentContext] = useState('');
    const [service, setService] = useState<Service>(initial || 'agy');
    const [task, setTask] = useState<Task>('translate');
    const [status, setStatus] = useState<
        'first' | 'choose' | 'waiting' | 'done' | 'stopped' | 'failed' | 'ask' | 'sentence'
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
    async function run(next: Task, ask = '', excerpt = '', fresh = false) {
        setTask(next);
        setStatus('waiting');
        setSentContext(excerpt);
        setOutput('');
        setError('');
        const id = ++request.current;
        setQuestion(ask);
        setContext('');
        try {
            const result = await host.assistant.run(
                {
                    service,
                    task: next,
                    text: selected.text,
                    context: excerpt,
                    question: ask,
                    preferences: prefs,
                    fresh,
                },
                (value) => {
                    if (id === request.current) setOutput(value);
                },
            );
            if (id === request.current) {
                setOutput(result);
                setStatus('done');
                localStorage.setItem(serviceKey, service);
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
        if (initial && !choose) void run('translate', '', autoSentence);
        return stop;
    }, []);
    const reviewQuestion = status === 'choose' && !!question.trim();
    const around =
        prefs.sentence !== 'off' && ((status === 'choose' && !reviewQuestion) || status === 'ask')
            ? shortTerm(selected.text)
                ? sentence
                : surrounding(selected)
            : '';
    const attach = around && around !== selected.text && (
        <>
            <label class="context">
                <input
                    type="checkbox"
                    checked={!!context}
                    onChange={() => setContext(context ? '' : around)}
                />
                {sentence ? 'Include surrounding sentence' : 'Include context'}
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
                        {name}
                        <ChevronDown size={14} />
                    </button>
                )}
                <div class="card-tools">
                    {(status === 'first' || status === 'choose' || status === 'failed') && (
                        <IconButton icon={Settings} label="AI settings" onClick={settings} />
                    )}
                    <IconButton icon={X} label="Close translation" onClick={close} />
                </div>
            </div>
            {status === 'first' ? (
                <>
                    <p>
                        Send only the selected text to Google via your local agy command for a
                        Traditional Chinese translation.
                    </p>
                    <div class="actions">
                        <button onClick={() => setStatus('choose')}>Change service</button>
                        <button class="primary" onClick={() => void run('translate')}>
                            Translate
                        </button>
                    </div>
                </>
            ) : status === 'sentence' ? (
                <>
                    <div class="reply translate">{output}</div>
                    <p class="caption">
                        {online
                            ? 'Send this sentence to ' + destinations[service] + ' for context?'
                            : 'Use this sentence for context?'}
                    </p>
                    <blockquote>{sentence}</blockquote>
                    <div class="actions">
                        <button onClick={() => setStatus('done')}>Cancel</button>
                        <button
                            class="primary"
                            onClick={() => void run('translate', '', sentence, true)}
                        >
                            {online ? 'Send sentence' : 'Use sentence'}
                        </button>
                    </div>
                </>
            ) : status === 'choose' ? (
                <>
                    <Providers service={service} select={setService} />
                    {attach}
                    <p class="caption">
                        Inkdrop may ask to run the local command. Your choice is saved after a
                        successful reply.
                    </p>
                    <div class="actions">
                        <button
                            class="primary"
                            onClick={() => {
                                if (reviewQuestion) {
                                    setOutput('');
                                    setStatus('ask');
                                } else void run(task, '', context, true);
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
                                void run('explain', question, context, true);
                            }
                        }}
                    />
                    {attach}
                    <p class="caption">
                        {online
                            ? 'Your question and selection are sent with any checked context' +
                              (prefs.glossary.trim() ? ' and matching glossary entries.' : '.')
                            : 'Your question and the selected text stay on this device.'}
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
                            onClick={() => void run('explain', question, context, true)}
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
                            onClick={() => void run(task, question, sentContext, true)}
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
                            <button onClick={() => void run(task, question, sentContext, true)}>
                                <RotateCw />
                                Retry
                            </button>
                        </div>
                    ) : (
                        <>
                            {task === 'translate' &&
                                sentence &&
                                (sentContext === sentence ? (
                                    <small class="sentence-label" title={sentence}>
                                        Used sentence context
                                    </small>
                                ) : (
                                    <button
                                        class="retry-sentence"
                                        onClick={() => setStatus('sentence')}
                                    >
                                        <RotateCw />
                                        Retry with sentence
                                    </button>
                                ))}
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
                                        task === 'translate'
                                            ? void run('explain')
                                            : void run('translate', '', autoSentence)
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
