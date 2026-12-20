export type ElementType = 'pen' | 'line' | 'arrow' | 'rect' | 'ellipse' | 'text' | 'note';

/**
 * One drawn object. Short keys keep the wire and storage format small; the
 * same shape is used in memory, so there is no conversion layer.
 *
 * Geometry is relative to (x, y): moving an element changes only x and y,
 * so the cached path of a pen stroke survives a move.
 */
export interface Element {
    id: string;
    t: ElementType;
    /** Top-left of the bounding box, in scene units. */
    x: number;
    y: number;
    /** Bounding box size, in scene units. */
    w: number;
    h: number;
    /**
     * pen, line, arrow: flat [x0, y0, x1, y1, …] relative to (x, y). A line
     * whose last point is its first is a closed shape (a polygon), which
     * may have a fill.
     */
    pts?: number[];
    /** pen only: pressure per point, 0–255. Absent when the device has none. */
    pr?: number[];
    /** Stroke colour. */
    c: string;
    /** Stroke width, in scene units. */
    sw: number;
    /** rect, ellipse, closed line: fill colour. note: paper colour (always set). */
    fill?: string;
    /** text, note: content and font size. */
    txt?: string;
    fs?: number;
    /** text, note: font, when not the board's own (hand-drawn) font. */
    ff?: 'sans' | 'mono';
    /** text, note: line alignment, when not left. */
    ta?: 'center' | 'right';
    /**
     * rect only: the box is a video or web embed (see `embed.ts`), e.g.
     * `youtube:<id>` or `gslides:<id>`. Never a URL.
     */
    vid?: string;
    /**
     * arrow only: 2 puts a head on the start as well (a double-headed
     * arrow). Clients from before it draw one head.
     */
    ah?: 2;
    /** Creation order: (z, id) sorts elements bottom to top. */
    z: number;
    /** Lamport clock of the last change. */
    v: number;
    /** Client that made the last change; breaks ties between equal clocks. */
    by: string;
    /** Tombstone: deleted elements stay so a late edit cannot revive them. */
    del?: 1;
}

/** An element as the caller describes it; the store fills in the bookkeeping. */
export type ElementInit = Omit<Element, 'v' | 'by' | 'z' | 'id'> & {
    id?: string;
    z?: number;
};

export type ToolName =
    | 'select'
    | 'hand'
    | 'pen'
    | 'line'
    | 'arrow'
    | 'rect'
    | 'ellipse'
    /** Polygons, drawn as closed lines (see `shapes.ts`). */
    | 'diamond'
    | 'triangle'
    | 'righttriangle'
    | 'pentagon'
    | 'hexagon'
    | 'star'
    /** An arrow with a head at both ends. */
    | 'doublearrow'
    | 'text'
    | 'note'
    | 'eraser'
    | 'laser'
    /** Web embed: a box showing a page from the trusted list (see `embed.ts`). */
    | 'embed';

export type Theme = 'light' | 'dark';

/** Text fonts: the board's font (hand-drawn in most hosts), system sans, monospace. */
export type TextFont = 'hand' | 'sans' | 'mono';
export type TextAlign = 'left' | 'center' | 'right';

export interface Style {
    color: string;
    strokeWidth: number;
    fontSize: number;
    /** Font for new text and notes. Default 'hand' (the board's font). */
    fontFamily: TextFont;
    /** Alignment for new text and notes. Default 'left'. */
    textAlign: TextAlign;
    /** Fill for rect, ellipse and polygons; undefined draws an outline. */
    fill?: string;
    /** Paper colour for sticky notes. */
    noteColor: string;
}

export interface Camera {
    /** Scene coordinate shown at the top-left corner of the board. */
    x: number;
    y: number;
    zoom: number;
}

export interface Point {
    x: number;
    y: number;
}

export interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}

/** Serialized board: elements with delta-encoded points. */
export interface Scene {
    v: 1;
    els: Element[];
}

export type ChangeOrigin = 'local' | 'remote' | 'load';

export interface ChangeEvent {
    /** Elements as they are now, including tombstones of deleted ones. */
    elements: Element[];
    origin: ChangeOrigin;
}

/**
 * Unsaved activity a sync client can forward: points of a stroke being drawn,
 * a shape being dragged, the laser, and the pointer. Coordinates are scene
 * units.
 */
export type LiveEvent =
    | { kind: 'stroke'; id: string; color: string; width: number; index: number; x: number; y: number }
    | { kind: 'strokeEnd'; id: string }
    | { kind: 'shape'; el: Element | null }
    | { kind: 'laser'; x: number; y: number; start: boolean }
    | { kind: 'pointer'; x: number; y: number; visible: boolean };
