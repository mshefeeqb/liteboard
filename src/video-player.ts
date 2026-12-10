import { viewportRect } from './camera';
import { intersects } from './model/geometry';
import type { Camera, Rect } from './types';
import { embedAllow, embedLabel, embedOpenUrl, embedSandbox, embedUrl, isVideoKind, type EmbedSource } from './embed';

export interface VideoOptions {
    /** Draws YouTube thumbnails on video boxes (images from i.ytimg.com). Default true. */
    thumbnails?: boolean;
    /**
     * Plays videos in the underlay: any element there with a
     * `data-lb-video="<YouTube or Vimeo link>"` attribute becomes a play
     * target over its own box. Default true.
     */
    content?: boolean;
}

/** What the player sits over: a video box, or a video in the underlay. */
export interface VideoTarget {
    /** The element id, or `content:<n>:<vid>` for the underlay's n-th video. */
    key: string;
    src: EmbedSource;
    /** Its box in scene units now, or null once it is gone. */
    rect(): Rect | null;
}

interface PlayerHost {
    root: HTMLElement;
    camera(): Camera;
    size(): { width: number; height: number };
    /** The open video changed (its key, or null when closed). */
    changed(key: string | null): void;
}

/**
 * Sandbox for YouTube and Vimeo players: they need scripts and their own
 * origin; popups let "Watch on YouTube" open a tab. No top navigation, forms
 * or downloads.
 */
export const VIDEO_SANDBOX =
    'allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox';

/** Corner buttons beside the frame: open in a new tab, close. */
const CORNER_BTN =
    'position:absolute;left:0;top:0;z-index:4;width:28px;height:28px;box-sizing:border-box;' +
    'display:flex;align-items:center;justify-content:center;padding:0;border:0;border-radius:6px;' +
    'background:rgba(0,0,0,.75);color:#fff;font:20px/28px system-ui,sans-serif;cursor:pointer;' +
    'text-decoration:none;';
const OPEN_ICON =
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5"/></svg>';

/**
 * At most one player at a time, mounted only when someone presses play. It
 * sits over its video's box and follows the camera with a CSS transform
 * (no layout per frame). Every viewer has their own player: nothing about
 * playback is shared.
 */
export class VideoPlayer {
    private wrap: HTMLDivElement | null = null;
    private closeBtn: HTMLButtonElement | null = null;
    private openLink: HTMLAnchorElement | null = null;
    private target: VideoTarget | null = null;
    private shown = { x: NaN, y: NaN, w: NaN, h: NaN, zoom: NaN, bx: NaN, by: NaN };

    constructor(private host: PlayerHost) {}

    get openId(): string | null {
        return this.target?.key ?? null;
    }

    open(target: VideoTarget): void {
        const { src } = target;
        this.close();
        const wrap = document.createElement('div');
        wrap.className = 'lb-video';
        wrap.style.cssText =
            'position:absolute;left:0;top:0;z-index:2;transform-origin:0 0;background:#000;' +
            'touch-action:auto;user-select:auto;-webkit-user-select:auto;';
        // Keys belong to the player (space, arrows), not the board's shortcuts.
        wrap.addEventListener('keydown', (e) => e.stopPropagation());

        const name = embedLabel(src);
        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'lb-video-close';
        const closeLabel = isVideoKind(src) ? 'Close video' : `Close ${name}`;
        close.title = closeLabel;
        close.setAttribute('aria-label', closeLabel);
        close.textContent = '×';
        // On the board, not in the scaled box: same size at any zoom, and kept
        // on screen however big the box is or wherever it has scrolled.
        // Above the toolbar (z-index 3), which may share the board's top edge.
        close.style.cssText = CORNER_BTN;
        close.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.close();
        });
        close.addEventListener('click', () => this.close());

        // The provider's own page, for a bigger view or signing in. A plain
        // link: no opener, no referrer.
        const openLink = document.createElement('a');
        openLink.className = 'lb-video-open';
        openLink.href = embedOpenUrl(src);
        openLink.target = '_blank';
        openLink.rel = 'noopener noreferrer';
        openLink.referrerPolicy = 'no-referrer';
        const openLabel = `Open in ${name} (new tab)`;
        openLink.title = openLabel;
        openLink.setAttribute('aria-label', openLabel);
        openLink.innerHTML = OPEN_ICON;
        openLink.style.cssText = CORNER_BTN;
        // The board must not see this press (it would start a selection).
        openLink.addEventListener('pointerdown', (e) => e.stopPropagation());

        const frame = document.createElement('iframe');
        frame.src = embedUrl(src);
        frame.title = isVideoKind(src) ? `${name} video` : name;
        frame.setAttribute('sandbox', embedSandbox(src));
        const allow = embedAllow(src);
        if (allow) frame.setAttribute('allow', allow);
        if (allow.includes('fullscreen')) frame.setAttribute('allowfullscreen', '');
        // YouTube refuses to play without the board's origin, so videos get
        // that (never the path); other sites get no referrer at all.
        frame.referrerPolicy = isVideoKind(src) ? 'strict-origin' : 'no-referrer';
        frame.style.cssText = 'display:block;width:100%;height:100%;border:0;background:#fff;';
        if (isVideoKind(src)) frame.style.background = '#000';
        wrap.appendChild(frame);

        this.wrap = wrap;
        this.closeBtn = close;
        this.openLink = openLink;
        this.target = target;
        this.shown = { x: NaN, y: NaN, w: NaN, h: NaN, zoom: NaN, bx: NaN, by: NaN };
        this.host.root.append(wrap, openLink, close);
        this.sync();
        if (this.target === target) this.host.changed(target.key);
    }

    close(): void {
        if (!this.wrap) return;
        // Removing the frame stops playback and its downloads.
        this.wrap.remove();
        this.closeBtn?.remove();
        this.openLink?.remove();
        this.wrap = null;
        this.closeBtn = null;
        this.openLink = null;
        this.target = null;
        this.host.changed(null);
    }

    /**
     * Follows its video and the camera. Closes the player when the video is
     * gone (deleted, or no longer in the content) or has scrolled more than a
     * screen away.
     */
    sync(): void {
        if (!this.target || !this.wrap) return;
        const el = this.target.rect();
        if (!el) {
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
        // Room on the left for the open-in-a-new-tab button.
        const bx = Math.max(36, clamp(right - 28, width || right));
        const by = clamp(ty >= 36 ? ty - 32 : ty + 4, height || ty + 36);
        if (this.closeBtn && (bx !== s.bx || by !== s.by)) {
            this.closeBtn.style.transform = `translate(${bx}px, ${by}px)`;
            // "Open in a new tab" sits to the left of ×.
            if (this.openLink) this.openLink.style.transform = `translate(${bx - 32}px, ${by}px)`;
        }
        this.shown = { x: tx, y: ty, w: el.w, h: el.h, zoom: z, bx, by };
    }

    destroy(): void {
        this.close();
    }
}
