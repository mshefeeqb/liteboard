import { nanoid, rectFromPoints, relativePoints, round1 } from '../model/geometry';
import { drawElement } from '../render/draw';
import { polygonPoints, type ShapeDef } from '../shapes';
import type { Element, Point } from '../types';
import type { Tool, ToolContext, ToolPointer } from './types';
import { previewElement } from './types';

/**
 * Shift: lines snap to 15° steps; boxes and polygons keep their regular
 * proportions (squares, circles, equilateral triangles, …).
 */
function constrain(def: ShapeDef, start: Point, p: ToolPointer): Point {
    if (!p.shiftKey) return p;
    const dx = p.x - start.x;
    const dy = p.y - start.y;
    if (def.type === 'line' && !def.poly) return snapAngle(start, dx, dy);
    if (def.type === 'arrow') return snapAngle(start, dx, dy);
    const aspect = def.aspect ?? 1;
    // The larger side wins, so the shape grows to meet the pointer.
    const w = Math.max(Math.abs(dx), Math.abs(dy) / aspect);
    return { x: start.x + Math.sign(dx || 1) * w, y: start.y + Math.sign(dy || 1) * w * aspect };
}

function snapAngle(start: Point, dx: number, dy: number): Point {
    const step = Math.PI / 12;
    const angle = Math.round(Math.atan2(dy, dx) / step) * step;
    const len = Math.hypot(dx, dy);
    return { x: start.x + Math.cos(angle) * len, y: start.y + Math.sin(angle) * len };
}

export function shapeTool(ctx: ToolContext, def: ShapeDef): Tool {
    let start: Point | null = null;
    let end: Point | null = null;
    let id = '';

    const build = (): Element | null => {
        if (!start || !end) return null;
        const base = { id, t: def.type, c: ctx.style.color, sw: ctx.style.strokeWidth };
        const fill = ctx.style.fill ? { fill: ctx.style.fill } : {};
        if (def.poly) {
            // Upright whichever way it was dragged.
            const box = rectFromPoints(start, end);
            return previewElement({ ...base, ...fill, ...relativePoints(polygonPoints(def.poly, box)) });
        }
        if (def.type === 'line' || def.type === 'arrow') {
            return previewElement({
                ...base,
                ...relativePoints([start.x, start.y, end.x, end.y]),
                ...(def.heads === 2 && { ah: 2 as const }),
            });
        }
        const r = rectFromPoints(start, end);
        return previewElement({
            ...base,
            ...fill,
            x: round1(r.x),
            y: round1(r.y),
            w: round1(r.w),
            h: round1(r.h),
        });
    };

    const reset = () => {
        start = end = null;
        ctx.invalidate();
    };

    const discard = () => {
        if (start) ctx.emitLive({ kind: 'shape', el: null });
        reset();
    };

    return {
        cursor: 'crosshair',
        down(p) {
            id = nanoid();
            start = end = { x: p.x, y: p.y };
        },
        move(p) {
            if (!start) return;
            end = constrain(def, start, p);
            ctx.emitLive({ kind: 'shape', el: build() });
            ctx.invalidate();
        },
        up() {
            const el = build();
            // A tap, or a drag too small to see, draws nothing.
            if (el && Math.max(el.w, el.h) >= ctx.px(3)) {
                const { z: _z, v: _v, by: _by, ...init } = el;
                // The saved shape replaces the preview on everyone's screen.
                ctx.history.commit([init]);
                reset();
            } else {
                discard();
            }
        },
        cancel: discard,
        drawLive(c) {
            const el = build();
            if (el) drawElement(c, el, { theme: ctx.theme });
            return false;
        },
    };
}
