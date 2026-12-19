import { describe, expect, it } from 'vitest';
import {
    checkEmbedLink,
    embedAllow,
    embedDetail,
    embedLabel,
    embedOpenUrl,
    embedSandbox,
    embedUrl,
    EMBED_FRAME_ORIGINS,
    formatEmbedSrc,
    parseEmbedSrc,
    parseEmbedUrl,
} from '../src/embed';
import { exportSVG } from '../src/export';
import { fromExcalidraw } from '../src/excalidraw';
import { decodeScene, encodeScene } from '../src/model/codec';
import { History } from '../src/model/history';
import { Store } from '../src/model/store';
import {
    decodeElementBinary,
    encodeElementBinary,
} from '../src/protocol/element';
import { embedTool, EMBED_TAP_SIZE } from '../src/tools/embed';
import type { ToolContext, ToolPointer } from '../src/tools/types';
import type { Element } from '../src/types';
import { parseVideoSrc, storableVideoSrc } from '../src/video';
import { VIDEO_SANDBOX } from '../src/video-player';
import { decodeElementBinary as decodeV015 } from './helpers/element-v0.1.5';

const box = (vid: string, over: Partial<Element> = {}): Element => ({
    id: 'e1',
    t: 'rect',
    x: 10,
    y: 20,
    w: 480,
    h: 270,
    c: '#1e1e1e',
    fill: '#1e1e1e',
    sw: 1,
    z: 2,
    v: 5,
    by: 'abc',
    vid,
    ...over,
});

const DOC = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcd';
const PUB = '2PACX-1vRabcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJ_-klmnop';

describe('checkEmbedLink: the trusted list', () => {
    it.each([
        // Videos, as before.
        [
            'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=90',
            'youtube:dQw4w9WgXcQ:90',
        ],
        ['https://vimeo.com/76979871', 'vimeo:76979871'],
        // Google: share, edit, view, preview and published links.
        [
            `https://docs.google.com/document/d/${DOC}/edit?usp=sharing`,
            `gdoc:${DOC}`,
        ],
        [`https://docs.google.com/document/d/e/${PUB}/pub`, `gdoc:${PUB}:pub`],
        [
            `https://docs.google.com/presentation/d/${DOC}/edit#slide=id.p`,
            `gslides:${DOC}`,
        ],
        [
            `https://docs.google.com/presentation/d/e/${PUB}/embed?start=false`,
            `gslides:${PUB}:pub`,
        ],
        [
            `https://docs.google.com/u/1/presentation/d/${DOC}/preview`,
            `gslides:${DOC}`,
        ],
        [
            `https://docs.google.com/a/school.example/spreadsheets/d/${DOC}/edit`,
            `gsheet:${DOC}`,
        ],
        [
            `https://docs.google.com/spreadsheets/d/e/${PUB}/pubhtml`,
            `gsheet:${PUB}:pub`,
        ],
        [
            `https://docs.google.com/forms/d/e/${PUB}/viewform?usp=sf_link`,
            `gform:${PUB}:pub`,
        ],
        [`https://docs.google.com/forms/d/${DOC}/edit`, `gform:${DOC}`],
        [
            `https://drive.google.com/file/d/${DOC}/view?usp=drive_link`,
            `gdrive:${DOC}`,
        ],
        [`https://drive.google.com/open?id=${DOC}`, `gdrive:${DOC}`],
        [`docs.google.com/file/d/${DOC}/edit`, `gdrive:${DOC}`],
        // Maths and science.
        ['https://www.desmos.com/calculator/zukjgk9iry', 'desmos:zukjgk9iry'],
        ['desmos.com/calculator/zukjgk9iry?lang=en', 'desmos:zukjgk9iry'],
        ['https://www.geogebra.org/m/jqqgy3vy', 'geogebra:jqqgy3vy'],
        [
            'https://www.geogebra.org/material/iframe/id/jqqgy3vy/width/800',
            'geogebra:jqqgy3vy',
        ],
        ['https://geogebra.org/calculator/AbC123xy', 'geogebra:AbC123xy'],
        [
            'https://phet.colorado.edu/sims/html/balancing-act/latest/balancing-act_en.html',
            'phet:balancing-act:en',
        ],
        [
            'https://phet.colorado.edu/sims/html/build-an-atom/1.8.4/build-an-atom_pt_BR.html',
            'phet:build-an-atom:pt_BR',
        ],
        [
            'https://phet.colorado.edu/en/simulations/projectile-motion',
            'phet:projectile-motion:en',
        ],
        // Wikipedia: desktop and mobile, any language, titles re-encoded.
        [
            'https://en.wikipedia.org/wiki/Photosynthesis',
            'wikipedia:en:Photosynthesis',
        ],
        [
            'https://en.m.wikipedia.org/wiki/Pythagorean_theorem#Proofs',
            'wikipedia:en:Pythagorean_theorem',
        ],
        [
            'https://hi.wikipedia.org/wiki/%E0%A4%AD%E0%A4%BE%E0%A4%B0%E0%A4%A4',
            'wikipedia:hi:%E0%A4%AD%E0%A4%BE%E0%A4%B0%E0%A4%A4',
        ],
        [
            'https://en.wikipedia.org/wiki/Mission:_Impossible/Music',
            'wikipedia:en:Mission%3A_Impossible/Music',
        ],
        ['https://en.wikipedia.org/wiki/AC/DC', 'wikipedia:en:AC/DC'],
        ['https://simple.wikipedia.org/wiki/Moon', 'wikipedia:simple:Moon'],
        [
            'https://zh-min-nan.wikipedia.org/wiki/Tâi-oân',
            'wikipedia:zh-min-nan:T%C3%A2i-o%C3%A2n',
        ],
    ])('%s', (link, vid) => {
        expect(checkEmbedLink(link)).toEqual({ vid });
        expect(parseEmbedUrl(link)).toBe(vid);
        // Every accepted link round-trips through the stored form.
        const src = parseEmbedSrc(vid);
        expect(src).not.toBeNull();
        expect(formatEmbedSrc(src!)).toBe(vid);
    });

    it.each([
        // Other sites, and lookalikes of trusted ones.
        'https://example.com/page',
        'https://docs.google.com.evil.example/document/d/' + DOC + '/edit',
        'https://evil.example/docs.google.com/document/d/' + DOC + '/edit',
        'https://docs-google.com/document/d/' + DOC + '/edit',
        'https://docs.google.co/document/d/' + DOC + '/edit',
        'https://docs.google.com./document/d/' + DOC + '/edit',
        'https://sites.google.com/view/whatever',
        'https://wikipedia.org.evil.example/wiki/Moon',
        'https://en.wikipedia.org.evil.example/wiki/Moon',
        'https://enwikipedia.org/wiki/Moon',
        'https://www.wikipedia.org/wiki/Moon',
        'https://desmos.com.evil.example/calculator/zukjgk9iry',
        'https://phet.colorado.edu.evil.example/sims/html/a/latest/a_en.html',
        'https://xn--dcs-google-xyz.com/document/d/' + DOC,
        // userinfo and ports: the classic way to hide the real host.
        `https://docs.google.com@evil.example/document/d/${DOC}/edit`,
        `https://evil.example@docs.google.com/document/d/${DOC}/edit`,
        `https://user:pw@docs.google.com/document/d/${DOC}/edit`,
        `https://docs.google.com:8443/document/d/${DOC}/edit`,
        // Not web links.
        'javascript:alert(1)//docs.google.com/document/d/x',
        'JaVaScRiPt:alert(document.domain)',
        'data:text/html,<script>alert(1)</script>',
        'file:///etc/passwd',
        'ftp://docs.google.com/document/d/' + DOC,
        'blob:https://docs.google.com/abc',
        '',
        '   ',
        'not a link',
        `https://docs.google.com/document/d/${DOC}/edit with spaces`,
        // Trusted hosts, unusable paths.
        'https://docs.google.com/document/d/short/edit',
        `https://docs.google.com/document/d/${DOC}"><script>/edit`,
        'https://drive.google.com/drive/folders/' + DOC,
        'https://docs.google.com/forms',
        'https://www.desmos.com/calculator',
        'https://www.desmos.com/calculator/zukjgk9iry/extra',
        'https://www.desmos.com/calculator/ZUKJ..%2f',
        'https://www.geogebra.org/classroom/abc',
        'https://phet.colorado.edu/sims/html/a/latest/b_en.html',
        'https://phet.colorado.edu/sims/html/../../evil/latest/evil_en.html',
        'https://phet.colorado.edu/sims/cheerpj/legacy/latest/legacy.html',
        'https://en.wikipedia.org/w/index.php?title=Moon',
        'https://en.wikipedia.org/wiki/',
        'https://en.wikipedia.org/wiki/%E0%A4',
        'https://en.wikipedia.org/wiki/..',
        'https://en.wikipedia.org/wiki/a/../../evil',
        'https://en.wikipedia.org/wiki/%2E%2E',
        'https://en.wikipedia.org/wiki/Tab%09here',
        'https://www.youtube.com/playlist?list=PL123',
        // Not articles: other namespaces, service subdomains, bidi tricks.
        'https://en.wikipedia.org/wiki/Special:UserLogout',
        'https://en.wikipedia.org/wiki/Help:Contents',
        'https://en.wikipedia.org/wiki/User:Someone',
        'https://api.wikipedia.org/wiki/Moon',
        'https://en.wikipedia.org/wiki/Moon%E2%80%AEnoom',
        // PhET catalogue pages, not simulations.
        'https://phet.colorado.edu/en/simulations/filter?subjects=physics',
        'https://phet.colorado.edu/en/simulations/category/math',
        'https://phet.colorado.edu/en/simulations/projectile-motion/extra',
    ])('refuses %s with a message', (link) => {
        const r = checkEmbedLink(link);
        expect(r).toHaveProperty('error');
        expect((r as { error: string }).error.length).toBeGreaterThan(10);
        expect(parseEmbedUrl(link)).toBeNull();
    });

    it('says when a Wikipedia title is too long to store, instead of calling it a bad link', () => {
        const title = encodeURIComponent('മലയാളം'.repeat(12));
        const r = checkEmbedLink(`https://ml.wikipedia.org/wiki/${title}`);
        expect(r).toEqual({ error: expect.stringContaining('too long') });
        // A long but storable one is fine.
        expect(
            checkEmbedLink(
                `https://ml.wikipedia.org/wiki/${encodeURIComponent('മലയാളം'.repeat(4))}`,
            ),
        ).toHaveProperty('vid');
    });

    it('names the trusted sites when a link is from another site', () => {
        expect(checkEmbedLink('https://example.com')).toEqual({
            error: expect.stringContaining('Google Docs'),
        });
        expect(checkEmbedLink('javascript:alert(1)')).toEqual({
            error: expect.stringContaining('https://'),
        });
    });
});

describe('stored embed sources', () => {
    it.each([
        'gdoc:short',
        `gdoc:${DOC}:edit`,
        `gdoc:${DOC}:pub:x`,
        `gdrive:${DOC}:pub`,
        'desmos:UPPER123',
        'desmos:abc',
        'geogebra:a/b',
        'phet:balancing-act',
        'phet:../x:en',
        'phet:balancing-act:en.html',
        'wikipedia:en',
        'wikipedia:en:Moon:extra',
        'wikipedia:www:Moon',
        'wikipedia:en:Moon#x',
        'wikipedia:en:Moon%20Landing', // not canonical: spaces are stored as _
        'wikipedia:en:Special%3AUserLogout',
        'wikipedia:api:Moon',
        'wikipedia:en:..',
        'wikipedia:en:a/../b',
        'wikipedia:EN:Moon',
        'web:https://example.com',
        'iframe:https://evil.example',
        `gdoc:${DOC}\n`,
        `gdoc:${'a'.repeat(600)}`,
        42,
        null,
    ])('rejects %s', (vid) => {
        expect(parseEmbedSrc(vid)).toBeNull();
    });

    it('builds frame URLs only from parsed ids, on one fixed host per kind', () => {
        const cases: [string, string][] = [
            [
                `gdoc:${DOC}`,
                `https://docs.google.com/document/d/${DOC}/preview`,
            ],
            [
                `gdoc:${PUB}:pub`,
                `https://docs.google.com/document/d/e/${PUB}/pub?embedded=true`,
            ],
            [
                `gslides:${DOC}`,
                `https://docs.google.com/presentation/d/${DOC}/preview`,
            ],
            [
                `gslides:${PUB}:pub`,
                `https://docs.google.com/presentation/d/e/${PUB}/embed`,
            ],
            [
                `gsheet:${DOC}`,
                `https://docs.google.com/spreadsheets/d/${DOC}/preview`,
            ],
            [
                `gform:${PUB}:pub`,
                `https://docs.google.com/forms/d/e/${PUB}/viewform?embedded=true`,
            ],
            [`gdrive:${DOC}`, `https://drive.google.com/file/d/${DOC}/preview`],
            [
                'desmos:zukjgk9iry',
                'https://www.desmos.com/calculator/zukjgk9iry?embed',
            ],
            [
                'geogebra:jqqgy3vy',
                'https://www.geogebra.org/material/iframe/id/jqqgy3vy',
            ],
            [
                'phet:balancing-act:en',
                'https://phet.colorado.edu/sims/html/balancing-act/latest/balancing-act_en.html',
            ],
            ['wikipedia:en:AC/DC', 'https://en.wikipedia.org/wiki/AC/DC'],
        ];
        for (const [vid, url] of cases) {
            const src = parseEmbedSrc(vid)!;
            expect(embedUrl(src)).toBe(url);
            const u = new URL(embedUrl(src));
            // The frame stays on a host the CSP list names.
            expect(
                EMBED_FRAME_ORIGINS.some((o) =>
                    o.includes('*')
                        ? u.hostname.endsWith(o.replace('https://*', ''))
                        : o === u.origin,
                ),
            ).toBe(true);
            expect(new URL(embedOpenUrl(src)).protocol).toBe('https:');
            expect(embedLabel(src).length).toBeGreaterThan(0);
        }
        expect(
            embedDetail(parseEmbedSrc('wikipedia:en:Pythagorean_theorem')!),
        ).toBe('Pythagorean theorem');
        expect(embedDetail(parseEmbedSrc('phet:balancing-act:en')!)).toBe(
            'Balancing Act',
        );
    });

    it('gives each kind the smallest sandbox it needs', () => {
        const sandbox = (vid: string) =>
            embedSandbox(parseEmbedSrc(vid)!).split(' ');
        expect(embedSandbox(parseEmbedSrc('youtube:dQw4w9WgXcQ')!)).toBe(
            VIDEO_SANDBOX,
        );
        for (const vid of [
            'desmos:zukjgk9iry',
            'geogebra:jqqgy3vy',
            'phet:a:en',
            'wikipedia:en:Moon',
        ]) {
            expect(sandbox(vid).sort()).toEqual([
                'allow-same-origin',
                'allow-scripts',
            ]);
        }
        expect(sandbox(`gform:${PUB}:pub`)).toContain('allow-forms');
        expect(sandbox(`gdoc:${DOC}`)).not.toContain('allow-forms');
        // Anyone who can draw can add these: links inside a shared Google
        // file must not open unsandboxed tabs.
        for (const vid of [`gdoc:${DOC}`, `gslides:${DOC}`, `gsheet:${DOC}`, `gform:${PUB}:pub`, `gdrive:${DOC}`]) {
            expect(sandbox(vid)).not.toContain('allow-popups');
            expect(sandbox(vid)).not.toContain('allow-popups-to-escape-sandbox');
        }
        for (const vid of [
            `gdoc:${DOC}`,
            `gform:${PUB}:pub`,
            'desmos:zukjgk9iry',
            'youtube:dQw4w9WgXcQ',
        ]) {
            const s = sandbox(vid);
            expect(s).not.toContain('allow-top-navigation');
            expect(s).not.toContain('allow-top-navigation-by-user-activation');
            expect(s).not.toContain('allow-modals');
            expect(s).not.toContain('allow-downloads');
        }
        expect(embedAllow(parseEmbedSrc('wikipedia:en:Moon')!)).toBe('');
        expect(embedAllow(parseEmbedSrc(`gslides:${DOC}`)!)).toBe('fullscreen');
    });
});

describe('embeds in storage, on the wire and on older clients', () => {
    const vids = [
        `gslides:${DOC}`,
        `gform:${PUB}:pub`,
        'desmos:zukjgk9iry',
        'phet:balancing-act:pt_BR',
        'wikipedia:hi:%E0%A4%AD%E0%A4%BE%E0%A4%B0%E0%A4%A4',
    ];

    it('round-trips through JSON scenes and the binary format', () => {
        for (const vid of vids) {
            const el = box(vid);
            expect(
                decodeScene(JSON.parse(JSON.stringify(encodeScene([el])))),
            ).toEqual([el]);
            expect(decodeElementBinary(encodeElementBinary(el))).toEqual(el);
        }
    });

    it('stays loadable on v0.1.6 clients, which draw "Unsupported" and play nothing', () => {
        // v0.1.6 keeps any printable `vid` (storableVideoSrc), and plays only
        // what parseVideoSrc accepts; both are unchanged in this version.
        for (const vid of vids) {
            expect(storableVideoSrc(vid)).toBe(true);
            expect(parseVideoSrc(vid)).toBeNull();
        }
    });

    it('stays loadable on v0.1.5 clients, as a plain dark box', () => {
        const el = box(`gslides:${DOC}`);
        const { vid: _vid, ...rest } = el;
        expect(decodeV015(encodeElementBinary(el))).toEqual(rest);
    });

    it('keeps a newer client’s unknown kind when this client edits the box', () => {
        const el = box('futurekind:abc123');
        expect(parseEmbedSrc(el.vid)).toBeNull();
        const moved = decodeElementBinary(
            encodeElementBinary({ ...el, x: 99 }),
        );
        expect(moved.vid).toBe('futurekind:abc123');
    });
});

describe('importing and exporting embeds', () => {
    it('turns Excalidraw embeds on the trusted list into embed boxes and drops the rest', () => {
        const base = {
            x: 0,
            y: 0,
            width: 400,
            height: 300,
            strokeColor: '#000',
        };
        const scene = fromExcalidraw({
            elements: [
                {
                    ...base,
                    id: 'a',
                    type: 'embeddable',
                    link: `https://docs.google.com/presentation/d/${DOC}/edit`,
                },
                {
                    ...base,
                    id: 'b',
                    type: 'embeddable',
                    link: 'https://www.desmos.com/calculator/zukjgk9iry',
                },
                {
                    ...base,
                    id: 'c',
                    type: 'embeddable',
                    link: 'https://example.com/',
                },
                {
                    ...base,
                    id: 'd',
                    type: 'iframe',
                    link: 'javascript:alert(1)',
                },
            ],
        });
        const els = decodeScene(scene);
        expect(els.map((e) => [e.id, e.vid])).toEqual([
            ['a', `gslides:${DOC}`],
            ['b', 'desmos:zukjgk9iry'],
        ]);
    });

    it('exports a placeholder, never a frame or a link', () => {
        const svg = exportSVG([
            box(`gdoc:${DOC}`),
            box('wikipedia:en:Moon', { id: 'e2', x: 600 }),
        ]);
        expect(svg).not.toContain('iframe');
        expect(svg).not.toContain('google');
        expect(svg).not.toContain('wikipedia');
        expect(svg).not.toContain('href');
    });
});

describe('embed tool', () => {
    function setup(zoom = 1) {
        const store = new Store('t');
        let invalidations = 0;
        const ctx: ToolContext = {
            store,
            history: new History(store),
            style: {} as ToolContext['style'],
            camera: { x: 0, y: 0, zoom },
            theme: 'light',
            fontFamily: undefined,
            pointerType: 'mouse',
            selection: new Set(),
            setSelection() {},
            hide() {},
            unhide() {},
            setCamera() {},
            editText() {},
            invalidate() {
                invalidations++;
            },
            emitLive() {},
            px: (n) => n / zoom,
        };
        const asks: {
            box: { x: number; y: number; w: number; h: number };
            done: () => void;
        }[] = [];
        const tool = embedTool(ctx, (b, done) => asks.push({ box: b, done }));
        const at = (x: number, y: number): ToolPointer => ({
            x,
            y,
            sx: x,
            sy: y,
            pressure: 0.5,
            pointerType: 'mouse',
            shiftKey: false,
        });
        return { tool, asks, at, store, invalidations: () => invalidations };
    }

    it('asks for a link for a dragged box, and adds nothing itself', () => {
        const { tool, asks, at, store } = setup();
        tool.down(at(100, 100));
        tool.move(at(300, 250));
        tool.up(at(400, 280));
        expect(asks.map((a) => a.box)).toEqual([
            { x: 100, y: 100, w: 300, h: 180 },
        ]);
        expect(store.elements()).toEqual([]);
    });

    it('places a 16:9 box, the same size on screen at any zoom, for a tap', () => {
        const { tool, asks, at } = setup(2);
        tool.down(at(500, 500));
        tool.up(at(500, 500));
        const w = EMBED_TAP_SIZE.w / 2;
        const h = EMBED_TAP_SIZE.h / 2;
        expect(asks[0].box).toEqual({ x: 500 - w / 2, y: 500 - h / 2, w, h });
    });

    it('keeps the outline until the dialog closes, and ignores presses meanwhile', () => {
        const { tool, asks, at } = setup();
        tool.down(at(0, 0));
        tool.up(at(0, 0));
        const rects: number[][] = [];
        const c = {
            save() {},
            restore() {},
            setLineDash() {},
            fillRect() {},
            strokeRect(...r: number[]) {
                rects.push(r);
            },
        } as unknown as CanvasRenderingContext2D;
        tool.drawLive!(c);
        expect(rects).toHaveLength(1);
        tool.down(at(50, 50));
        tool.up(at(50, 50));
        expect(asks).toHaveLength(1);
        asks[0].done();
        rects.length = 0;
        tool.drawLive!(c);
        expect(rects).toHaveLength(0);
    });
});
