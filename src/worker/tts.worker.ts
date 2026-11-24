/// <reference lib="webworker" />
// Dubbing: reads every line aloud with EMA Lightning, Antalia Mini, Ahenk Cep, Supertonic 3 or Chatterbox and places it at the line's start time. A line that
// does not fit before the next one is spoken faster, up to MAX_SPEED; past that it runs over and the next line
// starts late. The voice's pitch is moved by synthesising at a matching speed and resampling, so it does not change
// how long a line takes. Supertonic speaks at 44.1 kHz; its lines are brought to 48 kHz in the same resampling.
// Supertonic swallows the end of a line when pushed much past its own pace, so it is sped up less, may start a
// little before its line instead, and keeps its pitch. Chatterbox cannot be asked for a pace at all: its line is
// made once at its own and then time-stretched (stretch.ts), and it keeps its pitch, the speaker's own or a
// ready-made voice's. Its own-voice readings take each speaker's voice from a stretch of their speech in the file.
//
// Nothing is heard past `end` (the video's end, or the trim's): when the last line runs over it, it and the lines
// before it move earlier into the pauses between them; with no pause left, the lines of the last seconds are read
// faster, as far as the model allows, from the last back. What still runs over is reported, so a line can be
// shortened.

import { CHATTERBOX_VOICES, isOwnVoice, keepsPitch, type DubLang, type Voice, type VoiceModel } from "../tts/voice";
import { ALL_FORMATS, AudioSampleSink, BlobSource, Input } from "mediabunny";
import * as ort from "onnxruntime-web/webgpu";
import ortWasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url";
import ortMjsUrl from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url";
import { packFileUrl, VOICE_PACKS } from "../models";
import { Ahenk, type AhenkManifest } from "../tts/ahenk";
import { Chatterbox, MAX_REFERENCE, type ChatterboxManifest, type ChatterboxVoice } from "../tts/chatterbox";
import type { DubClip } from "../tts/dub";
import { Ema, loadNormalizer, RATE, type EmaMeta } from "../tts/ema";
import { Mini, type MiniManifest } from "../tts/mini";
import { stretch } from "../tts/stretch";
import { Supertonic, type SupertonicManifest } from "../tts/supertonic";
import { fetchAll, fetchManifest } from "./modelStore";
import { readPcm } from "./pcm";
import { W } from "../i18n/worker";

declare const self: DedicatedWorkerGlobalScope;

export interface DubLine {
  start: number;
  end: number;
  text: string;
  /** Read in this voice instead of the dub's: another speaker's. */
  voice?: Voice;
  /** Who says it, when the speakers were told apart: whose own voice reads it (OWN_VOICE). */
  speaker?: number;
}

/** Where a speaker's own voice is taken from (OWN_VOICE): their speech in the file. */
export interface DubSource {
  file: File;
  /**
   * Per speaker (-1: lines nobody was told to say), stretches of the file where only they speak, the longest
   * first; the cleanest of them is used.
   */
  refs: { speaker: number; start: number; end: number }[];
}

export type { DubLang, Voice, VoiceModel };

/** The last line heard runs past the end by `seconds`, even moved and sped up; it starts at `start` in the media. */
export interface DubOverflow {
  start: number;
  seconds: number;
}

export type ToTts =
  /** `end`: where the dub must be over by, at the latest. */
  | { type: "dub"; jobId: number; lines: DubLine[]; duration: number; end: number; voice: Voice; source?: DubSource }
  | { type: "preview"; jobId: number; text: string; voice: Voice; speaker?: number; source?: DubSource }
  | { type: "cancel"; jobId: number };

export type FromTts =
  | { type: "download"; jobId: number; loaded: number; total: number }
  | { type: "progress"; jobId: number; done: number; total: number }
  | { type: "done"; jobId: number; clips: DubClip[]; overflow: DubOverflow | null; elapsed: number }
  | { type: "preview"; jobId: number; audio: Float32Array }
  | { type: "cancelled"; jobId: number }
  | { type: "error"; jobId: number; message: string };

/** Approximate; the real size is settled once the download finishes. */
const ORT_WASM_SIZE = 26_800_000;
const MAX_SPEED = 1.35;
/** Supertonic reads at 1.05 already; past about 1.2 in all it starts dropping the last syllables. */
const MAX_SPEED_SUPERTONIC = 1.15;
/** How much earlier than its line a Supertonic line may start, into the silence before it. */
const LEAD_SUPERTONIC = 0.4;
/** Chatterbox is stretched, not asked to hurry: past about 1.3 the stretching starts to be heard. */
const MAX_SPEED_CHATTERBOX = 1.3;
const LEAD_CHATTERBOX = 0.3;
/** How far back from the end lines may be read faster to fit the last one in. */
const TAIL = 20;
/** Silence kept between two lines when the first one runs late. */
const GAP = 0.05;
/** Silence between sentences when reading standalone text (no media clock). */
const FREE_GAP = 0.22;

const post = (m: FromTts, transfer: Transferable[] = []) => self.postMessage(m, transfer);
const cancelled = new Set<number>();

interface Speaker {
  /** Samples per second of what speak() returns. */
  rate: number;
  /** `who`: the speaker saying it, for a voice taken from them. */
  speak(text: string, speed: number, voice: Voice, who?: number): Promise<Float32Array>;
}

/** One of the Turkish-only models, which speak at RATE. */
const turkish = (m: { speak(text: string, speed?: number, seed?: number): Promise<Float32Array> }): Speaker => ({
  rate: RATE,
  speak: (text, speed, voice) => m.speak(text, speed, voice.seed),
});

const speakers = new Map<VoiceModel, Promise<Speaker>>();
/** WebGPU adapter, or null for the CPU; set with the runtime, once, before the first session. */
let adapter: GPUAdapter | null | undefined;

// ---- Chatterbox: its voices and its readings ----

/** Where the speakers' own voices come from in the job at hand; null outside a translated dub of a file. */
let source: DubSource | null = null;
/** The voices made so far, by what they were made from (a ready-made voice, or a stretch of a file). */
const chatterVoices = new Map<string, Promise<ChatterboxVoice>>();
/**
 * Lines read so far at their own pace, so one that needs to go faster is stretched rather than read again (which
 * would take as long and come out differently). The latest few: a line is re-read right after, or at the end.
 */
const readings = new Map<string, Float32Array>();
const READINGS_KEPT = 48;

/** The stretches of the file `who`'s own voice may be taken from: theirs, else those for anyone. */
function referencesOf(who: number | undefined) {
  const refs = source?.refs ?? [];
  const own = refs.filter((r) => r.speaker === who);
  if (own.length) return own;
  const any = refs.filter((r) => r.speaker === -1);
  return any.length ? any : refs.slice(0, 1);
}

/**
 * How good a reference `x` makes: how far its speech stands above the noise between the words (dB), and its
 * length, up to the few seconds that make a likeness. Music or a noisy room under the speech is copied into the
 * voice; a stretch of a second or two catches too little of it.
 */
function referenceScore(x: Float32Array, rate: number): number {
  const size = Math.round(0.02 * rate);
  const levels: number[] = [];
  for (let i = 0; i + size <= x.length; i += size) {
    let e = 0;
    for (let j = i; j < i + size; j++) e += x[j] * x[j];
    levels.push(Math.sqrt(e / size));
  }
  if (levels.length < 10) return -Infinity;
  levels.sort((a, b) => a - b);
  const noise = levels[Math.floor(levels.length * 0.1)] + 1e-5;
  const speech = levels[Math.floor(levels.length * 0.9)];
  return 20 * Math.log10(speech / noise) + 3 * Math.min(x.length / rate, 6);
}

/** `start`..`end` of `file`, mono at `rate`; null when the browser cannot decode it here. */
async function readReference(file: File, start: number, end: number, rate: number): Promise<Float32Array | null> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track || !(await track.canDecode())) return null;
    return await readPcm(new AudioSampleSink(track), track.sampleRate, start, Math.min(end, start + MAX_REFERENCE), rate);
  } catch (e) {
    console.warn("Could not read the speaker's voice from the file", e);
    return null;
  } finally {
    input.dispose();
  }
}

/**
 * The voice to read `who`'s line in: their own from the file (OWN_VOICE), else a ready-made one; and a key that
 * names what it was made from.
 */
function chatterVoice(cb: Chatterbox, voice: Voice, who: number | undefined): { key: string; voice: Promise<ChatterboxVoice> } {
  const refs = isOwnVoice(voice) && source ? referencesOf(who) : [];
  const preset = (CHATTERBOX_VOICES as readonly string[]).includes(voice.style) ? voice.style : CHATTERBOX_VOICES[0];
  const file = source?.file;
  const key =
    refs.length && file
      ? `own:${file.name}:${file.size}:${file.lastModified}:${refs.map((r) => `${r.start}-${r.end}`).join(",")}`
      : `preset:${preset}`;
  let v = chatterVoices.get(key);
  if (!v) {
    v = (async () => {
      let own: Float32Array | null = null;
      let best = -Infinity;
      for (const r of file ? refs : []) {
        const x = await readReference(file!, r.start, r.end, cb.rate);
        const score = x ? referenceScore(x, cb.rate) : -Infinity;
        if (x && score > best) {
          best = score;
          own = x;
        }
      }
      // A file the worker cannot decode reads in a ready-made voice rather than not at all.
      return cb.encode(own?.length ? own : cb.preset(preset));
    })();
    chatterVoices.set(key, v);
    v.catch(() => chatterVoices.delete(key));
  }
  return { key, voice: v };
}

function chatterbox(cb: Chatterbox): Speaker {
  return {
    rate: cb.rate,
    async speak(text, speed, voice, who) {
      const v = chatterVoice(cb, voice, who);
      const key = `${v.key}|${voice.lang}|${voice.seed}|${text}`;
      let natural = readings.get(key);
      if (!natural) {
        natural = await cb.speak(text, voice.lang, await v.voice, voice.seed);
        readings.set(key, natural);
        if (readings.size > READINGS_KEPT) readings.delete(readings.keys().next().value!);
      }
      return stretch(natural, speed, cb.rate);
    },
  };
}

async function load(jobId: number, model: VoiceModel): Promise<Speaker> {
  const pack = VOICE_PACKS[model];
  const { data: meta } = await fetchManifest<Record<string, any>>(packFileUrl(pack, pack.manifest));
  if (!meta) throw new Error(W.noTtsModel);
  const names = pack.files;
  const runtime = adapter === undefined ? [{ url: ortWasmUrl, size: ORT_WASM_SIZE, approx: true }] : [];
  const files = await fetchAll(
    [...names.map((n) => ({ url: packFileUrl(pack, n), size: meta.files[n] as number })), ...runtime],
    (loaded, total) => post({ type: "download", jobId, loaded, total }),
  );

  if (adapter === undefined) {
    adapter = (await navigator.gpu?.requestAdapter().catch(() => null)) ?? null;
    ort.env.wasm.wasmBinary = files[names.length].buffer as ArrayBuffer;
    // See asr.worker.ts: wasm threads load this script, not the worker bundle.
    if (import.meta.env.PROD) ort.env.wasm.wasmPaths = { mjs: new URL(ortMjsUrl, self.location.href) };
    ort.env.wasm.numThreads =
      adapter || !self.crossOriginIsolated ? 1 : Math.max(1, Math.min(4, Math.ceil((navigator.hardwareConcurrency || 2) / 2)));
    ort.env.logLevel = "error";
  }

  if (model === "chatterbox") {
    // Its language model keeps its cache on the GPU between steps, in 16-bit floats; on the CPU it would take
    // many times as long as the dub itself.
    if (!adapter) throw new Error(W.needsGpu(pack.name ?? model, null));
    if (!adapter.features.has("shader-f16")) throw new Error(W.noF16(pack.name ?? model));
    const byName = new Map(names.map((n, i) => [n, files[i]] as const));
    return chatterbox(await Chatterbox.load(ort, meta as ChatterboxManifest, byName));
  }

  const create = async (providers: string[]): Promise<Speaker> => {
    if (model === "mini") return turkish(await Mini.load(ort, meta as MiniManifest, files.slice(0, names.length), providers));
    const opts = { executionProviders: providers, graphOptimizationLevel: "all" as const };
    if (model === "supertonic") {
      const st = await Supertonic.load(ort, meta as SupertonicManifest, files.slice(0, names.length), opts);
      return { rate: st.rate, speak: (text, speed, voice) => st.speak(text, voice.lang, voice.style, speed, voice.seed) };
    }
    // Sequential: the wasm runtime rejects concurrent initialisation.
    if (model === "ahenk") {
      const [text, cond, step, decoder] = files;
      const sessions = {
        text: await ort.InferenceSession.create(text, opts),
        cond: await ort.InferenceSession.create(cond, opts),
        step: await ort.InferenceSession.create(step, opts),
        decoder: await ort.InferenceSession.create(decoder, opts),
      };
      return turkish(new Ahenk(ort, meta as AhenkManifest, sessions));
    }
    const [text, sound, decoder] = files;
    const sessions = {
      text: await ort.InferenceSession.create(text, opts),
      sound: await ort.InferenceSession.create(sound, opts),
      decoder: await ort.InferenceSession.create(decoder, opts),
    };
    return turkish(new Ema(ort, meta as EmaMeta, sessions, await loadNormalizer(files[3])));
  };
  try {
    return await create(adapter ? ["webgpu", "wasm"] : ["wasm"]);
  } catch (e) {
    if (!adapter) throw e;
    console.warn("WebGPU session failed, using the CPU", e);
    return create(["wasm"]);
  }
}

/** Loaded once per model; all stay loaded. */
function getSpeaker(jobId: number, model: VoiceModel) {
  let p = speakers.get(model);
  if (!p) {
    p = load(jobId, model);
    speakers.set(model, p);
    p.catch(() => speakers.delete(model));
  }
  return p;
}

/** Plays `x` `ratio` times faster by linear interpolation: higher and shorter above 1. */
function resample(x: Float32Array, ratio: number): Float32Array {
  if (Math.abs(ratio - 1) < 1e-9 || x.length < 2) return x;
  const y = new Float32Array(Math.floor((x.length - 1) / ratio) + 1);
  for (let k = 0; k < y.length; k++) {
    const pos = k * ratio;
    const i = Math.floor(pos);
    const b = i + 1 < x.length ? x[i + 1] : x[i];
    y[k] = x[i] + (b - x[i]) * (pos - i);
  }
  return y;
}

/** Below this, relative to the line's loudest sample (-50 dB), is silence. */
const SILENCE = 0.003;
/** Silence kept before and after the speech, so its first and last sounds are not clipped. */
const KEEP_BEFORE = 0.04;
const KEEP_AFTER = 0.08;

/**
 * The speech without the silence the model puts around it (Supertonic: about 0.4 s on each side), which would
 * otherwise push every following line later. The cut falls in silence; a few milliseconds of fade make sure.
 */
function trimSilence(x: Float32Array): Float32Array {
  let peak = 0;
  for (const v of x) peak = Math.max(peak, Math.abs(v));
  if (!peak) return x;
  const floor = peak * SILENCE;
  let first = 0;
  while (first < x.length && Math.abs(x[first]) <= floor) first++;
  let last = x.length - 1;
  while (last > first && Math.abs(x[last]) <= floor) last--;
  const from = Math.max(0, first - Math.round(KEEP_BEFORE * RATE));
  const to = Math.min(x.length, last + 1 + Math.round(KEEP_AFTER * RATE));
  if (from === 0 && to === x.length) return x;
  const y = x.slice(from, to);
  const fade = Math.min(Math.round(0.005 * RATE), y.length >> 1);
  for (let i = 0; i < fade; i++) {
    y[i] *= i / fade;
    y[y.length - 1 - i] *= i / fade;
  }
  return y;
}

/**
 * At RATE; `speed` above 1 speaks faster; `who` says it. The pitch shift leaves the length as it would be without
 * it.
 */
async function speak(speaker: Speaker, text: string, voice: Voice, speed = 1, who?: number) {
  const ratio = keepsPitch(voice.model) ? 1 : 2 ** (voice.pitch / 12);
  return trimSilence(resample(await speaker.speak(text, speed / ratio, voice, who), (ratio * speaker.rate) / RATE));
}

/** How far a model's line may be sped up, and how much earlier than its line it may start. */
function leeway(model: VoiceModel) {
  if (model === "supertonic") return { maxSpeed: MAX_SPEED_SUPERTONIC, lead: LEAD_SUPERTONIC };
  if (model === "chatterbox") return { maxSpeed: MAX_SPEED_CHATTERBOX, lead: LEAD_CHATTERBOX };
  return { maxSpeed: MAX_SPEED, lead: 0 };
}

async function dub(jobId: number, lines: DubLine[], duration: number, end: number, voice: Voice) {
  const started = performance.now();
  // Every model the dub needs is ready before the first line, so a second speaker's download does not stall it
  // halfway.
  const models = [...new Set([voice.model, ...lines.map((l) => l.voice?.model ?? voice.model)])];
  for (const m of models) await getSpeaker(jobId, m);
  /** The voice a line is read in, its model, and how far that model may be sped up or start early. */
  const readerOf = async (line: DubLine) => {
    const v = line.voice ?? voice;
    return { voice: v, speaker: await getSpeaker(jobId, v.model), ...leeway(v.model) };
  };
  const clips: DubClip[] = [];
  /** Per clip: its line, and its length at the model's own pace and how much faster it was read. */
  const made: { line: number; natural: number; speed: number }[] = [];
  const length = (c: DubClip) => c.audio.length / RATE;
  const timed = end > 0;
  let free = 0; // where the previous clip ends
  for (let i = 0; i < lines.length; i++) {
    if (cancelled.has(jobId)) return post({ type: "cancelled", jobId });
    post({ type: "progress", jobId, done: i, total: lines.length });
    const line = lines[i];
    const { voice: v, speaker, maxSpeed, lead } = await readerOf(line);
    let audio = await speak(speaker, line.text, v, 1, line.speaker);
    const seconds = audio.length / RATE;
    if (!timed) {
      if (!audio.length) continue;
      clips.push({ line: i, start: free, audio });
      made.push({ line: i, natural: seconds, speed: 1 });
      free += seconds + FREE_GAP;
      continue;
    }
    const next = i + 1 < lines.length ? lines[i + 1].start : Math.max(duration, line.end);
    // Too long for its place: start earlier, as far as the silence before it allows, then speak faster.
    let start = Math.max(line.start, free);
    if (seconds > next - start) start = Math.max(free, line.start - lead, Math.min(start, next - seconds));
    const room = next - start;
    let speed = 1;
    if (seconds > room && room > 0) {
      speed = Math.min(maxSpeed, seconds / room);
      audio = await speak(speaker, line.text, v, speed, line.speaker);
    }
    if (!audio.length) continue;
    clips.push({ line: i, start, audio });
    made.push({ line: i, natural: seconds, speed });
    free = start + audio.length / RATE + GAP;
  }

  // The last clip whose line starts before `end` must be over by then. By its line, not by where it was placed:
  // lines running late may have pushed a short last one ("Bye.") past the end altogether.
  let last = -1;
  if (timed) for (let k = 0; k < clips.length; k++) if (lines[made[k].line].start < end) last = k;
  let overflow: DubOverflow | null = null;
  if (last >= 0 && clips[last].start + length(clips[last]) > end) {
    /** Moves the last clip, and the ones before it as it reaches them, earlier into the pauses between them; what is left over. */
    const fit = () => {
      let over = clips[last].start + length(clips[last]) - end;
      for (let k = last; k >= 0 && over > 0; k--) {
        const before = k > 0 ? clips[k - 1].start + length(clips[k - 1]) + GAP : 0;
        const shift = Math.min(over, Math.max(0, clips[k].start - before));
        for (let j = k; j <= last; j++) clips[j].start -= shift;
        over -= shift;
      }
      return over;
    };
    let over = fit();
    // No pause left: the lines before the end read faster too, as far as the model allows, from the last back.
    for (let k = last; k >= 0 && over > 0.05; k--) {
      const m = made[k];
      if (lines[m.line].start < end - TAIL) break;
      const { voice: v, speaker, maxSpeed } = await readerOf(lines[m.line]);
      if (m.speed >= maxSpeed) continue;
      if (cancelled.has(jobId)) return post({ type: "cancelled", jobId });
      const audio = await speak(speaker, lines[m.line].text, v, maxSpeed, lines[m.line].speaker);
      if (!audio.length) continue;
      clips[k].audio = audio;
      m.speed = maxSpeed;
      over = fit();
    }
    // A few hundredths are not worth a word.
    if (over > 0.05) overflow = { start: lines[made[last].line].start, seconds: over };
  }

  post(
    { type: "done", jobId, clips, overflow, elapsed: (performance.now() - started) / 1000 },
    clips.map((c) => c.audio.buffer as ArrayBuffer),
  );
}

self.onmessage = (ev: MessageEvent<ToTts>) => {
  const m = ev.data;
  if (m.type === "cancel") {
    cancelled.add(m.jobId);
    return;
  }
  source = m.source ?? null;
  const job =
    m.type === "dub"
      ? dub(m.jobId, m.lines, m.duration, m.end, m.voice)
      : getSpeaker(m.jobId, m.voice.model)
          .then((speaker) => speak(speaker, m.text, m.voice, 1, m.speaker))
          .then((audio) => post({ type: "preview", jobId: m.jobId, audio }, [audio.buffer as ArrayBuffer]));
  job
    .catch((e) => post({ type: "error", jobId: m.jobId, message: e instanceof Error ? e.message : String(e) }))
    .finally(() => cancelled.delete(m.jobId));
};
