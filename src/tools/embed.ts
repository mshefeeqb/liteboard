import { rectFromPoints, round1 } from '../model/geometry';
import type { Point, Rect } from '../types';
import type { Tool, ToolContext } from './types';

/** A tap places a box this big on screen (16:9). */
export const EMBED_TAP_SIZE = { w: 480, h: 270 };

/**
 * Web embed: drag out a box (or tap to place a 16:9 one), then paste a link.
 * `ask` opens the paste dialog for the box and calls `done` once it has
 * closed, whether or not an embed was added; the box's outline stays on
 * screen until then.
 */
export function embedTool(ctx: ToolContext, ask: (box: Rect, done: () => void) => void): Tool {
    let start: Point | null = null;
    let end: Point | null = null;
    let pending: Rect | null = null;

    const dragged = (): Rect | null => (start && end ? rectFromPoints(start, end) : null);

    const outline = (c: CanvasRenderingContext2D, r: Rect) => {
        c.save();
        c.setLineDash([ctx.px(6), ctx.px(4)]);
        c.lineWidth = ctx.px(1.5);
        c.strokeStyle = ctx.theme === 'dark' ? '#a5d8ff' : '#1971c2';
        c.fillStyle = ctx.theme === 'dark' ? 'rgba(165,216,255,.08)' : 'rgba(25,113,194,.06)';
        c.fillRect(r.x, r.y, r.w, r.h);
        c.strokeRect(r.x, r.y, r.w, r.h);
        c.restore();
    };

    return {
        cursor: 'crosshair',
        down(p) {
            if (pending) return;
            start = end = { x: p.x, y: p.y };
        },
        move(p) {
            if (!start) return;
            end = { x: p.x, y: p.y };
            ctx.invalidate();
        },
        up(p) {
            if (!start) return;
            end = { x: p.x, y: p.y };
            let box = dragged();
            start = end = null;
            // A tap, or a box too small to use: the default size, centred there.
            if (!box || box.w < ctx.px(40) || box.h < ctx.px(24)) {
                const w = ctx.px(EMBED_TAP_SIZE.w);
                const h = ctx.px(EMBED_TAP_SIZE.h);
                box = { x: p.x - w / 2, y: p.y - h / 2, w, h };
            }
            const r = { x: round1(box.x), y: round1(box.y), w: round1(box.w), h: round1(box.h) };
            pending = r;
            ctx.invalidate();
            ask(r, () => {
                if (pending !== r) return;
                pending = null;
                ctx.invalidate();
            });
        },
        cancel() {
            start = end = null;
            ctx.invalidate();
        },
        drawLive(c) {
            const r = pending ?? dragged();
            if (r) outline(c, r);
            return false;
        },
    };
}
