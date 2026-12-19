import type { ElementType, ToolName } from './types';

/**
 * The shapes the toolbar groups under one "Shapes" button. Each entry is a
 * tool (with its keyboard shortcut) that draws one element type, and the
 * icon the toolbar shows for it.
 *
 * Adding a shape is one entry here plus its tool in `tools/shape.ts`, as
 * long as it draws an element type that already exists. A new element
 * type is not: clients from before it reject the whole board when they
 * meet an unknown type, so a new kind of shape must be stored as an
 * existing type with an optional trailing field that old clients skip
 * (the way web embeds are a `rect` with `vid`), and look acceptable when
 * drawn as that plain type.
 */
export interface ShapeDef {
    tool: ShapeTool;
    /** The element type the tool draws. */
    type: ElementType;
    /** Keyboard shortcut (lower case). */
    key: string;
    /** SVG path for a 24×24 icon, stroked. */
    icon: string;
}

export type ShapeTool = 'rect' | 'ellipse' | 'line' | 'arrow';

/** In the order the shapes menu lists them; the first is the default. */
export const SHAPES: readonly ShapeDef[] = [
    { tool: 'rect', type: 'rect', key: 'r', icon: 'M4 6h16v12H4z' },
    { tool: 'ellipse', type: 'ellipse', key: 'o', icon: 'M4 12a8 6 0 1016 0a8 6 0 10-16 0' },
    { tool: 'line', type: 'line', key: 'l', icon: 'M5 19L19 5' },
    { tool: 'arrow', type: 'arrow', key: 'a', icon: 'M5 19L19 5M10 5h9v9' },
];

export function isShapeTool(tool: ToolName): tool is ShapeTool {
    return SHAPES.some((s) => s.tool === tool);
}
