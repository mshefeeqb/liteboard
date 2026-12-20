import { describe, expect, it } from 'vitest';
import { fromExcalidraw } from '../src/excalidraw';
import { exportSVG } from '../src/export';
import { decodeElement, decodeScene, encodeScene } from '../src/model/codec';
import { hitTest, isClosed, scaleElement } from '../src/model/geometry';
import { History } from '../src/model/history';
import { Store } from '../src/model/store';
import { decodeElementBinary, encodeElementBinary } from '../src/protocol/element';
import { drawElement } from '../src/render/draw';
import { polygonPoints, SHAPES, shapeDef, type ShapeTool } from '../src/shapes';
import { shapeTool } from '../src/tools/shape';
import type { ToolContext, ToolPointer } from '../src/tools/types';
import type { Element } from '../src/types';
import { decodeScene as decodeSceneV016 } from './helpers/codec-v0.1.6';
import { decodeElementBinary as decodeV016 } from './helpers/element-v0.1.6';

function context(fill?: string) {
    const store = new Store('test');
    const ctx: ToolContext = {
        store,
        history: new History(store),
        style: { color: '#1971c2', strokeWidth: 2, fill } as ToolContext['style'],
        camera: { x: 0, y: 0, zoom: 1 },
        theme: 'light',
        fontFamily: undefined,
        pointerType: 'mouse',
        selection: new Set(),
        setSelection() {},
        hide() {},
        unhide() {},
        setCamera() {},
        editText() {},
        invalidate() {},
        emitLive() {},
        px: (n) => n,
    };
    return { ctx, store };
}

const at = (x: number, y: number, shiftKey = false): ToolPointer =>
    ({ x, y, sx: x, sy: y, pressure: 0, pointerType: 'mouse', shiftKey }) as ToolPointer;

/** Draws one shape by dragging from (x0, y0) to (x1, y1); returns the saved element. */
function draw(tool: ShapeTool, x0: number, y0: number, x1: number, y1: number, opts: { shift?: boolean; fill?: string } = {}) {
    const { ctx, store } = context(opts.fill);
    const t = shapeTool(ctx, shapeDef(tool));
    t.down(at(x0, y0));
    t.move(at(x1, y1, opts.shift));
    t.up(at(x1, y1, opts.shift));
    const els = store.elements();
    expect(els).toHaveLength(1);
    return els[0];
}

const POLYGONS = SHAPES.filter((s) => s.poly).map((s) => s.tool);
const CORNERS: Record<string, number> = { diamond: 4, triangle: 3, righttriangle: 3, pentagon: 5, hexagon: 6, star: 10 };

describe('polygon shapes', () => {
    it('are closed lines with their corners, spanning the dragged box', () => {
        expect(POLYGONS).toEqual(['diamond', 'triangle', 'righttriangle', 'pentagon', 'hexagon', 'star']);
        for (const tool of POLYGONS) {
            // Dragged up and to the left: still upright, same box.
            const el = draw(tool, 300, 250, 100, 50);
            expect(el.t).toBe('line');
            expect(isClosed(el)).toBe(true);
            expect(el.pts!.length / 2).toBe(CORNERS[tool] + 1);
            expect([el.x, el.y, el.w, el.h]).toEqual([100, 50, 200, 200]);
        }
        const diamond = draw('diamond', 0, 0, 100, 60);
        expect(diamond.pts).toEqual([50, 0, 100, 30, 50, 60, 0, 30, 50, 0]);
        const right = draw('righttriangle', 0, 0, 100, 60);
        expect(right.pts).toEqual([0, 0, 100, 60, 0, 60, 0, 0]);
    });

    it('keep their regular proportions with Shift', () => {
        const eq = draw('triangle', 0, 0, 100, 10, { shift: true });
        expect(eq.h / eq.w).toBeCloseTo(Math.sqrt(3) / 2, 2);
        const hex = draw('hexagon', 0, 0, 100, 100, { shift: true });
        // A regular hexagon: all six sides the same length.
        const p = hex.pts!;
        const sides = [0, 1, 2, 3, 4, 5].map((i) => Math.hypot(p[i * 2 + 2] - p[i * 2], p[i * 2 + 3] - p[i * 2 + 1]));
        for (const s of sides) expect(s).toBeCloseTo(sides[0], 0);
        const square = draw('diamond', 0, 0, 30, 100, { shift: true });
        expect(square.w).toBe(square.h);
    });

    it('take the fill style', () => {
        expect(draw('star', 0, 0, 100, 100, { fill: '#ffc9c9' }).fill).toBe('#ffc9c9');
        expect(draw('star', 0, 0, 100, 100).fill).toBeUndefined();
    });

    it('select by their inside, and erase by the outline unless filled', () => {
        const tri = draw('triangle', 0, 0, 100, 100);
        // The centre of the triangle, and a corner of its box outside it.
        expect(hitTest(tri, { x: 50, y: 70 }, 2, 'area')).toBe(true);
        expect(hitTest(tri, { x: 5, y: 5 }, 2, 'area')).toBe(false);
        expect(hitTest(tri, { x: 50, y: 70 }, 2, 'stroke')).toBe(false);
        expect(hitTest(tri, { x: 50, y: 100 }, 2, 'stroke')).toBe(true);
        const filled = { ...tri, fill: '#a5d8ff' };
        expect(hitTest(filled, { x: 50, y: 70 }, 2, 'stroke')).toBe(true);
        // A plain line through the same points is not a polygon.
        const open: Element = { ...tri, pts: tri.pts!.slice(0, -2) };
        expect(isClosed(open)).toBe(false);
        expect(hitTest(open, { x: 50, y: 70 }, 2, 'area')).toBe(false);
    });

    it('stay closed and keep their shape when resized', () => {
        const star = draw('star', 0, 0, 100, 95);
        const big = scaleElement(star, { x: 0, y: 0, w: 100, h: 95 }, { x: 10, y: 20, w: 200, h: 190 });
        expect(isClosed(big)).toBe(true);
        expect([big.x, big.y, big.w, big.h]).toEqual([10, 20, 200, 190]);
        expect(big.pts!.map((v) => v / 2)).toEqual(star.pts!.map((v) => expect.closeTo(v, 0)));
    });

    it('draw closed and filled; old clients see the same outline', () => {
        const el = { ...draw('pentagon', 0, 0, 100, 95), fill: '#b2f2bb' };
        const calls: string[] = [];
        const c = new Proxy(
            {},
            {
                get: (_t, k: string) =>
                    ['save', 'restore', 'translate', 'beginPath', 'moveTo', 'lineTo', 'closePath', 'fill', 'stroke'].includes(k)
                        ? () => calls.push(k)
                        : undefined,
                set: () => true,
            },
        ) as unknown as CanvasRenderingContext2D;
        drawElement(c, el, { theme: 'light' });
        expect(calls.filter((k) => k === 'lineTo')).toHaveLength(4);
        expect(calls).toContain('closePath');
        expect(calls.indexOf('fill')).toBeLessThan(calls.indexOf('stroke'));
    });

    it('export as SVG polygons', () => {
        const el = { ...draw('diamond', 0, 0, 100, 60), fill: '#ffec99' };
        const svg = exportSVG([el], { padding: 0 });
        expect(svg).toContain('<polygon points="50,0 100,30 50,60 0,30" fill="#ffec99"');
    });
});

describe('double arrow', () => {
    it('is an arrow with a head at both ends', () => {
        const el = draw('doublearrow', 0, 0, 100, 0);
        expect(el.t).toBe('arrow');
        expect(el.ah).toBe(2);
        expect(draw('arrow', 0, 0, 100, 0).ah).toBeUndefined();
        const svg = exportSVG([el], { padding: 0 });
        // The line and two heads.
        expect(svg.match(/<polyline/g)).toHaveLength(3);
        expect(exportSVG([{ ...el, ah: undefined }], { padding: 0 }).match(/<polyline/g)).toHaveLength(2);
    });
});

describe('storage of the new shapes', () => {
    const all = () =>
        SHAPES.filter((s) => s.poly || s.heads).map((s, i) => {
            const el = draw(s.tool, 10 * i, 5, 10 * i + 120, 105, { fill: s.poly ? '#a5d8ff' : undefined });
            return { ...el, z: i + 1, v: 3, by: 'me' };
        });

    it('round-trips through the binary and JSON codecs', () => {
        for (const el of all()) {
            expect(decodeElementBinary(encodeElementBinary(el))).toEqual(el);
            expect(decodeScene(JSON.parse(JSON.stringify(encodeScene([el]))))).toEqual([el]);
        }
    });

    it('stays readable by v0.1.6, which draws the same outlines and one arrow head', () => {
        for (const el of all()) {
            const { ah, ...plain } = el;
            // Binary (live sync and the relay's storage).
            expect(decodeV016(encodeElementBinary(el))).toEqual(plain);
            // JSON (saved scenes).
            expect(decodeSceneV016(JSON.parse(JSON.stringify(encodeScene([el]))))).toEqual([plain]);
            if (el.t === 'line') expect(isClosed(plain)).toBe(true);
            else expect(ah).toBe(2);
        }
    });

    it('drops an arrow-heads value it does not know, and on other types', () => {
        const arrow = draw('doublearrow', 0, 0, 100, 0);
        const raw = { ...encodeScene([arrow]).els[0] };
        expect(decodeElement({ ...raw, ah: 3 })!.ah).toBeUndefined();
        expect(decodeElement({ ...raw, t: 'line', ah: 2 })!.ah).toBeUndefined();
        expect(decodeElementBinary(encodeElementBinary({ ...arrow, t: 'line' })).ah).toBeUndefined();
    });

    it('keeps the polygon helper closed', () => {
        const pts = polygonPoints([0, 0, 1, 0, 1, 1], { x: 10, y: 10, w: 10, h: 10 });
        expect(pts).toEqual([10, 10, 20, 10, 20, 20, 10, 10]);
    });
});

describe('Excalidraw import of shapes', () => {
    it('turns a diamond into our diamond with its fill, and keeps double arrows', () => {
        const scene = fromExcalidraw({
            type: 'excalidraw',
            elements: [
                { id: 'd', type: 'diamond', x: 0, y: 0, width: 100, height: 60, backgroundColor: '#ffec99' },
                { id: 'a', type: 'arrow', x: 0, y: 0, width: 100, height: 0, points: [[0, 0], [100, 0]], startArrowhead: 'arrow', endArrowhead: 'arrow' },
                { id: 'p', type: 'line', x: 0, y: 0, width: 10, height: 10, points: [[0, 0], [10, 0], [10, 10], [0, 0]], backgroundColor: '#a5d8ff' },
            ],
        });
        const [d, a, p] = decodeScene(scene);
        expect(d.t).toBe('line');
        expect(isClosed(d)).toBe(true);
        expect(d.pts).toEqual(draw('diamond', 0, 0, 100, 60).pts);
        expect(d.fill).toBe('#ffec99');
        expect(a.ah).toBe(2);
        expect(p.fill).toBe('#a5d8ff');
    });

    it('turns an arrow with a start head only into one arrow pointing the other way', () => {
        const [a] = decodeScene(
            fromExcalidraw({
                type: 'excalidraw',
                elements: [
                    { id: 'a', type: 'arrow', x: 0, y: 0, width: 100, height: 0, points: [[0, 0], [100, 0]], startArrowhead: 'arrow', endArrowhead: null },
                ],
            }),
        );
        expect(a.ah).toBeUndefined();
        expect(a.pts).toEqual([100, 0, 0, 0]);
    });
});
