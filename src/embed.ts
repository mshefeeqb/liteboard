import {
    formatVideoSrc,
    MAX_VIDEO_SRC,
    parseVideoSrc,
    parseVideoUrl,
    type VideoSource,
} from './video';

/**
 * Web embeds: a box on the board that shows a page from a short, fixed list
 * of trusted sites (videos, Google files, maths tools, simulations,
 * Wikipedia). An embed is a video box (a `rect` with a `vid` field) with
 * another kind of source, so clients that predate a kind still load the
 * board and draw a dark "Unsupported" box in its place.
 *
 * `vid` is never a URL. It names a kind and the parsed ids the page needs:
 *
 *   youtube:<id>[:<start>]       vimeo:<id>[:<hash>]
 *   gdoc:<id>[:pub]   gslides:<id>[:pub]   gsheet:<id>[:pub]   gform:<id>[:pub]
 *   gdrive:<id>       desmos:<id>          geogebra:<id>
 *   phet:<sim>:<locale>          wikipedia:<lang>:<percent-encoded title>
 *
 * Frame URLs are rebuilt from those ids on one fixed host per kind, so
 * nothing a collaborator writes can point a frame at another site, add a
 * query, or reach another path on the trusted host.
 */

type GoogleKind = 'gdoc' | 'gslides' | 'gsheet' | 'gform';

export type EmbedSource =
    | VideoSource
    /** `pub`: a "Publish to the web" id (`/d/e/<id>`). */
    | { kind: GoogleKind; id: string; pub?: boolean }
    | { kind: 'gdrive'; id: string }
    | { kind: 'desmos'; id: string }
    | { kind: 'geogebra'; id: string }
    | { kind: 'phet'; sim: string; locale: string }
    /** `title` is percent-encoded (`encodeURIComponent`, spaces as `_`). */
    | { kind: 'wikipedia'; lang: string; title: string };

export type EmbedKind = EmbedSource['kind'];

/**
 * Every origin an embed frame is loaded from, for the host page's CSP
 * `frame-src`. Wikipedia is one origin per language.
 */
export const EMBED_FRAME_ORIGINS: readonly string[] = [
    'https://www.youtube-nocookie.com',
    'https://player.vimeo.com',
    'https://docs.google.com',
    'https://drive.google.com',
    'https://www.desmos.com',
    'https://www.geogebra.org',
    'https://phet.colorado.edu',
    'https://*.wikipedia.org',
];

/** The sites a link may come from, as the paste dialog names them. */
export const EMBED_SITES =
    'YouTube, Vimeo, Google Docs, Slides, Sheets, Forms and Drive, Desmos, GeoGebra, PhET and Wikipedia';

const GOOGLE_ID = /^[A-Za-z0-9_-]{20,160}$/;
const DESMOS_ID = /^[a-z0-9]{6,32}$/;
const GEOGEBRA_ID = /^[A-Za-z0-9]{4,16}$/;
const PHET_SIM = /^[a-z0-9]+(?:-[a-z0-9]+){0,8}$/;
const PHET_LOCALE = /^(?:[a-z]{2,3}(?:_[A-Z]{2})?|all)$/;
/** Language wikis; not www, api or other service subdomains. */
const WIKI_LANG =
    /^(?!(?:www|api|m)$)(?:[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,2}|simple)$/;
/** MediaWiki namespaces (English and canonical names), lower case. */
const WIKI_NAMESPACES = new Set([
    'special',
    'media',
    'user',
    'talk',
    'wikipedia',
    'wp',
    'project',
    'file',
    'image',
    'mediawiki',
    'template',
    'help',
    'category',
    'portal',
    'draft',
    'module',
    'timedtext',
    'gadget',
    'gadget_definition',
    'topic',
    'book',
    'education_program',
]);
/** What `encodeURIComponent` leaves, plus `%` and `/` (subpages). */
const WIKI_TITLE = /^[A-Za-z0-9%_.!~*'()/-]+$/; // length: MAX_VIDEO_SRC

const GOOGLE_KINDS: Record<string, GoogleKind> = {
    document: 'gdoc',
    presentation: 'gslides',
    spreadsheets: 'gsheet',
    forms: 'gform',
};
const GOOGLE_PATHS: Record<GoogleKind, string> = {
    gdoc: 'document',
    gslides: 'presentation',
    gsheet: 'spreadsheets',
    gform: 'forms',
};

function isGoogle(kind: string): kind is GoogleKind {
    return (
        kind === 'gdoc' ||
        kind === 'gslides' ||
        kind === 'gsheet' ||
        kind === 'gform'
    );
}

/** A Wikipedia title as stored: decoded, spaces as `_`, re-encoded. Null if unusable. */
function wikiTitle(raw: string): string | null {
    let title: string;
    try {
        title = decodeURIComponent(raw);
    } catch {
        return null;
    }
    title = title.replace(/ /g, '_').replace(/^_+|_+$/g, '');
    // Control and bidi characters (which could disguise the label).
    if (
        !title ||
        /[\x00-\x1f\x7f\u200e\u200f\u202a-\u202e\u2066-\u2069]/.test(title)
    )
        return null;
    // Articles only: not Special:, User:, Talk: or other namespace pages
    // (article titles may still have a colon: "Mission: Impossible").
    const ns = /^([^:/]+):/.exec(title)?.[1].toLowerCase();
    if (ns && (WIKI_NAMESPACES.has(ns) || ns.endsWith('_talk'))) return null;
    // Subpages keep their `/` (encoded slashes are refused by the servers),
    // but no segment may be `.` or `..`, which would leave /wiki/.
    const segments = title.split('/');
    if (segments.some((seg) => seg === '' || seg === '.' || seg === '..'))
        return null;
    const encoded = segments.map(encodeURIComponent).join('/');
    return WIKI_TITLE.test(encoded) ? encoded : null;
}

/**
 * A stored `vid` as a source this version can show, or null (malformed, or
 * a kind from a newer version).
 */
export function parseEmbedSrc(vid: unknown): EmbedSource | null {
    if (typeof vid !== 'string' || vid.length > MAX_VIDEO_SRC) return null;
    const video = parseVideoSrc(vid);
    if (video) return video;
    const parts = vid.split(':');
    const [kind, a, b] = parts;
    if (parts.length > 3) return null;
    if (isGoogle(kind)) {
        if (!GOOGLE_ID.test(a ?? '')) return null;
        if (b === undefined) return { kind, id: a };
        return b === 'pub' ? { kind, id: a, pub: true } : null;
    }
    if (kind === 'gdrive' || kind === 'desmos' || kind === 'geogebra') {
        if (b !== undefined) return null;
        const re =
            kind === 'gdrive'
                ? GOOGLE_ID
                : kind === 'desmos'
                  ? DESMOS_ID
                  : GEOGEBRA_ID;
        return re.test(a ?? '') ? { kind, id: a } : null;
    }
    if (kind === 'phet') {
        if (a === undefined || b === undefined) return null;
        if (a.length > 64 || !PHET_SIM.test(a) || !PHET_LOCALE.test(b))
            return null;
        return { kind, sim: a, locale: b };
    }
    if (kind === 'wikipedia') {
        if (a === undefined || b === undefined || !WIKI_LANG.test(a))
            return null;
        // Only the canonical encoding: anything else would be a second
        // spelling of the same page, or a path the check above didn't see.
        return wikiTitle(b) === b ? { kind, lang: a, title: b } : null;
    }
    return null;
}

export function formatEmbedSrc(s: EmbedSource): string {
    switch (s.kind) {
        case 'youtube':
        case 'vimeo':
            return formatVideoSrc(s);
        case 'gdoc':
        case 'gslides':
        case 'gsheet':
        case 'gform':
            return s.pub ? `${s.kind}:${s.id}:pub` : `${s.kind}:${s.id}`;
        case 'gdrive':
        case 'desmos':
        case 'geogebra':
            return `${s.kind}:${s.id}`;
        case 'phet':
            return `phet:${s.sim}:${s.locale}`;
        case 'wikipedia':
            return `wikipedia:${s.lang}:${s.title}`;
    }
}

export type EmbedLinkResult = { vid: string } | { error: string };

const NOT_A_LINK = 'Paste a link that starts with https://';
const NOT_TRUSTED = `That site can't be embedded. Links from ${EMBED_SITES} can.`;

/**
 * Checks a pasted link against the trusted list: its `vid`, or a message
 * saying why it can't be embedded.
 */
export function checkEmbedLink(text: string): EmbedLinkResult {
    const raw = text.trim();
    if (!raw) return { error: NOT_A_LINK };
    if (raw.length > 2048 || /\s/.test(raw)) return { error: NOT_A_LINK };
    let url: URL;
    try {
        url = new URL(
            /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`,
        );
    } catch {
        return { error: NOT_A_LINK };
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:')
        return { error: NOT_A_LINK };
    // user:pass@host and ports: never part of a real share link, and the
    // classic way to make a link look like it is on another site.
    if (url.username || url.password || url.port) return { error: NOT_TRUSTED };
    const host = url.hostname.toLowerCase();
    const parts = url.pathname.split('/').filter(Boolean);
    const q = url.searchParams;

    const video = parseVideoUrl(raw);
    if (video) return { vid: video };
    const bare = host.replace(/^(www|m|music)\./, '');
    if (
        [
            'youtube.com',
            'youtube-nocookie.com',
            'youtu.be',
            'vimeo.com',
            'player.vimeo.com',
        ].includes(bare)
    ) {
        return {
            error: 'Use the link of a single video (playlists and channels can’t be embedded).',
        };
    }

    if (host === 'docs.google.com' || host === 'drive.google.com') {
        return googleLink(host, parts, q);
    }
    if (host === 'www.desmos.com' || host === 'desmos.com') {
        if (
            parts[0] === 'calculator' &&
            parts[1] &&
            DESMOS_ID.test(parts[1]) &&
            !parts[2]
        ) {
            return { vid: `desmos:${parts[1]}` };
        }
        return {
            error: 'Use a saved Desmos graph link (desmos.com/calculator/…). Press Share in Desmos to get one.',
        };
    }
    if (host === 'www.geogebra.org' || host === 'geogebra.org') {
        const id = geogebraId(parts);
        if (id) return { vid: `geogebra:${id}` };
        return { error: 'Use a GeoGebra resource link (geogebra.org/m/…).' };
    }
    if (host === 'phet.colorado.edu') {
        const vid = phetLink(parts);
        if (vid) return { vid };
        return {
            error: 'Use the link of an HTML5 PhET simulation (phet.colorado.edu/sims/html/…).',
        };
    }
    const wiki = /^([a-z0-9-]+)(?:\.m)?\.wikipedia\.org$/.exec(host);
    if (wiki) {
        const lang = wiki[1];
        if (WIKI_LANG.test(lang) && parts[0] === 'wiki' && parts.length > 1) {
            const title = wikiTitle(parts.slice(1).join('/'));
            if (title) {
                const vid = `wikipedia:${lang}:${title}`;
                if (vid.length <= MAX_VIDEO_SRC) return { vid };
                return {
                    error: 'This article’s title is too long to embed. Try the English article, or open it in a new tab.',
                };
            }
        }
        return {
            error: 'Use the link of a Wikipedia article (…wikipedia.org/wiki/…).',
        };
    }
    return { error: NOT_TRUSTED };
}

/** A pasted link as a `vid` value, or null when it is not on the trusted list. */
export function parseEmbedUrl(text: string): string | null {
    const r = checkEmbedLink(text);
    return 'vid' in r ? r.vid : null;
}

function googleLink(
    host: string,
    parts: string[],
    q: URLSearchParams,
): EmbedLinkResult {
    const fail = {
        error: 'Use the file’s share link from Google (Share → Copy link). Folders can’t be embedded.',
    };
    let p = parts;
    // Signed-in and Workspace links: /u/1/document/…, /a/school.org/document/…
    if (p[0] === 'u' && /^[0-9]{1,2}$/.test(p[1] ?? '')) p = p.slice(2);
    else if (p[0] === 'a' && p[1]) p = p.slice(2);
    if (p[0] === 'file' && p[1] === 'd') {
        return GOOGLE_ID.test(p[2] ?? '') ? { vid: `gdrive:${p[2]}` } : fail;
    }
    if (host === 'drive.google.com') {
        const id = q.get('id');
        if ((p[0] === 'open' || p[0] === 'uc') && id && GOOGLE_ID.test(id))
            return { vid: `gdrive:${id}` };
        return fail;
    }
    const kind = GOOGLE_KINDS[p[0]];
    if (!kind || p[1] !== 'd') return fail;
    const pub = p[2] === 'e';
    const id = pub ? p[3] : p[2];
    if (!id || !GOOGLE_ID.test(id)) return fail;
    return { vid: pub ? `${kind}:${id}:pub` : `${kind}:${id}` };
}

function geogebraId(parts: string[]): string | null {
    let id: string | undefined;
    if (parts[0] === 'm') id = parts[1];
    else if (
        parts[0] === 'material' &&
        (parts[1] === 'iframe' || parts[1] === 'show') &&
        parts[2] === 'id'
    ) {
        id = parts[3];
    } else if (
        [
            'calculator',
            'graphing',
            'geometry',
            '3d',
            'classic',
            'cas',
            'scientific',
        ].includes(parts[0])
    ) {
        id = parts[1];
    }
    return id && GEOGEBRA_ID.test(id) ? id : null;
}

function phetLink(parts: string[]): string | null {
    // /sims/html/<sim>/<version or latest>/<sim>_<locale>.html
    if (parts[0] === 'sims' && parts[1] === 'html') {
        const sim = parts[2];
        const file = parts[4] ?? '';
        if (
            !sim ||
            sim.length > 64 ||
            !PHET_SIM.test(sim) ||
            parts.length !== 5
        )
            return null;
        if (!file.startsWith(`${sim}_`) || !file.endsWith('.html')) return null;
        const locale = file.slice(sim.length + 1, -5);
        return PHET_LOCALE.test(locale) ? `phet:${sim}:${locale}` : null;
    }
    // The simulation's page: /<locale>/simulations/<sim>
    const i = parts.indexOf('simulations');
    if (i >= 0 && i <= 1 && parts.length === i + 2) {
        const sim = parts[i + 1];
        // The catalogue's own pages, not simulations.
        if (['filter', 'category', 'browse', 'search'].includes(sim))
            return null;
        const locale = i === 1 && PHET_LOCALE.test(parts[0]) ? parts[0] : 'en';
        if (sim.length <= 64 && PHET_SIM.test(sim))
            return `phet:${sim}:${locale}`;
    }
    return null;
}

/** The frame URL, on the kind's fixed host, built only from parsed ids. */
export function embedUrl(s: EmbedSource): string {
    switch (s.kind) {
        case 'youtube': {
            const start = s.start ? `&start=${s.start}` : '';
            return `https://www.youtube-nocookie.com/embed/${s.id}?autoplay=1&playsinline=1&rel=0${start}`;
        }
        case 'vimeo': {
            const hash = s.hash ? `&h=${s.hash}` : '';
            return `https://player.vimeo.com/video/${s.id}?autoplay=1&dnt=1${hash}`;
        }
        case 'gdoc':
            return s.pub
                ? `https://docs.google.com/document/d/e/${s.id}/pub?embedded=true`
                : `https://docs.google.com/document/d/${s.id}/preview`;
        case 'gslides':
            return s.pub
                ? `https://docs.google.com/presentation/d/e/${s.id}/embed`
                : `https://docs.google.com/presentation/d/${s.id}/preview`;
        case 'gsheet':
            return s.pub
                ? `https://docs.google.com/spreadsheets/d/e/${s.id}/pubhtml?widget=true&headers=false`
                : `https://docs.google.com/spreadsheets/d/${s.id}/preview`;
        case 'gform':
            return s.pub
                ? `https://docs.google.com/forms/d/e/${s.id}/viewform?embedded=true`
                : `https://docs.google.com/forms/d/${s.id}/viewform?embedded=true`;
        case 'gdrive':
            return `https://drive.google.com/file/d/${s.id}/preview`;
        case 'desmos':
            return `https://www.desmos.com/calculator/${s.id}?embed`;
        case 'geogebra':
            return `https://www.geogebra.org/material/iframe/id/${s.id}`;
        case 'phet':
            return `https://phet.colorado.edu/sims/html/${s.sim}/latest/${s.sim}_${s.locale}.html`;
        case 'wikipedia':
            return `https://${s.lang}.wikipedia.org/wiki/${s.title}`;
    }
}

/** The page to open in a new tab: the provider's own page for it. */
export function embedOpenUrl(s: EmbedSource): string {
    switch (s.kind) {
        case 'youtube':
            return `https://www.youtube.com/watch?v=${s.id}${s.start ? `&t=${s.start}s` : ''}`;
        case 'vimeo':
            return `https://vimeo.com/${s.id}${s.hash ? `/${s.hash}` : ''}`;
        case 'gdoc':
        case 'gslides':
        case 'gsheet': {
            const path = GOOGLE_PATHS[s.kind];
            if (!s.pub) return `https://docs.google.com/${path}/d/${s.id}/edit`;
            return `https://docs.google.com/${path}/d/e/${s.id}/${s.kind === 'gsheet' ? 'pubhtml' : 'pub'}`;
        }
        case 'gform':
            return s.pub
                ? `https://docs.google.com/forms/d/e/${s.id}/viewform`
                : `https://docs.google.com/forms/d/${s.id}/viewform`;
        case 'gdrive':
            return `https://drive.google.com/file/d/${s.id}/view`;
        case 'desmos':
            return `https://www.desmos.com/calculator/${s.id}`;
        case 'geogebra':
            return `https://www.geogebra.org/m/${s.id}`;
        case 'phet':
        case 'wikipedia':
            return embedUrl(s);
    }
}

const LABELS: Record<EmbedKind, string> = {
    youtube: 'YouTube',
    vimeo: 'Vimeo',
    gdoc: 'Google Docs',
    gslides: 'Google Slides',
    gsheet: 'Google Sheets',
    gform: 'Google Forms',
    gdrive: 'Google Drive',
    desmos: 'Desmos',
    geogebra: 'GeoGebra',
    phet: 'PhET',
    wikipedia: 'Wikipedia',
};

/** The provider's name. */
export function embedLabel(s: EmbedSource): string {
    return LABELS[s.kind];
}

/** A second line for the placeholder: the article or simulation, else the site. */
export function embedDetail(s: EmbedSource): string {
    switch (s.kind) {
        case 'wikipedia': {
            let title = s.title;
            try {
                title = decodeURIComponent(s.title);
            } catch {
                // Stored titles always decode; keep the raw form if not.
            }
            return title.replace(/_/g, ' ');
        }
        case 'phet':
            return s.sim
                .replace(/-/g, ' ')
                .replace(/\b[a-z]/g, (c) => c.toUpperCase());
        case 'youtube':
            return 'youtube.com';
        case 'vimeo':
            return 'vimeo.com';
        case 'gdrive':
            return 'drive.google.com';
        case 'desmos':
            return 'desmos.com';
        case 'geogebra':
            return 'geogebra.org';
        default:
            return 'docs.google.com';
    }
}

export function isVideoKind(s: EmbedSource): s is VideoSource {
    return s.kind === 'youtube' || s.kind === 'vimeo';
}

/**
 * The frame's sandbox. Every provider here needs scripts and its own
 * origin. Videos may open their own links in a new tab (popups); Google
 * files may not. Google Forms also submits a form. Nothing may navigate the
 * board's page, download, or open a modal dialog.
 */
export function embedSandbox(s: EmbedSource): string {
    const base = 'allow-scripts allow-same-origin';
    switch (s.kind) {
        case 'youtube':
        case 'vimeo':
            return `${base} allow-presentation allow-popups allow-popups-to-escape-sandbox`;
        case 'gform':
            return `${base} allow-forms`;
        default:
            // Google files get no popups: anyone who can draw can add one,
            // and a link inside a shared file must not open an unsandboxed
            // tab. The box's own "open in new tab" button (a fixed Google
            // URL) is the way out.
            return base;
    }
}

/** The frame's `allow` (permissions policy). */
export function embedAllow(s: EmbedSource): string {
    if (isVideoKind(s))
        return 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    if (
        s.kind === 'gslides' ||
        s.kind === 'gdrive' ||
        s.kind === 'geogebra' ||
        s.kind === 'phet'
    ) {
        return 'fullscreen';
    }
    return '';
}
