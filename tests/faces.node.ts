// Where the faces are (src/faces): decoding the detector's outputs, following faces over time, and reading them
// back, without a model.
//
//   npx tsx tests/faces.node.ts
//
// Exits non-zero on failure.

import { boxAt, facesAt, readFaces, screenTime, STEP, Tracker, type Box, type Faces } from "../src/faces";
import { decode, INPUT, nms } from "../src/faces/detect";
import { boxOnFrame, facesOnFrame, placeAway, zonesDuring } from "../src/faces/avoid";
import { mouthMotion, mouthPatch } from "../src/faces/mouth";
import { canFollow, cropAt, followPath, matchSpeakers, talkByMouth } from "../src/faces/reframe";
import { cropFor, readCrop } from "../src/lib/crop";

let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : `\n        ${detail}`}`);
  if (!ok) failed++;
}
const near = (a: number, b: number, eps = 0.01) => Math.abs(a - b) <= eps;
const nearBox = (a: Box | null, b: Box, eps = 0.01) =>
  !!a && near(a.x, b.x, eps) && near(a.y, b.y, eps) && near(a.w, b.w, eps) && near(a.h, b.h, eps);

// ---- decoding ----
{
  // One confident cell at stride 16, row 10, column 20: centre ((20 + 0.5) * 16, (10 + 0.5) * 16) = (328, 168),
  // size e^1 * 16 ≈ 43.5 square.
  const out: Record<string, Float32Array> = {};
  for (const s of [8, 16, 32]) {
    const n = (INPUT / s) ** 2;
    out[`cls_${s}`] = new Float32Array(n);
    out[`obj_${s}`] = new Float32Array(n);
    out[`bbox_${s}`] = new Float32Array(n * 4);
  }
  const i = 10 * (INPUT / 16) + 20;
  out.cls_16[i] = 0.9;
  out.obj_16[i] = 1.2; // Clamped to 1.
  out.bbox_16.set([0.5, 0.5, 1, 1], i * 4);
  // A weak cell elsewhere: below the threshold.
  out.cls_8[5] = 0.3;
  out.obj_8[5] = 0.3;
  const found = decode(out, 640, 360);
  const side = Math.E * 16;
  check("decode: one face", found.length === 1, JSON.stringify(found));
  check(
    "decode: box as fractions of the picture",
    nearBox(found[0], { x: (328 - side / 2) / 640, y: (168 - side / 2) / 360, w: side / 640, h: side / 360 }, 1e-4),
    JSON.stringify(found[0]),
  );
  check("decode: score", near(found[0].score, Math.sqrt(0.9), 1e-6));

  // A box in the black padding below a 640×360 picture is cut away.
  const pad: Record<string, Float32Array> = {};
  for (const s of [8, 16, 32]) {
    const n = (INPUT / s) ** 2;
    pad[`cls_${s}`] = new Float32Array(n);
    pad[`obj_${s}`] = new Float32Array(n);
    pad[`bbox_${s}`] = new Float32Array(n * 4);
  }
  const j = 30 * (INPUT / 16) + 5; // y ≈ 488, below 360.
  pad.cls_16[j] = 1;
  pad.obj_16[j] = 1;
  check("decode: nothing in the padding", decode(pad, 640, 360).length === 0);
}
{
  const kept = nms([
    { x: 0.1, y: 0.1, w: 0.2, h: 0.2, score: 0.8 },
    { x: 0.11, y: 0.1, w: 0.2, h: 0.2, score: 0.9 },
    { x: 0.6, y: 0.6, w: 0.2, h: 0.2, score: 0.7 },
  ]);
  check("nms: overlapping boxes are one face, the best kept", kept.length === 2 && kept[0].score === 0.9, JSON.stringify(kept));
}

// ---- tracking ----
const box = (x: number, y: number, s = 0.1): Box => ({ x, y, w: s, h: s });
const times = (from: number, to: number) => {
  const out: number[] = [];
  for (let t = from; t < to - 1e-9; t += STEP) out.push(Math.round(t * 1000) / 1000);
  return out;
};

{
  // Two faces walking towards each other and crossing paths at t = 2, plus a one-off stray box.
  const tr = new Tracker();
  for (const t of times(0, 4)) {
    const a = box(0.1 + t * 0.1, 0.2); // Left to right, above.
    const b = box(0.5 - t * 0.1, 0.5); // Right to left, below.
    const found = [b, a];
    if (t === 1) found.push(box(0.8, 0.8, 0.05));
    tr.push(t, found);
  }
  const tracks = tr.finish();
  check("tracking: two faces, the stray dropped", tracks.length === 2, `${tracks.length}`);
  // The first face listed is the one found first: both start at 0, so either; each must stay on its own row.
  const rows = tracks.map((t) => new Set(t.boxes.map((b) => Math.round(b.y * 10))));
  check("tracking: each face keeps to its own path", rows.every((r) => r.size === 1), JSON.stringify(rows.map((r) => [...r])));
  check("tracking: every look kept", tracks.every((t) => t.boxes.length === 20), tracks.map((t) => t.boxes.length).join(","));
}
{
  // A face missing for 0.6 s (looked away) stays one face; one missing for 2 s, back where it was, is joined
  // back; one back on the other side of the picture is someone else.
  const tr = new Tracker();
  for (const t of times(0, 10)) {
    const found: Box[] = [];
    if (t < 2 || t >= 2.6) found.push(box(0.4, 0.4)); // Short gap.
    if (t < 4 || t >= 6) found.push(box(0.05, 0.05)); // Long gap, same place.
    if (t >= 8) found.push(box(0.85, 0.85)); // Someone new.
    tr.push(t, found);
  }
  const tracks = tr.finish();
  check("gaps: three faces", tracks.length === 3, `${tracks.length}`);
  const centre = tracks.find((t) => near(t.boxes[0].x, 0.4));
  check("gaps: a short gap is bridged", !!centre && centre.from.length === 1 && centre.boxes.at(-1)!.t > 9.5);
  const corner = tracks.find((t) => near(t.boxes[0].x, 0.05));
  check("gaps: a face back where it was is joined", !!corner && corner.from.length === 2, JSON.stringify(corner?.from));
  check("gaps: the newcomer comes last", near(tracks[2].boxes[0].x, 0.85) && near(tracks[2].boxes[0].t, 8));
}
{
  // Jitter is smoothed: a box wobbling ±0.01 around 0.3 stays within ±0.006 of it.
  const tr = new Tracker();
  times(0, 3).forEach((t, i) => tr.push(t, [box(0.3 + (i % 2 ? 0.01 : -0.01), 0.3)]));
  const [only] = tr.finish();
  const inner = only.boxes.slice(2, -2);
  check("smoothing: jitter is evened out", inner.every((b) => Math.abs(b.x - 0.3) < 0.006), inner.map((b) => b.x).join(","));
}

// ---- reading the faces at a time ----
const faces: Faces = {
  step: STEP,
  start: 0,
  end: 5,
  tracks: [
    {
      boxes: [
        { t: 1, x: 0.1, y: 0.1, w: 0.2, h: 0.2 },
        { t: 2, x: 0.3, y: 0.1, w: 0.2, h: 0.2 },
      ],
    },
    { boxes: [{ t: 3, x: 0.5, y: 0.5, w: 0.1, h: 0.1 }] },
  ],
};
check("boxAt: halfway between two looks", nearBox(boxAt(faces.tracks[0], 1.5, 0.2), { x: 0.2, y: 0.1, w: 0.2, h: 0.2 }));
check("boxAt: held a moment before the first look", nearBox(boxAt(faces.tracks[0], 0.9, 0.2), faces.tracks[0].boxes[0]));
check("boxAt: gone after the hold", boxAt(faces.tracks[0], 2.3, 0.2) === null);
check("facesAt: only those in view", facesAt(faces, 3).map((f) => f.id).join() === "1");
check("screenTime", near(screenTime(faces)[0], 1.2) && near(screenTime(faces)[1], 0.2));

// ---- reading back a project ----
{
  const back = readFaces(JSON.parse(JSON.stringify({ ...faces, tracks: [...faces.tracks, { boxes: [{ t: 1, x: "a" }] }] })));
  check("readFaces: kept, bad tracks left out", !!back && back.tracks.length === 2 && back.tracks[0].boxes.length === 2);
  check("readFaces: not faces", readFaces({ step: 0.2 }) === undefined && readFaces(null) === undefined);
  const odd = readFaces({ ...faces, tracks: [{ boxes: [], thumb: "javascript:alert(1)" }, { boxes: faces.tracks[1].boxes, thumb: "javascript:x" }] });
  check("readFaces: only image thumbnails", !!odd && odd.tracks.length === 1 && odd.tracks[0].thumb === undefined);
}

// ---- keeping captions off faces ----
{
  // A 9:16 crop of a 16:9 picture: the slice x 0.3..0.6 fills the frame.
  const crop = { src: { x: 0.3, y: 0, w: 0.3, h: 1 }, dst: { x: 0, y: 0, w: 1, h: 1 }, cover: { x: 0, y: 0, w: 1, h: 1 }, backdrop: null };
  check("boxOnFrame: a crop moves and widens", nearBox(boxOnFrame({ x: 0.4, y: 0.2, w: 0.06, h: 0.1 }, crop), { x: 1 / 3, y: 0.2, w: 0.2, h: 0.1 }));
  check("boxOnFrame: no placement, as it is", nearBox(boxOnFrame({ x: 0.4, y: 0.2, w: 0.1, h: 0.1 }, null), { x: 0.4, y: 0.2, w: 0.1, h: 0.1 }));
  const fit = { src: { x: 0, y: 0, w: 1, h: 1 }, dst: { x: 0, y: 0.25, w: 1, h: 0.5 }, cover: { x: 0, y: 0, w: 1, h: 1 }, backdrop: "blur" as const };
  check("boxOnFrame: a fitted picture", nearBox(boxOnFrame({ x: 0.5, y: 0.5, w: 0.2, h: 0.2 }, fit), { x: 0.5, y: 0.5, w: 0.2, h: 0.1 }));
  const mapped = facesOnFrame({ ...faces, tracks: [{ ...faces.tracks[0], thumb: "data:image/jpeg;base64,x" }] }, crop);
  check("facesOnFrame: no pictures carried", mapped.tracks[0].thumb === undefined && mapped.tracks[0].boxes[0].t === 1);
}
{
  // A face moving right from 0.1 to 0.3 over a line shown 1..2: the zone covers the whole sweep, with some room.
  const z = zonesDuring(faces, 1, 2);
  check("zonesDuring: the whole sweep", z.length === 1 && z[0].x < 0.1 && z[0].x + z[0].w > 0.5 && z[0].y < 0.1, JSON.stringify(z));
  check("zonesDuring: none outside the face's time", zonesDuring(faces, 3.5, 4).length === 0);
}
{
  // A 1080×1920 frame, a caption 200 high and 800 wide at the bottom (16% margin): top at 1412.8.
  const W = 1080;
  const H = 1920;
  const h = 200;
  const y0 = H * 0.84 - h;
  const yMin = H * 0.16;
  const yMax = H * 0.84 - h;
  const x0 = 140;
  const x1 = 940;
  const free: Box = { x: 0.3, y: 0.2, w: 0.4, h: 0.3 };
  check("placeAway: no face in the way, where the style puts it", placeAway([free], W, H, x0, x1, h, y0, yMin, yMax) === y0);
  // A face low in the picture, 0.6..0.8 of the height: the caption goes just above it.
  const low: Box = { x: 0.25, y: 0.6, w: 0.5, h: 0.2 };
  const y = placeAway([low], W, H, x0, x1, h, y0, yMin, yMax);
  check("placeAway: moves off a face, just above it", y + h <= 0.6 * H && y + h > 0.6 * H - H * 0.01, `${y}`);
  // A face to the side, clear of the caption's width: nothing moves.
  check("placeAway: a face beside the caption", placeAway([{ x: 0.9, y: 0.75, w: 0.1, h: 0.1 }], W, H, x0, x1, h, y0, yMin, yMax) === y0);
  // A face over nearly all the room (0.1..0.75): no place is free; where the style puts it covers the least
  // (only the face's bottom edge), so it stays.
  const tall: Box = { x: 0.2, y: 0.1, w: 0.6, h: 0.65 };
  const yt = placeAway([tall], W, H, x0, x1, h, y0, yMin, yMax);
  check("placeAway: no free place, the least covered", Math.abs(yt - y0) < 1, `${yt}`);
  check("placeAway: no zones", placeAway([], W, H, x0, x1, h, y0, yMin, yMax) === y0);
}

// ---- the mouth ----
{
  // A 64×64 grey picture with a dark mouth line; the mouth "opens" (a taller dark band) in the second.
  const pic = (open: number, light = 0) => {
    const px = new Uint8Array(64 * 64 * 4);
    for (let y = 0; y < 64; y++)
      for (let x = 0; x < 64; x++) {
        const dark = x >= 20 && x < 44 && y >= 32 - open && y <= 33 + open;
        const v = (dark ? 40 : 180) + light;
        px.set([v, v, v, 255], (y * 64 + x) * 4);
      }
    return px;
  };
  const corners = [20 / 64, 32 / 64, 44 / 64, 32 / 64] as const;
  const shut = mouthPatch(pic(0), 64, 64, 64, 64, corners)!;
  const open = mouthPatch(pic(5), 64, 64, 64, 64, corners)!;
  const brighter = mouthPatch(pic(0, 40), 64, 64, 64, 64, corners)!;
  check("mouth: opening moves", mouthMotion(shut, open) > 0.2, `${mouthMotion(shut, open)}`);
  check("mouth: a light change does not", mouthMotion(shut, brighter) < 0.01, `${mouthMotion(shut, brighter)}`);
  check("mouth: too small to tell", mouthPatch(pic(0), 64, 64, 64, 64, [0.5, 0.5, 0.52, 0.5]) === null);
}

// ---- following whoever speaks ----
{
  // Two people for 10 s: A on the right (x 0.75), B on the left (x 0.15). A speaks 0-4 and 6-10, B 4-6,
  // with a 0.6 s word from B at 8 that gets no cut. Each mouth moves more in its own turns.
  const A = 0;
  const B = 1;
  const turns = [
    { start: 0, end: 4, speaker: A },
    { start: 4, end: 6, speaker: B },
    { start: 6, end: 8, speaker: A },
    { start: 8, end: 8.6, speaker: B },
    { start: 8.6, end: 10, speaker: A },
  ];
  const sp = { names: ["A", "B"], turns };
  const who = (t: number) => turns.find((x) => t >= x.start && t <= x.end)!.speaker;
  const ts = times(0, 10);
  const two: Faces = {
    step: STEP,
    start: 0,
    end: 10,
    tracks: [
      // Listed B first, so the numbers do not line up with the speakers by chance.
      { boxes: ts.map((t, i) => ({ t, x: 0.1, y: 0.3, w: 0.1, h: 0.2, m: who(t) === B ? 0.4 + (i % 3) * 0.05 : 0.15 })) },
      { boxes: ts.map((t, i) => ({ t, x: 0.7, y: 0.3, w: 0.1, h: 0.2, m: who(t) === A ? 0.4 + (i % 3) * 0.05 : 0.15 })) },
    ],
  };
  const match = matchSpeakers(two, sp);
  check("matchSpeakers: each voice to its face", match.face[A] === 1 && match.face[B] === 0, JSON.stringify(match));
  // The user says face 0 is B; face 1 is still guessed (A), and a face said to be nobody is never matched.
  const told = matchSpeakers({ ...two, tracks: [{ ...two.tracks[0], speaker: B }, two.tracks[1]] }, sp);
  check("matchSpeakers: the user's choice, the rest guessed", told.face[B] === 0 && !told.guessed[B] && told.face[A] === 1 && told.guessed[A], JSON.stringify(told));
  const nobody = matchSpeakers({ ...two, tracks: [two.tracks[0], { ...two.tracks[1], speaker: -1 }] }, sp);
  check("matchSpeakers: nobody is nobody", nobody.face[A] === -1 && nobody.face[B] === 0, JSON.stringify(nobody));

  const crop = cropFor("9:16", 1280, 720);
  check("canFollow: a 9:16 slice", canFollow(crop) && !canFollow({ ...crop, fit: "fit" }) && !canFollow(null));
  const path = followPath(two, crop, sp, match.face);
  const cuts = path.keys.filter((k) => k.cut).map((k) => k.t);
  check("followPath: cuts where the speaker changes, not for a short word", cuts.join() === "4,6", cuts.join());
  const xAt = (t: number) => cropAt(path, t).x + crop.w / 2;
  check("followPath: on A, then B, then A", xAt(2) > 0.6 && xAt(5) < 0.4 && xAt(7) > 0.6 && xAt(8.3) > 0.6, [2, 5, 7, 8.3].map(xAt).join());
  check("followPath: the crop stays in the picture", path.keys.every((k) => k.x >= 0 && k.x + path.w <= 1 + 1e-9));
  check("cropAt: holds until a cut, then jumps", near(cropAt(path, 3.99).x, cropAt(path, 3.9).x) && Math.abs(cropAt(path, 4).x - cropAt(path, 3.99).x) > 0.3);
  const alone = followPath(two, crop, null, null);
  check("followPath: no speakers, no cuts", alone.keys.every((k) => !k.cut), JSON.stringify(alone.keys.filter((k) => k.cut)));
  // A face drifting slowly: the crop waits, then eases after it without jumping.
  const drift: Faces = { step: STEP, start: 0, end: 10, tracks: [{ boxes: ts.map((t) => ({ t, x: 0.3 + t * 0.03, y: 0.3, w: 0.1, h: 0.2 })) }] };
  const slow = followPath(drift, crop, null, null);
  const steps = slow.keys.slice(1).map((k, i) => Math.abs(k.x - slow.keys[i].x));
  check("followPath: eases, never jumps", Math.max(...steps) < 0.02 && slow.keys.at(-1)!.x > slow.keys[0].x + 0.2, `${Math.max(...steps)}`);
  // No speakers told apart: by mouth. A big face near the camera (left) whose mouth always reads high, and a small one
  // at the back (right) that reads low, but higher when it speaks (3-6 s).
  const back = (t: number) => t >= 3 && t < 6;
  const byMouth: Faces = {
    step: STEP,
    start: 0,
    end: 10,
    tracks: [
      { boxes: ts.map((t, i) => ({ t, x: 0.05, y: 0.2, w: 0.25, h: 0.5, m: (back(t) ? 0.4 : 0.6) + (i % 2) * 0.1 })) },
      { boxes: ts.map((t, i) => ({ t, x: 0.75, y: 0.3, w: 0.08, h: 0.15, m: (back(t) ? 0.25 : 0.1) + (i % 2) * 0.02 })) },
    ],
  };
  const spoken = ts.map((t) => ({ text: "söz", start: t, end: t + 0.18 }));
  const talks = talkByMouth(byMouth, spoken);
  const faceAt = (t: number) => talks.find((x) => t >= x.start && t < x.end)?.face;
  check("talkByMouth: the quiet face at the back when it speaks", faceAt(4.5) === 1 && faceAt(1) === 0 && faceAt(8.5) === 0, JSON.stringify(talks));
  const byTalk = followPath(byMouth, crop, null, null, talks);
  check("followPath: by mouth, to the back and back again", cropAt(byTalk, 4.5).x > 0.5 && cropAt(byTalk, 1).x < 0.2 && cropAt(byTalk, 8.5).x < 0.2);
  const silent = talkByMouth(byMouth, []);
  check("talkByMouth: no speech, no one", silent.length === 0);
  const muted = talkByMouth({ ...byMouth, tracks: [byMouth.tracks[0], { ...byMouth.tracks[1], speaker: -1 }] }, spoken);
  check("talkByMouth: a face set to not speaking is never picked", muted.every((x) => x.face === 0));
  check("readCrop: keeps follow", readCrop({ ...crop, follow: true })?.follow === true && readCrop(crop)?.follow === undefined);
}

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nall passed");
