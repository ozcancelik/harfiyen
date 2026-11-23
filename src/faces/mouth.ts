// How much a mouth moves from one look to the next: a small grey picture of the mouth, laid along the line through
// its corners (so a turn or tilt of the head does not count), its brightness and contrast evened out (so a light
// changing does not either), compared with the one before. Someone talking moves their mouth much more than
// someone listening; over a speaker's turns that tells which face is theirs (reframe.ts).

/** The mouth's picture, samples across and down. */
const COLS = 12;
const ROWS = 8;

/**
 * The mouth's picture in `rgba` (`stride` pixels wide), for a picture of `pw`×`ph` in its top left corner and the
 * mouth's corners as fractions of it (detect.ts); null when the mouth is too small to tell.
 */
export function mouthPatch(
  rgba: Uint8ClampedArray | Uint8Array,
  stride: number,
  rows: number,
  pw: number,
  ph: number,
  mouth: readonly [number, number, number, number],
): Float32Array | null {
  const ax = mouth[0] * pw;
  const ay = mouth[1] * ph;
  const bx = mouth[2] * pw;
  const by = mouth[3] * ph;
  const mw = Math.hypot(bx - ax, by - ay);
  if (mw < 4) return null;
  // Along the mouth, and down from it.
  const ux = (bx - ax) / mw;
  const uy = (by - ay) / mw;
  const vx = -uy;
  const vy = ux;
  const cx = (ax + bx) / 2;
  const cy = (ay + by) / 2;
  const out = new Float32Array(COLS * ROWS);
  let sum = 0;
  for (let j = 0; j < ROWS; j++) {
    // From a little above the corners to the chin's top: the lips and the gap between them.
    const d = (-0.45 + (1.1 * (j + 0.5)) / ROWS) * mw;
    for (let i = 0; i < COLS; i++) {
      const a = (-0.75 + (1.5 * (i + 0.5)) / COLS) * mw;
      const x = Math.min(pw - 1, Math.max(0, Math.round(cx + ux * a + vx * d)));
      const y = Math.min(Math.min(ph, rows) - 1, Math.max(0, Math.round(cy + uy * a + vy * d)));
      const p = (y * stride + x) * 4;
      const g = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
      out[j * COLS + i] = g;
      sum += g;
    }
  }
  const mean = sum / out.length;
  let v = 0;
  for (let k = 0; k < out.length; k++) {
    out[k] -= mean;
    v += out[k] * out[k];
  }
  // A flat patch (a covered mouth, a black frame) tells nothing.
  const sd = Math.sqrt(v / out.length);
  if (sd < 3) return null;
  for (let k = 0; k < out.length; k++) out[k] /= sd;
  return out;
}

/** How different two mouth pictures are, 0..1. */
export function mouthMotion(a: Float32Array, b: Float32Array): number {
  let d = 0;
  for (let k = 0; k < a.length; k++) d += Math.abs(a[k] - b[k]);
  return Math.min(1, d / a.length / 2);
}
