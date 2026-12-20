# liteboard

A lightweight, fast whiteboard you can embed in any web app. Built for slow
networks and low-end tablets and phones. MIT licensed.

- **Small:** about 26 KB brotli for the core, 32 KB with the toolbar and 6 KB
  more for live sync,
  including its one dependency
  ([perfect-freehand](https://github.com/steveruizok/perfect-freehand)).
  Excalidraw is about 324 KB gzip.
- **Fast:** two canvases. Finished strokes are redrawn only when something
  changes; what you are drawing goes on a cheap top layer. Each stroke's path
  is cached, and off-screen strokes are skipped.
- **Ready for sync:** every element is a last-writer-wins record with a Lamport
  clock, so updates can arrive late, twice or out of order and every client
  still ends up with the same board. Undo only reverts your own changes.
- **Compact data:** points are stored as delta-encoded integers, so a
  handwritten stroke is about 300–400 bytes of JSON.
- **Any framework:** a vanilla core, a React component, and an optional
  built-in toolbar (or build your own).

> Status: the core engine and live collaboration through the WebSocket relay
> ([server/](server/README.md)) both work. See [ROADMAP.md](ROADMAP.md) and
> [docs/scaling.md](docs/scaling.md).

## Install

```bash
npm install liteboard
```

## Vanilla JS

```js
import { createWhiteboard } from 'liteboard';
import { mountToolbar } from 'liteboard/ui';

const wb = createWhiteboard(document.getElementById('board'), {
    boardId: 'lesson-1',
    scene: savedScene, // from wb.getScene(), or null
    theme: 'light',
});
mountToolbar(wb);

wb.on('change', (e) => {
    if (e.origin === 'local') save(wb.getScene()); // or send e.elements to peers
});
```

The board fills its container, so give the container a size.

## React

```tsx
import { Whiteboard } from 'liteboard/react';

<Whiteboard
    boardId={`${sessionId}:${topic}`}
    scene={scene}
    theme={theme}
    readOnly={!canWrite}
    drawStyle={{ strokeWidth: 1 }}
    penResetsWidth
    gestures={{ pinchZoom: false }}
    underlay={<LessonContent />}
    onChange={(e, wb) => save(wb.getScene())}
/>
```

`theme`, `readOnly` and `boardId` follow props. Changing `boardId` saves any
open text and switches boards; pass that board's `scene` with it. The
component is marked `'use client'` for the Next.js app router.

## Options

| Option | Default | |
| --- | --- | --- |
| `boardId` | — | Identifies the board in events. |
| `scene` | — | Board to show (`getScene()` output). |
| `theme` | `'light'` | `'light'` or `'dark'`. Black ink is drawn light on dark boards. |
| `readOnly` | `false` | Only pan and the laser pointer remain. |
| `tools` | all | Any of `select hand pen line arrow doublearrow rect ellipse diamond triangle righttriangle pentagon hexagon star text note eraser laser embed`, in toolbar order. |
| `tool` | `'pen'` | Starting tool. |
| `style` | `{ color: '#1e1e1e', strokeWidth: 2, fontSize: 20, fontFamily: 'hand', textAlign: 'left', noteColor: '#ffec99' }` | Starting style. |
| `penResetsWidth` | `false` | Choosing the pen resets the width to `style.strokeWidth`. |
| `gestures` | `{ pinchZoom: true, twoFingerPan: true, wheel: 'pan' }` | Touch and wheel behaviour. |
| `background` | transparent | Board colour. |
| `underlay` | — | Element under the strokes that pans and zooms with them. |
| `fontFamily` | system UI | Font for text. |
| `maxPixelRatio` | `2` (`1.5` on ≤ 2 GB devices) | Caps canvas sharpness. `1.5` saves about 44% canvas memory on Retina screens. |
| `keyboard` | `true` | Shortcuts while the board has focus. |
| `video` | `{ content: true, thumbnails: true }` | Playing videos that come with the content; see [Videos](#videos). |
| `embedLabels` | English | Text in the web embed paste dialog (`title`, `placeholder`, `hint`, `add`, `cancel`). |

## Choosing features

Every tool, toolbar button and gesture can be switched on or off, at start or
while the board is running. Start from a preset and override what you need:

```ts
import { createWhiteboard, presets } from 'liteboard';
import { mountToolbar } from 'liteboard/ui';

const wb = createWhiteboard(el, { ...presets.teaching, gestures: { pinchZoom: false } });
const toolbar = mountToolbar(wb, { undo: true, style: true, zoom: false, clear: true });

// Later, e.g. from your app's settings:
wb.setTools(['pen', 'eraser', 'laser']);
wb.setGestures({ pinchZoom: true });
toolbar.update({ zoom: true });
```

| Preset | Tools |
| --- | --- |
| `full` | everything |
| `teaching` | select, pan, pen (thin by default), eraser, line, arrow, rectangle, ellipse, text, sticky note, laser, web embed |
| `simple` | pen, eraser, laser: for phones and young learners |
| `viewer` | pan and laser, read-only |

| Toolbar option | Default | |
| --- | --- | --- |
| `style` | `true` | Colour, width and note-colour panel |
| `undo` | `true` | Undo and redo buttons |
| `zoom` | `false` | Zoom out, level (tap to reset), zoom in |
| `clear` | `false` | Clear board, which asks for a second tap |
| `download` | `false` | "Download image": a PNG of the drawing |
| `overflow` | `DEFAULT_OVERFLOW` | What goes in the "⋯" menu: sticky note, web embed, download, zoom, clear. Items the board doesn't offer are skipped; `[]` puts everything on the bar |
| `groupShapes` | `true` | One "Shapes" button for all the shapes the board offers (see below) |
| `colors`, `widths`, `noteColors` | built in | Choices offered in the panel |
| `fontSizes` | `[16, 20, 28, 36]` | Text sizes offered as S, M, L, XL |
| `labels` | English | Tooltips, e.g. for translation |
| `position` | `'auto'` | `'left'`, `'top'`, `'bottom'`, or auto (bottom on narrow boards) |

**Layout.** Select, pan, pen, eraser, Shapes, text and laser stay on the
bar with the style button, undo and redo. The rarer tools and extras live
in "⋯", which shows the chosen tool's icon (highlighted) while one of its
tools is in use. The split is fixed: it does not change with the board's
width. On narrow boards a top or bottom bar shrinks its buttons (down to
26 px) to stay on one row. Menus open with a click, Enter, Space or ↓,
move with the arrow keys, Home and End, and close on a choice, Escape,
Tab or a press elsewhere. Keyboard shortcuts work as before.

**Shapes.** The Shapes button draws the last shape used; the narrow button
beside it (or holding the Shapes button on a touch screen) opens a grid of
all of them, four to a row: rectangle, ellipse, diamond, triangle, right
triangle, pentagon, hexagon, star, line, arrow and double arrow. Shortcuts
(R, O, D, L, A) pick a shape and update the button; the others have none.
Shift keeps a shape regular while drawing (square, circle, equilateral
triangle, regular pentagon and hexagon) and snaps lines to 15°.

Polygons (diamond, triangles, pentagon, hexagon, star) are stored as a
closed `line`: its last point is its first. They take the fill style,
select by their inside, erase by their outline (or anywhere inside when
filled, like boxes), and resize and export like any line. A double arrow
is an `arrow` with `ah: 2`. Clients from before these shapes (v0.1.6 and
earlier) load such boards and draw the true outlines; they leave out a
polygon's fill and draw a double arrow with one head. If such a client
edits a double arrow (moves, resizes, recolours it), the saved arrow loses
its second head for everyone; update every client together.

Shapes come from one registry (`src/shapes.ts`): a new shape is one entry
(tool, element type, optional shortcut, icon, and for a polygon its
corners). It must draw an element type that already exists. Clients that
predate a new element type reject the whole board when they meet it, so a
new kind of shape has to be stored as an existing type, with an optional
trailing field that old clients skip if it needs one (as web embeds are a
`rect` with `vid`), and look acceptable when drawn as that plain type.
Axes (two crossing arrows) are not offered: they would need two elements
moved as one.

In React, `tools`, `toolbar`, `gestures` and `fontFamily` props update live.
The demo's **Features** button lets you try every switch and copy the
resulting config.

## Content under the board

Pass any element as `underlay` (React: any JSX): rendered Markdown, KaTeX
maths, HTML, images or PDF pages. It gets the same camera transform as the
strokes, so pinch zoom and panning keep every stroke exactly where it was
drawn on the content. It is redrawn sharp once the zoom settles.

```tsx
<Whiteboard
    underlay={<ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[rehypeKatex]}>{lesson}</ReactMarkdown>}
    gestures={{ pinchZoom: true, twoFingerPan: true }}
/>
```

- **Not interactive:** the content sits under the drawing surface, so links
  and buttons in it don't respond.
- **Sizing:** give it a fixed width (e.g. `width: 800px`), so it lays out
  the same on every screen and strokes land on the same words for everyone.
- **Exporting:** for a PNG that includes the content, draw it yourself in
  `exportPNG({ drawUnderlay })`, e.g. with html2canvas.

## Fonts

Nothing is bundled into the code; a font downloads only if you ask for it.

**Excalifont**, Excalidraw's hand-drawn font, ships with this package:
`liteboard/fonts/Excalifont-Regular.woff2` (52 KB; Latin, Greek, Cyrillic),
with its licence in `liteboard/fonts/OFL.txt`. Serve the file from your app:

```ts
import { fonts, loadFont } from 'liteboard';

// Vite: import url from 'liteboard/fonts/Excalifont-Regular.woff2?url';
// Next.js or anything else: copy the file to /public/fonts/.
wb.setFont(await loadFont({ ...fonts.excalifont, url: '/fonts/Excalifont-Regular.woff2' }));
```

| Font | Good for | Comes from |
| --- | --- | --- |
| `fonts.excalifont` | The Excalidraw look | this package (self-hosted) |
| `fonts.kalam` | Handwriting with **Devanagari** (Hindi, Marathi) | Google Fonts |
| `fonts.patrickHand` | Very legible print handwriting | Google Fonts |
| `fonts.caveat` | Casual marker style | Google Fonts |

All are under the SIL Open Font License 1.1, which allows use in paid
products. Keep `OFL.txt` with the font file and don't sell the font on its
own. To mix fonts (e.g. Excalifont for English, Kalam for Hindi), load both
and pass `fontStack(fonts.excalifont, fonts.kalam)` as `fontFamily`.

## Text options

Each text and sticky note has its own font, size and alignment. With the
text or note tool, or text selected, the style button shows **Aa** and its
panel offers:

- **Font:** Hand-drawn (the board's `fontFamily`), Normal (system sans) or
  Code (system monospace). Only system fonts are added, so nothing extra
  downloads.
- **Size:** S, M, L, XL (`toolbar.fontSizes`, default 16, 20, 28, 36).
- **Alignment:** left, centre or right. Lines align within the text's box
  (as wide as its longest line) or the note.

Picking one restyles the selected text and notes as one undoable step, and
the text being typed. Selecting text shows its settings in the panel. From
code: `wb.setStyle({ fontFamily: 'mono', fontSize: 28, textAlign: 'center' })`.

Stored as `ff` (`'sans'` or `'mono'`) and `ta` (`'center'` or `'right'`)
on the element, only when not the default. On the wire they trail the
element, so earlier clients read the board and draw the text in the
default font, left-aligned. If such a client edits that text, the options
are lost: update every client together. Excalidraw imports keep font
family (Virgil and Excalifont as hand-drawn; Helvetica, Nunito and Lilita
as Normal; Cascadia and Comic Shanns as Code), size and alignment.

## API

```ts
wb.setTool('eraser'); wb.setStyle({ color: '#e03131', strokeWidth: 4 });
wb.undo(); wb.redo(); wb.clear(); wb.deleteSelected(); wb.selectAll();
wb.getElements(); wb.getScene(); wb.load(boardId, scene); wb.merge(remoteElements);
wb.setCamera({ x, y, zoom }); wb.zoomTo(1.5); wb.zoomToContent();
wb.setTheme('dark'); wb.setReadOnly(true); wb.setFont(fontFamily);
wb.setTools(['pen', 'eraser']); wb.setGestures({ pinchZoom: false });
await wb.exportPNG({ background: '#fff', drawUnderlay: (ctx, region) => {...} });
wb.exportSVG();
wb.openVideo(idOrContentKey); wb.closeVideo(); wb.playingVideo;
wb.addEmbed(link, box?); // { id } or { error }: see Web embeds
wb.on('change' | 'camera' | 'tool' | 'style' | 'selection' | 'history' | 'load' | 'theme' | 'readOnly' | 'video', fn);
wb.destroy();
```

### Live collaboration

```ts
import { connect } from 'liteboard/sync';

const sync = connect(wb, {
    url: 'wss://board.example.com/?session=123',
    token: () => fetch('/api/board-token').then((r) => r.text()), // checked by the relay
    user: { id: user.id, name: user.name, color: '#e03131' },
});

sync.on('status', (s) => {}); // 'connecting' | 'online' | 'offline' | 'denied' | 'closed'
sync.on('pending', (n) => {}); // changes not yet confirmed saved; 0 = all safe
sync.on('peers', (peers) => {}); // who else is on the board
sync.present(true); // others can follow your camera…
sync.follow(peerNo); // …and you can follow theirs ('any' follows whoever presents)
sync.on('joined', ({ boardId, elements }) => {}); // a board finished loading
sync.close();
```

- **Boards:** `wb.load(otherBoardId)` switches boards on the same
  connection.
- **Live activity:** strokes appear on everyone's screen while they're being
  drawn, along with shapes, the laser and named cursors.
- **Saved changes:** each change waits in IndexedDB until the server confirms
  it is in the database, and is resent after any reconnect, reload or crash.
- **Wire size:** messages are binary. A handwritten stroke is about 100 bytes.
- **Slow networks:** live updates are batched and dropped first; saved
  changes never are.

Run a relay locally with `npm run relay` (see [server/README.md](server/README.md)).

### Videos

The board plays videos that come with the content, and web embeds (below)
can add more. Playback is not shared: each viewer presses play and watches their
own copy.

- **Content videos:** mark an element in your `underlay` with
  `data-lb-video="<YouTube or Vimeo link>"` (watch, embed, short or
  player links). A click or tap anywhere on it plays the video over that
  box, unless something is drawn on top there. Boxes are measured once and
  again when the underlay's size, children or `data-lb-video` change; if
  your content shows or hides videos some other way (a class toggle with
  no size change), keep them in separate elements or change the key. Render a placeholder
  (for example `videoThumbnailUrl` and a play icon), not a frame: nothing
  loads until someone presses play.
- **Video boxes:** imported Excalidraw boards turn their YouTube and
  Vimeo embeds into video boxes, which move, resize, undo and sync like
  any shape. They play from their play button, or a double-click with
  the select tool.
- **Playing:** with the select or hand tool (any tool on a read-only
  board). Drawing tools draw over videos. Escape or the × above the
  player closes it.
- **Cheap until played:** video boxes draw a placeholder (a YouTube
  thumbnail when `thumbnails` is on, fetched only while the box is on
  screen). One player at a time is mounted, on press; it follows pans
  and zooms with a CSS transform and is removed when closed, when its
  video is deleted or leaves the content, when it is scrolled a screen
  away, or when the board switches or is destroyed.
- **Safe by construction:** a video box stores `youtube:<id>` or
  `vimeo:<id>`, never a URL, and content links are parsed the same way.
  Player URLs are built from the parsed id on `www.youtube-nocookie.com`
  and `player.vimeo.com`, in a sandboxed frame (`VIDEO_SANDBOX`). Allow
  those two in your CSP `frame-src`, and `i.ytimg.com` in `img-src` for
  thumbnails.
- **Older clients:** a video box is a `rect` with a `vid` field, so boards
  with videos still open on earlier versions, which show a dark box. If
  such a client moves or restyles that box, its version (without `vid`)
  wins and the video becomes a plain box: update every client together.

```tsx
<Whiteboard
    underlay={
        <div data-lb-video="https://www.youtube.com/embed/dQw4w9WgXcQ" style={{ width: 854, height: 480 }}>
            <img src={thumbnail} alt="" />
        </div>
    }
/>
```

### Web embeds

The `embed` tool adds a box that shows a page from a fixed list of trusted
sites, like Excalidraw's embeddable. Drag out a box (or tap for a 16:9
one), paste a link, and everyone on the board sees it. It is in the
default tools and the `teaching` preset: anyone who can draw can add an
embed. Leave it out of `tools` to turn it off (or offer it only to some
users), or call `wb.addEmbed(link)` from your own UI.

The trusted list limits the **site, not the content**: anyone who can draw
can show any public Google file or Form, any YouTube or Vimeo video, or any
Desmos, GeoGebra or PhET page or Wikipedia article. Frames are sandboxed
and can't navigate the board, and Google files can't open popups; but a
Google Form inside the board can still be filled in and sent to whoever
made it. If your users must not show each other arbitrary content, keep
the tool to the people who should.

- **Trusted list only:** YouTube and Vimeo videos; Google Docs, Slides,
  Sheets, Forms and Drive files (shared as "Anyone with the link", or
  published to the web); Desmos graphs; GeoGebra resources; PhET HTML5
  simulations; Wikipedia articles in any language. Any other link is
  refused in the dialog with a message naming the list
  (`checkEmbedLink(text)` gives the same answer).
- **Never a URL:** the box stores the kind and parsed ids (`gslides:<id>`,
  `desmos:<id>`, `wikipedia:<lang>:<title>`, … see `src/embed.ts`). The
  frame URL is rebuilt from them on one fixed host per kind, in the
  provider's preview or embed form, so a collaborator can't point a frame
  at another site, path or query.
- **Like a video:** a dark placeholder (provider and article, simulation
  or site) until someone presses its open button or double-clicks it;
  then one sandboxed frame, on this screen only, with × to close and a
  button that opens the provider's page in a new tab. Each person's frame
  is their own. The box moves, resizes, deletes, undoes and syncs like any
  shape.
- **Sandbox per kind:** scripts and the provider's own origin for all;
  popups (escaping the sandbox) for videos only; forms only for Google
  Forms; never top navigation, downloads or modals. Video frames
  get the board's origin as referrer (YouTube needs it); others get none.
- **CSP:** allow `EMBED_FRAME_ORIGINS` in `frame-src` (YouTube no-cookie,
  `player.vimeo.com`, `docs.google.com`, `drive.google.com`,
  `www.desmos.com`, `www.geogebra.org`, `phet.colorado.edu`,
  `*.wikipedia.org`).
- **Older clients:** v0.1.6 keeps the box and draws "Unsupported video"
  (it plays only YouTube and Vimeo); v0.1.5 draws a dark box and drops the
  source if it edits the box.
- **Excalidraw import:** `embeddable` and `iframe` elements whose link is on
  the list become embed boxes; others are dropped.

### Importing Excalidraw boards

```ts
import { fromExcalidraw } from 'liteboard/excalidraw';
wb.load(boardId, fromExcalidraw(excalidrawJson));
```

This converts pen strokes, lines, arrows (double-headed ones too),
rectangles, ellipses, diamonds (as liteboard diamonds, with their fill),
closed lines (as polygons, with their fill), text and embedded YouTube or
Vimeo videos. Rotation and images are not
carried over.

## Input

- **Pen and stylus:** pressure-sensitive. Once a pen is used, finger touches
  only pan (palm rejection).
- **Touch:** one finger draws. Two fingers pan and zoom, depending on
  `gestures`.
- **Mouse:** the wheel pans and ctrl+wheel zooms. Middle-drag or Space+drag
  pans.
- **Keys:** V select, H pan, P pen, L line, A arrow, R rectangle, O ellipse,
  T text, N sticky note, E eraser, K laser. Ctrl/Cmd+Z undoes, Shift+Ctrl/Cmd+Z or Ctrl+Y
  redoes, Delete removes the selection, and arrow keys nudge it.
- **Sticky notes:** tap to add a note and type. The text wraps, and the note
  grows to fit. Double-click a note (select tool) to edit it.
- **Text:** Enter adds a line. Escape, Ctrl/Cmd+Enter, clicking away,
  switching boards or destroying the board saves the text.

## Development

```bash
npm install
```

```bash
npm run dev
```

The dev command serves the demos at http://localhost:5199. `/` is the vanilla
demo; with `npm run relay` running, open it in two tabs (or on a phone and a
tablet on the same network) to draw together. `/react.html` is the React
demo.

```bash
npm test
```

```bash
npm run size
```
