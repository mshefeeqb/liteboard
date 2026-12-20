/** One entry in a toolbar menu. */
export interface MenuItem {
    label: string;
    /** Inner HTML of the item: an icon, optionally followed by text. Only constant markup. */
    html: string;
    /** Shown as the item's text beside the icon (list menus only). */
    text?: string;
    /** A choice that is on (radio-style items). Undefined for plain actions. */
    checked?: boolean;
    /** Items with the same row id sit side by side (zoom −, %, +). */
    row?: string;
    className?: string;
    /** Runs the item. Return false to keep the menu open (e.g. zoom, a first tap on clear). */
    select(): boolean | void;
}

interface MenuHost {
    /** The board's root: the menu is placed inside it. */
    root: HTMLElement;
    dark(): boolean;
    /** Where the toolbar sits, so the menu opens away from the edge. */
    position(): string;
}

/**
 * A popup menu for the toolbar: list (⋯) or grid (shapes). Opens beside its
 * button; closes on a choice, Escape, Tab or a press anywhere else. Arrow
 * keys, Home and End move between items; focus returns to the button when
 * it closes from the keyboard.
 */
export class PopupMenu {
    readonly element: HTMLDivElement;
    private anchor: HTMLElement | null = null;
    private items: () => MenuItem[] = () => [];
    private onClose: (() => void) | null = null;

    /**
     * `columns`: a grid that many items wide, where Up and Down move a
     * whole row. Without it the menu is a list.
     */
    constructor(
        private host: MenuHost,
        className: string,
        label: string,
        private columns = 1,
    ) {
        const el = document.createElement('div');
        el.className = `lb-menu ${className}`;
        el.setAttribute('role', 'menu');
        el.setAttribute('aria-label', label);
        el.hidden = true;
        el.addEventListener('keydown', this.onKey);
        // The board must not see presses inside the menu.
        el.addEventListener('pointerdown', (e) => e.stopPropagation());
        this.element = el;
        host.root.appendChild(el);
        document.addEventListener('pointerdown', this.onOutside, true);
    }

    get isOpen(): boolean {
        return this.anchor !== null;
    }

    isOpenFor(anchor: HTMLElement): boolean {
        return this.anchor === anchor;
    }

    /** Opens under (or beside) `anchor`; `focus` moves the keyboard into the menu. */
    open(anchor: HTMLElement, items: () => MenuItem[], focus: boolean, onClose?: () => void): void {
        this.close(false);
        // A button from an earlier render, or a destroyed toolbar.
        if (!anchor.isConnected || !this.element.isConnected) return;
        this.anchor = anchor;
        this.items = items;
        this.onClose = onClose ?? null;
        anchor.setAttribute('aria-expanded', 'true');
        this.render();
        this.element.hidden = false;
        document.addEventListener('keydown', this.onEscape, true);
        this.place();
        if (focus) this.buttons()[Math.max(0, this.checkedIndex())]?.focus();
    }

    /** Draws the items again (labels or checked state changed). */
    refresh(): void {
        if (!this.anchor) return;
        const focused = this.buttons().indexOf(document.activeElement as HTMLButtonElement);
        this.render();
        this.place();
        if (focused >= 0) this.buttons()[focused]?.focus();
    }

    close(returnFocus: boolean): void {
        const anchor = this.anchor;
        if (!anchor) return;
        this.anchor = null;
        document.removeEventListener('keydown', this.onEscape, true);
        this.element.hidden = true;
        this.element.textContent = '';
        anchor.setAttribute('aria-expanded', 'false');
        if (returnFocus) anchor.focus();
        const done = this.onClose;
        this.onClose = null;
        done?.();
    }

    destroy(): void {
        this.close(false);
        document.removeEventListener('pointerdown', this.onOutside, true);
        this.element.remove();
    }

    private buttons(): HTMLButtonElement[] {
        return [...this.element.querySelectorAll<HTMLButtonElement>('.lb-btn')];
    }

    private checkedIndex(): number {
        return this.buttons().findIndex((b) => b.getAttribute('aria-checked') === 'true');
    }

    private render(): void {
        const el = this.element;
        el.textContent = '';
        el.classList.toggle('lb-dark', this.host.dark());
        let row: HTMLDivElement | null = null;
        let rowId: string | undefined;
        for (const item of this.items()) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = `lb-btn lb-menu-item${item.className ? ` ${item.className}` : ''}`;
            b.title = item.label;
            b.setAttribute('aria-label', item.label);
            b.setAttribute('role', item.checked === undefined ? 'menuitem' : 'menuitemradio');
            if (item.checked !== undefined) b.setAttribute('aria-checked', String(item.checked));
            b.tabIndex = -1;
            b.innerHTML = item.html;
            if (item.text) {
                const t = document.createElement('span');
                t.className = 'lb-menu-text';
                t.textContent = item.text;
                b.appendChild(t);
            }
            const run = () => {
                // Read before select(): choosing a tool redraws the items,
                // and focus must still go back to the menu's button.
                const fromKeyboard = this.element.contains(document.activeElement);
                if (item.select() === false) this.refresh();
                else this.close(fromKeyboard);
            };
            // pointerdown, like the toolbar: the board must not see this tap.
            b.addEventListener('pointerdown', (e) => {
                e.preventDefault();
                e.stopPropagation();
                run();
            });
            b.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    e.stopPropagation();
                    run();
                }
            });
            if (item.row) {
                if (item.row !== rowId || !row) {
                    row = document.createElement('div');
                    row.className = 'lb-menu-row';
                    row.setAttribute('role', 'group');
                    el.appendChild(row);
                    rowId = item.row;
                }
                row.appendChild(b);
            } else {
                row = null;
                rowId = undefined;
                el.appendChild(b);
            }
        }
    }

    /** Beside the anchor, away from the toolbar's edge, kept inside the board. */
    private place(): void {
        const anchor = this.anchor;
        if (!anchor) return;
        const el = this.element;
        const r = this.host.root.getBoundingClientRect();
        const a = anchor.getBoundingClientRect();
        const w = el.offsetWidth;
        const h = el.offsetHeight;
        const clamp = (v: number, max: number) => Math.max(4, Math.min(v, max - 4));
        let left: number;
        let top: number;
        switch (this.host.position()) {
            case 'left':
                left = a.right - r.left + 6;
                top = clamp(a.top - r.top, r.height - h);
                break;
            case 'bottom':
                left = clamp(a.left - r.left, r.width - w);
                top = Math.max(4, a.top - r.top - h - 6);
                break;
            default:
                left = clamp(a.left - r.left, r.width - w);
                top = a.bottom - r.top + 6;
        }
        el.style.left = `${Math.round(left)}px`;
        el.style.top = `${Math.round(top)}px`;
    }

    private onKey = (e: KeyboardEvent) => {
        // The board's shortcuts must not see keys meant for the menu.
        e.stopPropagation();
        const list = this.buttons();
        const i = list.indexOf(document.activeElement as HTMLButtonElement);
        const go = (n: number) => {
            e.preventDefault();
            list[(n + list.length) % list.length]?.focus();
        };
        const cols = this.columns;
        switch (e.key) {
            case 'ArrowRight':
                return go(i + 1);
            case 'ArrowLeft':
                return go(i < 0 ? list.length - 1 : i - 1);
            case 'ArrowDown':
                // Grid: the item below, else the first of the next column.
                if (cols > 1 && i >= 0) return go(i + cols < list.length ? i + cols : ((i % cols) + 1) % cols);
                return go(i + 1);
            case 'ArrowUp':
                if (cols > 1 && i >= 0) {
                    if (i - cols >= 0) return go(i - cols);
                    // From the top row: the bottom of the previous column.
                    const col = (i - 1 + cols) % cols;
                    const rows = Math.ceil((list.length - col) / cols);
                    return go(col + (rows - 1) * cols);
                }
                return go(i < 0 ? list.length - 1 : i - 1);
            case 'Home':
                return go(0);
            case 'End':
                return go(list.length - 1);
            case 'Tab':
                return this.close(true);
        }
    };

    /**
     * Escape closes the menu wherever focus is (a mouse press leaves it on
     * the board), and only the menu: the board doesn't also see it.
     */
    private onEscape = (e: KeyboardEvent) => {
        if (e.key !== 'Escape' || !this.anchor) return;
        e.preventDefault();
        e.stopPropagation();
        this.close(this.element.contains(document.activeElement));
    };

    private onOutside = (e: PointerEvent) => {
        if (!this.anchor) return;
        const t = e.target as Node;
        // The anchor toggles the menu itself.
        if (this.element.contains(t) || this.anchor.contains(t)) return;
        this.close(false);
    };
}
