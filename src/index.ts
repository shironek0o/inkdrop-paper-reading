import type { IInkdropPlugin, PluginEnvironment } from '@inkdropapp/types';
import { createElement as h } from 'react';
import { inkdrop, noteEditor } from './inkdrop.ts';
import { registerDock } from './dock.ts';
import { assistant } from './ai.ts';
import { parseAnchor, type Jump } from './model.ts';

import { paperPath } from './paper-icon.ts';
import { setupDialog } from './window.ts';

function paperIcon(size: number | string, className?: string) {
    return h(
        'svg',
        {
            className,
            width: size,
            height: size,
            viewBox: '0 0 24 24',
            fill: 'none',
            stroke: 'currentColor',
            strokeWidth: 1.75,
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
            'aria-hidden': true,
        },
        h('path', { d: paperPath }),
    );
}

function registerButtons(env: PluginEnvironment) {
    const open = () => env.commands.dispatch(document.body, 'paper-reading:toggle');
    const HeaderButton = () =>
        h(
            env.components.classes.AppHeaderButton,
            {
                className: 'icon no-drag paper-reading-button',
                title: 'Open Paper Reading',
                'aria-label': 'Open Paper Reading',
                onClick: open,
            },
            paperIcon(18),
        );
    const SidebarItem = () =>
        h(
            env.components.classes.SideBarMenuItem,
            {
                className: 'sidebar-menu-item-papers',
                selectable: true,
                onClick: open,
                renderIcon: () => paperIcon('1em', 'svg-icon'),
            },
            'Papers',
        );
    env.components.registerClass(HeaderButton, 'PaperReadingButton');
    env.components.registerClass(SidebarItem, 'PaperReadingSidebarItem');
    env.layouts.insertComponentToLayoutBefore(
        'editor-header',
        'EditorHeaderMore',
        'PaperReadingButton',
    );
    env.layouts.insertComponentToLayoutAfter(
        'sidebar-menu',
        'SideBarMenuItemTemplates',
        'PaperReadingSidebarItem',
    );
    return () => {
        env.layouts.removeComponentFromLayout('editor-header', 'PaperReadingButton');
        env.layouts.removeComponentFromLayout('sidebar-menu', 'PaperReadingSidebarItem');
        env.components.deleteClass(HeaderButton, 'PaperReadingButton');
        env.components.deleteClass(SidebarItem, 'PaperReadingSidebarItem');
    };
}

function register(env: PluginEnvironment) {
    let shell: HTMLDialogElement | undefined;
    let frame: HTMLIFrameElement | undefined;
    const layout = registerDock(env);
    let dock: ReturnType<typeof layout.mount>;
    const local = assistant(env);
    const full = assistant(env);
    function clearCache() {
        local.clear();
        full.clear();
    }
    function close(noteId?: string) {
        local.cancel();
        full.cancel();
        clearCache();
        dock?.dispose();
        dock = undefined;
        shell?.close();
        shell?.remove();
        shell = frame = undefined;
        if (noteId)
            env.commands.dispatch(document.body, 'core:open-note', {
                noteId,
                selectInNoteListBar: true,
            });
    }
    function failed() {
        close();
        env.notifications.addError(
            'Paper Reading could not start. Check the plugin installation and reload Inkdrop.',
        );
    }
    async function toggle(jump?: Jump) {
        if (shell) {
            if (jump) return frame?.contentWindow?.jumpReader?.(jump);
            const requestClose = frame?.contentWindow?.closeReader;
            if (requestClose) await requestClose();
            else close();
            return;
        }
        const root = env.packages.getLoadedPackage('paper-reading')?.path;
        if (!root) return failed();
        try {
            const dialog = (shell = document.createElement('dialog'));
            dialog.id = 'paper-reading';
            const setMode = setupDialog(dialog, () => void toggle());
            const iframe = (frame = document.createElement('iframe'));
            iframe.title = 'Paper Reading';
            const html = await env.fs.readFile(root + '/lib/reader.html', 'utf8');
            if (dialog !== shell) return;
            const theme = env.themes.getActiveThemes()[0]?.metadata.themeAppearance;
            const dark = theme ? theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
            iframe.onload = () => {
                if (dialog !== shell) return;
                try {
                    iframe.contentWindow!.launchReader({
                        ...inkdrop(env),
                        dark,
                        jump,
                        close,
                        setMode,
                        dock: dock && { move: dock.move, ...noteEditor(env) },
                        assistant: local,
                        full,
                        clearCache,
                        fromNote: env.store.getState().editingNote?._id,
                    });
                    iframe.focus();
                } catch (error) {
                    console.error('paper-reading', error);
                    failed();
                }
            };
            iframe.srcdoc = html;
            dialog.append(iframe);
            dialog.addEventListener('cancel', (e) => e.preventDefault());
            document.body.append(dialog);
            dock = layout.mount(dialog);
            if (dock) dialog.show();
            else dialog.showModal();
        } catch (error) {
            console.error('paper-reading', error);
            failed();
        }
    }
    const command = env.commands.add(document.body, 'paper-reading:toggle', {
        displayName: 'Paper Reading',
        description: 'Open the PDF reader or return to Inkdrop',
        didDispatch: () => toggle(),
    });
    const menu = env.menu.add([
        {
            label: 'Plugins',
            submenu: [{ label: 'Paper Reading', command: 'paper-reading:toggle' }],
        },
    ]);
    function onLink(e: MouseEvent) {
        const link = e.target instanceof Element && e.target.closest('a');
        if (!link) return;
        const jump = parseAnchor(link.getAttribute('href') || '');
        if (!jump) return;
        e.preventDefault();
        e.stopPropagation();
        void toggle(jump);
    }
    const removeButtons = registerButtons(env);
    const changes = env.localDB.onNoteChange((change) => {
        const id = change.id ?? change.doc?._id ?? change._id;
        if (id) frame?.contentWindow?.noteChanged?.(id);
    });
    document.addEventListener('click', onLink, true);
    return async () => {
        changes.dispose();
        command.dispose();
        menu.dispose();
        document.removeEventListener('click', onLink, true);
        if (frame?.contentWindow?.closeReader) await frame.contentWindow.closeReader();
        else close();
        removeButtons();
        layout.dispose();
    };
}

let unload: (() => Promise<void>) | undefined;
const plugin: IInkdropPlugin = {
    config: {
        autoSave: {
            type: 'boolean',
            title: 'Auto-save notes to Inkdrop',
            description:
                'Create a note when you start writing. Choose the default notebook in Papers → More → Settings.',
            default: true,
        },
    },
    activate(env) {
        if (env.isMainWindow) unload = register(env);
    },
    async deactivate() {
        await unload?.();
        unload = undefined;
    },
};
module.exports = plugin;
