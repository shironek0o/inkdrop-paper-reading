import { EditorState, RangeSetBuilder } from '@codemirror/state';
import { EditorView, Decoration, WidgetType, placeholder, keymap } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, isolateHistory } from '@codemirror/commands';
import { markdown, markdownKeymap } from '@codemirror/lang-markdown';
import { syntaxHighlighting, HighlightStyle } from '@codemirror/language';
import { tags } from '@lezer/highlight';
import { parseAnchor, type Jump, type Paper } from './model.ts';

class PageLabel extends WidgetType {
    constructor(
        readonly label: string,
        readonly href: string,
        readonly go: (jump: Jump) => void,
    ) {
        super();
    }
    eq(other: PageLabel) {
        return this.href === other.href && this.label === other.label;
    }
    toDOM() {
        const button = document.createElement('button');
        button.className = 'page-label';
        button.textContent = this.label;
        button.type = 'button';
        button.title = 'Go to source';
        button.onmousedown = (e) => e.preventDefault();
        button.onclick = () => this.go(parseAnchor(this.href)!);
        return button;
    }
}

function links(state: EditorState, go: (jump: Jump) => void) {
    const builder = new RangeSetBuilder<Decoration>();
    for (let i = 1; i <= state.doc.lines; i++) {
        const { text, from } = state.doc.line(i);
        if (text.startsWith('> ')) builder.add(from, from, Decoration.line({ class: 'quote' }));
        if (/^[-+*] /.test(text)) builder.add(from, from, Decoration.line({ class: 'bullet' }));
        for (const match of text.matchAll(
            /(?:^> )?\[(pp?\. [\d–]+)\]\((#paper-[a-f\d]{16}-[a-f\d]{12}-\d{1,6})\)/g,
        )) {
            const at = from + match.index;
            builder.add(
                at,
                at + match[0].length,
                Decoration.replace({ widget: new PageLabel(match[1], match[2], go) }),
            );
        }
    }
    return builder.finish();
}

export function createEditor(
    parent: HTMLElement,
    paper: Paper,
    onEdit: (body: string, cursor: number) => void,
    go: (jump: Jump) => void,
) {
    const decorations = EditorView.decorations.compute(['doc'], (state) => links(state, go));
    return new EditorView({
        parent,
        doc: paper.body,
        selection: { anchor: Math.min(paper.cursor, paper.body.length) },
        extensions: [
            history(),
            markdown({ addKeymap: false }),
            keymap.of([...markdownKeymap, ...historyKeymap, ...defaultKeymap]),
            EditorView.lineWrapping,
            EditorView.contentAttributes.of({ 'aria-label': 'Markdown notes', spellcheck: 'false' }),
            placeholder('Start writing, or select text and choose Add note.'),
            syntaxHighlighting(
                HighlightStyle.define([
                    { tag: tags.heading, fontWeight: '650', color: 'var(--strong)' },
                    { tag: tags.heading1, fontSize: '1.28em' },
                    { tag: tags.heading2, fontSize: '1.12em' },
                    { tag: tags.strong, fontWeight: '650' },
                    { tag: tags.emphasis, fontStyle: 'italic' },
                    { tag: [tags.link, tags.url], color: 'var(--accent)' },
                    {
                        tag: tags.monospace,
                        color: 'var(--accent)',
                        fontFamily: "'Margin Mono',monospace",
                    },
                    { tag: tags.meta, color: 'var(--muted)' },
                    {
                        tag: tags.processingInstruction,
                        color: 'var(--muted)',
                        fontFamily: '"JetBrainsMonoNL Nerd Font",monospace',
                        letterSpacing: '.08em',
                    },
                ]),
            ),
            decorations,
            EditorView.atomicRanges.of((view) => links(view.state, go)),
            EditorView.updateListener.of((update) => {
                if (update.docChanged || update.selectionSet) {
                    onEdit(update.state.doc.toString(), update.state.selection.main.head);
                }
            }),
        ],
    });
}

export function insert(editor: EditorView, text: string, replaceAll = false) {
    const { doc, selection } = editor.state;
    const from = replaceAll ? 0 : selection.main.head;
    const before = doc.sliceString(Math.max(0, from - 2), from);
    const gap = from === 0 || before === '\n\n' ? '' : before.endsWith('\n') ? '\n' : '\n\n';
    const content = replaceAll ? text : gap + text + '\n\n';
    const next = content + (!replaceAll && from < doc.length ? '\n' : '');
    editor.dispatch({
        changes: { from, to: replaceAll ? doc.length : from, insert: next },
        selection: { anchor: from + content.length },
        annotations: isolateHistory.of('full'),
        scrollIntoView: true,
    });
    editor.focus();
}
