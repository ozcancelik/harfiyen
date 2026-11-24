// Keeping captions off faces ("Yüzlerden uzak tut"). The faces are first put on the frame (the crop or the fitted
// picture moves and scales them); then each caption line, before it shows, looks at where the faces are for as long
// as it stays up, and moves up or down as little as it takes to cover none of them, or as little of them as it can.
// One place per line, so a caption never jumps while it is read. A slight touch (a chin, hair) does not move it, and
// a line that has to move goes where the one before it went if that is clear too, so the captions do not hop about.
// The user can turn it off (CaptionSettings.avoidFaces).

import type { Placement } from "../lib/crop";
import { boxAt, type Box, type Faces } from ".";

/** How much room is kept around a face, as a share of its size on each side (hair, chin). */
const GROW = 0.12;
/** Covering a face costs this much more than moving the caption the whole height of the frame. */
const COVER_COST = 10;
/** Covering up to this share of the caption is let be: not worth moving it for. */
const SLIGHT = 0.1;

/** Where a box of the picture lands on the frame, as fractions of the frame; null: the picture fills the frame. */
export function boxOnFrame(b: Box, p: Placement | null): Box {
  if (!p) return b;
  const { src, dst } = p;
  return {
    x: dst.x + ((b.x - src.x) / src.w) * dst.w,
    y: dst.y + ((b.y - src.y) / src.h) * dst.h,
    w: (b.w / src.w) * dst.w,
    h: (b.h / src.h) * dst.h,
  };
}

/**
 * The faces as they fall on the frame (boxes as fractions of it), without their pictures. `p` is the placement,
 * or for a crop that moves (reframe.ts), the placement at a time.
 */
export function facesOnFrame(faces: Faces, p: Placement | null | ((t: number) => Placement | null)): Faces {
  const at = typeof p === "function" ? p : () => p;
  return {
    ...faces,
    tracks: faces.tracks.map((tr) => ({ boxes: tr.boxes.map((b) => ({ t: b.t, ...boxOnFrame(b, at(b.t)) })) })),
  };
}

/** Where the faces are while something is on screen from `start` to `end`: each face's whole sweep, with some room. */
export function zonesDuring(faces: Faces, start: number, end: number): Box[] {
  const zones: Box[] = [];
  const step = faces.step / 2;
  for (const tr of faces.tracks) {
    const b = tr.boxes;
    if (!b.length || b[0].t - faces.step > end || b[b.length - 1].t + faces.step < start) continue;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (let t = start; ; t = Math.min(end, t + step)) {
      const box = boxAt(tr, t, faces.step);
      if (box) {
        x0 = Math.min(x0, box.x);
        y0 = Math.min(y0, box.y);
        x1 = Math.max(x1, box.x + box.w);
        y1 = Math.max(y1, box.y + box.h);
      }
      if (t >= end) break;
    }
    if (x1 <= x0) continue;
    const gx = (x1 - x0) * GROW;
    const gy = (y1 - y0) * GROW;
    const zx0 = Math.max(0, x0 - gx);
    const zy0 = Math.max(0, y0 - gy);
    const zx1 = Math.min(1, x1 + gx);
    const zy1 = Math.min(1, y1 + gy);
    if (zx1 > zx0 && zy1 > zy0) zones.push({ x: zx0, y: zy0, w: zx1 - zx0, h: zy1 - zy0 });
  }
  return zones;
}

/**
 * The top of a caption `h` high spanning `x0`..`x1` (frame pixels of a `W`×`H` frame): `y0`, where the style puts
 * it, unless that covers a zone more than slightly; then `prev` (where the caption before it went) if that does
 * not; else the place between `yMin` and `yMax` that covers the least of the zones, the nearest to `y0` of those.
 */
export function placeAway(
  zones: Box[],
  W: number,
  H: number,
  x0: number,
  x1: number,
  h: number,
  y0: number,
  yMin: number,
  yMax: number,
  prev?: number,
): number {
  if (!zones.length || yMax < yMin || h <= 0 || x1 <= x0) return y0;
  const area = (x1 - x0) * h;
  const covered = (y: number) => {
    let sum = 0;
    for (const z of zones) {
      const ix = Math.min(x1, (z.x + z.w) * W) - Math.max(x0, z.x * W);
      const iy = Math.min(y + h, (z.y + z.h) * H) - Math.max(y, z.y * H);
      if (ix > 0 && iy > 0) sum += ix * iy;
    }
    return sum / area;
  };
  if (covered(y0) <= SLIGHT) return y0;
  if (prev !== undefined && prev >= yMin && prev <= yMax && covered(prev) <= SLIGHT) return prev;
  const cost = (y: number) => covered(y) * COVER_COST + Math.abs(y - y0) / H;
  let best = y0;
  let bestCost = cost(y0);
  const step = Math.max(1, H * 0.005);
  for (let y = yMin; ; y = Math.min(yMax, y + step)) {
    const c = cost(y);
    if (c < bestCost) {
      best = y;
      bestCost = c;
    }
    if (y >= yMax) break;
  }
  return Math.round(best);
}
