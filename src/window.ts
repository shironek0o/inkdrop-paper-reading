import type { Host } from './model.ts';
import windowCss from './window.css' with { type: 'text' };

export function setupDialog(dialog: HTMLDialogElement, dismiss: () => void): Host['setMode'] {
    dialog.setAttribute('aria-label', 'Paper Reading');
    dialog.dataset.mode = 'welcome';
    const styles = dialog.ownerDocument.createElement('style');
    styles.textContent = windowCss;
    dialog.prepend(styles);
    dialog.addEventListener('click', (event) => {
        if (event.target === dialog && dialog.dataset.mode === 'welcome') dismiss();
    });
    return (mode) => {
        dialog.dataset.mode = mode;
        if (dialog.dataset.side && (mode === 'expanded') !== dialog.matches(':modal')) {
            dialog.close();
            if (mode === 'expanded') dialog.showModal();
            else dialog.show();
        }
    };
}
