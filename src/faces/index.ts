// Where the faces are, over time: the base for blurring faces, keeping captions off them and framing a picture
// around them. A detector (detect.ts) finds the faces in a picture every STEP seconds; a tracker follows each face
// from one picture to the next by where it was and where it was heading, so every face keeps one number for as
// long as it stays in view; how much its mouth moves tells who of them is speaking (reframe.ts). Boxes are fractions of the picture as shown (after rotation), like a crop (lib/crop.ts),
// so they survive a smaller export and a relinked file. Between two looks a box moves in a straight line.

/** A rectangle as fractions of the picture. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Where a face was at time `t` (seconds, media time). */
export interface FaceBox extends Box {
  t: number;
  /** How much the mouth moved since the look before, 0..1; missing when it could not be told (the first look). */
  m?: number;
}

/** One face, followed while it is in view. Its number is its place in Faces.tracks. */
export interface FaceTrack {
  /** Times only increase. */
  boxes: FaceBox[];
  /** A small picture of the face (a data URL), to tell the faces apart in the list. */
  thumb?: string;
  /** The speaker (lib/speakers.ts) this face was said to be by the user; -1: nobody who speaks. Missing: guessed. */
  speaker?: number;
}

/** The faces of start..end of the media. */
export interface Faces {
  /** How often the picture was looked at, seconds. */
  step: number;
  start: number;
  end: number;
  tracks: FaceTrack[];
}

/** A look every this many seconds. */
export const STEP = 0.2;
/** A face missing for longer than this is gone; when it comes back it is a new one (unless joined, below). */
const MAX_GAP = 1;
/** A face gone and back within this, near where it was, is joined back to its old one. */
const REJOIN = 2.5;
/** A face seen fewer times than this is a stray box (a face on a poster flickers, but stays). */
const MIN_HITS = 3;
/** Matching a box to a face: at least this much overlap with where the face is expected. */
const MIN_IOU = 0.15;
/** How far a box is averaged with its neighbours, seconds (zero-phase, so it does not lag). */
const SMOOTH = 0.25;

/** A face being followed while the picture is read. */
interface Live {
  id: number;
  boxes: FaceBox[];
  /** Speed of the box's centre, fractions per second. */
  vx: number;
  vy: number;
}

const centre = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

/** How much two boxes overlap: their intersection over their union, 0..1. */
export function iou(a: Box, b: Box): number {
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w);
  const y1 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  const union = a.w * a.h + b.w * b.h - inter;
  return union > 0 ? inter / union : 0;
}

/**
 * How well box `b` continues `a`: their overlap, or for a face that moved past its box in one step (a quick turn
 * of the head), a small score when the centres are close and the sizes alike. Zero when it does not.
 */
function likeness(a: Box, b: Box): number {
  const o = iou(a, b);
  if (o >= MIN_IOU) return o;
  const ca = centre(a);
  const cb = centre(b);
  const size = Math.max(a.w, a.h, b.w, b.h);
  const ratio = (b.w * b.h) / (a.w * a.h || 1);
  return Math.hypot(ca.x - cb.x, ca.y - cb.y) < size * 0.7 && ratio > 0.4 && ratio < 2.5 ? MIN_IOU : 0;
}

/** Where `f` is expected at `t`, from its last box and its speed. */
function predict(f: Live, t: number): Box {
  const last = f.boxes[f.boxes.length - 1];
  const dt = Math.min(t - last.t, MAX_GAP);
  return { x: last.x + f.vx * dt, y: last.y + f.vy * dt, w: last.w, h: last.h };
}

/**
 * Follows faces through the pictures as they are read, one look at a time; finish() gives the faces.
 * Each look's boxes get the id of the face they belong to, for anything kept per face meanwhile (the thumbnails).
 */
export class Tracker {
  private live: Live[] = [];
  /** Every face's latest box, by id, for mark(). */
  private latest = new Map<number, FaceBox>();
  private done: Live[] = [];
  private nextId = 0;

  /** The boxes found at `t` (later than the last call); returns the id each one was given. */
  push(t: number, found: Box[]): number[] {
    // Faces missing too long are gone.
    this.live = this.live.filter((f) => {
      const gone = t - f.boxes[f.boxes.length - 1].t > MAX_GAP;
      if (gone) this.done.push(f);
      return !gone;
    });
    // Best pairs first; each face and each box at most once.
    const pairs: { f: number; b: number; s: number }[] = [];
    this.live.forEach((f, fi) => {
      const p = predict(f, t);
      found.forEach((b, bi) => {
        const s = likeness(p, b);
        if (s > 0) pairs.push({ f: fi, b: bi, s });
      });
    });
    pairs.sort((a, b) => b.s - a.s);
    const ids = new Array<number>(found.length).fill(-1);
    const taken = new Set<number>();
    for (const { f, b } of pairs) {
      if (taken.has(f) || ids[b] >= 0) continue;
      taken.add(f);
      const face = this.live[f];
      const last = face.boxes[face.boxes.length - 1];
      const box = found[b];
      const dt = t - last.t;
      if (dt > 0) {
        // The speed eases towards the latest move, so one wobbly box does not throw the guess off.
        const c0 = centre(last);
        const c1 = centre(box);
        face.vx = face.vx * 0.5 + ((c1.x - c0.x) / dt) * 0.5;
        face.vy = face.vy * 0.5 + ((c1.y - c0.y) / dt) * 0.5;
      }
      const fb = { t, x: box.x, y: box.y, w: box.w, h: box.h };
      face.boxes.push(fb);
      this.latest.set(face.id, fb);
      ids[b] = face.id;
    }
    found.forEach((box, b) => {
      if (ids[b] >= 0) return;
      const fb = { t, x: box.x, y: box.y, w: box.w, h: box.h };
      const face: Live = { id: this.nextId++, boxes: [fb], vx: 0, vy: 0 };
      this.latest.set(face.id, fb);
      this.live.push(face);
      ids[b] = face.id;
    });
    return ids;
  }

  /** Face `id`'s latest box: its mouth moved by `m` since the look before. */
  mark(id: number, m: number) {
    const b = this.latest.get(id);
    if (b) b.m = m;
  }

  /** The faces found, in the order they first appear; `from` lists the ids (from push) each one is made of. */
  finish(): (FaceTrack & { from: number[] })[] {
    const all = [...this.done, ...this.live]
      .filter((f) => f.boxes.length >= MIN_HITS)
      .sort((a, b) => a.boxes[0].t - b.boxes[0].t)
      .map((f) => ({ boxes: f.boxes, from: [f.id] }));
    // A face that left and came back near where it was is the same one.
    const joined: typeof all = [];
    for (const f of all) {
      const first = f.boxes[0];
      let best: (typeof all)[number] | null = null;
      let bestScore = 0;
      for (const g of joined) {
        const last = g.boxes[g.boxes.length - 1];
        const gap = first.t - last.t;
        if (gap <= 0 || gap > REJOIN) continue;
        const s = likeness(last, first);
        if (s > bestScore) {
          best = g;
          bestScore = s;
        }
      }
      if (best) {
        best.boxes.push(...f.boxes);
        best.from.push(...f.from);
      } else joined.push(f);
    }
    return joined.map((f) => ({ boxes: smooth(f.boxes).map(rounded), from: f.from }));
  }
}

/** Each box averaged with those within SMOOTH seconds of it, nearer ones counting more. */
function smooth(boxes: FaceBox[]): FaceBox[] {
  return boxes.map((b, i) => {
    let sx = 0;
    let sy = 0;
    let sw = 0;
    let sh = 0;
    let n = 0;
    for (let j = i; j >= 0 && b.t - boxes[j].t <= SMOOTH; j--) add(boxes[j]);
    for (let j = i + 1; j < boxes.length && boxes[j].t - b.t <= SMOOTH; j++) add(boxes[j]);
    function add(o: FaceBox) {
      const k = 1 - Math.abs(o.t - b.t) / (SMOOTH * 1.5);
      const c = centre(o);
      sx += c.x * k;
      sy += c.y * k;
      sw += o.w * k;
      sh += o.h * k;
      n += k;
    }
    const w = sw / n;
    const h = sh / n;
    return { t: b.t, x: sx / n - w / 2, y: sy / n - h / 2, w, h, ...(b.m !== undefined && { m: b.m }) };
  });
}

const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
const rounded = (b: FaceBox): FaceBox => ({
  t: Math.round(b.t * 1000) / 1000,
  x: r4(b.x),
  y: r4(b.y),
  w: r4(b.w),
  h: r4(b.h),
  ...(b.m !== undefined && { m: Math.round(b.m * 1000) / 1000 }),
});

/** Index of the last box at or before `t`; -1 when all are after it. */
function before(boxes: FaceBox[], t: number): number {
  let lo = 0;
  let hi = boxes.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (boxes[mid].t <= t) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

/**
 * Where face `track` is at `t`, between its two nearest looks; null when it is not in view. `hold` keeps it a
 * little before its first look and after its last (seconds), since it may have been there a moment already.
 */
export function boxAt(track: FaceTrack, t: number, hold: number): Box | null {
  const b = track.boxes;
  if (!b.length || t < b[0].t - hold || t > b[b.length - 1].t + hold) return null;
  const i = before(b, t);
  if (i < 0) return b[0];
  if (i === b.length - 1) return b[i];
  const a = b[i];
  const c = b[i + 1];
  const k = (t - a.t) / (c.t - a.t || 1);
  return { x: a.x + (c.x - a.x) * k, y: a.y + (c.y - a.y) * k, w: a.w + (c.w - a.w) * k, h: a.h + (c.h - a.h) * k };
}

/** The faces in view at `t`, each with its number. */
export function facesAt(faces: Faces, t: number): { id: number; box: Box }[] {
  const out: { id: number; box: Box }[] = [];
  faces.tracks.forEach((track, id) => {
    const box = boxAt(track, t, faces.step);
    if (box) out.push({ id, box });
  });
  return out;
}

/** How long each face is in view, seconds. */
export function screenTime(faces: Faces): number[] {
  return faces.tracks.map((tr) => {
    const b = tr.boxes;
    return b.length ? b[b.length - 1].t - b[0].t + faces.step : 0;
  });
}

const frac = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= -0.01 && v <= 1.01;
const time = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;

/** Faces read back from a project; undefined when missing or not faces. Bad boxes are left out. */
export function readFaces(x: unknown): Faces | undefined {
  const f = x as Partial<Faces> | null;
  if (!f || typeof f !== "object" || !Array.isArray(f.tracks) || !time(f.step) || !f.step || !time(f.start) || !time(f.end))
    return undefined;
  const tracks: FaceTrack[] = [];
  for (const tr of f.tracks as Partial<FaceTrack>[]) {
    if (!tr || !Array.isArray(tr.boxes)) continue;
    const boxes = tr.boxes.filter(
      (b): b is FaceBox => !!b && time(b.t) && frac(b.x) && frac(b.y) && frac(b.w) && frac(b.h) && b.w > 0 && b.h > 0,
    );
    if (!boxes.length) continue;
    boxes.sort((a, b) => a.t - b.t);
    tracks.push({
      boxes: boxes.map((b) => ({ t: b.t, x: b.x, y: b.y, w: b.w, h: b.h, ...(time(b.m) && b.m <= 1 && { m: b.m }) })),
      ...(typeof tr.thumb === "string" && tr.thumb.startsWith("data:image/") && { thumb: tr.thumb }),
      ...(Number.isInteger(tr.speaker) && tr.speaker! >= -1 && { speaker: tr.speaker }),
    });
  }
  return { step: f.step, start: f.start, end: f.end, tracks };
}
