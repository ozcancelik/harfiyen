// Faces in one picture: YuNet (OpenCV Zoo, face_detection_yunet_2023mar, MIT), a 230 kB detector with a fixed
// 640×640 input. The picture is scaled so its long side is 640 and placed in the top left corner, the rest black;
// the model reads BGR values 0..255, as OpenCV's FaceDetectorYN gives it. Its three heads (strides 8, 16, 32) give
// a class and an objectness score and a box for every cell; the decoding is FaceDetectorYN's.

import type * as OrtWeb from "onnxruntime-web";
import type { Ort } from "../engine/models";
import { iou, type Box } from ".";

/** The model's input side, pixels. */
export const INPUT = 640;
const STRIDES = [8, 16, 32] as const;

/** Below this a cell is not a face. Low on purpose: a face missed is worse than a stray box, and the tracker drops strays. */
export const MIN_SCORE = 0.6;
/** Boxes overlapping a better one more than this are the same face. */
const NMS_IOU = 0.3;

/** A face found in one picture: its box as fractions of the picture, and how sure the model is. */
export interface Detection extends Box {
  score: number;
  /** The corners of the mouth, as fractions of the picture: the right one (in the picture's left) first. */
  mouth: [number, number, number, number];
}

/** The size the picture is drawn at in the input: its long side INPUT. */
export function inputSize(width: number, height: number) {
  const s = INPUT / Math.max(width, height);
  return { width: Math.max(1, Math.round(width * s)), height: Math.max(1, Math.round(height * s)) };
}

/** The model's input from INPUT×INPUT RGBA pixels: three planes, B, G, R, 0..255. */
export function toInput(rgba: Uint8ClampedArray | Uint8Array): Float32Array {
  const n = INPUT * INPUT;
  const out = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    out[i] = rgba[i * 4 + 2];
    out[n + i] = rgba[i * 4 + 1];
    out[2 * n + i] = rgba[i * 4];
  }
  return out;
}

/**
 * The faces in the model's outputs (by name: cls_8, obj_8, bbox_8, ...), for a picture drawn at `pw`×`ph` in the
 * input. Boxes are fractions of the picture, cut to it; best first.
 */
export function decode(out: Record<string, Float32Array>, pw: number, ph: number, minScore = MIN_SCORE): Detection[] {
  const found: Detection[] = [];
  for (const stride of STRIDES) {
    const cols = INPUT / stride;
    const cls = out[`cls_${stride}`];
    const obj = out[`obj_${stride}`];
    const bbox = out[`bbox_${stride}`];
    const kps = out[`kps_${stride}`];
    for (let i = 0; i < cls.length; i++) {
      const score = Math.sqrt(clamp01(cls[i]) * clamp01(obj[i]));
      if (score < minScore) continue;
      const r = Math.floor(i / cols);
      const c = i - r * cols;
      const cx = (c + bbox[i * 4]) * stride;
      const cy = (r + bbox[i * 4 + 1]) * stride;
      const w = Math.exp(bbox[i * 4 + 2]) * stride;
      const h = Math.exp(bbox[i * 4 + 3]) * stride;
      // Cut to the picture: the black padding holds no face.
      const x0 = Math.max(0, cx - w / 2);
      const y0 = Math.max(0, cy - h / 2);
      const x1 = Math.min(pw, cx + w / 2);
      const y1 = Math.min(ph, cy + h / 2);
      if (x1 - x0 < 2 || y1 - y0 < 2) continue;
      // Five points: the eyes, the nose, then the mouth's two corners.
      const k = (n: number) => kps ? [((c + kps[i * 10 + n * 2]) * stride) / pw, ((r + kps[i * 10 + n * 2 + 1]) * stride) / ph] : [0, 0];
      const mouth = [...k(3), ...k(4)] as Detection["mouth"];
      found.push({ x: x0 / pw, y: y0 / ph, w: (x1 - x0) / pw, h: (y1 - y0) / ph, score, mouth });
    }
  }
  return nms(found);
}

/** The best of each group of overlapping boxes, best first. */
export function nms(boxes: Detection[], limit = NMS_IOU): Detection[] {
  const sorted = [...boxes].sort((a, b) => b.score - a.score);
  const kept: Detection[] = [];
  for (const b of sorted) if (kept.every((k) => iou(k, b) <= limit)) kept.push(b);
  return kept;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** The model, loaded once. */
export class FaceDetector {
  private constructor(
    private ort: Ort,
    private session: OrtWeb.InferenceSession,
  ) {}

  static async create(ort: Ort, bytes: Uint8Array, provider: "wasm" | "cpu" = "wasm"): Promise<FaceDetector> {
    const session = await ort.InferenceSession.create(bytes, {
      executionProviders: [provider],
      graphOptimizationLevel: "all",
      logSeverityLevel: 3,
    });
    return new FaceDetector(ort, session);
  }

  /** The faces in INPUT×INPUT RGBA pixels holding a `pw`×`ph` picture in the top left corner. */
  async detect(rgba: Uint8ClampedArray | Uint8Array, pw: number, ph: number, minScore = MIN_SCORE): Promise<Detection[]> {
    const input = new this.ort.Tensor("float32", toInput(rgba), [1, 3, INPUT, INPUT]);
    const res = await this.session.run({ [this.session.inputNames[0]]: input });
    const out: Record<string, Float32Array> = {};
    for (const [k, v] of Object.entries(res)) out[k] = v.data as Float32Array;
    input.dispose();
    for (const v of Object.values(res)) v.dispose();
    return decode(out, pw, ph, minScore);
  }
}
