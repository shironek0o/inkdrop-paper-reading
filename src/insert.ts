import type { EditorView } from '@codemirror/view';
import { isolateHistory } from '@codemirror/commands';

// Both the native Inkdrop editor and the paper draft use CodeMirror. Keep each
// quote separate from typing immediately before or after it in the undo stack.
export function insert(
    editor: EditorView,
    text: string,
    action: 'quote' | 'replace' | 'background' = 'quote',
) {
    const replaceAll = action === 'replace';
    const { doc, selection } = editor.state;
    const append = action === 'background';
    const from = replaceAll ? 0 : append ? doc.length : selection.main.head;
    const before = doc.sliceString(Math.max(0, from - 2), from);
    const gap = from === 0 || before === '\n\n' ? '' : before.endsWith('\n') ? '\n' : '\n\n';
    const content = replaceAll ? text : gap + text + '\n\n';
    const suffix = !replaceAll && from < doc.length ? '\n' : '';
    editor.dispatch({
        changes: { from, to: replaceAll ? doc.length : from, insert: content + suffix },
        selection: append ? undefined : { anchor: from + content.length },
        annotations: isolateHistory.of('full'),
        scrollIntoView: !append,
    });
    if (!append) editor.focus();
}
