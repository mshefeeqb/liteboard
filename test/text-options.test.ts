import { describe, expect, it } from 'vitest';
import { exportSVG } from '../src/export';
import { fromExcalidraw } from '../src/excalidraw';
import { decodeElement, decodeScene, encodeScene } from '../src/model/codec';
import { decodeElementBinary, encodeElementBinary } from '../src/protocol/element';
import { alignAnchor, elementFont, MONO_FONT, SANS_FONT } from '../src/render/draw';
import type { Element } from '../src/types';
import { textFields } from '../src/whiteboard';
import { decodeElementBinary as decodeV015 } from './helpers/element-v0.1.5';
import { decodeElementBinary as decodeVideoEra } from './helpers/element-video';

const text = (extra: Partial<Element> = {}): Element => ({
    id: 't1',
    t: 'text',
    x: 10,
    y: 20,
    w: 120,
    h: 50,
    c: '#1e1e1e',
    sw: 1,
    txt: 'Hello\nworld',
    fs: 28,
    z: 3,
    v: 7,
    by: 'abc',
    ...extra,
});

describe('text options in storage and on the wire', () => {
    it('round-trip through JSON scenes and the binary format', () => {
        for (const el of [
            text({ ff: 'mono', ta: 'center' }),
            text({ ff: 'sans' }),
            text({ ta: 'right' }),
            text({ t: 'note', fill: '#ffec99', ff: 'sans', ta: 'center' }),
            text(),
        ]) {
            expect(decodeScene(JSON.parse(JSON.stringify(encodeScene([el]))))).toEqual([el]);
            expect(decodeElementBinary(encodeElementBinary(el))).toEqual(el);
        }
    });

    it('keeps a video and text options apart (both trail the element)', () => {
        const box: Element = { ...text({ t: 'rect' }), txt: undefined, vid: 'youtube:dQw4w9WgXcQ' };
        delete box.txt;
        expect(decodeElementBinary(encodeElementBinary(box))).toEqual(box);
    });

    it('drops unknown values instead of failing the element', () => {
        const el = decodeElement({ ...text(), ff: 'comic', ta: 'justify' });
        expect(el).not.toBeNull();
        expect(el!.ff).toBeUndefined();
        expect(el!.ta).toBeUndefined();
        // Only text and notes carry them.
        const rect = decodeElement({ ...text({ t: 'rect' }), ff: 'mono', ta: 'right' });
        expect(rect!.ff).toBeUndefined();
        expect(rect!.ta).toBeUndefined();
        const bin = decodeElementBinary(encodeElementBinary({ ...text({ t: 'rect' }), ff: 'mono', ta: 'right' }));
        expect(bin.ff).toBeUndefined();
        expect(bin.ta).toBeUndefined();
    });

    it('reads a later font code as the default font', () => {
        const bytes = encodeElementBinary(text({ ff: 'mono' }));
        // ext flags (1 = font), then the font code: the last byte.
        expect(bytes[bytes.length - 1]).toBe(2);
        bytes[bytes.length - 1] = 9;
        const back = decodeElementBinary(bytes);
        expect(back.ff).toBeUndefined();
        expect(back.txt).toBe('Hello\nworld');
    });

    it('stays readable by v0.1.5 clients and by the video-era reader', () => {
        const el = text({ t: 'note', fill: '#ffec99', ff: 'mono', ta: 'right' });
        const { ff: _ff, ta: _ta, ...plain } = el;
        expect(decodeV015(encodeElementBinary(el))).toEqual(plain);
        expect(decodeVideoEra(encodeElementBinary(el))).toEqual(plain);
        const video: Element = { ...text({ t: 'rect' }), vid: 'vimeo:76979871' };
        delete video.txt;
        delete video.fs;
        expect(decodeVideoEra(encodeElementBinary(video))).toEqual(video);
    });
});

describe('text options when drawing and exporting', () => {
    it('uses system fonts for Normal and Code, the board font for hand-drawn', () => {
        expect(elementFont('sans', 'Excalifont')).toBe(SANS_FONT);
        expect(elementFont('mono', 'Excalifont')).toBe(MONO_FONT);
        expect(elementFont(undefined, 'Excalifont')).toBe('Excalifont');
        expect(MONO_FONT).toMatch(/monospace$/);
    });

    it('anchors lines at the start, middle or end of the box', () => {
        expect(alignAnchor(undefined, 200)).toBe(0);
        expect(alignAnchor('center', 200)).toBe(100);
        expect(alignAnchor('right', 200)).toBe(200);
    });

    it('exports SVG text with its own font and anchor', () => {
        const svg = exportSVG([text({ ff: 'mono', ta: 'center' })], { fontFamily: 'Excalifont' });
        expect(svg).toContain('text-anchor="middle"');
        expect(svg).toContain('x="70"'); // 10 + 120 / 2
        expect(svg).toContain('monospace');
        const plain = exportSVG([text()], { fontFamily: 'Excalifont' });
        expect(plain).not.toContain('text-anchor');
        expect(plain).toContain('font-family="Excalifont"');
    });

    it('writes only non-default options onto new elements', () => {
        expect(textFields({ fontFamily: 'hand', textAlign: 'left' })).toEqual({});
        expect(textFields({ fontFamily: 'mono', textAlign: 'right' })).toEqual({ ff: 'mono', ta: 'right' });
    });
});

describe('importing Excalidraw text', () => {
    const scene = (extra: Record<string, unknown>) => ({
        type: 'excalidraw',
        elements: [
            {
                id: 'x1',
                type: 'text',
                x: 0,
                y: 0,
                width: 100,
                height: 25,
                text: 'Hi',
                fontSize: 36,
                ...extra,
            },
        ],
    });

    it('maps font family, size and alignment', () => {
        const [a] = decodeScene(fromExcalidraw(scene({ fontFamily: 3, textAlign: 'center' })));
        expect(a).toMatchObject({ fs: 36, ff: 'mono', ta: 'center' });
        const [b] = decodeScene(fromExcalidraw(scene({ fontFamily: 6, textAlign: 'right' })));
        expect(b).toMatchObject({ ff: 'sans', ta: 'right' });
        const [c] = decodeScene(fromExcalidraw(scene({ fontFamily: 5, textAlign: 'left' })));
        expect(c.ff).toBeUndefined();
        expect(c.ta).toBeUndefined();
    });
});
