import type { Theme } from './types';

/** Text in the paste dialog, e.g. for translation. */
export interface EmbedLabels {
    title: string;
    placeholder: string;
    hint: string;
    add: string;
    cancel: string;
}

export const DEFAULT_EMBED_LABELS: EmbedLabels = {
    title: 'Embed a web page',
    placeholder: 'Paste a link: YouTube, Google Slides, Desmos…',
    hint: 'Google files must be shared as “Anyone with the link”.',
    add: 'Embed',
    cancel: 'Cancel',
};

interface DialogHost {
    root: HTMLElement;
    theme(): Theme;
    labels(): EmbedLabels;
}

/**
 * Asks for a link for a new embed. `submit` returns an error to show, or
 * null when the link was used (the dialog then closes). Built on first use:
 * boards that never add an embed never create it.
 */
export class EmbedDialog {
    private form: HTMLFormElement | null = null;
    private onClose: (() => void) | null = null;

    constructor(private host: DialogHost) {}

    get isOpen(): boolean {
        return this.form !== null;
    }

    open(submit: (link: string) => string | null, onClose: () => void): void {
        this.close();
        const l = this.host.labels();
        const dark = this.host.theme() === 'dark';
        const fg = dark ? '#e9ecef' : '#1e1e1e';
        const bg = dark ? '#232329' : '#ffffff';
        const line = dark ? '#3d3d45' : '#ced4da';

        const form = document.createElement('form');
        form.className = 'lb-embed-dialog';
        form.setAttribute('role', 'dialog');
        form.setAttribute('aria-label', l.title);
        form.noValidate = true;
        form.style.cssText =
            'position:absolute;left:50%;top:64px;transform:translateX(-50%);z-index:5;' +
            'box-sizing:border-box;width:min(440px,calc(100% - 24px));padding:12px;' +
            `display:flex;flex-direction:column;gap:8px;border:1px solid ${line};border-radius:10px;` +
            `background:${bg};color:${fg};box-shadow:0 6px 24px rgba(0,0,0,.18);` +
            'font:14px/1.4 system-ui,sans-serif;touch-action:auto;user-select:text;-webkit-user-select:text;';

        const title = document.createElement('strong');
        title.textContent = l.title;

        const input = document.createElement('input');
        input.type = 'url';
        input.name = 'link';
        input.autocomplete = 'off';
        input.spellcheck = false;
        input.placeholder = l.placeholder;
        input.setAttribute('aria-label', l.placeholder);
        input.style.cssText =
            `box-sizing:border-box;width:100%;padding:8px 10px;border:1px solid ${line};border-radius:6px;` +
            `background:${dark ? '#121212' : '#fff'};color:${fg};font:inherit;`;

        const error = document.createElement('p');
        error.className = 'lb-embed-error';
        error.setAttribute('role', 'alert');
        error.style.cssText = `margin:0;color:${dark ? '#ff8787' : '#c92a2a'};`;
        error.hidden = true;

        const hint = document.createElement('p');
        hint.style.cssText = 'margin:0;font-size:12px;opacity:.7;';
        hint.textContent = l.hint;

        const row = document.createElement('div');
        row.style.cssText = 'display:flex;justify-content:flex-end;gap:8px;';
        const btn = (text: string, primary: boolean) => {
            const b = document.createElement('button');
            b.textContent = text;
            b.style.cssText =
                'padding:6px 14px;border-radius:6px;font:inherit;cursor:pointer;' +
                (primary
                    ? 'border:0;background:#1971c2;color:#fff;'
                    : `border:1px solid ${line};background:transparent;color:${fg};`);
            return b;
        };
        const cancel = btn(l.cancel, false);
        cancel.type = 'button';
        cancel.addEventListener('click', () => this.close());
        const add = btn(l.add, true);
        add.type = 'submit';
        row.append(cancel, add);

        form.append(title, input, error, hint, row);
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            const problem = submit(input.value);
            if (problem === null) {
                this.close();
                return;
            }
            error.textContent = problem;
            error.hidden = false;
            input.setAttribute('aria-invalid', 'true');
            input.focus();
        });
        input.addEventListener('input', () => {
            error.hidden = true;
            input.removeAttribute('aria-invalid');
        });
        // Keys are for the dialog, not the board's shortcuts.
        form.addEventListener('keydown', (e) => {
            e.stopPropagation();
            if (e.key === 'Escape') {
                e.preventDefault();
                this.close();
            }
        });
        form.addEventListener('pointerdown', (e) => e.stopPropagation());

        this.form = form;
        this.onClose = onClose;
        this.host.root.appendChild(form);
        input.focus({ preventScroll: true });
    }

    /** Closes without adding anything (or after adding). Safe to call twice. */
    close(): void {
        const form = this.form;
        if (!form) return;
        const onClose = this.onClose;
        this.form = null;
        this.onClose = null;
        const hadFocus = form.contains(document.activeElement);
        form.remove();
        // Back to the board, so its shortcuts work again.
        if (hadFocus) this.host.root.focus({ preventScroll: true });
        onClose?.();
    }
}
