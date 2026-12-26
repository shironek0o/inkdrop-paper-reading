import type { Service } from './ai.ts';

export const agyModels = {
    'gemini-4-neon-low': 'Gemini Neon · Low',
    'gemini-4-neon-medium': 'Gemini Neon · Medium',
    'gemini-4-neon-high': 'Gemini Neon · High',
    'gemini-4-neon-xhigh': 'Gemini Neon · Extra high',
};

export type Preferences = {
    model: keyof typeof agyModels;
    paths: Partial<Record<Service, string>>;
    style: 'plain' | 'academic';
    sentence: 'ask' | 'auto' | 'off';
    glossary: string;
};

export const serviceKey = 'paper-reading.service';
const key = 'paper-reading.translation';
export const defaults: Preferences = {
    model: 'gemini-4-neon-low',
    paths: {},
    style: 'plain',
    sentence: 'ask',
    glossary: '',
};

export function preferences(): Preferences {
    const raw = localStorage.getItem(key);
    if (!raw) return defaults;
    let value;
    try {
        value = JSON.parse(raw);
    } catch {
        return defaults;
    }
    if (!value || typeof value !== 'object') return defaults;
    return {
        model: Object.hasOwn(agyModels, value.model) ? value.model : defaults.model,
        paths: Object.fromEntries(
            Object.entries(value.paths ?? {}).filter(([, path]) => typeof path === 'string'),
        ),
        style: value.style === 'academic' ? 'academic' : 'plain',
        sentence: ['auto', 'off'].includes(value.sentence) ? value.sentence : 'ask',
        glossary: typeof value.glossary === 'string' ? value.glossary : '',
    };
}

export function savePreferences(value: Preferences) {
    localStorage.setItem(key, JSON.stringify(value));
}

export function validPath(service: Service, path: string) {
    return !path || (path.startsWith('/') && path.endsWith('/' + service) && !/[\0\r\n]/.test(path));
}

// Only matching entries may leave this device. Match whole English terms so "AI" skips "training".
export function glossaryEntries(glossary: string) {
    return glossary
        .split('\n')
        .filter((line) => line.trim())
        .map((line) => line.split('=').map((part) => part.trim()));
}

export function termsFor(text: string, glossary: string) {
    const source = text.toLowerCase();
    return glossaryEntries(glossary)
        .filter(([term, translation]) => {
            if (!term || !translation) return false;
            const word = term.toLowerCase();
            for (let i = source.indexOf(word); i >= 0; i = source.indexOf(word, i + 1)) {
                const left = source[i - 1] || '';
                const right = source[i + word.length] || '';
                if (!/[a-z0-9_]/.test(left) && !/[a-z0-9_]/.test(right)) return true;
            }
            return false;
        })
        .map(([term, translation]) => term + ' = ' + translation)
        .join('\n');
}
