import { describe, expect, it, vi } from 'vitest';
import { exportSVG } from '../src/export';
import { fromExcalidraw } from '../src/excalidraw';
import { decodeElement, decodeScene, encodeScene } from '../src/model/codec';
import { hitTest } from '../src/model/geometry';
import { decodeElementBinary, encodeElementBinary } from '../src/protocol/element';
import type { Element } from '../src/types';
import {
    ImageCache,
    formatVideoSrc,
    isVideo,
    parseVideoSrc,
    parseVideoUrl,
    playableVideoAt,
    videoAt,
    videoAtPlayButton,
    contentVideoAt,
    coversVideo,
    videoEmbedUrl,
    videoThumbnailUrl,
} from '../src/video';
import { decodeElementBinary as decodeV015 } from './helpers/element-v0.1.5';

const video = (vid: string, over: Partial<Element> = {}): Element => ({
    id: 'v1',
    t: 'rect',
    x: 100,
    y: 50,
    w: 480,
    h: 270,
    c: '#1e1e1e',
    fill: '#1e1e1e',
    sw: 1,
    z: 3,
    v: 7,
    by: 'abc',
    vid,
    ...over,
});

describe('parseVideoUrl', () => {
    it.each([
        ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'youtube:dQw4w9WgXcQ'],
        ['https://youtube.com/watch?v=dQw4w9WgXcQ&list=PL123&t=90', 'youtube:dQw4w9WgXcQ:90'],
        ['https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=1m30s', 'youtube:dQw4w9WgXcQ:90'],
        ['https://youtu.be/dQw4w9WgXcQ?t=1h2m3s', 'youtube:dQw4w9WgXcQ:3723'],
        ['youtu.be/dQw4w9WgXcQ', 'youtube:dQw4w9WgXcQ'],
        ['https://www.youtube.com/embed/dQw4w9WgXcQ?start=12', 'youtube:dQw4w9WgXcQ:12'],
        ['https://www.youtube.com/shorts/dQw4w9WgXcQ', 'youtube:dQw4w9WgXcQ'],
        ['https://www.youtube.com/live/dQw4w9WgXcQ?si=x', 'youtube:dQw4w9WgXcQ'],
        ['https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ', 'youtube:dQw4w9WgXcQ'],
        ['  https://vimeo.com/76979871  ', 'vimeo:76979871'],
        ['https://vimeo.com/76979871/a1b2c3d4e5', 'vimeo:76979871:a1b2c3d4e5'],
        ['https://vimeo.com/channels/staffpicks/76979871', 'vimeo:76979871'],
        ['https://player.vimeo.com/video/76979871?h=a1b2c3d4e5', 'vimeo:76979871:a1b2c3d4e5'],
    ])('%s', (url, vid) => {
        expect(parseVideoUrl(url)).toBe(vid);
    });

    it.each([
        '',
        'hello world',
        'https://www.youtube.com/watch?v=short',
        'https://www.youtube.com/watch?v=dQw4w9WgXcQ"><script>',
        'https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ',
        'https://evil.example/youtube.com/watch?v=dQw4w9WgXcQ',
        'https://user:pw@youtube.com/watch?v=dQw4w9WgXcQ',
        'https://youtube.com:8443/watch?v=dQw4w9WgXcQ',
        'javascript:alert(1)//youtube.com/watch?v=dQw4w9WgXcQ',
        'data:text/html,youtube.com',
        'https://player.vimeo.com/other/76979871',
        'https://vimeo.com/about',
        'https://example.com/video.mp4',
    ])('rejects %s', (text) => {
        expect(parseVideoUrl(text)).toBeNull();
    });
});

describe('video sources', () => {
    it('parses and formats every kind', () => {
        for (const vid of [
            'youtube:dQw4w9WgXcQ',
            'youtube:dQw4w9WgXcQ:90',
            'vimeo:76979871',
            'vimeo:76979871:a1b2c3d4e5',
        ]) {
            const src = parseVideoSrc(vid);
            expect(src).not.toBeNull();
            expect(formatVideoSrc(src!)).toBe(vid);
        }
    });

    it.each([
        'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        'youtube:dQw4w9WgXcQ:90:1',
        'youtube:bad',
        'youtube:dQw4w9WgXcQ:abc',
        'vimeo:abc',
        'vimeo:1:NOTHEX',
        // Uploaded files are not a source: only content videos play.
        'file:session-1_video_123_clip.mp4',
        'iframe:anything',
        'x'.repeat(600),
    ])('rejects %s', (vid) => {
        expect(parseVideoSrc(vid)).toBeNull();
    });

    it('builds embed URLs only from parsed ids, on the privacy-enhanced hosts', () => {
        expect(videoEmbedUrl(parseVideoSrc('youtube:dQw4w9WgXcQ:90')!)).toBe(
            'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&playsinline=1&rel=0&start=90',
        );
        expect(videoEmbedUrl(parseVideoSrc('vimeo:76979871:a1b2c3d4e5')!)).toBe(
            'https://player.vimeo.com/video/76979871?autoplay=1&dnt=1&h=a1b2c3d4e5',
        );
        expect(videoThumbnailUrl(parseVideoSrc('youtube:dQw4w9WgXcQ')!)).toBe(
            'https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg',
        );
        expect(videoThumbnailUrl(parseVideoSrc('vimeo:76979871')!)).toBeNull();
    });
});

describe('video elements in storage and on the wire', () => {
    it('round-trips through JSON scenes', () => {
        const el = video('youtube:dQw4w9WgXcQ');
        const [back] = decodeScene(JSON.parse(JSON.stringify(encodeScene([el]))));
        expect(back).toEqual(el);
    });

    it('keeps `vid` only on boxes; drops malformed values but keeps the box', () => {
        expect(decodeElement({ ...video('vimeo:1'), t: 'ellipse' })!.vid).toBeUndefined();
        for (const vid of ['x'.repeat(600), 42, '', 'a b', 'é'.repeat(400)]) {
            const el = decodeElement({ ...video('vimeo:1'), vid });
            expect(el).not.toBeNull();
            expect(el!.vid).toBeUndefined();
        }
        // A source a later version may add survives, so edits here keep it.
        expect(decodeElement(video('dailymotion:x8abc'))!.vid).toBe('dailymotion:x8abc');
    });

    it('drops a bad binary `vid` instead of failing the element', () => {
        for (const vid of ['x'.repeat(600), 'é'.repeat(400), 'a b']) {
            const back = decodeElementBinary(encodeElementBinary(video(vid)));
            expect(back.vid).toBeUndefined();
            expect(back.t).toBe('rect');
        }
        expect(decodeElementBinary(encodeElementBinary(video('youtube:bad'))).vid).toBe('youtube:bad');
        expect(decodeElementBinary(encodeElementBinary(video('vimeo:1', { t: 'ellipse' }))).vid).toBeUndefined();
    });

    it('round-trips through the binary format', () => {
        const el = video('youtube:dQw4w9WgXcQ:42');
        expect(decodeElementBinary(encodeElementBinary(el))).toEqual(el);
        const plain = video('vimeo:1');
        delete plain.vid;
        expect(decodeElementBinary(encodeElementBinary(plain))).toEqual(plain);
    });

    it('stays readable by v0.1.5 clients, as a dark box', () => {
        const el = video('youtube:dQw4w9WgXcQ:90');
        const old = decodeV015(encodeElementBinary(el));
        const { vid: _vid, ...rest } = el;
        expect(old).toEqual(rest);
        // Why a video is not a new element type: old readers reject those,
        // and one rejected element fails the whole board download.
        const bytes = encodeElementBinary(el);
        const typeAt = 1 + 2 + 1 + 1 + 3; // id 'v1', v 7, by 'abc'
        expect(bytes[typeAt]).toBe(3); // 'rect'
        bytes[typeAt] = 7;
        expect(() => decodeV015(bytes)).toThrow('Unknown element type');
    });
});

describe('video geometry', () => {
    const el = video('youtube:dQw4w9WgXcQ');
    const centre = { x: el.x + el.w / 2, y: el.y + el.h / 2 };

    it('erases only at the edge, but selects anywhere inside', () => {
        expect(hitTest(el, centre, 2, 'stroke')).toBe(false);
        expect(hitTest(el, { x: el.x, y: centre.y }, 2, 'stroke')).toBe(true);
        expect(hitTest(el, centre, 2, 'area')).toBe(true);
        // A filled plain box still erases from inside.
        const box = { ...el };
        delete box.vid;
        expect(hitTest(box, centre, 2, 'stroke')).toBe(true);
    });

    it('finds the play button with a finger-sized target when zoomed out', () => {
        const near = { x: centre.x + 30, y: centre.y };
        expect(videoAtPlayButton([el], centre, 1)?.id).toBe('v1');
        expect(videoAtPlayButton([el], { x: el.x + 5, y: el.y + 5 }, 1)).toBeNull();
        // 22 px on screen at 0.25 zoom is 88 scene units.
        expect(videoAtPlayButton([el], { x: centre.x + 80, y: centre.y }, 0.25)?.id).toBe('v1');
        expect(videoAtPlayButton([el], near, 1)?.id).toBe('v1');
        expect(videoAt([el], { x: el.x + 5, y: el.y + 5 })?.id).toBe('v1');
        expect(isVideo({ ...el, t: 'ellipse' })).toBe(false);
    });

    it('does not play a video through something drawn over its play button', () => {
        const note: Element = {
            id: 'n1',
            t: 'note',
            x: centre.x - 50,
            y: centre.y - 50,
            w: 100,
            h: 100,
            c: '#1e1e1e',
            fill: '#ffec99',
            sw: 1,
            z: 9,
            v: 1,
            by: 'abc',
        };
        expect(playableVideoAt([el], centre, 1, 5)?.id).toBe('v1');
        expect(playableVideoAt([el, note], centre, 1, 5)).toBeNull();
        // The note under the video doesn't matter.
        expect(playableVideoAt([note, el], centre, 1, 5)?.id).toBe('v1');
        // Another video over the play button hides it too.
        const other = { ...el, id: 'v2', x: el.x + 100, z: 10 };
        expect(playableVideoAt([el, other], centre, 1, 5)).toBeNull();
        const beside = { ...el, id: 'v3', x: el.x + el.w * 0.6, y: el.y + el.h * 0.6, z: 10 };
        expect(playableVideoAt([el, beside], centre, 1, 5)?.id).toBe('v1');
    });

    it('still plays inside an outline drawn around it, but not under a filled shape', () => {
        const frame: Element = {
            id: 'r1',
            t: 'rect',
            x: el.x - 20,
            y: el.y - 20,
            w: el.w + 40,
            h: el.h + 40,
            c: '#e03131',
            sw: 2,
            z: 9,
            v: 1,
            by: 'abc',
        };
        expect(coversVideo(frame, centre, 5)).toBe(false);
        expect(playableVideoAt([el, frame], centre, 1, 5)?.id).toBe('v1');
        const filled = { ...frame, fill: '#e03131' };
        expect(coversVideo(filled, centre, 5)).toBe(true);
        expect(playableVideoAt([el, filled], centre, 1, 5)).toBeNull();
    });
});

describe('importing and exporting videos', () => {
    it('turns old Excalidraw YouTube embeds into video boxes and drops other embeds', () => {
        const scene = fromExcalidraw({
            elements: [
                {
                    id: 'e1',
                    type: 'embeddable',
                    x: 10,
                    y: 20,
                    width: 560,
                    height: 315,
                    link: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
                },
                { id: 'e2', type: 'embeddable', x: 0, y: 0, width: 10, height: 10, link: 'https://example.com' },
            ],
        });
        const els = decodeScene(scene);
        expect(els).toHaveLength(1);
        expect(els[0]).toMatchObject({ t: 'rect', vid: 'youtube:dQw4w9WgXcQ', w: 560, h: 315 });
    });

    it('exports a placeholder, never a player or a link', () => {
        const svg = exportSVG([video('youtube:dQw4w9WgXcQ')]);
        expect(svg).toContain('<circle');
        expect(svg).not.toMatch(/iframe|youtube|https?:\/\/(?!www\.w3\.org)/);
    });
});

describe('thumbnail cache', () => {
    it('loads each URL once, shares one redraw, and never thrashes past its cap', async () => {
        vi.useFakeTimers();
        let created = 0;
        class FakeImage {
            src = '';
            crossOrigin = '';
            referrerPolicy = '';
            constructor() {
                created++;
            }
            decode() {
                return Promise.resolve();
            }
        }
        vi.stubGlobal('Image', FakeImage);
        vi.stubGlobal('window', globalThis);
        let redraws = 0;
        const cache = new ImageCache(() => redraws++);
        const urls = Array.from({ length: 80 }, (_, i) => `https://i.ytimg.com/vi/${i}/mqdefault.jpg`);
        for (let frame = 0; frame < 5; frame++) {
            urls.forEach((u) => cache.get(u));
            await Promise.resolve();
            await vi.advanceTimersByTimeAsync(150);
        }
        expect(created).toBe(64);
        expect(redraws).toBe(1);
        expect(cache.get(urls[0])).not.toBeNull();
        expect(cache.get(urls[79])).toBeNull();
        cache.destroy();
        expect(cache.get(urls[0])).toBeNull();
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });
});

describe('content videos', () => {
    const boxes = [
        { key: 'content:0', x: 0, y: 0, w: 854, h: 480 },
        { key: 'content:1', x: 0, y: 600, w: 854, h: 480 },
    ];

    it('finds the video under a point, anywhere on its box', () => {
        expect(contentVideoAt(boxes, { x: 10, y: 10 })?.key).toBe('content:0');
        expect(contentVideoAt(boxes, { x: 853, y: 1079 })?.key).toBe('content:1');
        expect(contentVideoAt(boxes, { x: 400, y: 540 })).toBeNull();
        expect(contentVideoAt(boxes, { x: -1, y: 10 })).toBeNull();
    });

    it('ignores boxes that are not laid out', () => {
        expect(contentVideoAt([{ x: 0, y: 0, w: 0, h: 0 }], { x: 0, y: 0 })).toBeNull();
    });

    it('accepts the embed links lesson content uses, and nothing else', () => {
        expect(parseVideoUrl('https://www.youtube.com/embed/BF7LdXLyHCM')).toBe('youtube:BF7LdXLyHCM');
        expect(parseVideoUrl('https://player.vimeo.com/video/76979871')).toBe('vimeo:76979871');
        expect(parseVideoUrl('https://evil.example/embed/BF7LdXLyHCM')).toBeNull();
        expect(parseVideoUrl('javascript:alert(1)')).toBeNull();
        // Playlists and channel streams can't be played from an id alone.
        expect(parseVideoUrl('https://www.youtube.com/embed/videoseries?list=PL123')).toBeNull();
        expect(parseVideoUrl('https://www.youtube.com/embed/live_stream?channel=UC1')).toBeNull();
    });
});
