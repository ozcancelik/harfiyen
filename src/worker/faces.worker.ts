/// <reference lib="webworker" />
// Where the faces are (src/faces), on the CPU: the video is decoded at a few pictures a second, each scaled down
// to the detector's input, and the faces found are followed from one picture to the next.

import { ALL_FORMATS, BlobSource, CanvasSink, Input } from "mediabunny";
import * as ort from "onnxruntime-web/webgpu";
import ortWasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url";
import ortMjsUrl from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url";
import { STEP, Tracker, type Faces, type FaceTrack } from "../faces";
import { FaceDetector, INPUT, inputSize } from "../faces/detect";
import { mouthMotion, mouthPatch } from "../faces/mouth";
import type { Ort } from "../engine/models";
import { FACE_PACK, packFileUrl } from "../models";
import { fetchAll, fetchManifest } from "./modelStore";
import { W } from "../i18n/worker";

declare const self: DedicatedWorkerGlobalScope;

/** The faces of start..end (media time) of `file`. */
export type ToFaces = { type: "faces"; jobId: number; file: File; start: number; end: number } | { type: "cancel"; jobId: number };

export type FromFaces =
  | { type: "download"; jobId: number; loaded: number; total: number }
  | { type: "progress"; jobId: number; done: number }
  | { type: "done"; jobId: number; faces: Faces; elapsed: number }
  | { type: "cancelled"; jobId: number }
  | { type: "error"; jobId: number; message: string };

/** Approximate; the real size is settled once the download finishes. */
const ORT_WASM_SIZE = 26_800_000;
/** A face's picture in the list, pixels (square). */
const THUMB = 80;

const post = (m: FromFaces) => self.postMessage(m);
const cancelled = new Set<number>();
let detector: Promise<FaceDetector> | null = null;
let queue: Promise<void> = Promise.resolve();

async function load(jobId: number): Promise<FaceDetector> {
  const { data: cfg } = await fetchManifest<{ files: Record<string, number> }>(packFileUrl(FACE_PACK, FACE_PACK.manifest));
  if (!cfg) throw new Error(W.noFaceModel);
  const [model, wasm] = await fetchAll(
    [
      ...FACE_PACK.files.map((f) => ({ url: packFileUrl(FACE_PACK, f), size: cfg.files[f] })),
      { url: ortWasmUrl, size: ORT_WASM_SIZE, approx: true },
    ],
    (loaded, total) => post({ type: "download", jobId, loaded, total }),
  );
  ort.env.wasm.wasmBinary = wasm.buffer as ArrayBuffer;
  // See asr.worker.ts: wasm threads load this script, not the worker bundle.
  if (import.meta.env.PROD) ort.env.wasm.wasmPaths = { mjs: new URL(ortMjsUrl, self.location.href) };
  ort.env.wasm.numThreads = self.crossOriginIsolated
    ? Math.max(1, Math.min(4, Math.ceil((navigator.hardwareConcurrency || 2) / 2)))
    : 1;
  ort.env.logLevel = "error";
  return FaceDetector.create(ort as unknown as Ort, model);
}

function getDetector(jobId: number) {
  if (!detector) {
    detector = load(jobId);
    detector.catch(() => (detector = null));
  }
  return detector;
}

/** The best picture of a face so far: how good it is (sure and large), and the picture. */
interface Thumb {
  quality: number;
  canvas: OffscreenCanvas;
}

/** A square around the face in `input`, a little wider than its box, as a THUMB-sized picture. */
function grab(input: OffscreenCanvas, box: { x: number; y: number; w: number; h: number }, pw: number, ph: number) {
  const side = Math.max(box.w * pw, box.h * ph) * 1.35;
  const cx = (box.x + box.w / 2) * pw;
  const cy = (box.y + box.h / 2) * ph;
  const c = new OffscreenCanvas(THUMB, THUMB);
  const g = c.getContext("2d")!;
  g.fillStyle = "#000";
  g.fillRect(0, 0, THUMB, THUMB);
  g.drawImage(input, cx - side / 2, cy - side / 2, side, side, 0, 0, THUMB, THUMB);
  return c;
}

async function toDataUrl(c: OffscreenCanvas): Promise<string> {
  const blob = await c.convertToBlob({ type: "image/jpeg", quality: 0.8 });
  return new FileReaderSync().readAsDataURL(blob);
}

async function run(m: Extract<ToFaces, { type: "faces" }>) {
  const started = performance.now();
  const model = getDetector(m.jobId);
  const input = new Input({ source: new BlobSource(m.file), formats: ALL_FORMATS });
  try {
    let track;
    try {
      track = await input.getPrimaryVideoTrack();
    } catch {
      throw new Error(W.unknownFormat);
    }
    if (!track) throw new Error(W.noVideoTrack);
    if (!(await track.canDecode())) throw new Error(W.videoCodec(track.codec ?? W.unknownCodec));
    const detect = await model;
    if (cancelled.has(m.jobId)) return post({ type: "cancelled", jobId: m.jobId });

    const { width: pw, height: ph } = inputSize(track.displayWidth, track.displayHeight);
    const sink = new CanvasSink(track, { width: pw, height: ph, fit: "fill", poolSize: 2 });
    const frame = new OffscreenCanvas(INPUT, INPUT);
    const g = frame.getContext("2d", { willReadFrequently: true })!;
    g.fillStyle = "#000";
    g.fillRect(0, 0, INPUT, INPUT);

    const end = Math.min(m.end, await input.computeDuration());
    const times: number[] = [];
    for (let t = m.start; t < end; t += STEP) times.push(Math.round(t * 1000) / 1000);
    const tracker = new Tracker();
    const thumbs = new Map<number, Thumb>();
    /** Each face's mouth at its last look. */
    const mouths = new Map<number, { t: number; patch: Float32Array }>();
    let i = 0;
    let shown = performance.now();
    for await (const wrapped of sink.canvasesAtTimestamps(times)) {
      if (cancelled.has(m.jobId)) return post({ type: "cancelled", jobId: m.jobId });
      const t = times[i++];
      if (!wrapped) continue; // Before the first picture.
      g.drawImage(wrapped.canvas, 0, 0);
      const pixels = g.getImageData(0, 0, INPUT, INPUT).data;
      const found = await detect.detect(pixels, pw, ph);
      const ids = tracker.push(t, found);
      found.forEach((d, k) => {
        // How much the mouth moved since the look before (none when the face was missed then).
        const patch = mouthPatch(pixels, INPUT, INPUT, pw, ph, d.mouth);
        const was = mouths.get(ids[k]);
        if (patch && was && t - was.t < STEP * 1.5) tracker.mark(ids[k], mouthMotion(patch, was.patch));
        if (patch) mouths.set(ids[k], { t, patch });
        else mouths.delete(ids[k]);
        const quality = d.score * Math.sqrt(d.w * d.h);
        const had = thumbs.get(ids[k]);
        if (!had || quality > had.quality) thumbs.set(ids[k], { quality, canvas: grab(frame, d, pw, ph) });
      });
      const now = performance.now();
      if (now - shown > 250) {
        shown = now;
        post({ type: "progress", jobId: m.jobId, done: i / times.length });
      }
    }

    const tracks: FaceTrack[] = [];
    for (const { boxes, from } of tracker.finish()) {
      let best: Thumb | undefined;
      for (const id of from) {
        const th = thumbs.get(id);
        if (th && (!best || th.quality > best.quality)) best = th;
      }
      tracks.push({ boxes, ...(best && { thumb: await toDataUrl(best.canvas) }) });
    }
    const faces: Faces = { step: STEP, start: m.start, end, tracks };
    post({ type: "done", jobId: m.jobId, faces, elapsed: (performance.now() - started) / 1000 });
  } finally {
    input.dispose();
  }
}

self.onmessage = (ev: MessageEvent<ToFaces>) => {
  const m = ev.data;
  if (m.type === "cancel") {
    cancelled.add(m.jobId);
    return;
  }
  // One job at a time: a new one waits for the cancelled one to stop.
  queue = queue.then(() =>
    run(m)
      .catch((e) => post({ type: "error", jobId: m.jobId, message: e instanceof Error ? e.message : String(e) }))
      .finally(() => cancelled.delete(m.jobId)),
  );
};
