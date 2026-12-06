import { panBy } from '../camera';
import { playableVideoAt } from '../video';
import type { Tool, ToolContext } from './types';

export function handTool(ctx: ToolContext): Tool {
    let last: { x: number; y: number } | null = null;
    return {
        cursor: 'grab',
        down(p) {
            last = { x: p.sx, y: p.sy };
        },
        move(p) {
            if (!last) return;
            ctx.setCamera(panBy(ctx.camera, p.sx - last.x, p.sy - last.y));
            last = { x: p.sx, y: p.sy };
        },
        up() {
            last = null;
        },
        cancel() {
            last = null;
        },
        hover(p) {
            // A click on the play button plays the video.
            return playableVideoAt(ctx.store.elements(), p, ctx.camera.zoom, ctx.px(5)) ? 'pointer' : undefined;
        },
    };
}
