import { getStroke } from 'perfect-freehand';
import type { Element, Theme } from '../types';
import { embedDetail, embedLabel, isVideoKind, parseEmbedSrc } from '../embed';
import { playButton, VIDEO_FILL, videoThumbnailUrl } from '../video';
import { inkColor } from './color';
import { isClosed } from '../model/geometry';

export { inkColor };

export const LINE_HEIGHT = 1.25;
/** Space between a sticky note's edge and its text, in scene units. */
export const NOTE_PADDING = 14;
/** Notes are light paper in both themes, so their text stays dark. */
export const NOTE_TEXT = '#1e1e1e';
export const NOTE_SIZE = 200;
export const DEFAULT_FONT =
    'system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif';

export const SANS_FONT = DEFAULT_FONT;
export const MONO_FONT =
    'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';

export function textFont(fontSize: number, family = DEFAULT_FONT): string {
    return `${fontSize}px ${family}`;
}

/**
 * The CSS font family for a text or note: its own choice, else the board's
 * font (`board`, the `fontFamily` option). System fonts only: nothing to
 * download.
 */
export function elementFont(ff: Element['ff'], board?: string): string | undefined {
    return ff === 'sans' ? SANS_FONT : ff === 'mono' ? MONO_FONT : board;
}

/**
 * Where lines are anchored in a box of `width` for an alignment: the start,
 * the middle or the end (drawn with the matching canvas `textAlign` or SVG
 * `text-anchor`).
 */
export function alignAnchor(ta: Element['ta'], width: number): number {
    return ta === 'center' ? width / 2 : ta === 'right' ? width : 0;
}

// ---- Pen strokes -------------------------------------------------------------

/** Diameter perfect-freehand draws for a stroke width. */
const penSize = (sw: number) => sw * 2 + 1;

function strokeInput(pts: number[], pr: number[] | undefined): number[][] {
    const input = new Array<number[]>(pts.length / 2);
    for (let i = 0; i < input.length; i++) {
        input[i] = [pts[i * 2], pts[i * 2 + 1], pr ? pr[i] / 255 : 0.5];
    }
    return input;
}

/** Outline polygon of a pen stroke as SVG path data. */
export function penPath(pts: number[], pr: number[] | undefined, sw: number, done = true): string {
    const outline = getStroke(strokeInput(pts, pr), {
        size: penSize(sw),
        // Without real pressure the line keeps one width. Simulated pressure
        // depends on point spacing, so the stroke would change shape when it
        // is simplified at pointer-up.
        thinning: pr ? 0.6 : 0,
        smoothing: 0.5,
        streamline: 0.4,
        simulatePressure: false,
        last: done,
    });
    const n = outline.length;
    if (n < 3) return '';
    const f = (v: number) => Math.round(v * 100) / 100;
    let d = `M${f(outline[0][0])},${f(outline[0][1])}Q`;
    for (let i = 0; i < n; i++) {
        const [x0, y0] = outline[i];
        const [x1, y1] = outline[(i + 1) % n];
        d += `${f(x0)},${f(y0)} ${f((x0 + x1) / 2)},${f((y0 + y1) / 2)} `;
    }
    return d + 'Z';
}

/** Built paths, keyed by the points array: moving a stroke keeps the array. */
const pathCache = new WeakMap<number[], { sw: number; path: Path2D }>();

function cachedPenPath(el: Element): Path2D {
    const pts = el.pts!;
    const hit = pathCache.get(pts);
    if (hit && hit.sw === el.sw) return hit.path;
    const path = new Path2D(penPath(pts, el.pr, el.sw));
    pathCache.set(pts, { sw: el.sw, path });
    return path;
}

// ---- Arrows --------------------------------------------------------------------

/** The two wing tips of an arrow head ending at (x2, y2). */
export function arrowHead(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    sw: number,
): [number, number, number, number] {
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const len = Math.min(Math.max(10, sw * 4), Math.hypot(x2 - x1, y2 - y1) * 0.5);
    const spread = Math.PI / 7;
    return [
        x2 - len * Math.cos(angle - spread),
        y2 - len * Math.sin(angle - spread),
        x2 - len * Math.cos(angle + spread),
        y2 - len * Math.sin(angle + spread),
    ];
}

/** First two distinct points of a polyline, reversed: the direction of a start head. */
export function firstSegment(pts: number[]): [number, number, number, number] | null {
    const n = pts.length;
    if (n < 4) return null;
    const x2 = pts[0];
    const y2 = pts[1];
    for (let i = 2; i < n; i += 2) {
        if (pts[i] !== x2 || pts[i + 1] !== y2) return [pts[i], pts[i + 1], x2, y2];
    }
    return null;
}

/** The segments that end in an arrow head: the last, and the first for `ah: 2`. */
const NO_SEGMENTS: readonly [number, number, number, number][] = [];

export function arrowSegments(el: Element): readonly [number, number, number, number][] {
    // Called for every line each frame: plain lines allocate nothing.
    if (el.t !== 'arrow') return NO_SEGMENTS;
    const pts = el.pts ?? [];
    const out: [number, number, number, number][] = [];
    const last = lastSegment(pts);
    if (last) out.push(last);
    const first = el.ah === 2 ? firstSegment(pts) : null;
    if (first) out.push(first);
    return out;
}

/** Last two distinct points of a polyline, for the arrow direction. */
export function lastSegment(pts: number[]): [number, number, number, number] | null {
    const n = pts.length;
    if (n < 4) return null;
    const x2 = pts[n - 2];
    const y2 = pts[n - 1];
    for (let i = n - 4; i >= 0; i -= 2) {
        if (pts[i] !== x2 || pts[i + 1] !== y2) return [pts[i], pts[i + 1], x2, y2];
    }
    return null;
}

// ---- Drawing -------------------------------------------------------------------

export interface DrawOptions {
    theme: Theme;
    fontFamily?: string;
    /** Draws a live stroke without caching its path. */
    live?: boolean;
    /**
     * Video thumbnails: returns the image once loaded, null until then.
     * Without it videos are drawn with a plain placeholder (exports).
     */
    image?: (url: string) => CanvasImageSource | null;
}

export function drawElement(
    ctx: CanvasRenderingContext2D,
    el: Element,
    opts: DrawOptions,
): void {
    const color = inkColor(el.c, opts.theme);
    ctx.save();
    ctx.translate(el.x, el.y);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = el.sw;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;

    if (el.t === 'rect' && el.vid !== undefined) {
        drawVideo(ctx, el, opts);
        ctx.restore();
        return;
    }

    switch (el.t) {
        case 'pen': {
            const pts = el.pts ?? [];
            if (pts.length >= 2) {
                ctx.fill(
                    opts.live ? new Path2D(penPath(pts, el.pr, el.sw, false)) : cachedPenPath(el),
                );
            }
            break;
        }
        case 'line':
        case 'arrow': {
            const pts = el.pts ?? [];
            if (pts.length < 4) break;
            ctx.beginPath();
            ctx.moveTo(pts[0], pts[1]);
            const closed = isClosed(el);
            const n = closed ? pts.length - 2 : pts.length;
            for (let i = 2; i < n; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
            if (closed) {
                // A polygon: joined corners all round, and its fill.
                ctx.closePath();
                if (el.fill) {
                    ctx.fillStyle = el.fill;
                    ctx.fill();
                }
            }
            for (const seg of arrowSegments(el)) {
                const [ax, ay, bx, by] = arrowHead(...seg, el.sw);
                ctx.moveTo(ax, ay);
                ctx.lineTo(seg[2], seg[3]);
                ctx.lineTo(bx, by);
            }
            ctx.stroke();
            break;
        }
        case 'rect':
            ctx.beginPath();
            ctx.rect(0, 0, el.w, el.h);
            if (el.fill) {
                ctx.fillStyle = el.fill;
                ctx.fill();
            }
            ctx.stroke();
            break;
        case 'ellipse':
            ctx.beginPath();
            ctx.ellipse(el.w / 2, el.h / 2, el.w / 2, el.h / 2, 0, 0, Math.PI * 2);
            if (el.fill) {
                ctx.fillStyle = el.fill;
                ctx.fill();
            }
            ctx.stroke();
            break;
        case 'note': {
            const r = Math.min(8, el.w / 8, el.h / 8);
            // An offset shade instead of shadowBlur, which is slow on
            // low-end GPUs when many notes are on screen.
            ctx.fillStyle = 'rgba(0, 0, 0, 0.08)';
            roundRect(ctx, 1.5, 3, el.w, el.h, r);
            ctx.fill();
            ctx.fillStyle = el.fill ?? '#ffec99';
            roundRect(ctx, 0, 0, el.w, el.h, r);
            ctx.fill();
            const fs = el.fs ?? 20;
            const family = elementFont(el.ff, opts.fontFamily);
            ctx.font = textFont(fs, family);
            ctx.textBaseline = 'top';
            ctx.textAlign = textAlignFor(el.ta);
            ctx.fillStyle = NOTE_TEXT;
            const inner = el.w - NOTE_PADDING * 2;
            const lines = wrapText(el.txt ?? '', fs, inner, family);
            const lineHeight = fs * LINE_HEIGHT;
            const maxLines = Math.floor((el.h - NOTE_PADDING * 2) / lineHeight);
            const x = NOTE_PADDING + alignAnchor(el.ta, inner);
            for (let i = 0; i < lines.length && i < Math.max(1, maxLines); i++) {
                ctx.fillText(lines[i], x, NOTE_PADDING + i * lineHeight + (fs * (LINE_HEIGHT - 1)) / 2);
            }
            break;
        }
        case 'text': {
            const fs = el.fs ?? 20;
            ctx.font = textFont(fs, elementFont(el.ff, opts.fontFamily));
            ctx.textBaseline = 'top';
            // Lines align within the box, which is as wide as the longest.
            ctx.textAlign = textAlignFor(el.ta);
            const x = alignAnchor(el.ta, el.w);
            const lines = (el.txt ?? '').split('\n');
            for (let i = 0; i < lines.length; i++) {
                // Centre each line in its line box, like the editing textarea.
                ctx.fillText(lines[i], x, i * fs * LINE_HEIGHT + (fs * (LINE_HEIGHT - 1)) / 2);
            }
            break;
        }
    }
    ctx.restore();
}

/**
 * A video or embed placeholder: a dark box, the thumbnail if there is one,
 * a play (or open) button, and the provider's name with the page's title or
 * site. Drawn in the element's own coordinates. Nothing is fetched for it
 * except, optionally, a small YouTube thumbnail.
 */
function drawVideo(ctx: CanvasRenderingContext2D, el: Element, opts: DrawOptions): void {
    const { w, h } = el;
    const src = parseEmbedSrc(el.vid);
    const r = Math.min(8, w / 8, h / 8);
    ctx.fillStyle = VIDEO_FILL;
    roundRect(ctx, 0, 0, w, h, r);
    ctx.fill();
    const thumbUrl = src && isVideoKind(src) && opts.image ? videoThumbnailUrl(src) : null;
    const thumb = thumbUrl ? opts.image!(thumbUrl) : null;
    if (thumb) {
        ctx.save();
        roundRect(ctx, 0, 0, w, h, r);
        ctx.clip();
        // Cover the box, keeping the picture's shape (thumbnails are 16:9).
        const scale = Math.max(w / 16, h / 9);
        const tw = 16 * scale;
        const th = 9 * scale;
        ctx.drawImage(thumb, (w - tw) / 2, (h - th) / 2, tw, th);
        ctx.restore();
    }
    const b = playButton(el);
    const cx = b.x - el.x;
    const cy = b.y - el.y;
    ctx.beginPath();
    ctx.arc(cx, cy, b.r, 0, Math.PI * 2);
    ctx.fillStyle = src ? 'rgba(255, 255, 255, 0.92)' : 'rgba(255, 255, 255, 0.35)';
    ctx.fill();
    const t = b.r * 0.42;
    if (!src || isVideoKind(src)) {
        // Play.
        ctx.beginPath();
        ctx.moveTo(cx - t * 0.7, cy - t);
        ctx.lineTo(cx + t, cy);
        ctx.lineTo(cx - t * 0.7, cy + t);
        ctx.closePath();
        ctx.fillStyle = VIDEO_FILL;
        ctx.fill();
    } else {
        // Open: an arrow out of a corner.
        ctx.beginPath();
        ctx.moveTo(cx - t, cy + t);
        ctx.lineTo(cx + t, cy - t);
        ctx.moveTo(cx - t * 0.1, cy - t);
        ctx.lineTo(cx + t, cy - t);
        ctx.lineTo(cx + t, cy + t * 0.1);
        ctx.strokeStyle = VIDEO_FILL;
        ctx.lineWidth = Math.max(1, b.r * 0.12);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();
    }
    const fs = Math.min(18, Math.max(8, Math.min(w, h) * 0.07));
    if (h > fs * 3) {
        const name = src ? embedLabel(src) : 'Unsupported embed';
        const detail = src && !isVideoKind(src) ? embedDetail(src) : '';
        ctx.font = textFont(fs, DEFAULT_FONT);
        ctx.textBaseline = 'bottom';
        const pad = fs * 0.6;
        const maxW = w - pad * 2;
        const label = fitText(ctx, detail ? `${name} · ${detail}` : name, maxW);
        if (label) {
            const tw = ctx.measureText(label).width;
            ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
            ctx.fillRect(pad * 0.5, h - fs - pad * 1.5, tw + pad, fs + pad);
            ctx.fillStyle = '#ffffff';
            ctx.fillText(label, pad, h - pad);
        }
    }
}

/** `text` cut with an ellipsis to fit `max` pixels, or '' if nothing fits. */
function fitText(ctx: CanvasRenderingContext2D, text: string, max: number): string {
    if (ctx.measureText(text).width <= max) return text;
    let lo = 0;
    let hi = text.length;
    while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        if (ctx.measureText(`${text.slice(0, mid)}…`).width <= max) lo = mid;
        else hi = mid - 1;
    }
    return lo > 0 ? `${text.slice(0, lo)}…` : '';
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
    else ctx.rect(x, y, w, h);
}

// ---- Text measurement ------------------------------------------------------------

/** Canvas alignment: the x given to fillText is the line's start, centre or end. */
function textAlignFor(ta: Element['ta']): CanvasTextAlign {
    return ta === 'center' ? 'center' : ta === 'right' ? 'right' : 'left';
}

let measureCtx: CanvasRenderingContext2D | null = null;

let measureFont = '';

function measurer(fontSize: number, family?: string): CanvasRenderingContext2D | null {
    if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
    const font = textFont(fontSize, family);
    // Setting the font makes the browser parse it again.
    if (measureCtx && font !== measureFont) {
        measureCtx.font = font;
        measureFont = font;
    }
    return measureCtx;
}

/** Wrapped lines by text, size and width. Small: notes rarely change. */
const wrapCache = new Map<string, string[]>();

/**
 * Breaks text into lines no wider than `width`, at spaces where possible.
 * Cached, so drawing a note does not measure text every frame.
 */
export function wrapText(txt: string, fontSize: number, width: number, family?: string): string[] {
    const key = `${fontSize}|${width}|${family ?? ''}|${txt}`;
    const hit = wrapCache.get(key);
    if (hit) return hit;
    const ctx = measurer(fontSize, family);
    const out: string[] = [];
    for (const para of txt.split('\n')) {
        if (!ctx) {
            out.push(para);
            continue;
        }
        let line = '';
        for (const word of para.split(/(\s+)/)) {
            if (!word) continue;
            const next = line + word;
            // Break before a word that doesn't fit; spaces never start a line.
            if (line.trim() && word.trim() && ctx.measureText(next).width > width) {
                out.push(line.trimEnd());
                line = word;
            } else {
                line = line.trim() ? next : word.trimStart();
            }
            // A single word wider than the note is broken by characters.
            while (ctx.measureText(line.trimEnd()).width > width && line.trim().length > 1) {
                let cut = line.length - 1;
                while (cut > 1 && ctx.measureText(line.slice(0, cut)).width > width) cut--;
                out.push(line.slice(0, cut));
                line = line.slice(cut);
            }
        }
        out.push(line.trimEnd());
    }
    if (wrapCache.size >= 500) wrapCache.delete(wrapCache.keys().next().value!);
    wrapCache.set(key, out);
    return out;
}

export function measureText(
    txt: string,
    fontSize: number,
    family?: string,
): { w: number; h: number } {
    const ctx = measurer(fontSize, family);
    const lines = txt.split('\n');
    let w = 0;
    if (ctx) for (const line of lines) w = Math.max(w, ctx.measureText(line).width);
    return { w: Math.ceil(w), h: Math.ceil(lines.length * fontSize * LINE_HEIGHT) };
}
