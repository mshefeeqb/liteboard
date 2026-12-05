import { hitTest } from './model/geometry';
import type { Element, Point } from './types';

/**
 * Videos that come with the content: YouTube and Vimeo embeds in the
 * host's underlay (marked `data-lb-video`), and video boxes imported from
 * old Excalidraw boards. The board plays them; it has no way to add one.
 *
 * A video box is a `rect` element with a `vid` field, so clients that
 * predate videos still load the board and show a dark box in its place
 * instead of failing on an unknown element type. `vid` is never a URL. It
 * names a source the board knows how to play:
 *
 *   youtube:<id>[:<start seconds>]   vimeo:<id>[:<private hash>]
 *
 * Embed URLs are built from the parsed id, so nothing a collaborator writes
 * can point a frame at another site.
 */

export type VideoSource =
    | { kind: 'youtube'; id: string; start?: number }
    | { kind: 'vimeo'; id: string; hash?: string };

/** Longest `vid` accepted from other clients or storage. */
export const MAX_VIDEO_SRC = 512;

/**
 * Whether a `vid` from another client or storage is kept: printable ASCII
 * within the limit. Sources this version can't play are kept too (drawn as
 * "Unsupported video"), so editing the box here never strips a newer
 * client's video; everything that uses it goes through `parseVideoSrc`.
 */
export function storableVideoSrc(vid: unknown): vid is string {
    return typeof vid === 'string' && vid.length <= MAX_VIDEO_SRC && /^[\x21-\x7e]+$/.test(vid);
}

/** Video box colour: dark in both themes, like a player. */
export const VIDEO_FILL = '#1e1e1e';

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
/** Embed paths that are 11 characters long but are not a video id. */
const YOUTUBE_NOT_IDS = new Set(['videoseries', 'live_stream']);
const VIMEO_ID = /^[0-9]{1,12}$/;
const VIMEO_HASH = /^[0-9a-f]{6,32}$/;
const MAX_START = 24 * 3600;

export function parseVideoSrc(vid: unknown): VideoSource | null {
    if (typeof vid !== 'string' || vid.length > MAX_VIDEO_SRC) return null;
    const colon = vid.indexOf(':');
    if (colon < 0) return null;
    const kind = vid.slice(0, colon);
    const rest = vid.slice(colon + 1);
    const [id, extra, more] = rest.split(':');
    if (more !== undefined) return null;
    if (kind === 'youtube') {
        if (!YOUTUBE_ID.test(id)) return null;
        if (extra === undefined) return { kind, id };
        if (!/^[0-9]{1,6}$/.test(extra) || Number(extra) > MAX_START) return null;
        return Number(extra) > 0 ? { kind, id, start: Number(extra) } : { kind, id };
    }
    if (kind === 'vimeo') {
        if (!VIMEO_ID.test(id)) return null;
        if (extra === undefined) return { kind, id };
        return VIMEO_HASH.test(extra) ? { kind, id, hash: extra } : null;
    }
    return null;
}

export function formatVideoSrc(s: VideoSource): string {
    switch (s.kind) {
        case 'youtube':
            return s.start ? `youtube:${s.id}:${s.start}` : `youtube:${s.id}`;
        case 'vimeo':
            return s.hash ? `vimeo:${s.id}:${s.hash}` : `vimeo:${s.id}`;
    }
}

/** "90", "90s", "1m30s", "1h2m3s" → seconds. */
function parseStart(t: string | null): number | undefined {
    if (!t) return undefined;
    let secs: number;
    if (/^[0-9]+$/.test(t)) secs = Number(t);
    else {
        const m = /^(?:([0-9]+)h)?(?:([0-9]+)m)?(?:([0-9]+)s)?$/.exec(t);
        if (!m || t === '') return undefined;
        secs = Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
    }
    return secs > 0 && secs <= MAX_START ? secs : undefined;
}

/**
 * A YouTube or Vimeo link as a `vid` value, or null for anything else.
 * Accepts watch, short, embed, shorts and live links, with or without the
 * scheme.
 */
export function parseVideoUrl(text: string): string | null {
    const raw = text.trim();
    if (!raw || raw.length > 2048 || /\s/.test(raw)) return null;
    let url: URL;
    try {
        url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`);
    } catch {
        return null;
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (url.username || url.password || url.port) return null;
    const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
    const parts = url.pathname.split('/').filter(Boolean);
    const q = url.searchParams;

    if (host === 'youtube.com' || host === 'youtube-nocookie.com' || host === 'youtu.be') {
        let id: string | null = null;
        if (host === 'youtu.be') id = parts[0] ?? null;
        else if (parts[0] === 'watch') id = q.get('v');
        else if (['embed', 'shorts', 'live', 'v'].includes(parts[0])) id = parts[1] ?? null;
        // Playlists and channel streams need their query, which `vid` drops.
        if (!id || !YOUTUBE_ID.test(id) || YOUTUBE_NOT_IDS.has(id)) return null;
        const start = parseStart(q.get('t') ?? q.get('start'));
        return formatVideoSrc({ kind: 'youtube', id, start });
    }
    if (host === 'vimeo.com' || host === 'player.vimeo.com') {
        let id: string | undefined;
        let hash: string | undefined;
        if (host === 'player.vimeo.com') {
            if (parts[0] !== 'video') return null;
            id = parts[1];
        } else {
            // vimeo.com/123, vimeo.com/123/abcdef (unlisted),
            // vimeo.com/channels/x/123, vimeo.com/groups/x/videos/123
            const i = parts.findIndex((p) => VIMEO_ID.test(p));
            if (i < 0) return null;
            id = parts[i];
            if (parts[i + 1] && VIMEO_HASH.test(parts[i + 1])) hash = parts[i + 1];
        }
        if (!id || !VIMEO_ID.test(id)) return null;
        const h = q.get('h');
        if (!hash && h && VIMEO_HASH.test(h)) hash = h;
        return formatVideoSrc({ kind: 'vimeo', id, hash });
    }
    return null;
}

/** The player URL: YouTube's privacy-enhanced host, or Vimeo's player. */
export function videoEmbedUrl(s: VideoSource): string {
    if (s.kind === 'youtube') {
        const start = s.start ? `&start=${s.start}` : '';
        return `https://www.youtube-nocookie.com/embed/${s.id}?autoplay=1&playsinline=1&rel=0${start}`;
    }
    const hash = s.hash ? `&h=${s.hash}` : '';
    return `https://player.vimeo.com/video/${s.id}?autoplay=1&dnt=1${hash}`;
}

/** A small (320×180, ~10 KB) still for a YouTube video. */
export function videoThumbnailUrl(s: VideoSource): string | null {
    return s.kind === 'youtube' ? `https://i.ytimg.com/vi/${s.id}/mqdefault.jpg` : null;
}

export function videoLabel(s: VideoSource): string {
    return s.kind === 'youtube' ? 'YouTube' : 'Vimeo';
}

export function isVideo(el: Element): boolean {
    return el.t === 'rect' && el.vid !== undefined;
}

/** The drawn play button: centre and radius in scene units. */
export function playButton(el: Element): { x: number; y: number; r: number } {
    const r = Math.min(64, Math.max(8, Math.min(el.w, el.h) * 0.14));
    return { x: el.x + el.w / 2, y: el.y + el.h / 2, r };
}

/**
 * The top video whose play button is at `p`. The target is at least 22
 * screen pixels across in radius, so it stays tappable when zoomed out.
 */
export function videoAtPlayButton(
    elements: readonly Element[],
    p: Point,
    zoom: number,
): Element | null {
    for (let i = elements.length - 1; i >= 0; i--) {
        const el = elements[i];
        if (!isVideo(el)) continue;
        const b = playButton(el);
        const r = Math.min(Math.max(b.r, 22 / zoom), Math.max(el.w, el.h) / 2);
        if ((p.x - b.x) ** 2 + (p.y - b.y) ** 2 <= r * r) return el;
    }
    return null;
}

/**
 * Whether `el` hides a video at `p`: its stroke, its fill, a note or text,
 * or another video's box. An outline drawn around a video does not.
 */
export function coversVideo(el: Element, p: Point, tolerance: number): boolean {
    return hitTest(el, p, tolerance, isVideo(el) ? 'area' : 'stroke');
}

/**
 * The video whose play button is at `p`, when that video is what is on top
 * there: a note, shape, stroke or other video drawn over the button hides
 * it (an outline around it doesn't). `tolerance` is the selection reach in
 * scene units.
 */
export function playableVideoAt(
    elements: readonly Element[],
    p: Point,
    zoom: number,
    tolerance: number,
): Element | null {
    const video = videoAtPlayButton(elements, p, zoom);
    if (!video) return null;
    for (let i = elements.length - 1; i >= 0; i--) {
        const el = elements[i];
        if (el === video) return video;
        if (coversVideo(el, p, tolerance)) return null;
    }
    return null;
}

/** The top video under `p`. */
export function videoAt(elements: readonly Element[], p: Point): Element | null {
    for (let i = elements.length - 1; i >= 0; i--) {
        const el = elements[i];
        if (isVideo(el) && p.x >= el.x && p.x <= el.x + el.w && p.y >= el.y && p.y <= el.y + el.h) {
            return el;
        }
    }
    return null;
}

/** A video in the host's underlay, in scene units. */
export interface ContentVideo {
    src: VideoSource;
    x: number;
    y: number;
    w: number;
    h: number;
}

/** The last (top-most) content video containing `p`. */
export function contentVideoAt<T extends { x: number; y: number; w: number; h: number }>(
    videos: readonly T[],
    p: Point,
): T | null {
    for (let i = videos.length - 1; i >= 0; i--) {
        const v = videos[i];
        if (v.w > 0 && v.h > 0 && p.x >= v.x && p.x <= v.x + v.w && p.y >= v.y && p.y <= v.y + v.h) {
            return v;
        }
    }
    return null;
}

/**
 * Loads thumbnails on demand: the renderer asks only for videos on screen,
 * and gets null until the image has arrived and been decoded. Arrivals in
 * the same moment share one redraw.
 */
export class ImageCache {
    private images = new Map<string, HTMLImageElement | null>();
    private ready = new Set<string>();
    private timer = 0;
    private destroyed = false;

    constructor(private onLoad: () => void) {}

    get = (url: string): HTMLImageElement | null => {
        if (this.destroyed) return null;
        let img = this.images.get(url);
        if (img === undefined) {
            // Enough for any real board; past it, no thumbnail rather than
            // evicting ones on screen (which would reload them forever).
            if (this.images.size >= 64) return null;
            img = new Image();
            // CORS (i.ytimg.com allows it), so drawing the thumbnail never
            // taints the board canvas: board captures keep working.
            img.crossOrigin = 'anonymous';
            img.referrerPolicy = 'no-referrer';
            img.src = url;
            this.images.set(url, img);
            const el = img;
            // Decode off the main thread before the first draw needs it.
            el.decode().then(
                () => {
                    if (this.images.get(url) !== el) return;
                    this.ready.add(url);
                    this.redrawSoon();
                },
                () => {
                    if (this.images.get(url) === el) this.images.set(url, null);
                },
            );
        }
        return img && this.ready.has(url) ? img : null;
    };

    private redrawSoon(): void {
        if (this.timer || this.destroyed) return;
        this.timer = window.setTimeout(() => {
            this.timer = 0;
            if (!this.destroyed) this.onLoad();
        }, 100);
    }

    /** Forgets every thumbnail (switching boards). */
    clear(): void {
        for (const img of this.images.values()) if (img) img.src = '';
        this.images.clear();
        this.ready.clear();
    }

    destroy(): void {
        this.destroyed = true;
        clearTimeout(this.timer);
        this.clear();
    }
}
