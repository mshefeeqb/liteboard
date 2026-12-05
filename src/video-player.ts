import { viewportRect } from './camera';
import { intersects } from './model/geometry';
import type { Camera, Element } from './types';
import { parseVideoSrc, videoEmbedUrl } from './video';

export interface VideoOptions {
    /** Pasting a YouTube or Vimeo link onto the board adds the video. Default true. */
    paste?: boolean;
    /** Draws YouTube thumbnails (images from i.ytimg.com). Default true. */
    thumbnails?: boolean;
    /**
     * Playable URL for an uploaded video's `file:` reference (http, https or
     * blob only), or null when it can't be played. Without it, uploaded
     * videos show but do not play.
     */
    resolveFile?: (ref: string) => string | null | Promise<string | null>;
}

interface PlayerHost {
    root: HTMLElement;
    camera(): Camera;
    size(): { width: number; height: number };
    get(id: string): Element | undefined;
    resolveFile?: VideoOptions['resolveFile'];
    /** The open video changed (its id, or null when closed). */
    changed(id: string | null): void;
}

/**
 * Sandbox for YouTube and Vimeo players: they need scripts and their own
 * origin; popups let "Watch on YouTube" open a tab. No top navigation, forms
 * or downloads.
 */
export const VIDEO_SANDBOX =
    'allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox';
const ALLOW = 'autoplay; encrypted-media; picture-in-picture; fullscreen';

/**
 * At most one player at a time, mounted only when someone presses play. It
 * sits over its video's box and follows the camera with a CSS transform
 * (no layout per frame). Every viewer has their own player: nothing about
 * playback is shared.
 */
export class VideoPlayer {
    private wrap: HTMLDivElement | null = null;
    private closeBtn: HTMLButtonElement | null = null;
    private id: string | null = null;
    private shown = { x: NaN, y: NaN, w: NaN, h: NaN, zoom: NaN, bx: NaN, by: NaN };
    /** Bumped on every open and close, so a late file URL is dropped. */
    private token = 0;

    constructor(private host: PlayerHost) {}

    get openId(): string | null {
        return this.id;
    }

    open(el: Element): void {
        const src = parseVideoSrc(el.vid);
        if (!src) return;
        this.close();
        const token = ++this.token;
        const wrap = document.createElement('div');
        wrap.className = 'lb-video';
        wrap.style.cssText =
            'position:absolute;left:0;top:0;z-index:2;transform-origin:0 0;background:#000;' +
            'touch-action:auto;user-select:auto;-webkit-user-select:auto;';
        // Keys belong to the player (space, arrows), not the board's shortcuts.
        wrap.addEventListener('keydown', (e) => e.stopPropagation());

        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'lb-video-close';
        close.title = 'Close video';
        close.setAttribute('aria-label', 'Close video');
        close.textContent = '×';
        // On the board, not in the scaled box: same size at any zoom, and kept
        // on screen however big the box is or wherever it has scrolled.
        close.style.cssText =
            'position:absolute;left:0;top:0;z-index:2;width:28px;height:28px;' +
            'padding:0;border:0;border-radius:6px;background:rgba(0,0,0,.75);color:#fff;' +
            'font:20px/28px system-ui,sans-serif;cursor:pointer;';
        close.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.close();
        });
        close.addEventListener('click', () => this.close());

        const embed = videoEmbedUrl(src);
        if (embed) {
            const frame = document.createElement('iframe');
            frame.src = embed;
            frame.title = src.kind === 'youtube' ? 'YouTube video' : 'Vimeo video';
            frame.setAttribute('sandbox', VIDEO_SANDBOX);
            frame.setAttribute('allow', ALLOW);
            frame.setAttribute('allowfullscreen', '');
            // YouTube refuses to play without the embedding site's origin.
            frame.referrerPolicy = 'strict-origin-when-cross-origin';
            frame.style.cssText = 'display:block;width:100%;height:100%;border:0;';
            wrap.appendChild(frame);
        } else if (src.kind === 'file') {
            const resolve = this.host.resolveFile;
            void Promise.resolve(resolve ? resolve(src.ref) : null)
                .catch(() => null)
                .then((url) => {
                    if (token !== this.token || !this.wrap) return;
                    if (!url || !/^(https?|blob):/i.test(url)) {
                        const msg = document.createElement('div');
                        msg.textContent = 'This video can’t be played.';
                        msg.style.cssText =
                            'display:flex;align-items:center;justify-content:center;width:100%;height:100%;' +
                            'color:#fff;font:14px system-ui,sans-serif;';
                        this.wrap.appendChild(msg);
                        return;
                    }
                    const video = document.createElement('video');
                    video.controls = true;
                    video.playsInline = true;
                    // Nothing was fetched before the click; now fetch only what playing needs.
                    video.preload = 'metadata';
                    video.src = url;
                    video.style.cssText =
                        'display:block;width:100%;height:100%;object-fit:contain;background:#000;';
                    this.wrap.appendChild(video);
                    void video.play()?.catch(() => {});
                });
        }

        this.wrap = wrap;
        this.closeBtn = close;
        this.id = el.id;
        this.shown = { x: NaN, y: NaN, w: NaN, h: NaN, zoom: NaN, bx: NaN, by: NaN };
        this.host.root.append(wrap, close);
        this.sync();
        this.host.changed(el.id);
    }

    close(): void {
        if (!this.wrap) return;
        this.token++;
        // Stop playback and drop the media buffer, so neither audio nor the
        // download lingers until garbage collection.
        const video = this.wrap.querySelector('video');
        if (video) {
            video.pause();
            video.removeAttribute('src');
            video.load();
        }
        this.wrap.remove();
        this.closeBtn?.remove();
        this.wrap = null;
        this.closeBtn = null;
        this.id = null;
        this.host.changed(null);
    }

    /**
     * Follows the element and the camera. Closes the player when the video
     * is deleted or has scrolled more than a screen away.
     */
    sync(): void {
        if (!this.id || !this.wrap) return;
        const el = this.host.get(this.id);
        if (!el || el.del || el.vid === undefined) {
            this.close();
            return;
        }
        const cam = this.host.camera();
        const { width, height } = this.host.size();
        if (width > 0 && height > 0) {
            const view = viewportRect(cam, width, height);
            const near = { x: view.x - view.w, y: view.y - view.h, w: view.w * 3, h: view.h * 3 };
            if (!intersects(el, near)) {
                this.close();
                return;
            }
        }
        const z = cam.zoom;
        const s = this.shown;
        const tx = (el.x - cam.x) * z;
        const ty = (el.y - cam.y) * z;
        if (tx !== s.x || ty !== s.y || z !== s.zoom) {
            this.wrap.style.transform = `translate(${tx}px, ${ty}px) scale(${z})`;
        }
        if (el.w !== s.w || el.h !== s.h) {
            this.wrap.style.width = `${el.w}px`;
            this.wrap.style.height = `${el.h}px`;
        }
        // Close button: above the box's top-right corner, or just inside it
        // when there is no room, always within the board.
        const right = tx + el.w * z;
        const clamp = (v: number, max: number) => Math.max(4, Math.min(v, max - 32));
        const bx = clamp(right - 28, width || right);
        const by = clamp(ty >= 36 ? ty - 32 : ty + 4, height || ty + 36);
        if (this.closeBtn && (bx !== s.bx || by !== s.by)) {
            this.closeBtn.style.transform = `translate(${bx}px, ${by}px)`;
        }
        this.shown = { x: tx, y: ty, w: el.w, h: el.h, zoom: z, bx, by };
    }

    destroy(): void {
        this.close();
    }
}
