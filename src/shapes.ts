import type { ElementType, Rect, ToolName } from './types';

/**
 * The shapes the toolbar groups under one "Shapes" button. Each entry is a
 * tool (with its keyboard shortcut, if it has one) that draws one element
 * type, and the icon the toolbar shows for it.
 *
 * Adding a shape is one entry here, as long as it draws an element type
 * that already exists. Polygons are the model: a diamond, a star or a
 * hexagon is a `line` whose last point is its first, so every client draws
 * the true outline, including ones from before the shape was added (they
 * just leave out the fill). A double-headed arrow is an `arrow` with `ah`,
 * an optional field older clients skip; they draw one head.
 *
 * A new element type is not that easy: clients from before it reject the
 * whole board when they meet an unknown type. So a new kind of shape must
 * be stored as an existing type, with an optional trailing field that old
 * clients skip if it needs one (the way web embeds are a `rect` with
 * `vid`), and must look acceptable when drawn as that plain type.
 */
export interface ShapeDef {
    tool: ShapeTool;
    /** The element type the tool draws. */
    type: Extract<ElementType, 'rect' | 'ellipse' | 'line' | 'arrow'>;
    /** Keyboard shortcut (lower case), if it has one. */
    key?: string;
    /** SVG path for a 24×24 icon, stroked. */
    icon: string;
    /**
     * Polygons: the corners as flat [x, y, …] in a unit box, touching all
     * four sides. Drawn as a closed `line`.
     */
    poly?: readonly number[];
    /** Height ÷ width that Shift keeps: the regular shape. Boxes: 1. */
    aspect?: number;
    /** arrow: a head at both ends. */
    heads?: 2;
}

export type ShapeTool = Extract<
    ToolName,
    | 'rect'
    | 'ellipse'
    | 'diamond'
    | 'triangle'
    | 'righttriangle'
    | 'pentagon'
    | 'hexagon'
    | 'star'
    | 'line'
    | 'arrow'
    | 'doublearrow'
>;

/** Scales points so they span exactly the unit box. */
function fitUnit(pts: number[]): number[] {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < pts.length; i += 2) {
        minX = Math.min(minX, pts[i]);
        maxX = Math.max(maxX, pts[i]);
        minY = Math.min(minY, pts[i + 1]);
        maxY = Math.max(maxY, pts[i + 1]);
    }
    return pts.map((v, i) =>
        Math.round(((i % 2 ? (v - minY) / (maxY - minY) : (v - minX) / (maxX - minX))) * 1e5) / 1e5,
    );
}

/**
 * Corners of a regular polygon (or star, with `inner` as the inner radius)
 * starting at `start` degrees, before fitting to the unit box.
 */
function ring(n: number, start: number, inner?: number): number[] {
    const out: number[] = [];
    const count = inner ? n * 2 : n;
    for (let i = 0; i < count; i++) {
        const r = inner && i % 2 ? inner : 1;
        const a = ((start + (360 / count) * i) * Math.PI) / 180;
        out.push(Math.cos(a) * r, Math.sin(a) * r);
    }
    return out;
}

/** Height ÷ width of the unfitted points, so Shift can restore the regular shape. */
function aspectOf(pts: number[]): number {
    const xs = pts.filter((_, i) => i % 2 === 0);
    const ys = pts.filter((_, i) => i % 2 === 1);
    return (Math.max(...ys) - Math.min(...ys)) / (Math.max(...xs) - Math.min(...xs));
}

/** A polygon's icon: its corners in the 24×24 box, keeping its shape. */
function polyIcon(poly: readonly number[], aspect: number): string {
    const w = aspect > 1 ? 16 / aspect : 16;
    const h = w * aspect;
    const x0 = 12 - w / 2;
    const y0 = 12 - h / 2;
    const f = (v: number) => Math.round(v * 10) / 10;
    let d = '';
    for (let i = 0; i < poly.length; i += 2) {
        d += `${i ? 'L' : 'M'}${f(x0 + poly[i] * w)} ${f(y0 + poly[i + 1] * h)}`;
    }
    return d + 'Z';
}

function polygon(tool: ShapeTool, raw: number[], aspect: number, key?: string): ShapeDef {
    const poly = fitUnit(raw);
    return { tool, type: 'line', poly, aspect, icon: polyIcon(poly, aspect), ...(key && { key }) };
}

const PENTAGON = ring(5, -90);
const HEXAGON = ring(6, 0);
// The inner radius of a regular five-pointed star.
const STAR = ring(5, -90, Math.sin(Math.PI / 10) / Math.sin((3 * Math.PI) / 10));

/** In the order the shapes menu lists them; the first is the default. */
export const SHAPES: readonly ShapeDef[] = [
    { tool: 'rect', type: 'rect', key: 'r', aspect: 1, icon: 'M4 6h16v12H4z' },
    { tool: 'ellipse', type: 'ellipse', key: 'o', aspect: 1, icon: 'M4 12a8 6 0 1016 0a8 6 0 10-16 0' },
    polygon('diamond', [0.5, 0, 1, 0.5, 0.5, 1, 0, 0.5], 1, 'd'),
    // Shift: equilateral.
    polygon('triangle', [0.5, 0, 1, 1, 0, 1], Math.sqrt(3) / 2),
    polygon('righttriangle', [0, 0, 1, 1, 0, 1], 1),
    polygon('pentagon', PENTAGON, aspectOf(PENTAGON)),
    polygon('hexagon', HEXAGON, aspectOf(HEXAGON)),
    polygon('star', STAR, aspectOf(STAR)),
    { tool: 'line', type: 'line', key: 'l', icon: 'M5 19L19 5' },
    { tool: 'arrow', type: 'arrow', key: 'a', icon: 'M5 19L19 5M10 5h9v9' },
    { tool: 'doublearrow', type: 'arrow', heads: 2, icon: 'M5 19L19 5M10 5h9v9M5 10v9h9' },
];

export function isShapeTool(tool: ToolName): tool is ShapeTool {
    return SHAPES.some((s) => s.tool === tool);
}

export function shapeDef(tool: ShapeTool): ShapeDef {
    return SHAPES.find((s) => s.tool === tool)!;
}

/** A polygon's corners in `box`, as absolute points with the first repeated last (closed). */
export function polygonPoints(poly: readonly number[], box: Rect): number[] {
    const out: number[] = [];
    for (let i = 0; i < poly.length; i += 2) {
        out.push(box.x + poly[i] * box.w, box.y + poly[i + 1] * box.h);
    }
    out.push(out[0], out[1]);
    return out;
}
