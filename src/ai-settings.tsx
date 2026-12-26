import { useEffect, useRef, useState } from 'preact/hooks';
import { Check, LoaderCircle, Plug, Square } from 'lucide-preact';
import { destinations, errorMessage, services, type Service } from './ai.ts';
import { agyModels, validPath, type Preferences } from './preferences.ts';
import type { Host } from './model.ts';

export function AISettings({
    host,
    service,
    select,
    value,
    change,
}: {
    host: Host;
    service: Service;
    select: (service: Service) => void;
    value: Preferences;
    change: (prefs: Preferences) => void;
}) {
    const [path, setPath] = useState('');
    const [status, setStatus] = useState<'idle' | 'waiting' | 'done' | 'error'>('idle');
    const [result, setResult] = useState('');
    const id = useRef(0);
    const custom = value.paths[service]?.trim() || '';
    const command = custom || path;
    const file = Math.max(0, command.lastIndexOf('/'));
    const offline = service === 'local';
    const busy = status === 'waiting';
    const ready = !!host.assistant.program;
    const sentenceHint = {
        auto: offline
            ? 'Uses the sentence around a short selection automatically, when available.'
            : `When available, quick translation sends the sentence around a short selection to ${destinations[service]} without a preview.`,
        off: 'No surrounding text is included.',
        ask: 'Translates just the selection. Review the sentence before retrying.',
    }[value.sentence];
    function stop() {
        id.current++;
        host.assistant.cancel();
        setStatus('idle');
    }
    useEffect(() => {
        let active = true;
        setPath('');
        if (ready)
            void host.assistant
                .program(service)
                .then((p) => {
                    if (active) setPath(p);
                })
                .catch(() => {});
        return () => {
            active = false;
        };
    }, [service]);
    useEffect(() => {
        setStatus('idle');
        return () => {
            id.current++;
            host.assistant.cancel();
        };
    }, [service, value.model, custom]);
    async function test() {
        const request = ++id.current;
        setStatus('waiting');
        try {
            const response = await host.assistant.run(
                {
                    service,
                    task: 'translate',
                    text: 'The model achieved 92% accuracy.',
                    preferences: { ...value, glossary: '' },
                    fresh: true,
                },
                () => {},
            );
            if (request !== id.current) return;
            if (!response.includes('92') || !/\p{Script=Han}/u.test(response)) {
                setResult('The program replied, but the sample translation was incomplete.');
                setStatus('error');
                return;
            }
            setResult(response);
            setStatus('done');
        } catch (e) {
            if (request !== id.current) return;
            setResult(errorMessage(e));
            setStatus('error');
        }
    }
    return (
        <div class="ai-settings">
            <div class="agent-row">
                <label class="field">
                    Default service
                    <select
                        aria-label="Default service"
                        value={service}
                        onChange={(e) => select(e.currentTarget.value as Service)}
                    >
                        {Object.entries(services).map(([id, name]) => (
                            <option key={id} value={id}>
                                {name}
                            </option>
                        ))}
                    </select>
                </label>
                {service === 'agy' && (
                    <label class="field">
                        Model
                        <select
                            aria-label="Gemini model"
                            value={value.model}
                            onChange={(e) =>
                                change({
                                    ...value,
                                    model: e.currentTarget.value as Preferences['model'],
                                })
                            }
                        >
                            {Object.entries(agyModels).map(([id, name]) => (
                                <option key={id} value={id}>
                                    {name}
                                </option>
                            ))}
                        </select>
                    </label>
                )}
            </div>
            <small class="route">
                {offline ? (
                    'Runs on this computer. Text stays on this device.'
                ) : (
                    <>
                        Uses your local <code>{service}</code> command. {destinations[service]}{' '}
                        processes the text online.
                    </>
                )}
            </small>
            <details class="command-path">
                <summary>
                    Local command{' '}
                    <code title={command}>
                        <span>{command.slice(0, file)}</span>
                        {command.slice(file)}
                        {command === service && ' (PATH)'}
                    </code>
                </summary>
                {!custom && (
                    <code>{command === service ? 'Find ' + service + ' on PATH' : command}</code>
                )}
                {!offline && (
                    <label class="field">
                        Executable path
                        <input
                            type="text"
                            aria-label="Executable path"
                            value={value.paths[service] || ''}
                            spellcheck={false}
                            placeholder="Auto-detect"
                            onInput={(e) =>
                                change({
                                    ...value,
                                    paths: { ...value.paths, [service]: e.currentTarget.value },
                                })
                            }
                        />
                        <small>
                            Leave blank to auto-detect. Use an absolute path ending in /{service}.
                        </small>
                    </label>
                )}
            </details>
            <div class="test-connection">
                {busy ? (
                    <button onClick={stop}>
                        <Square />
                        Stop test
                    </button>
                ) : (
                    <button
                        onClick={() => void test()}
                        disabled={!ready || !validPath(service, custom)}
                    >
                        <Plug />
                        Test connection
                    </button>
                )}
                {!ready ? (
                    <small>Quit and reopen Inkdrop to finish updating.</small>
                ) : busy ? (
                    <small role="status">
                        <LoaderCircle class="spin" />
                        Testing…
                    </small>
                ) : status === 'done' ? (
                    <small class="success" role="status">
                        <Check />
                        Connected
                    </small>
                ) : (
                    <small>Uses a sample sentence only.</small>
                )}
            </div>
            <div class="test-result">
                {status === 'done' && <small class="sample">Sample translation · {result}</small>}
                {status === 'error' && (
                    <p class="warning" role="alert">
                        {result}
                    </p>
                )}
            </div>
            <hr />
            <label class="field">
                Short translations
                <select
                    aria-label="Short translations"
                    value={value.style}
                    onChange={(e) =>
                        change({ ...value, style: e.currentTarget.value as Preferences['style'] })
                    }
                >
                    <option value="plain">Plain language</option>
                    <option value="academic">Academic terms</option>
                </select>
            </label>
            <label class="field">
                Sentence context
                <select
                    aria-label="Sentence context"
                    value={value.sentence}
                    onChange={(e) =>
                        change({ ...value, sentence: e.currentTarget.value as Preferences['sentence'] })
                    }
                >
                    <option value="ask">Preview before retry</option>
                    <option value="auto">Automatic for short phrases</option>
                    <option value="off">Selection only</option>
                </select>
                <small>{sentenceHint}</small>
            </label>
            <details class="glossary">
                <summary>Personal glossary</summary>
                <label class="field">
                    <textarea
                        aria-label="Personal glossary"
                        rows={3}
                        maxLength={2000}
                        value={value.glossary}
                        spellcheck={false}
                        placeholder="gradient descent = 梯度下降"
                        onInput={(e) => change({ ...value, glossary: e.currentTarget.value })}
                    />
                    <small>
                        One term = translation per line.{' '}
                        {offline
                            ? 'Matching entries stay on this device.'
                            : 'Only matching entries are shared with the service.'}
                    </small>
                </label>
            </details>
        </div>
    );
}
