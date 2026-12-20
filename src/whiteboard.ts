import { clampZoom, fitRect, panBy, sceneToScreen, screenToScene, viewportRect, zoomAt } from './camera';
import { Emitter } from './emitter';
import { exportPNG, exportSVG, type ExportOptions } from './export';
import { decodeScene, encodeScene } from './model/codec';
import { elementBounds, isClosed, nanoid, round1, unionRect } from './model/geometry';
import { History } from './model/history';
import { Store } from './model/store';
import { inkColor } from './render/color';
import { elementFont, LINE_HEIGHT, measureText, NOTE_PADDING, NOTE_SIZE, NOTE_TEXT, wrapText } from './render/draw';
import { LASER_CURSOR, penCursor } from './cursors';
import { Renderer } from './render/renderer';
import { RemoteLayer } from './live';
import { TextEditor } from './text-editor';
import { checkEmbedLink, parseEmbedSrc } from './embed';
import { DEFAULT_EMBED_LABELS, EmbedDialog, type EmbedLabels } from './embed-dialog';
import { embedTool } from './tools/embed';
import { eraserTool } from './tools/eraser';
import { handTool } from './tools/hand';
import { laserTool } from './tools/laser';
import { penTool } from './tools/pen';
import { selectTool } from './tools/select';
import { SHAPES } from './shapes';
import { shapeTool } from './tools/shape';
import { isHover, type Tool, type ToolContext, type ToolPointer } from './tools/types';
import type {
    Camera,
    ChangeEvent,
    LiveEvent,
    Element,
    Point,
    Rect,
    Scene,
    Style,
    Theme,
    ToolName,
} from './types';
import {
    contentVideoAt,
    coversVideo,
    ImageCache,
    parseVideoSrc,
    parseVideoUrl,
    VIDEO_FILL,
    playableVideoAt,
    type ContentVideo,
} from './video';
import { VideoPlayer, type VideoOptions, type VideoTarget } from './video-player';

export const ALL_TOOLS: readonly ToolName[] = [
    'select',
    'hand',
    'pen',
    'line',
    'arrow',
    'rect',
    'ellipse',
    'diamond',
    'triangle',
    'righttriangle',
    'pentagon',
    'hexagon',
    'star',
    'doublearrow',
    'text',
    'note',
    'eraser',
    'laser',
    'embed',
];

/**
 * Tools offered when none are named: all of them. Web embeds only accept
 * pages from the trusted list (see `embed.ts`), so anyone who can draw may
 * add one.
 */
export const DEFAULT_TOOLS: readonly ToolName[] = ALL_TOOLS;

export type { EmbedLabels };

/** Tools that change nothing, so they stay available when read-only. */
const VIEW_TOOLS: ReadonlySet<ToolName> = new Set(['hand', 'laser']);

const SHORTCUTS: Record<string, ToolName> = {
    v: 'select',
    h: 'hand',
    p: 'pen',
    t: 'text',
    n: 'note',
    e: 'eraser',
    k: 'laser',
    ...Object.fromEntries(SHAPES.filter((s) => s.key).map((s) => [s.key, s.tool])),
};

export interface Gestures {
    /** Two-finger pinch and ctrl/trackpad-pinch zoom. Default true. */
    pinchZoom?: boolean;
    /** Two-finger drag pans. Default true. */
    twoFingerPan?: boolean;
    /** What the mouse wheel does. Default 'pan'. */
    wheel?: 'pan' | 'zoom' | 'none';
}

export interface WhiteboardOptions {
    /** Identifies the board; passed back in events. */
    boardId?: string;
    /** Board to show, from `getScene()` or storage. */
    scene?: Scene | null;
    theme?: Theme;
    readOnly?: boolean;
    /** Tools offered, in toolbar order. Default: all. */
    tools?: readonly ToolName[];
    /** Starting tool. Default 'pen'. */
    tool?: ToolName;
    style?: Partial<Style>;
    /** Choosing the pen resets the stroke width to `style.strokeWidth`. */
    penResetsWidth?: boolean;
    gestures?: Gestures;
    /** Board colour. Default transparent, so host content can show beneath. */
    background?: string;
    /** Host element drawn under the strokes that pans and zooms with them. */
    underlay?: HTMLElement;
    fontFamily?: string;
    /**
     * Limit for canvas sharpness on high-density screens. Default 2 (1.5 on
     * devices with ≤ 2 GB memory). 1.5 cuts canvas memory by about 44% on a
     * Retina screen, with slightly softer lines.
     */
    maxPixelRatio?: number;
    /** Keyboard shortcuts while the board has focus. Default true. */
    keyboard?: boolean;
    /** Stable id for this client; generated when omitted. */
    clientId?: string;
    /**
     * Playing the videos that come with the content: YouTube and Vimeo
     * embeds in the underlay, and video boxes from imported boards.
     */
    video?: VideoOptions;
    /** Text in the web embed tool's paste dialog, e.g. for translation. */
    embedLabels?: Partial<EmbedLabels>;
}

export interface WhiteboardEvents {
    change: ChangeEvent;
    camera: Camera;
    tool: ToolName;
    style: Style;
    selection: string[];
    history: { canUndo: boolean; canRedo: boolean };
    load: { boardId: string | undefined };
    readOnly: boolean;
    theme: Theme;
    /** The set of tools on offer changed (setTools). */
    tools: ToolName[];
    font: string | undefined;
    /** Unsaved activity (strokes being drawn, laser, pointer) to forward. */
    live: LiveEvent;
    /** The video playing on this screen (element id or `content:<n>:<vid>`), or null. */
    video: string | null;
}

const DEFAULT_STYLE: Style = {
    color: '#1e1e1e',
    strokeWidth: 2,
    fontSize: 20,
    fontFamily: 'hand',
    textAlign: 'left',
    noteColor: '#ffec99',
};
const DOUBLE_TAP_MS = 350;
/** A press that moves less than this (screen px) is a tap. */
const TAP_SLOP = 8;

interface Gesture {
    startDist: number;
    startMid: Point;
    startCam: Camera;
}

export class Whiteboard {
    readonly store: Store;
    readonly history: History;
    /** The board's root element, inside the container. */
    readonly element: HTMLDivElement;
    /** Collaborators' live strokes, shapes, laser and pointers. */
    readonly remote: RemoteLayer;

    private renderer: Renderer;
    private editor: TextEditor;
    private video: VideoPlayer;
    private embedDialog: EmbedDialog;
    private thumbnails: ImageCache | undefined;
    /** A press on a play target; it plays if released as a tap. */
    private videoTap: { target: VideoTarget; pointerId: number; x: number; y: number } | null =
        null;
    /** The element the text editor covers; tools must not show it again. */
    private editingId: string | null = null;
    private events = new Emitter<WhiteboardEvents>();
    private tools = new Map<ToolName, Tool>();
    private toolName: ToolName;
    private toolList: ToolName[];
    private currentStyle: Style;
    private cam: Camera = { x: 0, y: 0, zoom: 1 };
    private selected = new Set<string>();
    private themeName: Theme;
    private readOnlyFlag: boolean;
    private boardIdValue: string | undefined;
    private gestures: Required<Gestures>;
    private underlay: HTMLElement | undefined;
    /** The underlay's videos, measured (see contentVideos). */
    private contentCache: (ContentVideo & VideoTarget)[] | null = null;
    private contentWatch: (() => void) | null = null;
    private resizeObserver: ResizeObserver;
    private cleanups: (() => void)[] = [];

    // Pointer state.
    private pointers = new Map<number, Point>();
    private toolPointer: number | null = null;
    private panPointer: { id: number; last: Point } | null = null;
    private gesture: Gesture | null = null;
    private penSeen = false;
    private lastPointerType = 'mouse';
    private spaceDown = false;
    private lastTap = { time: 0, x: 0, y: 0 };
    private cursorZoom = 0;
    private underlayTimer = 0;

    constructor(
        container: HTMLElement,
        private opts: WhiteboardOptions = {},
    ) {
        this.store = new Store(opts.clientId);
        this.history = new History(this.store);
        this.themeName = opts.theme ?? 'light';
        this.readOnlyFlag = opts.readOnly ?? false;
        this.boardIdValue = opts.boardId;
        this.currentStyle = { ...DEFAULT_STYLE, ...opts.style };
        this.gestures = { pinchZoom: true, twoFingerPan: true, wheel: 'pan', ...opts.gestures };
        this.toolList = (opts.tools ?? DEFAULT_TOOLS).filter((t) => ALL_TOOLS.includes(t));
        if (this.toolList.length === 0) this.toolList = ['pen'];
        const initial = opts.tool ?? 'pen';
        this.toolName = this.toolList.includes(initial) ? initial : this.toolList[0];

        const root = document.createElement('div');
        root.className = 'lb-root';
        root.tabIndex = 0;
        root.style.cssText =
            'position:relative;width:100%;height:100%;overflow:hidden;outline:none;' +
            'touch-action:none;user-select:none;-webkit-user-select:none;' +
            '-webkit-tap-highlight-color:transparent;';
        this.element = root;

        if (opts.underlay) {
            this.underlay = opts.underlay;
            const u = opts.underlay.style;
            u.position = 'absolute';
            u.left = '0';
            u.top = '0';
            u.transformOrigin = '0 0';
            root.appendChild(opts.underlay);
        }

        if (opts.video?.thumbnails !== false) {
            this.thumbnails = new ImageCache(() => this.renderer.invalidate(true));
        }
        this.remote = new RemoteLayer(
            (staticToo) => this.renderer.invalidate(staticToo),
            () => this.opts.fontFamily,
        );
        this.renderer = new Renderer({
            getElements: () => this.store.elements(),
            drawLive: (ctx) => {
                const remote = this.remote.draw(ctx, this.themeName, this.cam.zoom);
                const local = this.tool.drawLive?.(ctx) ?? false;
                return remote || local;
            },
            fontFamily: opts.fontFamily,
            remoteHidden: this.remote.replacing,
            maxPixelRatio: opts.maxPixelRatio,
            image: this.thumbnails?.get,
        });
        this.renderer.theme = this.themeName;
        this.renderer.background = opts.background;
        root.appendChild(this.renderer.staticCanvas);
        root.appendChild(this.renderer.liveCanvas);
        container.appendChild(root);

        this.editor = new TextEditor({
            root,
            history: this.history,
            camera: () => this.cam,
            style: () => this.currentStyle,
            theme: () => this.themeName,
            fontFamily: () => this.opts.fontFamily,
            emitLive: (e) => this.events.emit('live', e),
            hide: (id) => {
                if (this.editingId) this.renderer.hidden.delete(this.editingId);
                this.editingId = id;
                if (id) this.renderer.hidden.add(id);
                this.renderer.invalidate(true);
            },
        });

        this.video = new VideoPlayer({
            root,
            camera: () => this.cam,
            size: () => ({ width: this.renderer.width, height: this.renderer.height }),
            changed: (key) => this.events.emit('video', key),
        });
        this.embedDialog = new EmbedDialog({
            root,
            theme: () => this.themeName,
            labels: () => ({ ...DEFAULT_EMBED_LABELS, ...this.opts.embedLabels }),
        });

        const ctx = this.toolContext();
        this.tools.set('select', this.contentVideoHover(selectTool(ctx)));
        this.tools.set('hand', this.contentVideoHover(handTool(ctx)));
        this.tools.set('pen', penTool(ctx));
        this.tools.set('eraser', eraserTool(ctx));
        this.tools.set('laser', laserTool(ctx));
        this.tools.set(
            'embed',
            embedTool(ctx, (box, done) =>
                this.embedDialog.open((link) => {
                    const added = this.addEmbed(link, box);
                    return 'error' in added ? added.error : null;
                }, done),
            ),
        );
        for (const s of SHAPES) this.tools.set(s.tool, shapeTool(ctx, s));
        // Text is placed by tapping; the editor does the work.
        this.tools.set('text', {
            cursor: 'text',
            down() {},
            move() {},
            up: (p) => this.editTextAt(p),
            cancel() {},
        });
        // Tapping empty space adds a note and opens it for typing; tapping a
        // note edits it.
        this.tools.set('note', {
            cursor: 'copy',
            down() {},
            move() {},
            up: (p) => this.placeNote(p),
            cancel() {},
        });

        this.store.on((e) => {
            if (e.origin !== 'local') this.pruneSelection();
            if (e.origin === 'remote') this.remote.committed(e.elements.map((el) => el.id));
            // Follows a moved video, and closes the player if it was deleted.
            this.video.sync();
            this.renderer.invalidate(true);
            this.events.emit('change', e);
        });
        this.history.onChange(() =>
            this.events.emit('history', {
                canUndo: this.history.canUndo,
                canRedo: this.history.canRedo,
            }),
        );

        this.bindInput();
        this.resizeObserver = new ResizeObserver(() => this.measure());
        this.resizeObserver.observe(root);
        // Text drawn before its font arrived used a fallback; redraw once it has.
        if (typeof document !== 'undefined' && document.fonts) {
            const redraw = () => {
                this.renderer.invalidate(true);
                this.editor.layout();
            };
            document.fonts.addEventListener('loadingdone', redraw);
            this.cleanups.push(() => document.fonts.removeEventListener('loadingdone', redraw));
            if (opts.fontFamily) void document.fonts.load(`20px ${opts.fontFamily}`).then(redraw, () => {});
        }
        this.measure();
        this.updateCursor();
        this.applyCamera();
        if (opts.scene) this.store.merge(decodeScene(opts.scene), 'load');
    }

    // ---- Public API ------------------------------------------------------------

    get boardId(): string | undefined {
        return this.boardIdValue;
    }

    get tool(): Tool {
        return this.tools.get(this.toolName)!;
    }

    get toolId(): ToolName {
        return this.toolName;
    }

    get availableTools(): readonly ToolName[] {
        return this.toolList;
    }

    setTool(name: ToolName): void {
        if (!this.toolList.includes(name) || name === this.toolName) return;
        if (this.readOnlyFlag && !VIEW_TOOLS.has(name)) return;
        this.editor.commit();
        this.embedDialog.close();
        this.cancelToolAction();
        this.tool.deactivate?.();
        this.toolName = name;
        if (name !== 'select') this.setSelection([]);
        if (name === 'pen' && this.opts.penResetsWidth) {
            const width = this.opts.style?.strokeWidth ?? DEFAULT_STYLE.strokeWidth;
            if (this.currentStyle.strokeWidth !== width) this.setStyle({ strokeWidth: width });
        }
        this.updateCursor();
        this.renderer.invalidate();
        this.events.emit('tool', name);
    }

    /**
     * Changes which tools are offered, e.g. from an app's settings. The
     * built-in toolbar follows. If the current tool goes away, the first
     * remaining one is selected.
     */
    setTools(tools: readonly ToolName[]): void {
        const next = tools.filter((t) => ALL_TOOLS.includes(t));
        if (next.length === 0) return;
        this.toolList = next;
        if (!next.includes(this.toolName)) {
            const fallback = this.readOnlyFlag ? next.find((t) => VIEW_TOOLS.has(t)) : next[0];
            this.embedDialog.close();
            this.cancelToolAction();
            this.tool.deactivate?.();
            this.toolName = fallback ?? next[0];
            this.setSelection([]);
            this.updateCursor();
            this.events.emit('tool', this.toolName);
        }
        this.events.emit('tools', [...next]);
    }

    /** Turns pinch zoom, two-finger pan and wheel behaviour on or off. */
    setGestures(gestures: Gestures): void {
        this.gestures = { ...this.gestures, ...gestures };
    }

    get font(): string | undefined {
        return this.opts.fontFamily;
    }

    /** Switches the font for all text and notes (see `loadFont`). */
    setFont(fontFamily: string | undefined): void {
        this.editor.commit();
        this.opts.fontFamily = fontFamily;
        this.renderer.setFont(fontFamily);
        this.editor.layout();
        if (fontFamily && typeof document !== 'undefined' && document.fonts) {
            void document.fonts.load(`20px ${fontFamily}`).then(() => this.renderer.invalidate(true), () => {});
        }
        this.events.emit('font', fontFamily);
    }

    get style(): Style {
        return this.currentStyle;
    }

    /**
     * Changes the drawing style, and restyles the selection and the text
     * being typed. Font, size and alignment apply to text and notes.
     */
    setStyle(patch: Partial<Style>): void {
        this.currentStyle = { ...this.currentStyle, ...patch };
        const text = textPatch(patch);
        if (text && this.editor.isOpen) this.editor.restyle(text);
        if (this.selected.size > 0 && !this.readOnlyFlag) {
            const updates: Element[] = [];
            const editing = this.editor.editingId;
            for (const id of this.selected) {
                const el = this.store.get(id);
                // Videos keep their look.
                if (!el || el.del || el.vid !== undefined) continue;
                const isText = el.t === 'text' || el.t === 'note';
                // The text being typed takes font settings through the
                // editor, which saves them with the text as one step.
                const restyle = text !== null && isText && id !== editing;
                const next = restyle ? this.restyleText(el, text) : { ...el };
                let changed = restyle;
                if (el.t === 'note') {
                    if (patch.noteColor !== undefined) {
                        next.fill = patch.noteColor;
                        changed = true;
                    }
                    if (changed) updates.push(next);
                    continue;
                }
                if (patch.color !== undefined) {
                    next.c = patch.color;
                    changed = true;
                }
                if (patch.strokeWidth !== undefined && el.t !== 'text') {
                    next.sw = patch.strokeWidth;
                    changed = true;
                }
                if ('fill' in patch && (el.t === 'rect' || el.t === 'ellipse' || isClosed(el))) {
                    if (patch.fill) next.fill = patch.fill;
                    else delete next.fill;
                    changed = true;
                }
                // Font settings leave strokes and shapes as they are.
                if (changed) updates.push(next);
            }
            if (updates.length > 0) this.history.commit(updates);
        }
        this.updateCursor();
        this.events.emit('style', this.currentStyle);
    }

    /** A text or note with new font settings, re-measured to fit them. */
    private restyleText(el: Element, text: TextPatch): Element {
        const next = { ...el };
        if (text.fs !== undefined) next.fs = text.fs;
        if ('ff' in text) {
            if (text.ff) next.ff = text.ff;
            else delete next.ff;
        }
        if ('ta' in text) {
            if (text.ta) next.ta = text.ta;
            else delete next.ta;
        }
        const fs = next.fs ?? 20;
        const family = elementFont(next.ff, this.opts.fontFamily);
        if (el.t === 'text') {
            const { w, h } = measureText(next.txt ?? '', fs, family);
            next.w = w;
            next.h = h;
        } else {
            // A note keeps its width and grows to fit, like when typing.
            const lines = wrapText(next.txt ?? '', fs, next.w - NOTE_PADDING * 2, family);
            next.h = Math.max(next.h, Math.ceil(lines.length * fs * LINE_HEIGHT + NOTE_PADDING * 2));
        }
        return next;
    }

    get theme(): Theme {
        return this.themeName;
    }

    setTheme(theme: Theme): void {
        if (theme === this.themeName) return;
        this.themeName = theme;
        this.renderer.theme = theme;
        this.renderer.invalidate(true);
        this.editor.layout();
        this.updateCursor();
        this.events.emit('theme', theme);
    }

    get readOnly(): boolean {
        return this.readOnlyFlag;
    }

    setReadOnly(readOnly: boolean): void {
        if (readOnly === this.readOnlyFlag) return;
        this.readOnlyFlag = readOnly;
        if (readOnly) {
            this.editor.commit();
            this.embedDialog.close();
            this.setSelection([]);
            if (!VIEW_TOOLS.has(this.toolName)) {
                this.cancelToolAction();
                const fallback = this.toolList.find((t) => VIEW_TOOLS.has(t));
                if (fallback) this.setTool(fallback);
            }
        }
        this.events.emit('readOnly', readOnly);
    }

    undo(): void {
        if (this.readOnlyFlag) return;
        this.editor.commit();
        this.history.undo();
    }

    redo(): void {
        if (this.readOnlyFlag) return;
        this.editor.commit();
        this.history.redo();
    }

    get canUndo(): boolean {
        return this.history.canUndo;
    }

    get canRedo(): boolean {
        return this.history.canRedo;
    }

    get selection(): string[] {
        return [...this.selected];
    }

    setSelection(ids: Iterable<string>): void {
        const next = new Set(ids);
        if (next.size === this.selected.size && [...next].every((id) => this.selected.has(id))) {
            return;
        }
        this.selected = next;
        this.renderer.invalidate();
        // The style panel shows the selected text's font, size and alignment.
        for (const id of next) {
            const el = this.store.get(id);
            if (el && (el.t === 'text' || el.t === 'note')) {
                this.currentStyle = {
                    ...this.currentStyle,
                    fontSize: el.fs ?? 20,
                    fontFamily: el.ff ?? 'hand',
                    textAlign: el.ta ?? 'left',
                };
                this.events.emit('style', this.currentStyle);
                break;
            }
        }
        this.events.emit('selection', [...next]);
    }

    selectAll(): void {
        this.setTool('select');
        this.setSelection(this.store.elements().map((e) => e.id));
    }

    deleteSelected(): void {
        if (this.readOnlyFlag || this.selected.size === 0) return;
        this.history.commit([], [...this.selected]);
        this.setSelection([]);
    }

    /** Deletes everything, as one undoable step. */
    clear(): void {
        if (this.readOnlyFlag) return;
        this.editor.commit();
        this.history.commit(
            [],
            this.store.elements().map((e) => e.id),
        );
        this.setSelection([]);
    }

    /** Visible elements, bottom to top. */
    getElements(): readonly Element[] {
        return this.store.elements();
    }

    /** The whole board (including deletions) in the compact storage format. */
    getScene(): Scene {
        return encodeScene(this.store.allRecords());
    }

    /**
     * Switches to another board: saves any open text, then replaces
     * everything. Undo history and selection belong to the old board.
     */
    load(boardId: string | undefined, scene?: Scene | null): void {
        this.editor.commit();
        this.cancelToolAction();
        this.embedDialog.close();
        this.video.close();
        this.thumbnails?.clear();
        this.store.reset();
        this.remote.clear();
        this.history.clear();
        this.selected.clear();
        this.boardIdValue = boardId;
        this.setCamera({ x: 0, y: 0, zoom: this.cam.zoom });
        if (scene) this.store.merge(decodeScene(scene), 'load');
        this.renderer.invalidate(true);
        this.events.emit('load', { boardId });
    }

    /** Merges elements from another client; returns those that changed. */
    merge(elements: Iterable<Element>): Element[] {
        return this.store.merge(elements, 'remote');
    }

    get camera(): Camera {
        return this.cam;
    }

    setCamera(camera: Camera): void {
        this.cam = { ...camera };
        this.applyCamera();
        this.events.emit('camera', this.cam);
    }

    /** Zooms around the board's centre (or a screen point). */
    zoomTo(zoom: number, around?: Point): void {
        const center = around ?? { x: this.renderer.width / 2, y: this.renderer.height / 2 };
        this.setCamera(zoomAt(this.cam, center, zoom));
    }

    /** Fits the whole drawing on screen. */
    zoomToContent(): void {
        const box = unionRect(this.store.elements().map(elementBounds));
        if (!box) {
            this.setCamera({ x: 0, y: 0, zoom: 1 });
            return;
        }
        this.setCamera(fitRect(box, this.renderer.width, this.renderer.height));
    }

    /** The part of the scene on screen. */
    get viewport(): Rect {
        return viewportRect(this.cam, this.renderer.width, this.renderer.height);
    }

    screenToScene(p: Point): Point {
        return screenToScene(this.cam, p);
    }

    async exportPNG(opts: ExportOptions & { region?: Rect | 'viewport' } = {}): Promise<Blob> {
        return exportPNG(this.store.elements(), this.exportOptions(opts));
    }

    exportSVG(opts: ExportOptions & { region?: Rect | 'viewport' } = {}): string {
        return exportSVG(this.store.elements(), this.exportOptions(opts));
    }

    on<K extends keyof WhiteboardEvents>(
        event: K,
        handler: (payload: WhiteboardEvents[K]) => void,
    ): () => void {
        return this.events.on(event, handler);
    }

    /**
     * Plays a video on this screen only (each viewer plays their own copy):
     * a video box by element id, or `content:<n>:<vid>` for the underlay's n-th
     * `data-lb-video` element.
     */
    openVideo(key: string): void {
        if (this.video.openId === key) return;
        let target: VideoTarget | null = null;
        if (key.startsWith('content:')) {
            target = this.contentVideos().find((v) => v.key === key) ?? null;
        } else {
            const el = this.store.get(key);
            if (el && !el.del) target = this.elementTarget(el);
        }
        if (target) this.video.open(target);
    }

    closeVideo(): void {
        this.video.close();
    }

    /** The video playing on this screen, or null. */
    get playingVideo(): string | null {
        return this.video.openId;
    }

    /**
     * Adds a web embed for a link from the trusted list (see `checkEmbedLink`)
     * as one undoable step, and selects it. `box` defaults to a 16:9 box in
     * the middle of the screen. Returns the new element's id, or why the link
     * can't be embedded. Works whether or not the `embed` tool is offered:
     * hosts decide who may call it.
     */
    addEmbed(link: string, box?: Rect): { id: string } | { error: string } {
        if (this.readOnlyFlag) return { error: 'This board is view only.' };
        const checked = checkEmbedLink(link);
        if ('error' in checked) return checked;
        const view = this.viewport;
        const w = box?.w ?? round1(view.w * 0.6);
        const h = box?.h ?? round1((w * 9) / 16);
        const at = box ?? { x: round1(view.x + (view.w - w) / 2), y: round1(view.y + (view.h - h) / 2) };
        this.editor.commit();
        const [el] = this.history.commit([
            { id: nanoid(), t: 'rect', x: at.x, y: at.y, w, h, c: VIDEO_FILL, fill: VIDEO_FILL, sw: 1, vid: checked.vid },
        ]);
        if (this.toolList.includes('select')) this.setTool('select');
        else this.embedDialog.close();
        this.setSelection([el.id]);
        return { id: el.id };
    }

    /** Saves open text, then removes the board and every listener. */
    destroy(): void {
        clearTimeout(this.underlayTimer);
        this.video.destroy();
        this.embedDialog.close();
        this.thumbnails?.destroy();
        this.editor.commit();
        this.resizeObserver.disconnect();
        this.contentWatch?.();
        this.cleanups.forEach((fn) => fn());
        this.cleanups = [];
        this.renderer.destroy();
        this.events.clear();
        this.element.remove();
    }

    // ---- Internals ---------------------------------------------------------------

    private exportOptions(opts: ExportOptions & { region?: Rect | 'viewport' }): ExportOptions {
        return {
            fontFamily: this.opts.fontFamily,
            ...opts,
            region: opts.region === 'viewport' ? this.viewport : opts.region,
        };
    }

    private toolContext(): ToolContext {
        // Getters, so tools always see the current values.
        const wb = this;
        return {
            store: this.store,
            history: this.history,
            get style() {
                return wb.currentStyle;
            },
            get camera() {
                return wb.cam;
            },
            get theme() {
                return wb.themeName;
            },
            get fontFamily() {
                return wb.opts.fontFamily;
            },
            get pointerType() {
                return wb.lastPointerType;
            },
            get selection() {
                return wb.selected;
            },
            setSelection: (ids) => this.setSelection(ids),
            hide: (ids) => {
                for (const id of ids) this.renderer.hidden.add(id);
                this.renderer.invalidate(true);
            },
            unhide: () => {
                // A double-click opens the editor before the pointer is
                // released; ending that drag must not show the old text.
                this.renderer.hidden.clear();
                if (this.editingId) this.renderer.hidden.add(this.editingId);
                this.renderer.invalidate(true);
            },
            setCamera: (c) => this.setCamera(c),
            editText: (el, at) => {
                if (!this.readOnlyFlag) this.editor.open(el, at);
            },
            invalidate: (staticToo) => this.renderer.invalidate(staticToo),
            emitLive: (e) => this.events.emit('live', e),
            px: (n) => n / this.cam.zoom,
        };
    }

    private placeNote(p: Point): void {
        const els = this.store.elements();
        for (let i = els.length - 1; i >= 0; i--) {
            const el = els[i];
            if (el.t === 'note' && p.x >= el.x && p.x <= el.x + el.w && p.y >= el.y && p.y <= el.y + el.h) {
                this.editor.open(el);
                return;
            }
        }
        const [note] = this.history.commit([
            {
                id: nanoid(),
                t: 'note',
                x: round1(p.x - NOTE_SIZE / 2),
                y: round1(p.y - NOTE_SIZE / 2),
                w: NOTE_SIZE,
                h: NOTE_SIZE,
                fill: this.currentStyle.noteColor,
                txt: '',
                fs: this.currentStyle.fontSize,
                ...textFields(this.currentStyle),
                c: NOTE_TEXT,
                sw: 1,
            },
        ]);
        this.editor.open(note);
    }

    private editTextAt(p: Point): void {
        const hit = this.store
            .elements()
            .filter((el) => el.t === 'text')
            .reverse()
            .find((el) => p.x >= el.x && p.x <= el.x + el.w && p.y >= el.y && p.y <= el.y + el.h);
        this.editor.open(hit ?? null, p);
    }

    private pruneSelection(): void {
        const alive = [...this.selected].filter((id) => {
            const el = this.store.get(id);
            return el && !el.del;
        });
        if (alive.length !== this.selected.size) this.setSelection(alive);
    }

    private measure(): void {
        const r = this.element.getBoundingClientRect();
        this.renderer.resize(r.width, r.height);
        this.video.sync();
    }

    private applyCamera(): void {
        this.renderer.setCamera(this.cam);
        // The pen cursor shows the stroke's on-screen size.
        if (this.cursorZoom !== this.cam.zoom) {
            this.cursorZoom = this.cam.zoom;
            if (this.tools.size > 0) this.updateCursor();
        }
        if (this.underlay) {
            const u = this.underlay.style;
            const { x, y, zoom } = this.cam;
            u.transform = `translate(${-x * zoom}px, ${-y * zoom}px) scale(${zoom})`;
            // Smooth while moving (the browser scales a cached picture), sharp
            // once still (it re-renders the text and images at the new size).
            u.willChange = 'transform';
            clearTimeout(this.underlayTimer);
            this.underlayTimer = window.setTimeout(() => {
                u.willChange = 'auto';
            }, 150);
        }
        this.editor.layout();
        this.video.sync();
    }

    private updateCursor(): void {
        this.renderer.liveCanvas.style.cursor = this.cursorFor();
    }

    private cursorFor(): string {
        if (this.panPointer) return 'grabbing';
        if (this.spaceDown) return 'grab';
        switch (this.toolName) {
            case 'pen':
                // The real size and colour of the ink at this zoom.
                return penCursor(
                    inkColor(this.currentStyle.color, this.themeName),
                    (this.currentStyle.strokeWidth * 2 + 1) * this.cam.zoom,
                );
            case 'laser':
                return LASER_CURSOR;
            case 'eraser':
                // The eraser draws its own ring.
                return 'none';
            case 'hand':
                return this.toolPointer !== null ? 'grabbing' : 'grab';
            default:
                return this.tool.cursor;
        }
    }

    private cancelToolAction(): void {
        if (this.toolPointer !== null) {
            this.tool.cancel();
            this.toolPointer = null;
        }
    }

    private toolPointerFrom(e: PointerEvent): ToolPointer {
        const r = this.element.getBoundingClientRect();
        const sx = e.clientX - r.left;
        const sy = e.clientY - r.top;
        const p = screenToScene(this.cam, { x: sx, y: sy });
        return {
            x: p.x,
            y: p.y,
            sx,
            sy,
            pressure: e.pressure,
            pointerType: e.pointerType,
            shiftKey: e.shiftKey,
        };
    }

    private screenPoint(e: { clientX: number; clientY: number }): Point {
        const r = this.element.getBoundingClientRect();
        return { x: e.clientX - r.left, y: e.clientY - r.top };
    }

    private listen<K extends keyof HTMLElementEventMap>(
        target: HTMLElement | Window,
        type: K,
        handler: (e: HTMLElementEventMap[K]) => void,
        options?: AddEventListenerOptions,
    ): void {
        target.addEventListener(type, handler as EventListener, options);
        this.cleanups.push(() =>
            target.removeEventListener(type, handler as EventListener, options),
        );
    }

    private bindInput(): void {
        const canvas = this.renderer.liveCanvas;
        this.listen(canvas, 'pointerdown', this.onPointerDown);
        this.listen(canvas, 'pointermove', this.onPointerMove);
        this.listen(canvas, 'pointerup', this.onPointerUp);
        this.listen(canvas, 'pointercancel', this.onPointerUp);
        this.listen(canvas, 'pointerleave', () => {
            if (this.toolPointer === null) this.tool.deactivate?.();
            this.events.emit('live', { kind: 'pointer', x: 0, y: 0, visible: false });
        });
        this.listen(this.element, 'wheel', this.onWheel, { passive: false });
        this.listen(this.element, 'keydown', this.onKeyDown);
        this.listen(this.element, 'keyup', (e) => {
            if (e.key === ' ') {
                this.spaceDown = false;
                this.updateCursor();
            }
        });
        // Safari's own pinch gesture events would zoom the page.
        this.listen(this.element, 'gesturestart' as keyof HTMLElementEventMap, (e) =>
            e.preventDefault(),
        );
        this.listen(this.element, 'contextmenu', (e) => e.preventDefault());
    }

    /**
     * The video under a press, when this tool may start playback: select and
     * hand, and any tool on a read-only board (where a press pans). Drawing
     * tools draw over videos instead. A video box plays from its play button;
     * a content video from anywhere on it, unless something is drawn there.
     */
    private playTarget(screen: Point): VideoTarget | null {
        if (this.spaceDown) return null;
        if (!this.readOnlyFlag && this.toolName !== 'select' && this.toolName !== 'hand') return null;
        const p = screenToScene(this.cam, screen);
        const tolerance = (this.lastPointerType === 'touch' ? 10 : 5) / this.cam.zoom;
        const el = playableVideoAt(this.store.elements(), p, this.cam.zoom, tolerance);
        if (el) return this.elementTarget(el);
        if (this.opts.video?.content === false || !this.underlay) return null;
        // Cheap first: most boards have no content videos.
        const hit = contentVideoAt(this.contentVideos(), p);
        return hit && !this.topCoverAt(p) ? hit : null;
    }

    /** Content videos play on click, so hovering one shows a pointer. */
    private contentVideoHover(tool: Tool): Tool {
        const hover = tool.hover;
        if (!hover) return tool;
        return {
            ...tool,
            hover: (p) => {
                const cursor = hover(p);
                if (cursor !== undefined && cursor !== 'default') return cursor;
                const screen = sceneToScreen(this.cam, p);
                return this.playTarget(screen) ? 'pointer' : cursor;
            },
        };
    }

    /** The top element that hides a video at `p` (outlines only at their edge). */
    private topCoverAt(p: Point): Element | null {
        const els = this.store.elements();
        const tolerance = (this.lastPointerType === 'touch' ? 10 : 5) / this.cam.zoom;
        for (let i = els.length - 1; i >= 0; i--) {
            if (coversVideo(els[i], p, tolerance)) return els[i];
        }
        return null;
    }

    private elementTarget(el: Element): VideoTarget | null {
        const src = parseEmbedSrc(el.vid);
        if (!src) return null;
        const id = el.id;
        return {
            key: id,
            src,
            rect: () => {
                const now = this.store.get(id);
                return now && !now.del && now.vid !== undefined ? now : null;
            },
        };
    }

    /**
     * The underlay's playable videos (elements marked `data-lb-video` with a
     * YouTube or Vimeo link) with their boxes in scene units. Measured once
     * and kept until the underlay's content or size changes: the boxes don't
     * move with the camera, so hovering, pressing and following the player
     * read no layout.
     */
    private contentVideos(): (ContentVideo & VideoTarget)[] {
        const underlay = this.underlay;
        if (!underlay || this.opts.video?.content === false) return [];
        if (this.contentCache) return this.contentCache;
        if (!this.contentWatch) {
            // Images and PDFs above a video finish loading and push it down;
            // React swaps lesson content in place.
            const stale = () => {
                this.contentCache = null;
                this.video.sync();
            };
            const resize = new ResizeObserver(stale);
            resize.observe(underlay);
            const mutate = new MutationObserver(stale);
            mutate.observe(underlay, {
                subtree: true,
                childList: true,
                attributes: true,
                // Not `style`: the underlay's own transform changes on every pan.
                attributeFilter: ['data-lb-video'],
            });
            this.contentWatch = () => {
                resize.disconnect();
                mutate.disconnect();
            };
        }
        const zoom = this.cam.zoom;
        const u = underlay.getBoundingClientRect();
        const out: (ContentVideo & VideoTarget)[] = [];
        underlay.querySelectorAll<HTMLElement>('[data-lb-video]').forEach((node, i) => {
            const vid = parseVideoUrl(node.dataset.lbVideo ?? '');
            const src = vid ? parseVideoSrc(vid) : null;
            if (!src) return;
            // The underlay's origin is scene (0, 0), scaled by the zoom.
            const r = node.getBoundingClientRect();
            const box = {
                x: (r.left - u.left) / zoom,
                y: (r.top - u.top) / zoom,
                w: r.width / zoom,
                h: r.height / zoom,
            };
            // The source is part of the key: a node reused for another video
            // is another target.
            const key = `content:${i}:${vid}`;
            out.push({
                ...box,
                key,
                src,
                rect: () => this.contentVideos().find((v) => v.key === key) ?? null,
            });
        });
        this.contentCache = out;
        return out;
    }

    private onPointerDown = (e: PointerEvent) => {
        if (this.embedDialog.isOpen) {
            // A press beside the paste dialog just closes it.
            e.preventDefault();
            this.embedDialog.close();
            return;
        }
        if (this.editor.isOpen) {
            // A tap outside the text box just closes it.
            this.editor.commit();
            if (this.toolName === 'text' || this.toolName === 'select') return;
        }
        e.preventDefault();
        this.element.focus({ preventScroll: true });
        try {
            this.renderer.liveCanvas.setPointerCapture(e.pointerId);
        } catch {
            // Some browsers refuse capture for a pointer that is already gone.
        }
        this.lastPointerType = e.pointerType;
        const screen = this.screenPoint(e);
        this.pointers.set(e.pointerId, screen);
        if (e.pointerType === 'pen') this.penSeen = true;

        const isTouch = e.pointerType === 'touch';
        if (isTouch && this.pointers.size === 2) {
            const { pinchZoom, twoFingerPan } = this.gestures;
            if (!pinchZoom && !twoFingerPan) return;
            this.videoTap = null;
            this.cancelToolAction();
            this.panPointer = null;
            this.startGesture();
            return;
        }
        if (this.gesture || this.pointers.size > 2) return;

        // Pressing play still selects or pans as usual; releasing it without
        // moving starts the video.
        this.videoTap = null;
        if ((e.button === 0 || e.button === -1) && this.pointers.size === 1) {
            const target = this.playTarget(screen);
            if (target) this.videoTap = { target, pointerId: e.pointerId, ...screen };
        }

        const wantsPan =
            e.button === 1 ||
            this.spaceDown ||
            // Palm rejection: once a pen is in use, fingers only pan.
            (isTouch && this.penSeen) ||
            (this.readOnlyFlag && !VIEW_TOOLS.has(this.toolName));
        if (wantsPan) {
            this.panPointer = { id: e.pointerId, last: screen };
            this.updateCursor();
            return;
        }
        if (e.button !== 0 && e.button !== -1) return;
        if (this.toolPointer !== null) return;

        const p = this.toolPointerFrom(e);
        const now = performance.now();
        const isDouble =
            now - this.lastTap.time < DOUBLE_TAP_MS &&
            Math.abs(screen.x - this.lastTap.x) < 12 &&
            Math.abs(screen.y - this.lastTap.y) < 12;
        this.lastTap = isDouble ? { time: 0, x: 0, y: 0 } : { time: now, ...screen };
        if (isDouble && this.toolName === 'select') {
            // Double-clicking a video (not something drawn over it) plays it.
            const video = this.topCoverAt(p);
            const target = video && video.vid !== undefined ? this.elementTarget(video) : null;
            if (target) {
                this.video.open(target);
                return;
            }
        }
        if (isDouble && this.tool.doubleClick && !this.readOnlyFlag) {
            this.tool.doubleClick(p);
            return;
        }
        this.toolPointer = e.pointerId;
        this.tool.down(p);
        if (this.toolName === 'hand') this.updateCursor();
    };

    private onPointerMove = (e: PointerEvent) => {
        if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, this.screenPoint(e));

        if (this.gesture) {
            this.updateGesture();
            return;
        }
        if (e.isPrimary) {
            const at = screenToScene(this.cam, this.screenPoint(e));
            this.events.emit('live', { kind: 'pointer', x: at.x, y: at.y, visible: true });
        }
        if (this.panPointer?.id === e.pointerId) {
            const p = this.screenPoint(e);
            this.setCamera(panBy(this.cam, p.x - this.panPointer.last.x, p.y - this.panPointer.last.y));
            this.panPointer.last = p;
            return;
        }
        if (e.pointerId === this.toolPointer) {
            // Coalesced events carry every sample since the last frame, which
            // keeps fast handwriting smooth on 60 Hz event delivery.
            const samples = e.getCoalescedEvents?.() ?? [];
            for (const s of samples.length > 0 ? samples : [e]) {
                this.tool.move(this.toolPointerFrom(s));
            }
            return;
        }
        // Only while no pointer is using the tool: a pen hovering beside an
        // erasing finger must not move or resize the finger's ring.
        if (this.toolPointer === null && isHover(e) && this.tool.hover) {
            this.lastPointerType = e.pointerType;
            const cursor = this.tool.hover(this.toolPointerFrom(e));
            this.renderer.liveCanvas.style.cursor = cursor ?? this.cursorFor();
        }
    };

    private onPointerUp = (e: PointerEvent) => {
        this.pointers.delete(e.pointerId);
        const tap = this.videoTap;
        if (tap && tap.pointerId === e.pointerId) {
            this.videoTap = null;
            const p = this.screenPoint(e);
            if (e.type === 'pointerup' && !this.gesture && Math.hypot(p.x - tap.x, p.y - tap.y) < TAP_SLOP) {
                if (this.video.openId !== tap.target.key) this.video.open(tap.target);
            }
        }
        if (this.gesture) {
            if (this.pointers.size < 2) this.gesture = null;
            return;
        }
        if (this.panPointer?.id === e.pointerId) {
            this.panPointer = null;
            this.updateCursor();
            return;
        }
        if (e.pointerId === this.toolPointer) {
            this.toolPointer = null;
            if (e.type === 'pointercancel') this.tool.cancel();
            else this.tool.up(this.toolPointerFrom(e));
            if (this.toolName === 'hand') this.updateCursor();
        }
    };

    private twoTouches(): { mid: Point; dist: number } {
        const [a, b] = [...this.pointers.values()];
        return {
            mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
            dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        };
    }

    private startGesture(): void {
        const { mid, dist } = this.twoTouches();
        this.gesture = { startDist: dist, startMid: mid, startCam: this.cam };
    }

    private updateGesture(): void {
        const g = this.gesture!;
        if (this.pointers.size < 2) return;
        const { mid, dist } = this.twoTouches();
        const zoom = this.gestures.pinchZoom
            ? clampZoom(g.startCam.zoom * (dist / g.startDist))
            : g.startCam.zoom;
        const target = this.gestures.twoFingerPan ? mid : g.startMid;
        // The scene point that was under the fingers stays under them.
        const anchor = screenToScene(g.startCam, g.startMid);
        this.setCamera({ x: anchor.x - target.x / zoom, y: anchor.y - target.y / zoom, zoom });
    }

    private onWheel = (e: WheelEvent) => {
        e.preventDefault();
        const p = this.screenPoint(e);
        // Trackpad pinch arrives as a wheel event with ctrlKey set.
        const zoomGesture = e.ctrlKey || e.metaKey;
        if (zoomGesture ? this.gestures.pinchZoom : this.gestures.wheel === 'zoom') {
            const factor = Math.exp(-e.deltaY * (zoomGesture ? 0.01 : 0.002));
            this.setCamera(zoomAt(this.cam, p, this.cam.zoom * factor));
        } else if (!zoomGesture && this.gestures.wheel === 'pan') {
            const dx = e.shiftKey && e.deltaX === 0 ? e.deltaY : e.deltaX;
            const dy = e.shiftKey && e.deltaX === 0 ? 0 : e.deltaY;
            this.setCamera(panBy(this.cam, -dx, -dy));
        }
    };

    private onKeyDown = (e: KeyboardEvent) => {
        if (this.opts.keyboard === false) return;
        const mod = e.metaKey || e.ctrlKey;
        const key = e.key.toLowerCase();

        if (e.key === ' ' && !this.spaceDown) {
            this.spaceDown = true;
            this.updateCursor();
            e.preventDefault();
            return;
        }
        if (mod && key === 'z') {
            e.preventDefault();
            if (e.shiftKey) this.redo();
            else this.undo();
            return;
        }
        if (mod && key === 'y') {
            e.preventDefault();
            this.redo();
            return;
        }
        if (mod && key === 'a') {
            e.preventDefault();
            this.selectAll();
            return;
        }
        if (e.key === 'Escape') {
            this.video.close();
            this.cancelToolAction();
            this.setSelection([]);
            return;
        }
        if ((e.key === 'Delete' || e.key === 'Backspace') && this.selected.size > 0) {
            e.preventDefault();
            this.deleteSelected();
            return;
        }
        if (!this.readOnlyFlag && this.tool.keyDown?.(e)) {
            e.preventDefault();
            return;
        }
        if (!mod && !e.altKey && SHORTCUTS[key]) {
            this.setTool(SHORTCUTS[key]);
        }
    };
}

export function createWhiteboard(container: HTMLElement, options?: WhiteboardOptions): Whiteboard {
    return new Whiteboard(container, options);
}

/** Font settings as element fields (defaults are left out). */
export function textFields(style: Pick<Style, 'fontFamily' | 'textAlign'>): Pick<Element, 'ff' | 'ta'> {
    const out: Pick<Element, 'ff' | 'ta'> = {};
    if (style.fontFamily !== 'hand') out.ff = style.fontFamily;
    if (style.textAlign !== 'left') out.ta = style.textAlign;
    return out;
}

export interface TextPatch {
    fs?: number;
    ff?: Element['ff'];
    ta?: Element['ta'];
}

/** The text part of a style change, or null when it has none. */
function textPatch(patch: Partial<Style>): TextPatch | null {
    const out: TextPatch = {};
    let any = false;
    if (patch.fontSize !== undefined) {
        out.fs = patch.fontSize;
        any = true;
    }
    if (patch.fontFamily !== undefined) {
        out.ff = patch.fontFamily === 'hand' ? undefined : patch.fontFamily;
        any = true;
    }
    if (patch.textAlign !== undefined) {
        out.ta = patch.textAlign === 'left' ? undefined : patch.textAlign;
        any = true;
    }
    return any ? out : null;
}
