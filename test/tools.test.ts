import { describe, expect, it } from 'vitest';
import { History } from '../src/model/history';
import { Store } from '../src/model/store';
import { eraserTool } from '../src/tools/eraser';
import { selectTool } from '../src/tools/select';
import { isHover, type ToolContext, type ToolPointer } from '../src/tools/types';
import type { Theme } from '../src/types';

function context(theme: Theme = 'light', pointerType = 'pen') {
    const store = new Store('test');
    let invalidations = 0;
    const ctx: ToolContext = {
        store,
        history: new History(store),
        style: {} as ToolContext['style'],
        camera: { x: 0, y: 0, zoom: 1 },
        theme,
        fontFamily: undefined,
        pointerType,
        selection: new Set(),
        setSelection() {},
        hide() {},
        unhide() {},
        setCamera() {},
        editText() {},
        invalidate() {
            invalidations++;
        },
        emitLive() {},
        px: (n) => n,
    };
    return { ctx, invalidations: () => invalidations };
}

/** A 2D context that records each stroke's colour and width. */
function recorder() {
    const strokes: { style: string; width: number }[] = [];
    const arcs: number[][] = [];
    const c = {
        globalAlpha: 1,
        lineWidth: 1,
        strokeStyle: '',
        beginPath() {},
        arc(x: number, y: number, r: number) {
            arcs.push([x, y, r]);
        },
        stroke() {
            strokes.push({ style: String(c.strokeStyle), width: c.lineWidth });
        },
    };
    return { c: c as unknown as CanvasRenderingContext2D, strokes, arcs };
}

const at = (x: number, y: number): ToolPointer => ({
    x,
    y,
    sx: x,
    sy: y,
    pressure: 0,
    pointerType: 'pen',
    shiftKey: false,
});

describe('isHover', () => {
    it('treats a hovering pen like a hovering mouse', () => {
        expect(isHover({ pointerType: 'mouse', buttons: 0 })).toBe(true);
        expect(isHover({ pointerType: 'pen', buttons: 0 })).toBe(true);
    });

    it('ignores touch and pressed buttons', () => {
        expect(isHover({ pointerType: 'touch', buttons: 0 })).toBe(false);
        expect(isHover({ pointerType: 'pen', buttons: 1 })).toBe(false);
        expect(isHover({ pointerType: 'mouse', buttons: 1 })).toBe(false);
    });
});

describe('eraser ring', () => {
    it('draws a ring at the hover point and clears it on deactivate', () => {
        const { ctx, invalidations } = context();
        const tool = eraserTool(ctx);
        tool.hover!(at(40, 50));
        expect(invalidations()).toBe(1);

        const r = recorder();
        tool.drawLive!(r.c);
        expect(r.arcs).toEqual([[40, 50, 8]]);

        tool.deactivate!();
        const after = recorder();
        tool.drawLive!(after.c);
        expect(after.strokes).toEqual([]);
    });

    it('outlines the ring in two contrasting tones, wide light under thin dark', () => {
        for (const theme of ['light', 'dark'] as const) {
            const tool = eraserTool(context(theme).ctx);
            tool.hover!(at(0, 0));
            const r = recorder();
            tool.drawLive!(r.c);
            expect(r.strokes).toHaveLength(2);
            const [under, over] = r.strokes;
            expect(under.width).toBeGreaterThan(over.width);
            expect(under.style).not.toBe(over.style);
        }
    });

    it('clears the ring when the pen lifts', () => {
        const tool = eraserTool(context().ctx);
        tool.hover!(at(10, 10));
        tool.down(at(10, 10));
        tool.up(at(10, 10));
        const r = recorder();
        tool.drawLive!(r.c);
        expect(r.strokes).toEqual([]);
    });
});

describe('select hover with a pen', () => {
    it('returns a cursor without drawing anything', () => {
        const { ctx } = context('light', 'pen');
        const tool = selectTool(ctx);
        expect(tool.hover!(at(5, 5))).toBe('default');
    });
});
