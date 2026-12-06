import { sceneToScreen } from './camera';
import { nanoid, round1 } from './model/geometry';
import type { History } from './model/history';
import {
    elementFont,
    inkColor,
    LINE_HEIGHT,
    measureText,
    NOTE_PADDING,
    NOTE_TEXT,
    textFont,
    wrapText,
} from './render/draw';
import type { Camera, Element, ElementInit, LiveEvent, Point, Style, Theme } from './types';

interface EditorHost {
    root: HTMLElement;
    history: History;
    camera(): Camera;
    style(): Style;
    theme(): Theme;
    fontFamily(): string | undefined;
    /** Shows collaborators the text while it is typed. */
    emitLive(e: LiveEvent): void;
    /** Hides the element being edited from the canvas, or shows it again. */
    hide(id: string | null): void;
}

/**
 * A textarea over the board for typing text and sticky notes. Whatever
 * closes it (Escape, Ctrl/Cmd+Enter, blur, a click on the board, switching
 * boards, destroy) saves the text: typed text is never dropped.
 */
export class TextEditor {
    private area: HTMLTextAreaElement | null = null;
    private base: Element | null = null;
    /** The element's id, chosen up front so the live preview and the save match. */
    private id = '';
    /** A preview of this text was sent to collaborators. */
    private shared = false;
    private at: Point = { x: 0, y: 0 };
    private fontSize = 20;
    private ff: Element['ff'];
    private ta: Element['ta'];
    private color = '#1e1e1e';
    private note: Element | null = null;

    constructor(private host: EditorHost) {}

    get isOpen(): boolean {
        return this.area !== null;
    }

    /** The id of the text or note being typed, if any. */
    get editingId(): string | null {
        return this.area ? this.id : null;
    }

    open(base: Element | null, at?: Point): void {
        this.commit();
        const style = this.host.style();
        this.base = base;
        this.id = base?.id ?? nanoid();
        this.shared = false;
        this.note = base?.t === 'note' ? base : null;
        // An element without a size is drawn at 20; keep it that way.
        this.fontSize = base ? (base.fs ?? 20) : style.fontSize;
        // An existing text keeps its look; new text takes the style's.
        this.ff = base ? base.ff : style.fontFamily === 'hand' ? undefined : style.fontFamily;
        this.ta = base ? base.ta : style.textAlign === 'left' ? undefined : style.textAlign;
        this.color = base?.c ?? style.color;
        // Put the first line's centre where the user tapped.
        this.at = base
            ? { x: base.x, y: base.y }
            : { x: at!.x, y: at!.y - (this.fontSize * LINE_HEIGHT) / 2 };

        const ta = document.createElement('textarea');
        ta.value = base?.txt ?? '';
        ta.wrap = this.note ? 'soft' : 'off';
        ta.spellcheck = false;
        ta.setAttribute('autocapitalize', 'off');
        ta.setAttribute('aria-label', 'Text');
        ta.style.cssText =
            'position:absolute;margin:0;padding:0;border:0;outline:1px dashed #4c6ef5;' +
            'background:transparent;resize:none;overflow:hidden;box-sizing:border-box;' +
            `white-space:${this.note ? 'pre-wrap' : 'pre'};z-index:2;min-width:4px;`;
        ta.addEventListener('input', () => {
            this.layout();
            this.share();
        });
        ta.addEventListener('blur', () => this.commit());
        ta.addEventListener('keydown', (e) => {
            // Keep board shortcuts (Delete, tool keys, undo) out of typing.
            e.stopPropagation();
            if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
                e.preventDefault();
                this.commit();
            }
        });
        this.area = ta;
        this.host.root.appendChild(ta);
        if (base) this.host.hide(base.id);
        this.layout();
        // Focus synchronously: iOS only shows the keyboard inside the gesture.
        ta.focus({ preventScroll: true });
        if (base) ta.select();
    }

    /** Font, size or alignment changed while typing (the style panel). */
    restyle(patch: { fs?: number; ff?: Element['ff']; ta?: Element['ta'] }): void {
        if (!this.area) return;
        if (patch.fs !== undefined) this.fontSize = patch.fs;
        if ('ff' in patch) this.ff = patch.ff;
        if ('ta' in patch) this.ta = patch.ta;
        this.layout();
        this.share();
        this.area.focus({ preventScroll: true });
    }

    private family(): string | undefined {
        return elementFont(this.ff, this.host.fontFamily());
    }

    /** Follows the camera. */
    layout = (): void => {
        const ta = this.area;
        if (!ta) return;
        const cam = this.host.camera();
        const p = sceneToScreen(cam, this.at);
        const size = this.fontSize * cam.zoom;
        ta.style.left = `${p.x}px`;
        ta.style.top = `${p.y}px`;
        ta.style.font = textFont(size, this.family());
        ta.style.lineHeight = String(LINE_HEIGHT);
        ta.style.textAlign = this.ta ?? 'left';
        if (this.note) {
            // Cover the note: same paper, same padding, text wraps inside.
            const note = this.note;
            ta.style.color = NOTE_TEXT;
            ta.style.background = note.fill ?? '#ffec99';
            ta.style.borderRadius = `${Math.min(8, note.w / 8) * cam.zoom}px`;
            ta.style.padding = `${NOTE_PADDING * cam.zoom}px`;
            ta.style.width = `${note.w * cam.zoom}px`;
            ta.style.height = '1px';
            ta.style.height = `${Math.max(note.h * cam.zoom, ta.scrollHeight)}px`;
            return;
        }
        ta.style.color = inkColor(this.color, this.host.theme());
        // Lines align within the text's own width, as on the canvas; the
        // caret's room goes past the end, outside that width.
        ta.style.paddingRight = '0px';
        ta.style.width = '1px';
        ta.style.height = '1px';
        const w = ta.scrollWidth;
        if (this.ta) ta.style.paddingRight = `${size}px`;
        ta.style.width = `${w + size}px`;
        ta.style.height = `${ta.scrollHeight}px`;
    };

    /** Sends the text as it stands to collaborators, as a live preview. */
    private share(): void {
        const ta = this.area;
        if (!ta) return;
        const el = this.build(ta.value.replace(/\s+$/, ''));
        // Empty new text has nothing to show; an emptied existing element
        // shows as empty text, so its old content doesn't linger.
        const shown = el ?? (this.base ? { ...this.base, txt: '' } : null);
        if (!shown && !this.shared) return;
        this.shared = shown !== null;
        this.host.emitLive({ kind: 'shape', el: shown && { z: 0, v: 0, by: '', ...shown, id: this.id } });
    }

    /** The element as saved with this text; null when there is nothing to save. */
    private build(txt: string): (ElementInit & { id: string }) | null {
        const note = this.note;
        if (note) {
            // The note grows to fit its text; it never shrinks under the user.
            const lines = wrapText(txt, this.fontSize, note.w - NOTE_PADDING * 2, this.family());
            const needed = lines.length * this.fontSize * LINE_HEIGHT + NOTE_PADDING * 2;
            return withText({ ...note, txt, fs: this.fontSize, h: Math.max(note.h, Math.ceil(needed)) }, this.ff, this.ta);
        }
        if (!txt) return null;
        const base = this.base;
        const { w, h } = measureText(txt, this.fontSize, this.family());
        return withText({
            ...(base ?? {}),
            id: this.id,
            t: 'text',
            x: round1(this.at.x),
            y: round1(this.at.y),
            w,
            h,
            txt,
            fs: this.fontSize,
            c: this.color,
            sw: base?.sw ?? 1,
        }, this.ff, this.ta);
    }

    /** Saves and closes. Empty text deletes the element. */
    commit(): void {
        const ta = this.area;
        if (!ta) return;
        this.area = null;
        const txt = ta.value.replace(/\s+$/, '');
        const base = this.base;
        this.base = null;
        // Removing a focused textarea drops focus to <body>, which would cut
        // the board off from its keyboard shortcuts.
        const hadFocus = document.activeElement === ta;
        ta.remove();
        if (hadFocus) this.host.root.focus({ preventScroll: true });
        this.host.hide(null);

        const el = this.build(txt);
        const note = this.note;
        this.note = null;
        const unchanged =
            (base?.txt ?? '') === txt &&
            (!base || ((base.fs ?? 20) === el?.fs && base.ff === el?.ff && base.ta === el?.ta));
        let saved = false;
        if (el && !unchanged) {
            this.host.history.commit([el]);
            saved = true;
        } else if (!el && base && !note) {
            this.host.history.commit([], [base.id]);
            saved = true;
        }
        // A save replaces the preview on collaborators' screens when it
        // arrives; without one, take the preview down now.
        if (this.shared && !saved) this.host.emitLive({ kind: 'shape', el: null });
        this.shared = false;
    }
}

/** Sets or clears the font and alignment fields (defaults are left out). */
function withText<T extends ElementInit>(el: T, ff: Element['ff'], ta: Element['ta']): T {
    const out = { ...el };
    if (ff) out.ff = ff;
    else delete out.ff;
    if (ta) out.ta = ta;
    else delete out.ta;
    return out;
}
