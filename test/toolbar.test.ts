// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { presets } from '../src/presets';
import { SHAPES } from '../src/shapes';
import type { ToolName } from '../src/types';
import { mountToolbar, type ToolbarOptions } from '../src/ui';
import { ALL_TOOLS, DEFAULT_TOOLS, type Whiteboard } from '../src/whiteboard';

/** Just what the toolbar reads from a board. */
function fakeBoard(tools: readonly ToolName[], readOnly = false) {
    const handlers = new Map<string, Set<(p: unknown) => void>>();
    const element = document.createElement('div');
    document.body.appendChild(element);
    const state = {
        toolId: tools.includes('pen') ? ('pen' as ToolName) : tools[0],
        readOnly,
        tools: [...tools],
        cleared: 0,
        zoom: 1,
    };
    const emit = (event: string, payload: unknown) => handlers.get(event)?.forEach((h) => h(payload));
    const wb = {
        element,
        get availableTools() {
            return state.tools;
        },
        get readOnly() {
            return state.readOnly;
        },
        get toolId() {
            return state.toolId;
        },
        setTool(t: ToolName) {
            if (!state.tools.includes(t) || t === state.toolId) return;
            state.toolId = t;
            emit('tool', t);
        },
        setTools(t: ToolName[]) {
            state.tools = t;
            emit('tools', t);
        },
        setReadOnly(r: boolean) {
            state.readOnly = r;
            emit('readOnly', r);
        },
        theme: 'light',
        font: undefined,
        style: { color: '#1e1e1e', strokeWidth: 2, fontSize: 20, fontFamily: 'hand', textAlign: 'left', noteColor: '#ffec99' },
        selection: [],
        store: { get: () => undefined },
        canUndo: false,
        canRedo: false,
        get camera() {
            return { x: 0, y: 0, zoom: state.zoom };
        },
        zoomTo(z: number) {
            state.zoom = z;
            emit('camera', this.camera);
        },
        clear() {
            state.cleared++;
        },
        undo() {},
        redo() {},
        setStyle() {},
        exportPNG: vi.fn(async () => new Blob()),
        on(event: string, h: (p: unknown) => void) {
            if (!handlers.has(event)) handlers.set(event, new Set());
            handlers.get(event)!.add(h);
            return () => handlers.get(event)!.delete(h);
        },
    };
    return { wb: wb as unknown as Whiteboard, state, element };
}

const press = (el: Element | null) => {
    if (!el) throw new Error('missing element');
    el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
};
const key = (el: Element, k: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
const labels = (root: ParentNode, sel: string) =>
    [...root.querySelectorAll(sel)].map((b) => b.getAttribute('aria-label'));

let cleanup: (() => void)[] = [];
afterEach(() => {
    cleanup.forEach((f) => f());
    cleanup = [];
    document.body.textContent = '';
});

function setup(tools: readonly ToolName[] = presets.teaching.tools, opts: ToolbarOptions = {}, readOnly = false) {
    const board = fakeBoard(tools, readOnly);
    const tb = mountToolbar(board.wb, { position: 'top', ...opts });
    cleanup.push(() => tb.destroy());
    const bar = tb.element;
    const more = () => bar.querySelector('.lb-more');
    const moreMenu = () => board.element.querySelector('.lb-menu-list') as HTMLElement;
    const shapesMenu = () => board.element.querySelector('.lb-menu-grid') as HTMLElement;
    return { ...board, tb, bar, more, moreMenu, shapesMenu };
}

describe('tool lists', () => {
    it('offers web embeds to everyone by default and in the teaching preset', () => {
        expect(DEFAULT_TOOLS).toEqual(ALL_TOOLS);
        expect(DEFAULT_TOOLS).toContain('embed');
        expect(presets.teaching.tools).toContain('embed');
    });
});

describe('toolbar split', () => {
    it('keeps the common tools on the bar and the rare ones in ⋯', () => {
        const { bar, more, moreMenu } = setup(presets.teaching.tools, { zoom: true, clear: true, download: true });
        expect(labels(bar, '.lb-btn:not(.lb-chev)')).toEqual([
            'Select (V)',
            'Hand (H)'.replace('Hand', 'Pan'),
            'Pen (P)',
            'Eraser (E)',
            'Shapes: Rectangle (R)',
            'Text (T)',
            'Laser pointer (K)',
            'Colour and width',
            'Undo',
            'Redo',
            'More tools',
        ]);
        press(more());
        expect(moreMenu().hidden).toBe(false);
        expect(more()!.getAttribute('aria-expanded')).toBe('true');
        expect(labels(moreMenu(), '.lb-btn')).toEqual([
            'Sticky note (N)',
            'Web embed',
            'Download image',
            'Zoom out',
            'Reset zoom',
            'Zoom in',
            'Clear board',
        ]);
    });

    it('marks ⋯ while a tool from it is in use, also when chosen by shortcut', () => {
        const { more, state, wb } = setup();
        wb.setTool('embed');
        expect(state.toolId).toBe('embed');
        expect(more()!.classList.contains('lb-on')).toBe(true);
        expect(more()!.getAttribute('aria-label')).toBe('More tools (Web embed)');
        wb.setTool('pen');
        expect(more()!.classList.contains('lb-on')).toBe(false);
        expect(more()!.getAttribute('aria-label')).toBe('More tools');
    });

    it('closes on a choice, Escape, and a press elsewhere; arrows move between items', () => {
        const { more, moreMenu, state } = setup();
        press(more());
        const first = moreMenu().querySelector('.lb-btn')!;
        press(first);
        expect(state.toolId).toBe('note');
        expect(moreMenu().hidden).toBe(true);

        // From the keyboard: focus goes into the menu and comes back.
        key(more()!, 'Enter');
        expect(moreMenu().hidden).toBe(false);
        const items = [...moreMenu().querySelectorAll<HTMLElement>('.lb-btn')];
        // Opens on the checked tool.
        expect(document.activeElement).toBe(items[0]);
        key(items[0], 'ArrowDown');
        expect(document.activeElement).toBe(items[1]);
        key(items[1], 'ArrowDown');
        expect(document.activeElement).toBe(items[0]);
        key(items[0], 'End');
        expect(document.activeElement).toBe(items[items.length - 1]);
        key(document.activeElement!, 'Escape');
        expect(moreMenu().hidden).toBe(true);
        expect(document.activeElement).toBe(more());

        // Escape from anywhere (a mouse press leaves focus on the board),
        // and the board doesn't see it.
        press(more());
        const boardKeys = vi.fn();
        document.body.addEventListener('keydown', boardKeys);
        key(document.body, 'Escape');
        expect(moreMenu().hidden).toBe(true);
        expect(boardKeys).not.toHaveBeenCalled();

        press(more());
        press(document.body);
        expect(moreMenu().hidden).toBe(true);
        expect(more()!.getAttribute('aria-expanded')).toBe('false');
    });

    it('gives focus back to ⋯ after choosing another tool from the keyboard', () => {
        const { more, moreMenu, state } = setup();
        key(more()!, 'Enter');
        key(document.activeElement!, 'ArrowDown');
        expect(document.activeElement!.getAttribute('aria-label')).toBe('Web embed');
        key(document.activeElement!, 'Enter');
        expect(state.toolId).toBe('embed');
        expect(moreMenu().hidden).toBe(true);
        expect(document.activeElement).toBe(more());
    });

    it('keeps the confirm step for clearing the board', () => {
        const { more, moreMenu, state } = setup(presets.teaching.tools, { clear: true });
        press(more());
        const clear = () => moreMenu().querySelector('.lb-btn:last-child')!;
        press(clear());
        expect(state.cleared).toBe(0);
        expect(moreMenu().hidden).toBe(false);
        expect(clear().getAttribute('aria-label')).toBe('Tap again to clear the board');
        press(clear());
        expect(state.cleared).toBe(1);
        expect(moreMenu().hidden).toBe(true);
    });

    it('respects read-only and the host tool list, and hides ⋯ when it would be empty', () => {
        const ro = setup(presets.teaching.tools, { zoom: false }, true);
        expect(labels(ro.bar, '.lb-btn')).toEqual(['Pan (H)', 'Laser pointer (K)']);
        expect(ro.more()).toBeNull();

        const noRare = setup(['select', 'pen', 'rect', 'ellipse', 'eraser']);
        expect(noRare.more()).toBeNull();
        expect(labels(noRare.bar, '.lb-btn')).toContain('Shapes: Rectangle (R)');

        // The host decides the split.
        const custom = setup(presets.teaching.tools, { overflow: ['laser'] });
        expect(labels(custom.bar, '.lb-btn')).toContain('Sticky note (N)');
        press(custom.more());
        expect(labels(custom.moreMenu(), '.lb-btn')).toEqual(['Laser pointer (K)']);

        const flat = setup(presets.teaching.tools, { overflow: [] });
        expect(flat.more()).toBeNull();
    });

    it('rebuilds when the board becomes read-only or its tools change', () => {
        const { bar, more, wb } = setup();
        (wb as unknown as { setReadOnly(r: boolean): void }).setReadOnly(true);
        expect(more()).toBeNull();
        expect(labels(bar, '.lb-btn')).toEqual(['Pan (H)', 'Laser pointer (K)']);
        (wb as unknown as { setReadOnly(r: boolean): void }).setReadOnly(false);
        expect(more()).not.toBeNull();
    });
});

describe('shapes button', () => {
    it('picks the last shape used, from its menu or a shortcut', () => {
        const { bar, shapesMenu, state, wb } = setup();
        const shape = () => bar.querySelector('.lb-shape')!;
        const chevron = bar.querySelector('.lb-chev')!;
        expect(chevron.getAttribute('aria-haspopup')).toBe('menu');
        press(shape());
        expect(state.toolId).toBe('rect');
        expect(shape().getAttribute('aria-pressed')).toBe('true');

        press(chevron);
        expect(shapesMenu().hidden).toBe(false);
        expect(labels(shapesMenu(), '.lb-btn')).toEqual([
            'Rectangle (R)',
            'Ellipse (O)',
            'Diamond (D)',
            'Triangle',
            'Right triangle',
            'Pentagon',
            'Hexagon',
            'Star',
            'Line (L)',
            'Arrow (A)',
            'Double arrow',
        ]);
        const arrow = shapesMenu().querySelectorAll('.lb-btn')[9];
        press(arrow);
        expect(state.toolId).toBe('arrow');
        expect(shapesMenu().hidden).toBe(true);
        expect(shape().getAttribute('aria-label')).toBe('Shapes: Arrow (A)');

        // Another tool, then the Shapes button: back to the arrow.
        wb.setTool('pen');
        expect(shape().getAttribute('aria-pressed')).toBe('false');
        press(shape());
        expect(state.toolId).toBe('arrow');

        // A shortcut (the board calls setTool) updates the remembered shape.
        wb.setTool('ellipse');
        expect(shape().getAttribute('aria-label')).toBe('Shapes: Ellipse (O)');
        wb.setTool('pen');
        press(shape());
        expect(state.toolId).toBe('ellipse');
    });

    it('drops a pending long press when the toolbar goes away', () => {
        vi.useFakeTimers();
        try {
            const { bar, tb } = setup();
            const shape = bar.querySelector('.lb-shape')!;
            shape.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }));
            const add = vi.spyOn(document, 'addEventListener');
            tb.destroy();
            vi.advanceTimersByTime(500);
            expect(add).not.toHaveBeenCalled();
            add.mockRestore();
        } finally {
            vi.useRealTimers();
        }
    });

    it('opens its menu on a long press on a touch screen', () => {
        vi.useFakeTimers();
        try {
            const { bar, shapesMenu } = setup();
            const shape = bar.querySelector('.lb-shape')!;
            shape.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }));
            vi.advanceTimersByTime(500);
            expect(shapesMenu().hidden).toBe(false);
        } finally {
            vi.useRealTimers();
        }
    });

    it('only groups the shapes the board offers, and a lone shape is a plain button', () => {
        const two = setup(['pen', 'line', 'arrow']);
        press(two.bar.querySelector('.lb-chev'));
        expect(labels(two.shapesMenu(), '.lb-btn')).toEqual(['Line (L)', 'Arrow (A)']);
        expect(two.bar.querySelector('.lb-shape')!.getAttribute('aria-label')).toBe('Shapes: Line (L)');

        const one = setup(['pen', 'rect']);
        expect(one.bar.querySelector('.lb-shape')).toBeNull();
        expect(labels(one.bar, '.lb-btn')).toContain('Rectangle (R)');

        const ungrouped = setup(presets.teaching.tools, { groupShapes: false });
        expect(ungrouped.bar.querySelector('.lb-shape')).toBeNull();
        expect(labels(ungrouped.bar, '.lb-btn')).toEqual(
            expect.arrayContaining(['Line (L)', 'Arrow (A)', 'Rectangle (R)', 'Ellipse (O)']),
        );
    });

    it('moves through the grid a row at a time with Up and Down', () => {
        const { bar, shapesMenu } = setup();
        const chevron = bar.querySelector('.lb-chev')!;
        chevron.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        const items = [...shapesMenu().querySelectorAll('.lb-btn')];
        const focused = () => items.indexOf(document.activeElement as Element);
        expect(focused()).toBe(0);
        key(items[0], 'ArrowDown');
        expect(focused()).toBe(4);
        key(items[4], 'ArrowDown');
        expect(focused()).toBe(8);
        // No item below: the top of the next column.
        key(items[8], 'ArrowDown');
        expect(focused()).toBe(1);
        // From the top row: the bottom of the previous column.
        key(items[1], 'ArrowUp');
        expect(focused()).toBe(8);
        (items[0] as HTMLElement).focus();
        key(items[0], 'ArrowUp');
        expect(focused()).toBe(7);
        key(items[7], 'ArrowRight');
        expect(focused()).toBe(8);
    });

    it('has one registry entry per shape tool; shortcuts never clash', () => {
        expect(SHAPES.map((s) => s.tool)).toEqual([
            'rect',
            'ellipse',
            'diamond',
            'triangle',
            'righttriangle',
            'pentagon',
            'hexagon',
            'star',
            'line',
            'arrow',
            'doublearrow',
        ]);
        const keys = SHAPES.flatMap((s) => (s.key ? [s.key] : []));
        expect(keys).toEqual(['r', 'o', 'd', 'l', 'a']);
        // The board's other shortcuts.
        for (const k of ['v', 'h', 'p', 't', 'n', 'e', 'k']) expect(keys).not.toContain(k);
        for (const s of SHAPES) {
            if (s.poly) expect(s.type).toBe('line');
            else if (s.heads) expect(s.type).toBe('arrow');
            else expect(s.type).toBe(s.tool);
        }
    });
});
