// Chatterbox Multilingual (Resemble AI, MIT), the v2 ONNX export with classifier-free guidance and alignment
// attention (hugbos/chatterbox-multilingual-ONNX-v2), on WebGPU (the MCP server runs it on the CPU): 23 languages, in a voice taken from a few
// seconds of reference speech. Four graphs:
//
//   speech encoder   reference audio (24 kHz) -> conditioning: a prompt for the language model (embeddings and
//                    speech tokens) and the speaker's x-vector and mel features for the decoder. Once per voice.
//   embed            text or speech tokens -> embeddings (float16), a batch of two for guidance
//   language model   a 0.5B Llama, 4-bit weights, one speech token per step with its key/value cache kept on the
//                    GPU; guidance is combined inside the graph, which also hands out the attention of the three
//                    heads that follow the text, so a reading that runs past its text is stopped (Analyzer)
//   decoder          speech tokens -> 24 kHz audio (flow matching, 6 steps, then a vocoder)
//
// Text is prepared and tokenized as upstream does it (chatterboxText). Long lines are read a sentence or so at a
// time. The model has no speed control: see stretch.ts.

import type { InferenceSession, Tensor } from "onnxruntime-web";
import type { Ort } from "../engine/models";
import { ChatterboxTokenizer, prepare, type TokenizerJson } from "./chatterboxText";

export interface ChatterboxManifest {
  sampleRate: number;
  /** Ready-made voices: their reference speech, 16-bit mono at sampleRate, a file each. */
  voices: { id: string; file: string }[];
  files: Record<string, number>;
}

/** A voice the model can speak in: what the speech encoder made of its reference. */
export interface ChatterboxVoice {
  /** The language model's prompt, float16, [1, condLen, 1024]. */
  cond: Uint16Array;
  condLen: number;
  /** The reference's own speech tokens, which the decoder continues from. */
  prompt: number[];
  xvec: Tensor;
  feat: Tensor;
}

const START = 6561;
const STOP = 6562;
const LAYERS = 30;
const KV_HEADS = 16;
const HEAD_DIM = 64;
const DIM = 1024;
/** Upstream's defaults for the multilingual model. */
const CFG = 0.5;
const TEMPERATURE = 0.8;
const EXAGGERATION = 0.5;
const REPETITION = 2.0;
const MIN_P = 0.05;
/** About 40 s of speech; the analyzer ends a reading long before. */
const MAX_STEPS = 1000;
/** Longest piece read in one go, in characters, and the silence between pieces. */
const MAX_CHARS = 250;
const PIECE_GAP = 0.15;
/** Loudness each piece is brought to (RMS of its speech), whatever the reference's level was. */
const TARGET_RMS = 0.08;
/**
 * Speech tokens (25 a second) kept after the alignment reaches the end of the text: the last word's sound runs on
 * a little past it. What follows is the model making things up: a long pause, then more mumbling.
 */
const TAIL_TOKENS = 12;
/**
 * A pause this long inside a piece is where the reading ended and made-up sound begins, once what comes before it
 * is long enough to have said the text (MIN_CHARS_PER_SECOND at most).
 */
const LONG_PAUSE = 0.7;
const MIN_CHARS_PER_SECOND = 22;
/** Below this, relative to the speech's loudness (-24 dB), is a pause, or the noise the reference brought along. */
const QUIET = 0.063;
/** Kept around the speech when its quiet start and end are cut. */
const KEEP_BEFORE = 0.05;
const KEEP_AFTER = 0.12;
/** The reference is cut to this: longer gives the decoder more to redo on every line, not a better voice. */
export const MAX_REFERENCE = 10;

// ---- float16 ----

const f32 = new Float32Array(1);
const u32 = new Uint32Array(f32.buffer);

function toHalf(v: number): number {
  f32[0] = v;
  const x = u32[0];
  const sign = (x >>> 16) & 0x8000;
  const e = ((x >>> 23) & 0xff) - 127 + 15;
  let m = x & 0x7fffff;
  if (e <= 0) {
    if (e < -10) return sign;
    m |= 0x800000;
    const s = 14 - e;
    return sign | ((m + (1 << (s - 1))) >> s);
  }
  if (e >= 31) return sign | 0x7c00;
  const r = sign | (e << 10) | (m >> 13);
  return m & 0x1000 ? r + 1 : r;
}

function fromHalf(h: number): number {
  const s = h & 0x8000 ? -1 : 1;
  const e = (h >> 10) & 0x1f;
  const m = h & 0x3ff;
  if (e === 0) return s * m * 2 ** -24;
  if (e === 31) return m ? NaN : s * Infinity;
  return s * (1 + m / 1024) * 2 ** (e - 15);
}

const halves = (a: ArrayLike<number>) => {
  const o = new Uint16Array(a.length);
  for (let i = 0; i < a.length; i++) o[i] = toHalf(a[i]);
  return o;
};

/** A float16 tensor's data as its bits: onnxruntime hands back a Uint16Array, or a Float16Array where there is one. */
const halfBits = (d: unknown) => (d instanceof Uint16Array ? d : halves(d as ArrayLike<number>));

function floats(d: unknown): Float32Array {
  if (d instanceof Uint16Array) {
    const o = new Float32Array(d.length);
    for (let i = 0; i < d.length; i++) o[i] = fromHalf(d[i]);
    return o;
  }
  return Float32Array.from(d as ArrayLike<number>);
}

/** A small seeded generator (mulberry32), so a seed always gives the same reading. */
function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** Pieces of at most MAX_CHARS, cut at sentence ends, else at commas, else at spaces. */
function pieces(text: string): string[] {
  const out: string[] = [];
  const cut = (s: string, re: RegExp, next?: RegExp): string[] =>
    s.length <= MAX_CHARS ? [s] : s.split(re).flatMap((p) => (next ? cut(p, next) : [p]));
  const parts = text
    .split(/(?<=[.!?…])\s+/)
    .flatMap((s) => cut(s, /(?<=[,;:])\s+/, / /));
  let cur = "";
  for (const p of parts) {
    if (cur && cur.length + 1 + p.length > MAX_CHARS) {
      out.push(cur);
      cur = p;
    } else cur = cur ? `${cur} ${p}` : p;
  }
  if (cur) out.push(cur);
  return out;
}

/**
 * Upstream's AlignmentStreamAnalyzer (as the v2 export's numpy port has it): follows which text token the speech
 * is at, keeps the reading from stopping before the end of its text, and stops it when it lingers past the end,
 * repeats itself, or runs implausibly long.
 */
class Analyzer {
  private rows: Float32Array[] = [];
  private frame = 0;
  private textPos = 0;
  private started = false;
  private complete = false;
  private completedAt = -1;
  /** The step at which the speech reached the end of the text; -1 until it does. */
  doneAt = -1;
  private tokens: number[] = [];
  private readonly size: number;
  private readonly cap: number;

  constructor(
    private from: number,
    private to: number,
  ) {
    this.size = to - from;
    this.cap = Math.max(150, this.size * 25);
  }

  /** `attn`: [3 layers, candidates, 16 heads, steps, keys]; changes `logits` in place. */
  step(logits: Float32Array, attn: Float32Array, dims: readonly number[], last: number | null) {
    const [, cands, heads, q, keys] = dims;
    const S = this.size;
    // Layers 9, 12 and 13, heads 2, 15 and 11; the conditional candidate.
    const picks: [number, number][] = [
      [0, 2],
      [1, 15],
      [2, 11],
    ];
    const at = (l: number, h: number, r: number, k: number) => attn[(((l * cands + 0) * heads + h) * q + r) * keys + k];
    const fresh: Float32Array[] = [];
    for (let r = this.frame === 0 ? this.to : 0; r < q; r++) {
      const row = new Float32Array(S);
      for (let s = 0; s < S; s++) row[s] = picks.reduce((sum, [l, h]) => sum + at(l, h, r, this.from + s), 0) / 3;
      if (this.frame + 1 < S) row.fill(0, this.frame + 1);
      fresh.push(row);
    }
    this.rows.push(...fresh);
    const A = this.rows;
    const n = A.length;
    const lastRow = fresh[fresh.length - 1] ?? new Float32Array(S);
    let cur = 0;
    for (let s = 1; s < S; s++) if (lastRow[s] > lastRow[cur]) cur = s;
    if (-4 < cur - this.textPos && cur - this.textPos < 7) this.textPos = cur;

    let tail = 0;
    for (let r = Math.max(0, n - 2); r < n; r++) for (let s = Math.max(0, S - 2); s < S; s++) tail = Math.max(tail, A[r][s]);
    let head = 0;
    for (let r = 0; r < n; r++) for (let s = 0; s < Math.min(4, S); s++) head = Math.max(head, A[r][s]);
    this.started = this.started || !(tail > 0.1 || head < 0.5);

    this.complete = this.complete || this.textPos >= S - 3;
    if (this.complete && this.completedAt < 0) {
      this.completedAt = n;
      this.doneAt = this.frame;
    }
    let longTail = false;
    let repeating = false;
    if (this.complete) {
      for (let s = Math.max(0, S - 3); s < S; s++) {
        let sum = 0;
        for (let r = this.completedAt; r < n; r++) sum += A[r][s];
        if (sum >= 5) longTail = true;
      }
      let total = 0;
      for (let r = this.completedAt; r < n; r++) {
        let m = 0;
        for (let s = 0; s < S - 5; s++) m = Math.max(m, A[r][s]);
        total += m;
      }
      repeating = total > 5;
    }
    if (last !== null) {
      this.tokens.push(last);
      if (this.tokens.length > 8) this.tokens.shift();
    }
    const stuck = this.tokens.length >= 3 && this.tokens.at(-1) === this.tokens.at(-2);
    const capped = this.frame >= this.cap;
    if (!capped && cur < S - 3 && S > 5) logits[STOP] = -32768;
    if (longTail || repeating || stuck || capped) {
      logits.fill(-32768);
      logits[STOP] = 32768;
    }
    this.frame++;
  }
}

/** Repetition penalty, temperature and min-p, as upstream samples. */
function sample(logits: Float32Array, seen: Set<number>, rand: () => number): number {
  for (const t of seen) logits[t] = logits[t] < 0 ? logits[t] * REPETITION : logits[t] / REPETITION;
  let max = -Infinity;
  for (let k = 0; k < logits.length; k++) {
    logits[k] /= TEMPERATURE;
    if (logits[k] > max) max = logits[k];
  }
  let sum = 0;
  let top = 0;
  for (let k = 0; k < logits.length; k++) {
    logits[k] = Math.exp(logits[k] - max);
    sum += logits[k];
    if (logits[k] > top) top = logits[k];
  }
  let kept = 0;
  for (let k = 0; k < logits.length; k++) {
    if (logits[k] < MIN_P * top) logits[k] = 0;
    kept += logits[k];
  }
  let r = rand() * kept;
  for (let k = 0; k < logits.length; k++) {
    if (!logits[k]) continue;
    r -= logits[k];
    if (r <= 0) return k;
  }
  return STOP;
}

/** Mean square of each 20 ms of `x`, and the speech's: the mean of the louder half. */
function frames(x: Float32Array, rate: number) {
  const size = Math.round(0.02 * rate);
  const energy: number[] = [];
  for (let i = 0; i < x.length; i += size) {
    let e = 0;
    const end = Math.min(x.length, i + size);
    for (let j = i; j < end; j++) e += x[j] * x[j];
    energy.push(e / (end - i));
  }
  const loud = [...energy].sort((a, b) => b - a).slice(0, Math.max(1, energy.length >> 1));
  return { size, energy, speech: loud.reduce((a, b) => a + b, 0) / loud.length };
}

/**
 * A piece without what is not its reading: the noise before and after the speech (the reference's room, which the
 * model copies), and anything after a long pause once the text has had time to be said (a reading that the
 * alignment did not stop). `chars`: the text's length.
 */
function clean(x: Float32Array, chars: number, rate: number): Float32Array {
  const { size, energy, speech } = frames(x, rate);
  if (!speech) return x;
  const quiet = speech * QUIET * QUIET;
  const loud = energy.map((e) => e > quiet);
  const first = loud.indexOf(true);
  if (first < 0) return new Float32Array(0);
  let last = loud.lastIndexOf(true);
  const pause = Math.round(LONG_PAUSE / 0.02);
  const said = Math.round(chars / MIN_CHARS_PER_SECOND / 0.02);
  for (let i = first, run = 0; i <= last; i++) {
    run = loud[i] ? 0 : run + 1;
    if (run >= pause && i - run - first >= said) {
      last = i - run;
      break;
    }
  }
  const from = Math.max(0, first * size - Math.round(KEEP_BEFORE * rate));
  const to = Math.min(x.length, (last + 1) * size + Math.round(KEEP_AFTER * rate));
  const y = x.slice(from, to);
  const fade = Math.min(Math.round(0.01 * rate), y.length >> 1);
  for (let i = 0; i < fade; i++) {
    y[i] *= i / fade;
    y[y.length - 1 - i] *= i / fade;
  }
  return y;
}

/** Brought to TARGET_RMS over its louder half (the speech, not the pauses), without clipping. */
function level(x: Float32Array): Float32Array {
  if (!x.length) return x;
  const block = 480;
  const energies: number[] = [];
  for (let i = 0; i < x.length; i += block) {
    let e = 0;
    const end = Math.min(x.length, i + block);
    for (let j = i; j < end; j++) e += x[j] * x[j];
    energies.push(e / (end - i));
  }
  energies.sort((a, b) => b - a);
  const loud = energies.slice(0, Math.max(1, energies.length >> 1));
  const rms = Math.sqrt(loud.reduce((a, b) => a + b, 0) / loud.length);
  let peak = 0;
  for (const v of x) peak = Math.max(peak, Math.abs(v));
  if (!rms || !peak) return x;
  const gain = Math.min(TARGET_RMS / rms, 0.98 / peak);
  for (let i = 0; i < x.length; i++) x[i] *= gain;
  return x;
}

export type ChatterboxSessions = Record<"encoder" | "embed" | "lm" | "decoder", InferenceSession>;
type Sessions = ChatterboxSessions;

export class Chatterbox {
  readonly rate: number;

  private constructor(
    private ort: Ort,
    meta: ChatterboxManifest,
    private sessions: Sessions,
    private tokenizer: ChatterboxTokenizer,
    /** The ready-made voices' reference speech, by name, in the manifest's order. */
    private presets: Map<string, Float32Array>,
  ) {
    this.rate = meta.sampleRate;
  }

  /**
   * `files`: the pack's, by name. WebGPU only: the language model keeps its cache on the GPU between steps.
   * Sessions are made one at a time: the runtime rejects concurrent ones.
   */
  static async load(ort: Ort, meta: ChatterboxManifest, files: Map<string, Uint8Array>) {
    const get = (name: string) => {
      const f = files.get(name);
      if (!f) throw new Error(`${name} missing`);
      return f;
    };
    const open = (name: string, extra: InferenceSession.SessionOptions = {}) =>
      ort.InferenceSession.create(get(`${name}.onnx`), {
        executionProviders: ["webgpu", "wasm"],
        graphOptimizationLevel: "all",
        externalData: [{ path: `${name}.onnx_data`, data: get(`${name}.onnx_data`) }],
        ...extra,
      });
    const cache: Record<string, "gpu-buffer"> = {};
    for (let l = 0; l < LAYERS; l++) for (const k of ["key", "value"]) cache[`present.${l}.${k}`] = "gpu-buffer";
    const sessions: Sessions = {
      encoder: await open("speech_encoder_q8"),
      embed: await open("embed_tokens_v2"),
      lm: await open("language_model_v2_q4", { preferredOutputLocation: cache }),
      decoder: await open("conditional_decoder_n6"),
    };
    return Chatterbox.withSessions(ort, meta, sessions, files);
  }

  /**
   * With sessions made elsewhere (the MCP server makes them on the CPU, from the files on disk); `files` needs only
   * the tokenizer and the ready-made voices.
   */
  static withSessions(ort: Ort, meta: ChatterboxManifest, sessions: Sessions, files: Map<string, Uint8Array>) {
    const get = (name: string) => {
      const f = files.get(name);
      if (!f) throw new Error(`${name} missing`);
      return f;
    };
    const tokenizer = new ChatterboxTokenizer(JSON.parse(new TextDecoder().decode(get("tokenizer.json"))) as TokenizerJson);
    const presets = new Map<string, Float32Array>();
    for (const v of meta.voices) {
      const bytes = get(v.file);
      const pcm = new Int16Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + (bytes.byteLength & ~1)));
      presets.set(v.id, Float32Array.from(pcm, (x) => x / 32768));
    }
    return new Chatterbox(ort, meta, sessions, tokenizer, presets);
  }

  /** A ready-made voice's reference speech: `id`'s, else the first one's. */
  preset(id: string): Float32Array {
    const audio = this.presets.get(id) ?? this.presets.values().next().value;
    if (!audio) throw new Error("no ready-made voice");
    return audio;
  }

  /** A voice from reference speech at `rate` (mono, the first MAX_REFERENCE seconds). */
  async encode(audio: Float32Array): Promise<ChatterboxVoice> {
    const x = audio.length > MAX_REFERENCE * this.rate ? audio.slice(0, MAX_REFERENCE * this.rate) : audio;
    const o = await this.sessions.encoder.run({ audio_values: new this.ort.Tensor("float32", x, [1, x.length]) });
    return {
      cond: halves(o.audio_features.data as Float32Array),
      condLen: o.audio_features.dims[1],
      prompt: Array.from(o.audio_tokens.data as BigInt64Array, Number),
      xvec: o.speaker_embeddings,
      feat: o.speaker_features,
    };
  }

  /** All of `text` in `voice`, at `rate`, read in `lang` (an ISO code the model knows). */
  async speak(text: string, lang: string, voice: ChatterboxVoice, seed = 0): Promise<Float32Array> {
    const out: Float32Array[] = [];
    const parts = pieces(text.replace(/\s+/g, " ").trim());
    for (let i = 0; i < parts.length; i++) {
      if (out.length) out.push(new Float32Array(Math.round(PIECE_GAP * this.rate)));
      out.push(level(await this.piece(parts[i], lang, voice, seed + i)));
    }
    const all = new Float32Array(out.reduce((n, c) => n + c.length, 0));
    let o = 0;
    for (const c of out) {
      all.set(c, o);
      o += c.length;
    }
    return all;
  }

  private i64(values: number[], dims: number[]): Tensor {
    return new this.ort.Tensor("int64", BigInt64Array.from(values, BigInt), dims);
  }

  private async piece(text: string, lang: string, voice: ChatterboxVoice, seed: number): Promise<Float32Array> {
    const { Tensor } = this.ort;
    const { embed, lm, decoder } = this.sessions;
    const textIds = this.tokenizer.encode(prepare(text, lang));
    const ids = [...textIds, START];
    const pos = [...textIds.map((t, k) => (t >= START ? 0 : k - 1)), 0];
    const n = ids.length;
    const exaggeration = new Tensor("float32", Float32Array.of(EXAGGERATION), [1]);

    // The prompt for both candidates of guidance: the voice, then the text.
    const te = await embed.run({
      input_ids: this.i64([...ids, ...ids], [2, n]),
      position_ids: this.i64([...pos, ...pos], [2, n]),
      exaggeration,
    });
    const textEmb = halfBits(te.inputs_embeds.data);
    te.inputs_embeds.dispose();
    let total = voice.condLen + n;
    const prompt = new Uint16Array(2 * total * DIM);
    for (let b = 0; b < 2; b++) {
      prompt.set(voice.cond, b * total * DIM);
      prompt.set(textEmb.subarray(b * n * DIM, (b + 1) * n * DIM), (b * total + voice.condLen) * DIM);
    }
    let x: Tensor = new Tensor("float16", prompt, [2, total, DIM]);
    let past: Record<string, Tensor> = {};
    for (let l = 0; l < LAYERS; l++)
      for (const k of ["key", "value"])
        past[`past_key_values.${l}.${k}`] = new Tensor("float16", new Uint16Array(0), [2, KV_HEADS, 0, HEAD_DIM]);
    const cfg = new Tensor("float16", Uint16Array.of(toHalf(CFG)), []);
    const analyzer = new Analyzer(voice.condLen, voice.condLen + textIds.length);
    const rand = random(seed);
    const seen = new Set([START]);
    const speech: number[] = [];
    let last: number | null = null;
    const release = () => {
      for (const t of Object.values(past)) if (t.location === "gpu-buffer") t.dispose();
    };
    try {
      for (let step = 0; step < MAX_STEPS; step++) {
        const out = await lm.run({
          inputs_embeds: x,
          attention_mask: this.i64(new Array(2 * total).fill(1), [2, total]),
          cfg_weight: cfg,
          ...past,
        });
        release();
        past = {};
        for (let l = 0; l < LAYERS; l++)
          for (const k of ["key", "value"]) past[`past_key_values.${l}.${k}`] = out[`present.${l}.${k}`];
        const [, q, vocab] = out.logits.dims;
        // Candidate 0 holds the guided logits.
        const logits = floats(out.logits.data).slice((q - 1) * vocab, q * vocab);
        analyzer.step(logits, out.attn_layers.data as Float32Array, out.attn_layers.dims, last);
        out.logits.dispose();
        out.attn_layers.dispose();
        const next = sample(logits, seen, rand);
        if (next === STOP) break;
        seen.add(next);
        last = next;
        if (next < START) speech.push(next);
        const e = await embed.run({
          input_ids: this.i64([next, next], [2, 1]),
          position_ids: this.i64([step + 1, step + 1], [2, 1]),
          exaggeration,
        });
        x = e.inputs_embeds;
        total++;
      }
    } finally {
      release();
    }
    // Past the end of the text (with room for the last word to finish), the model is making things up.
    if (analyzer.doneAt >= 0) speech.length = Math.min(speech.length, analyzer.doneAt + TAIL_TOKENS);
    if (!speech.length) return new Float32Array(0);
    const tokens = [...voice.prompt, ...speech];
    const o = await decoder.run({
      speech_tokens: this.i64(tokens, [1, tokens.length]),
      speaker_embeddings: voice.xvec,
      speaker_features: voice.feat,
    });
    const wav = (o.waveform.data as Float32Array).slice();
    o.waveform.dispose();
    return clean(wav, text.length, this.rate);
  }
}
