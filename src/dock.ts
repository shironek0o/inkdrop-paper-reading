import type { PluginEnvironment } from '@inkdropapp/types';
import { createElement as h } from 'react';
import { clamp } from './model.ts';
import css from './dock.css' with { type: 'text' };

const name = 'PaperReadingDock';
const sideKey = 'paper-reading.dockSide';
const splitKey = 'paper-reading.split';
const initial = 0.55;

// Inkdrop can remount the layout when the sidebar changes. Keep the live iframe
// outside React and anchor it to the space allocated by the native flex layout.
export function registerDock(env: PluginEnvironment) {
    let slot: HTMLElement | null = null;
    let reconnect: (() => void) | undefined;
    const attach = (el: HTMLElement | null) => {
        slot = el;
        reconnect?.();
    };
    const Slot = () => h('div', { className: 'paper-reading-slot', ref: attach, 'aria-hidden': true });
    const layouts = ['main:full', 'main:slim'].filter((id) =>
        env.layouts.getLayout?.(id)?.includes('EditorLayout'),
    );
    env.components.registerClass(Slot, name);
    for (const layout of layouts)
        env.layouts.insertComponentToLayoutBefore(layout, 'EditorLayout', name);

    function mount(dialog: HTMLDialogElement) {
        if (
            !slot ||
            !slot.parentElement?.querySelector(':scope > .editor-layout') ||
            !CSS.supports('width: anchor-size(width)')
        )
            return;
        const style = document.createElement('style');
        style.textContent = css;
        const grip = document.createElement('div');
        grip.setAttribute('role', 'separator');
        grip.setAttribute('aria-label', 'Resize paper');
        grip.tabIndex = 0;
        grip.title = 'Drag to resize · Double-click to reset';
        dialog.append(style, grip);
        let side = localStorage.getItem(sideKey) === 'left' ? 'left' : 'right';
        let fraction = Number(localStorage.getItem(splitKey)) || initial;
        let stacked = false;
        let editor: HTMLElement | null = null;
        let size = 0;
        let drag: { x: number; y: number; size: number } | undefined;

        function layout() {
            if (!slot || !editor) return;
            const width = slot.offsetWidth + editor.offsetWidth;
            const height = slot.parentElement!.clientHeight;
            if (!width || !height) return;
            stacked = width < 760;
            size = stacked ? height : width;
            const limit = stacked ? Math.min(200, height * 0.4) : 320;
            const min = stacked ? limit : 350;
            const px = Math.round(clamp(size * fraction, min, size - limit));
            grip.setAttribute('aria-valuemin', String(Math.round((100 * min) / size)));
            grip.setAttribute('aria-valuemax', String(Math.round((100 * (size - limit)) / size)));
            slot.style.flexGrow = stacked ? '0' : String(px / (size - px));
            slot.style.order = side === 'right' ? '1' : '0';
            editor.style.setProperty('--paper-reading-height', stacked ? px + 'px' : '0px');
            slot.toggleAttribute('data-top', stacked && side === 'left');
            dialog.dataset.side = stacked ? (side === 'left' ? 'top' : 'bottom') : side;
            grip.setAttribute('aria-orientation', stacked ? 'horizontal' : 'vertical');
            grip.setAttribute('aria-valuenow', String(Math.round((100 * px) / size)));
        }
        const observer = new ResizeObserver(layout);
        reconnect = () => {
            observer.disconnect();
            editor?.style.removeProperty('--paper-reading-height');
            editor = slot?.parentElement?.querySelector(':scope > .editor-layout') ?? null;
            if (slot && editor) {
                observer.observe(slot);
                observer.observe(editor);
                layout();
            }
        };
        reconnect();
        function resize(value: number) {
            fraction = clamp(value, 0.15, 0.85);
            layout();
        }
        function save() {
            drag = undefined;
            delete dialog.dataset.resizing;
            localStorage.setItem(splitKey, String(fraction));
        }
        grip.onpointerdown = (e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            grip.setPointerCapture(e.pointerId);
            drag = {
                x: e.clientX,
                y: e.clientY,
                size: stacked ? dialog.offsetHeight : dialog.offsetWidth,
            };
            dialog.dataset.resizing = '';
        };
        grip.onpointermove = (e) => {
            if (!drag) return;
            const delta = stacked ? e.clientY - drag.y : e.clientX - drag.x;
            resize((drag.size + (side === 'left' ? delta : -delta)) / size);
        };
        grip.onlostpointercapture = save;
        grip.ondblclick = () => {
            resize(initial);
            save();
        };
        grip.onkeydown = (e) => {
            const keys = stacked ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight'];
            if (side === 'right') keys.reverse();
            if (!keys.includes(e.key)) return;
            e.preventDefault();
            resize(
                Number(grip.getAttribute('aria-valuenow')) / 100 + (e.key === keys[1] ? 0.05 : -0.05),
            );
            save();
        };
        return {
            move() {
                side = side === 'left' ? 'right' : 'left';
                localStorage.setItem(sideKey, side);
                layout();
            },
            dispose() {
                observer.disconnect();
                reconnect = undefined;
                editor?.style.removeProperty('--paper-reading-height');
                slot?.style.removeProperty('flex-grow');
                slot?.style.removeProperty('order');
                slot?.removeAttribute('data-top');
            },
        };
    }
    return {
        mount,
        dispose() {
            for (const layout of layouts) env.layouts.removeComponentFromLayout(layout, name);
            env.components.deleteClass(Slot, name);
        },
    };
}
