import { useEffect, useRef, useState } from 'preact/hooks';
import { Download, Square, Play, RotateCw, Settings2 } from 'lucide-preact';
import { services, type Service } from './ai.ts';
import { preferredService, Providers } from './assistant.tsx';
import { counts } from './translation.ts';
import { IconButton, Modal } from './ui.tsx';
import type { Paper } from './model.ts';

export function ConfirmWhole({
    paper,
    start,
    close,
}: {
    paper: Paper;
    start: (s: Service) => void;
    close: () => void;
}) {
    const existing = paper.translation;
    const [service, select] = useState<Service>(existing?.service || preferredService() || 'agy');
    const replace = existing && service !== existing.service;
    const total = paper.pageCount;
    return (
        <Modal title="Translate entire paper" close={close}>
            <p class="note-title">{paper.title}</p>
            <p class="whole-notice">
                {total} {total === 1 ? 'page' : 'pages'}.{' '}
                {service === 'local' ? (
                    'Translated into Traditional Chinese on this device. Nothing is uploaded, and no account quota is used.'
                ) : (
                    <>
                        Extracted text is sent page by page to <strong>{services[service]}</strong> for
                        Traditional Chinese translation. This uses your account quota. The PDF file,
                        images and notes stay on this device.
                    </>
                )}
            </p>
            <Providers service={service} select={select} />
            {replace ? (
                <p class="warning">
                    Changing services replaces the existing translation and starts over. Export your
                    translation first if you want to keep it.
                </p>
            ) : (
                <p class="muted">Stop at any time. Completed sections are saved locally.</p>
            )}
            <div class="actions">
                <button onClick={close}>Cancel</button>
                <button
                    class={replace ? 'danger' : 'primary'}
                    onClick={() => start(service)}
                    disabled={existing && !replace && counts(existing).done === total}
                >
                    {replace ? 'Replace and restart' : existing ? 'Resume' : 'Start translation'}
                </button>
            </div>
        </Modal>
    );
}

export function TranslationPanel({
    paper,
    page,
    running,
    stop,
    start,
    save,
    change,
    go,
    notes,
}: {
    paper: Paper;
    page: number;
    running: number;
    stop: () => void;
    start: (retry?: number) => void;
    save: () => void;
    change: () => void;
    go: (n: number, y?: number) => void;
    notes: () => void;
}) {
    const [follow, setFollow] = useState(false);
    const list = useRef<HTMLDivElement>(null);
    const data = paper.translation!;
    const { done, empty, failed } = counts(data);
    const total = paper.pageCount;
    const complete = done === total;
    const onlyFailed = done + failed === total;
    useEffect(() => {
        if (follow)
            list.current?.querySelector(`[data-index="${page}"]`)?.scrollIntoView({ block: 'start' });
    }, [page, follow]);
    return (
        <>
            <div class="progress">
                <span style={{ width: (complete ? 0 : (done / total) * 100) + '%' }} />
            </div>
            <div class="whole-head">
                <div>
                    <strong>{services[data.service]}</strong>
                    <small>
                        {complete
                            ? 'Complete'
                            : running
                              ? 'Translating'
                              : failed
                                ? failed + (failed === 1 ? ' failed page' : ' failed pages')
                                : 'Paused'}{' '}
                        · {done} / {total}
                    </small>
                </div>
                {running ? (
                    <button onClick={stop}>
                        <Square />
                        Stop
                    </button>
                ) : (
                    <>
                        {!complete && (
                            <button onClick={() => start()}>
                                {onlyFailed ? (
                                    <>
                                        <RotateCw />
                                        Retry failed
                                    </>
                                ) : (
                                    <>
                                        <Play />
                                        Resume
                                    </>
                                )}
                            </button>
                        )}
                        <IconButton label="Translation settings" icon={Settings2} onClick={change} />
                    </>
                )}
            </div>
            <div class="whole-options">
                <label>
                    <input type="checkbox" checked={follow} onChange={() => setFollow(!follow)} />
                    Follow PDF
                </label>
                <small>
                    {empty
                        ? empty + (empty === 1 ? ' page without text' : ' pages without text')
                        : 'Click text to locate it'}
                </small>
            </div>
            <div class="translations" ref={list}>
                {Array.from({ length: total }, (_, i) => {
                    const n = i + 1;
                    const item = data.pages[n];
                    return (
                        <section key={n} data-index={n}>
                            <div class="sheet-head">
                                <button class="page-label" onClick={() => go(n)}>
                                    Page {n}
                                </button>
                            </div>
                            {item?.parts.map((part, index) =>
                                part.original ? (
                                    <details key={index}>
                                        <summary>Authors and affiliations</summary>
                                        <p>{part.text}</p>
                                    </details>
                                ) : (
                                    <button
                                        class="part"
                                        key={index}
                                        title="Go to source"
                                        onClick={() => {
                                            if (getSelection()?.isCollapsed) go(n, part.y);
                                        }}
                                    >
                                        {part.text}
                                    </button>
                                ),
                            )}
                            {item?.error ? (
                                <div class="page-error">
                                    <p>{item.error}</p>
                                    <button disabled={!!running} onClick={() => start(n)}>
                                        <RotateCw />
                                        Retry page {n}
                                    </button>
                                </div>
                            ) : !item?.done ? (
                                <p class="muted">
                                    {running === n
                                        ? 'Translating…'
                                        : item?.parts.length
                                          ? 'Incomplete'
                                          : running
                                            ? 'Waiting'
                                            : 'Pending'}
                                </p>
                            ) : !item.parts.length ? (
                                <p class="muted">No selectable text on this page.</p>
                            ) : null}
                        </section>
                    );
                })}
            </div>
            <footer>
                <button onClick={notes}>Back to notes</button>
                <button
                    onClick={save}
                    disabled={!Object.values(data.pages).some((p) => p.parts.length)}
                >
                    <Download />
                    Export translation
                </button>
            </footer>
        </>
    );
}
