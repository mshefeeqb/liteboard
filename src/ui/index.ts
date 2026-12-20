import type { Whiteboard } from '../whiteboard';
import type { TextAlign, TextFont, ToolName } from '../types';
import { inkColor } from '../render/color';
import { DEFAULT_FONT, elementFont } from '../render/draw';
import { isShapeTool, SHAPES, type ShapeTool } from '../shapes';
import { PopupMenu, type MenuItem } from './menu';
import { CSS } from './styles';

/** What the "⋯" menu can hold: tools (not shapes), and these extras. */
export type OverflowItem = Exclude<ToolName, ShapeTool> | 'download' | 'zoom' | 'clear';

/**
 * The default "⋯" menu: the tools people reach for less often, and the
 * extras that are turned on (download, zoom, clear). Everything else stays
 * on the bar.
 */
export const DEFAULT_OVERFLOW: readonly OverflowItem[] = ['note', 'embed', 'download', 'zoom', 'clear'];

export interface ToolbarOptions {
    /** 'auto' puts it on the left on wide boards and at the bottom on narrow ones. */
    position?: 'auto' | 'left' | 'top' | 'bottom';
    /** Ink colours offered. */
    colors?: string[];
    /** Stroke widths offered (scene units). */
    widths?: number[];
    /** Sticky note paper colours offered. */
    noteColors?: string[];
    /** Text sizes offered as S, M, L, XL (scene units). Default 16, 20, 28, 36. */
    fontSizes?: [number, number, number, number];
    /** Undo and redo buttons. Default true. */
    undo?: boolean;
    /** Colour and width button. Default true. */
    style?: boolean;
    /** Zoom out, zoom level (tap to reset) and zoom in. Default false. */
    zoom?: boolean;
    /** A clear-board button that asks for a second tap. Default false. */
    clear?: boolean;
    /** A "Download image" item (PNG of the drawing). Default false. */
    download?: boolean;
    /**
     * What goes in the "⋯" menu instead of on the bar. Default
     * `DEFAULT_OVERFLOW` (sticky note, web embed, download, zoom, clear).
     * Items the board doesn't offer are skipped; with none left, there is
     * no "⋯". An empty list puts everything on the bar.
     */
    overflow?: readonly OverflowItem[];
    /**
     * One "Shapes" button for rectangle, ellipse, line and arrow, showing the
     * last one used, with a menu of the others. Default true.
     */
    groupShapes?: boolean;
    /** Tooltips and accessible names, e.g. for translation. */
    labels?: Partial<Record<LabelKey, string>>;
}

type LabelKey =
    | ToolName
    | 'undo'
    | 'redo'
    | 'style'
    | 'textStyle'
    | 'zoomIn'
    | 'zoomOut'
    | 'zoomReset'
    | 'clear'
    | 'clearConfirm'
    | 'more'
    | 'shapes'
    | 'moreShapes'
    | 'download'
    | 'fontHand'
    | 'fontSans'
    | 'fontMono'
    | 'sizeS'
    | 'sizeM'
    | 'sizeL'
    | 'sizeXL'
    | 'alignLeft'
    | 'alignCenter'
    | 'alignRight';

export interface Toolbar {
    element: HTMLElement;
    /** Changes options while the board is running; the toolbar redraws. */
    update(options: Partial<ToolbarOptions>): void;
    destroy(): void;
}

const ICONS: Record<ToolName | 'undo' | 'redo' | 'zoomIn' | 'zoomOut' | 'clear' | 'download', string> = {
    download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
    zoomIn: 'M5 12h14M12 5v14',
    zoomOut: 'M5 12h14',
    clear: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6',
    select: 'M6 3l12 8-5.5 1.3L9.5 18z',
    hand: 'M8 13V6a1.5 1.5 0 013 0v5m0-6.5a1.5 1.5 0 013 0V11m0-4.5a1.5 1.5 0 013 0V14a6 6 0 01-6 6h-.5a6 6 0 01-5-2.7L4.6 14a1.5 1.5 0 012.6-1.5L8 14',
    pen: 'M4 20l1.2-4.2L16 5l3 3L8.2 18.8zM14 7l3 3',
    ...(Object.fromEntries(SHAPES.map((sh) => [sh.tool, sh.icon])) as Record<ShapeTool, string>),
    text: 'M6 6h12M12 6v13M9 19h6',
    note: 'M5 4h14v10l-6 6H5zM13 20v-6h6',
    eraser: 'M8 20h11M5.6 14.4l8-8a2 2 0 012.8 0l2.2 2.2a2 2 0 010 2.8L12 18H9.2zM10 10l4.5 4.5',
    embed: 'M3 5h18v14H3zM3 9h18M10.5 12v5l4-2.5z',
    laser: 'M10 12a2 2 0 104 0a2 2 0 10-4 0M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1',
    undo: 'M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 010 11H11',
    redo: 'M15 14l5-5-5-5M20 9H9.5a5.5 5.5 0 000 11H13',
};

const LABELS: Record<LabelKey, string> = {
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    zoomReset: 'Reset zoom',
    clear: 'Clear board',
    clearConfirm: 'Tap again to clear the board',
    more: 'More tools',
    shapes: 'Shapes',
    moreShapes: 'More shapes',
    download: 'Download image',
    select: 'Select (V)',
    hand: 'Pan (H)',
    pen: 'Pen (P)',
    line: 'Line (L)',
    arrow: 'Arrow (A)',
    rect: 'Rectangle (R)',
    ellipse: 'Ellipse (O)',
    diamond: 'Diamond (D)',
    triangle: 'Triangle',
    righttriangle: 'Right triangle',
    pentagon: 'Pentagon',
    hexagon: 'Hexagon',
    star: 'Star',
    doublearrow: 'Double arrow',
    text: 'Text (T)',
    note: 'Sticky note (N)',
    eraser: 'Eraser (E)',
    laser: 'Laser pointer (K)',
    embed: 'Web embed',
    undo: 'Undo',
    redo: 'Redo',
    style: 'Colour and width',
    textStyle: 'Text style',
    fontHand: 'Hand-drawn',
    fontSans: 'Normal',
    fontMono: 'Code',
    sizeS: 'Small',
    sizeM: 'Medium',
    sizeL: 'Large',
    sizeXL: 'Extra large',
    alignLeft: 'Align left',
    alignCenter: 'Align centre',
    alignRight: 'Align right',
};

const ALIGN_ICONS: Record<TextAlign, string> = {
    left: 'M4 6h16M4 10h10M4 14h16M4 18h10',
    center: 'M4 6h16M7 10h10M4 14h16M7 18h10',
    right: 'M4 6h16M10 10h10M4 14h16M10 18h10',
};

const DEFAULT_COLORS = ['#1e1e1e', '#e03131', '#1971c2', '#2f9e44', '#f08c00', '#9c36b5', '#868e96'];
const DEFAULT_WIDTHS = [1, 2, 4];
const DEFAULT_NOTE_COLORS = ['#ffec99', '#ffc9c9', '#a5d8ff', '#b2f2bb', '#eebefa'];
const DEFAULT_FONT_SIZES: [number, number, number, number] = [16, 20, 28, 36];
const VIEW_TOOLS: ReadonlySet<ToolName> = new Set(['hand', 'laser']);
/** Items per row in the shapes menu (matches `.lb-menu-grid` in the styles). */
const SHAPE_COLUMNS = 4;
const NARROW = 640;

function injectStyles(): void {
    if (document.getElementById('lb-styles')) return;
    const style = document.createElement('style');
    style.id = 'lb-styles';
    style.textContent = CSS;
    document.head.appendChild(style);
}

function icon(path: string): string {
    return `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
}

const MORE_ICON =
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><circle cx="5.5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="18.5" cy="12" r="1.7"/></svg>';
const CHEVRON_ICON =
    '<svg viewBox="0 0 12 24" width="10" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5l3 3 3-3"/></svg>';
/** A press this long on a touch screen opens the shapes menu. */
const LONG_PRESS_MS = 450;
/** Smallest button size the bar shrinks to on narrow boards before wrapping. */
const MIN_BUTTON = 26;

/** A button that opens a menu: pointer press toggles it, keys open it with focus inside. */
function menuButton(label: string, html: string, toggle: (withKeyboard: boolean) => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'lb-btn';
    b.title = label;
    b.setAttribute('aria-label', label);
    b.setAttribute('aria-haspopup', 'menu');
    b.setAttribute('aria-expanded', 'false');
    b.innerHTML = html;
    b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        toggle(false);
    });
    b.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
            e.preventDefault();
            e.stopPropagation();
            toggle(true);
        }
    });
    return b;
}

function button(label: string, html: string, onClick: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'lb-btn';
    b.title = label;
    b.setAttribute('aria-label', label);
    b.innerHTML = html;
    // pointerdown, not click: the board must not see this tap, and a click
    // on touch screens arrives late.
    b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        onClick();
    });
    b.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            onClick();
        }
    });
    return b;
}

/** Keeps the keyboard in the text being typed while the button is pressed. */
function keepFocus(b: HTMLButtonElement): HTMLButtonElement {
    b.addEventListener('mousedown', (e) => e.preventDefault());
    return b;
}

/** Adds the built-in toolbar to a board. */
export function mountToolbar(wb: Whiteboard, initial: ToolbarOptions = {}): Toolbar {
    injectStyles();
    let options: ToolbarOptions = { ...initial };
    const labels = () => ({ ...LABELS, ...options.labels });
    const notesInFocus = () =>
        wb.toolId === 'note' || wb.selection.some((id) => wb.store.get(id)?.t === 'note');
    const textInFocus = () =>
        wb.toolId === 'text' ||
        wb.toolId === 'note' ||
        wb.selection.some((id) => {
            const t = wb.store.get(id)?.t;
            return t === 'text' || t === 'note';
        });
    const onlyText = () =>
        wb.toolId === 'text' ||
        wb.toolId === 'note' ||
        (wb.selection.length > 0 &&
            wb.selection.every((id) => {
                const t = wb.store.get(id)?.t;
                return t === 'text' || t === 'note';
            }));

    const bar = document.createElement('div');
    bar.className = 'lb-toolbar';
    bar.setAttribute('role', 'toolbar');
    const panel = document.createElement('div');
    panel.className = 'lb-panel';
    panel.hidden = true;
    wb.element.append(bar, panel);

    const toolButtons = new Map<ToolName, HTMLButtonElement>();
    let styleBtn: HTMLButtonElement | null = null;
    let undoBtn: HTMLButtonElement | null = null;
    let redoBtn: HTMLButtonElement | null = null;
    let zoomLabel: HTMLButtonElement | null = null;
    let shapeBtn: HTMLButtonElement | null = null;
    let moreBtn: HTMLButtonElement | null = null;
    let clearArmed = 0;
    /** A touch held on the Shapes button; opens its menu when it fires. */
    let longPress = 0;
    /** What the Shapes and "⋯" buttons last showed, so sync() only redraws on change. */
    let shapeShown = '';
    let moreShown = '';
    /** The width, button count and pointer kind fitRow last sized for. */
    let fitted = '';
    /** Tools in the "⋯" menu, and the shapes in the group, as last rendered. */
    let menuTools: ToolName[] = [];
    let groupShapes: (typeof SHAPES)[number][] = [];
    /** The shape the Shapes button picks: the last one used. */
    let lastShape: ToolName = isShapeTool(wb.toolId) ? wb.toolId : SHAPES[0].tool;

    const position = () => bar.dataset.pos ?? 'top';
    const dark = () => wb.theme === 'dark';
    const moreMenu = new PopupMenu({ root: wb.element, dark, position }, 'lb-menu-list', LABELS.more);
    const shapesMenu = new PopupMenu({ root: wb.element, dark, position }, 'lb-menu-grid', LABELS.shapes, SHAPE_COLUMNS);

    const closePanel = () => {
        panel.hidden = true;
        styleBtn?.setAttribute('aria-expanded', 'false');
    };
    const closeMenus = () => {
        moreMenu.close(false);
        shapesMenu.close(false);
    };
    const separator = () => Object.assign(document.createElement('span'), { className: 'lb-sep' });

    const disarmClear = () => {
        clearTimeout(clearArmed);
        clearArmed = 0;
    };

    const download = async () => {
        const blob = await wb.exportPNG({ background: wb.theme === 'dark' ? '#121212' : '#ffffff' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'board.png';
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
    };
    const startDownload = () => {
        void download().catch((err) => console.error('liteboard: download failed', err));
    };

    /** What the "⋯" menu holds right now. */
    const moreItems = (): MenuItem[] => {
        const l = labels();
        const list = options.overflow ?? DEFAULT_OVERFLOW;
        const items: MenuItem[] = menuTools.map((t) => ({
            label: l[t],
            html: icon(ICONS[t]),
            text: l[t],
            checked: wb.toolId === t,
            select: () => wb.setTool(t),
        }));
        if (options.download && list.includes('download')) {
            items.push({ label: l.download, html: icon(ICONS.download), text: l.download, select: startDownload });
        }
        if (options.zoom && list.includes('zoom')) {
            const zoomBy = (factor: number | null) => () => {
                wb.zoomTo(factor === null ? 1 : wb.camera.zoom * factor);
                return false;
            };
            items.push(
                { row: 'zoom', label: l.zoomOut, html: icon(ICONS.zoomOut), select: zoomBy(1 / 1.25) },
                {
                    row: 'zoom',
                    label: l.zoomReset,
                    html: `<span class="lb-zoom-pct">${Math.round(wb.camera.zoom * 100)}%</span>`,
                    className: 'lb-zoom',
                    select: zoomBy(null),
                },
                { row: 'zoom', label: l.zoomIn, html: icon(ICONS.zoomIn), select: zoomBy(1.25) },
            );
        }
        if (!wb.readOnly && options.clear && list.includes('clear')) {
            // Two taps, so a stray touch can't wipe the board.
            const armed = clearArmed !== 0;
            items.push({
                label: armed ? l.clearConfirm : l.clear,
                html: icon(ICONS.clear),
                text: armed ? l.clearConfirm : l.clear,
                className: armed ? 'lb-armed' : undefined,
                select: () => {
                    if (clearArmed) {
                        disarmClear();
                        wb.clear();
                        return;
                    }
                    clearArmed = window.setTimeout(() => {
                        clearArmed = 0;
                        moreMenu.refresh();
                    }, 3000);
                    return false;
                },
            });
        }
        return items;
    };

    const shapeItems = (): MenuItem[] => {
        const l = labels();
        return groupShapes.map((sh) => ({
            label: l[sh.tool],
            html: icon(sh.icon),
            checked: sh.tool === lastShape,
            select: () => wb.setTool(sh.tool),
        }));
    };

    /** The Shapes button and the button for its menu, side by side. */
    const shapesGroup = (): HTMLElement => {
        const l = labels();
        const group = document.createElement('span');
        group.className = 'lb-group';
        group.setAttribute('role', 'group');
        group.setAttribute('aria-label', l.shapes);
        const main = button(l.shapes, icon(ICONS[lastShape]), () => wb.setTool(lastShape));
        main.classList.add('lb-shape');
        const chevron = menuButton(l.moreShapes, CHEVRON_ICON, (keyboard) => {
            if (shapesMenu.isOpenFor(chevron)) shapesMenu.close(keyboard);
            else {
                moreMenu.close(false);
                closePanel();
                shapesMenu.open(chevron, shapeItems, keyboard);
            }
        });
        chevron.classList.add('lb-chev');
        // Holding the Shapes button on a touch screen also opens the menu.
        main.addEventListener('pointerdown', (e) => {
            if (e.pointerType !== 'touch') return;
            clearTimeout(longPress);
            longPress = window.setTimeout(() => {
                moreMenu.close(false);
                shapesMenu.open(chevron, shapeItems, false);
            }, LONG_PRESS_MS);
        });
        for (const ev of ['pointerup', 'pointercancel', 'pointerleave'] as const) {
            main.addEventListener(ev, () => clearTimeout(longPress));
        }
        shapeBtn = main;
        group.append(main, chevron);
        return group;
    };

    const render = () => {
        const l = labels();
        bar.textContent = '';
        toolButtons.clear();
        closeMenus();
        disarmClear();
        clearTimeout(longPress);
        shapeShown = moreShown = fitted = '';
        styleBtn = undoBtn = redoBtn = zoomLabel = shapeBtn = moreBtn = null;
        const offered = wb.availableTools.filter((t) => !wb.readOnly || VIEW_TOOLS.has(t));
        const list: readonly string[] = options.overflow ?? DEFAULT_OVERFLOW;
        groupShapes = options.groupShapes === false ? [] : SHAPES.filter((sh) => offered.includes(sh.tool));
        // A lone shape is just a button.
        if (groupShapes.length < 2) groupShapes = [];
        if (groupShapes.length > 0 && !groupShapes.some((sh) => sh.tool === lastShape)) {
            lastShape = groupShapes[0].tool;
        }
        const grouped = new Set<ToolName>(groupShapes.map((sh) => sh.tool));
        menuTools = offered.filter((t) => !isShapeTool(t) && list.includes(t));
        let groupPlaced = false;
        let onBar = 0;
        for (const t of offered) {
            if (menuTools.includes(t)) continue;
            if (grouped.has(t)) {
                if (!groupPlaced) {
                    bar.appendChild(shapesGroup());
                    onBar++;
                }
                groupPlaced = true;
                continue;
            }
            const b = button(l[t], icon(ICONS[t]), () => wb.setTool(t));
            toolButtons.set(t, b);
            bar.appendChild(b);
            onBar++;
        }
        const editing = !wb.readOnly;
        const extras: HTMLElement[] = [];
        if (editing && options.style !== false) {
            const sb = button(l.style, '<span class="lb-dot"></span><span class="lb-aa">Aa</span>', () => {
                panel.hidden = !panel.hidden;
                sb.setAttribute('aria-expanded', String(!panel.hidden));
                if (!panel.hidden) {
                    closeMenus();
                    renderPanel();
                    layout();
                }
            });
            styleBtn = keepFocus(sb);
            extras.push(sb);
        }
        if (editing && options.undo !== false) {
            undoBtn = button(l.undo, icon(ICONS.undo), () => wb.undo());
            redoBtn = button(l.redo, icon(ICONS.redo), () => wb.redo());
            extras.push(undoBtn, redoBtn);
        }
        if (options.zoom && !list.includes('zoom')) {
            zoomLabel = button(l.zoomReset, '', () => wb.zoomTo(1));
            zoomLabel.classList.add('lb-zoom');
            extras.push(
                button(l.zoomOut, icon(ICONS.zoomOut), () => wb.zoomTo(wb.camera.zoom / 1.25)),
                zoomLabel,
                button(l.zoomIn, icon(ICONS.zoomIn), () => wb.zoomTo(wb.camera.zoom * 1.25)),
            );
        }
        if (editing && options.clear && !list.includes('clear')) {
            // Two taps, so a stray touch can't wipe the board.
            const cb = button(l.clear, icon(ICONS.clear), () => {
                if (clearArmed) {
                    disarmClear();
                    cb.classList.remove('lb-armed');
                    cb.title = l.clear;
                    wb.clear();
                    return;
                }
                cb.classList.add('lb-armed');
                cb.title = l.clearConfirm;
                cb.setAttribute('aria-label', l.clearConfirm);
                clearArmed = window.setTimeout(() => {
                    clearArmed = 0;
                    cb.classList.remove('lb-armed');
                    cb.title = l.clear;
                    cb.setAttribute('aria-label', l.clear);
                }, 3000);
            });
            extras.push(cb);
        }
        if (options.download && !list.includes('download')) {
            extras.push(button(l.download, icon(ICONS.download), startDownload));
        }
        if (moreItems().length > 0) {
            const mb = menuButton(l.more, MORE_ICON, (keyboard) => {
                if (moreMenu.isOpenFor(mb)) moreMenu.close(keyboard);
                else {
                    shapesMenu.close(false);
                    closePanel();
                    moreMenu.open(mb, moreItems, keyboard, disarmClear);
                }
            });
            mb.classList.add('lb-more');
            moreBtn = mb;
            extras.push(mb);
        }
        if (extras.length > 0 && onBar > 0) bar.appendChild(separator());
        bar.append(...extras);
        if (!styleBtn) closePanel();
        bar.hidden = onBar + extras.length === 0;
        sync();
        layout();
    };

    const row = () => Object.assign(document.createElement('div'), { className: 'lb-row' });
    const pick = (b: HTMLButtonElement, on: boolean) => {
        b.setAttribute('aria-pressed', String(on));
        panel.lastElementChild?.appendChild(b);
    };

    /** Font, size and alignment: for text and notes. */
    const renderTextRows = () => {
        const l = labels();
        const style = wb.style;
        panel.appendChild(row());
        const fonts: [TextFont, string][] = [
            ['hand', l.fontHand],
            ['sans', l.fontSans],
            ['mono', l.fontMono],
        ];
        for (const [f, label] of fonts) {
            const family = f === 'hand' ? wb.font ?? DEFAULT_FONT : elementFont(f)!;
            const b = button(label, '<span class="lb-aa-sample">Aa</span>', () => {
                wb.setStyle({ fontFamily: f });
                renderPanel();
            });
            (b.firstElementChild as HTMLElement).style.fontFamily = family;
            pick(b, style.fontFamily === f);
        }
        panel.appendChild(row());
        const sizes = options.fontSizes ?? DEFAULT_FONT_SIZES;
        const names: [string, string][] = [
            ['S', l.sizeS],
            ['M', l.sizeM],
            ['L', l.sizeL],
            ['XL', l.sizeXL],
        ];
        names.forEach(([short, label], i) => {
            const b = button(label, `<span class="lb-size-label">${short}</span>`, () => {
                wb.setStyle({ fontSize: sizes[i] });
                renderPanel();
            });
            pick(b, style.fontSize === sizes[i]);
        });
        panel.appendChild(row());
        const aligns: [TextAlign, string][] = [
            ['left', l.alignLeft],
            ['center', l.alignCenter],
            ['right', l.alignRight],
        ];
        for (const [a, label] of aligns) {
            const b = button(label, icon(ALIGN_ICONS[a]), () => {
                wb.setStyle({ textAlign: a });
                renderPanel();
            });
            pick(b, style.textAlign === a);
        }
    };

    const renderPanel = () => {
        panel.textContent = '';
        if (textInFocus()) renderTextRows();
        const swatches = document.createElement('div');
        swatches.className = 'lb-row';
        for (const c of options.colors ?? DEFAULT_COLORS) {
            const shown = inkColor(c, wb.theme);
            const b = button(c, `<span class="lb-swatch" style="background:${shown}"></span>`, () => {
                wb.setStyle({ color: c });
                renderPanel();
            });
            b.setAttribute('aria-pressed', String(wb.style.color === c));
            swatches.appendChild(b);
        }
        const sizes = document.createElement('div');
        sizes.className = 'lb-row';
        for (const w of options.widths ?? DEFAULT_WIDTHS) {
            const b = button(`Width ${w}`, `<span class="lb-width" style="height:${Math.min(12, w * 2 + 1)}px"></span>`, () => {
                wb.setStyle({ strokeWidth: w });
                renderPanel();
            });
            b.setAttribute('aria-pressed', String(wb.style.strokeWidth === w));
            sizes.appendChild(b);
        }
        const papers = document.createElement('div');
        papers.className = 'lb-row';
        for (const c of options.noteColors ?? DEFAULT_NOTE_COLORS) {
            const b = button(`Note ${c}`, `<span class="lb-swatch lb-paper" style="background:${c}"></span>`, () => {
                wb.setStyle({ noteColor: c });
                renderPanel();
            });
            b.setAttribute('aria-pressed', String(wb.style.noteColor === c));
            papers.appendChild(b);
        }
        // The note tool only needs paper colours, text no stroke widths; a
        // mixed selection gets everything.
        if (wb.toolId !== 'note') panel.append(swatches);
        if (wb.toolId !== 'note' && !onlyText()) panel.append(sizes);
        if (notesInFocus()) panel.append(papers);
        for (const b of panel.querySelectorAll<HTMLButtonElement>('.lb-btn')) keepFocus(b);
    };

    const sync = () => {
        for (const [t, b] of toolButtons) b.setAttribute('aria-pressed', String(wb.toolId === t));
        if (styleBtn) {
            const dot = styleBtn.firstElementChild as HTMLElement;
            dot.style.background =
                wb.toolId === 'note' ? wb.style.noteColor : inkColor(wb.style.color, wb.theme);
            dot.style.boxShadow = `0 0 0 ${Math.min(4, wb.style.strokeWidth)}px var(--lb-ring)`;
            // Text in focus: the button shows "Aa" and opens the text options.
            const text = textInFocus();
            styleBtn.classList.toggle('lb-text', text);
            const l = labels();
            const label = text ? l.textStyle : l.style;
            styleBtn.title = label;
            styleBtn.setAttribute('aria-label', label);
            (styleBtn.lastElementChild as HTMLElement).style.color =
                wb.toolId === 'note' ? 'inherit' : inkColor(wb.style.color, wb.theme);
        }
        if (undoBtn) undoBtn.disabled = !wb.canUndo;
        if (redoBtn) redoBtn.disabled = !wb.canRedo;
        if (zoomLabel) zoomLabel.textContent = `${Math.round(wb.camera.zoom * 100)}%`;
        if (shapeBtn) {
            // Shows the shape the button picks; pressed while any shape is in use.
            shapeBtn.setAttribute('aria-pressed', String(isShapeTool(wb.toolId)));
            if (shapeShown !== lastShape) {
                shapeShown = lastShape;
                const l = labels();
                shapeBtn.innerHTML = icon(ICONS[lastShape]);
                const label = `${l.shapes}: ${l[lastShape]}`;
                shapeBtn.title = label;
                shapeBtn.setAttribute('aria-label', label);
            }
        }
        if (moreBtn) {
            // A tool from the menu in use: "⋯" shows that tool, so people
            // can see what is selected.
            const inMenu = menuTools.includes(wb.toolId);
            moreBtn.classList.toggle('lb-on', inMenu);
            const shown = inMenu ? wb.toolId : '';
            if (moreShown !== shown) {
                moreShown = shown;
                const l = labels();
                moreBtn.innerHTML = inMenu ? icon(ICONS[wb.toolId]) : MORE_ICON;
                const label = inMenu ? `${l.more} (${l[wb.toolId]})` : l.more;
                moreBtn.title = label;
                moreBtn.setAttribute('aria-label', label);
            }
        }
        bar.classList.toggle('lb-dark', wb.theme === 'dark');
        panel.classList.toggle('lb-dark', wb.theme === 'dark');
    };

    const layout = () => {
        const pos =
            options.position && options.position !== 'auto'
                ? options.position
                : wb.element.clientWidth < NARROW
                  ? 'bottom'
                  : 'left';
        bar.dataset.pos = pos;
        panel.dataset.pos = pos;
        fitRow(pos);
        // Sit beside the toolbar, which wraps to two rows on phones.
        panel.style.bottom = pos === 'bottom' ? `${bar.offsetHeight + 16}px` : '';
        panel.style.top = pos === 'top' ? `${bar.offsetHeight + 16}px` : '';
    };

    /**
     * Keeps a top or bottom bar on one row on narrow boards (phones):
     * buttons shrink down to MIN_BUTTON before the bar wraps. Wide boards
     * keep the normal size.
     */
    const fitRow = (pos: string) => {
        const width = wb.element.clientWidth;
        const buttons = bar.querySelectorAll('.lb-btn:not(.lb-chev)').length;
        // Most resize ticks change nothing the bar cares about.
        const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
        const key = `${pos}|${width}|${buttons}|${coarse}`;
        if (key === fitted) return;
        fitted = key;
        bar.style.removeProperty('--lb-size');
        bar.classList.remove('lb-tight');
        if (pos !== 'top' && pos !== 'bottom') return;
        // The bar's max-width includes its border (border-box in most apps).
        const border = bar.offsetWidth - bar.clientWidth;
        const room = width - 16 - border;
        if (room <= 0) return;
        // Measured on one row, at the normal size.
        bar.classList.add('lb-measure');
        const natural = bar.scrollWidth;
        if (natural <= room) {
            bar.classList.remove('lb-measure');
            return;
        }
        bar.classList.add('lb-tight');
        const tight = bar.scrollWidth;
        bar.classList.remove('lb-measure');
        // Read each time: the host's CSS may set its own size per breakpoint.
        const baseSize = parseFloat(getComputedStyle(bar).getPropertyValue('--lb-size')) || 40;
        // Everything that is not a button keeps its width.
        const fixed = tight - buttons * baseSize;
        const size = Math.floor((room - fixed) / buttons);
        bar.style.setProperty('--lb-size', `${Math.max(MIN_BUTTON, Math.min(baseSize, size))}px`);
    };

    const offs = [
        wb.on('tool', (t) => {
            if (isShapeTool(t) && groupShapes.some((sh) => sh.tool === t)) lastShape = t;
            sync();
            moreMenu.refresh();
            shapesMenu.refresh();
            if (!panel.hidden) renderPanel();
        }),
        wb.on('selection', () => {
            sync();
            if (!panel.hidden) renderPanel();
        }),
        wb.on('style', sync),
        wb.on('history', sync),
        wb.on('theme', sync),
        wb.on('camera', () => {
            if (zoomLabel) sync();
            // The zoom level shown in "⋯".
            if (moreMenu.isOpen && options.zoom) moreMenu.refresh();
        }),
        wb.on('readOnly', render),
        wb.on('tools', render),
        wb.on('load', sync),
    ];
    const onOutside = (e: PointerEvent) => {
        // Inside the style button too (its dot or "Aa"): the button toggles.
        if (!panel.hidden && !panel.contains(e.target as Node) && !styleBtn?.contains(e.target as Node)) {
            closePanel();
        }
    };
    document.addEventListener('pointerdown', onOutside, true);
    const ro = new ResizeObserver(layout);
    ro.observe(wb.element);
    render();

    return {
        element: bar,
        update(next) {
            options = { ...options, ...next };
            closePanel();
            render();
        },
        destroy() {
            offs.forEach((off) => off());
            clearTimeout(clearArmed);
            clearTimeout(longPress);
            moreMenu.destroy();
            shapesMenu.destroy();
            document.removeEventListener('pointerdown', onOutside, true);
            ro.disconnect();
            bar.remove();
            panel.remove();
        },
    };
}
