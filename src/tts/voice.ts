// The dub's voice, apart from the worker that reads with it, so the speakers (and the MCP server, which shares
// them) can keep one per speaker without loading the worker.

import { isMtLang, type MtLang } from "../engine/languages";

/** The text-to-speech models; Supertonic and Chatterbox read every dub language, the others only Turkish. */
export type VoiceModel = "ema" | "mini" | "ahenk" | "supertonic" | "chatterbox";

/** The language the dub is read in: the transcript's, or its translation. */
export type DubLang = MtLang;

export interface Voice {
  lang: DubLang;
  model: VoiceModel;
  /**
   * One of Supertonic's voices (M1–M5, F1–F5); with Chatterbox, one of its ready-made voices (CHATTERBOX_VOICES)
   * or OWN_VOICE; the other models have one voice each.
   */
  style: string;
  /** Semitones; below 0 is deeper. */
  pitch: number;
  /** The same seed gives the same reading. */
  seed: number;
}

export const VOICE_MODELS: readonly VoiceModel[] = ["ema", "mini", "ahenk", "supertonic", "chatterbox"];

/** The models that read any dub language, not only Turkish. */
export const MULTILINGUAL: readonly VoiceModel[] = ["supertonic", "chatterbox"];

/** Chatterbox's ready-made voices, as its pack names them. */
export const CHATTERBOX_VOICES = ["male", "female"] as const;

/**
 * Chatterbox reads each speaker in their own voice, taken from what they say in the file. Only when the dub is
 * in another language than the file's: a dub in the file's own language would put new words in their mouths.
 */
export const OWN_VOICE = "own";

/** Read in the speaker's own voice (see OWN_VOICE). */
export const isOwnVoice = (v: Voice) => v.model === "chatterbox" && v.style === OWN_VOICE;

/** Models whose pitch is left alone: Supertonic has voices instead, Chatterbox the speaker's own. */
export const keepsPitch = (m: VoiceModel) => m === "supertonic" || m === "chatterbox";

export const DEFAULT_VOICE: Voice = { lang: "tr", model: "ema", style: "M3", pitch: 0, seed: 0 };

/**
 * A language other than Turkish is read by Supertonic, unless Chatterbox reads it; a saved voice from before
 * languages reads Turkish.
 */
export function fitVoice(v: Voice): Voice {
  const lang = isMtLang(v.lang) ? v.lang : "tr";
  return { ...v, lang, model: lang === "tr" || MULTILINGUAL.includes(v.model) ? v.model : "supertonic" };
}

export const sameVoice = (a: Voice, b: Voice) =>
  a.lang === b.lang && a.model === b.model && a.style === b.style && a.pitch === b.pitch && a.seed === b.seed;

/** Two lists of voices, one per speaker, alike. */
export const sameVoices = (a: readonly Voice[], b: readonly Voice[]) =>
  a.length === b.length && a.every((v, i) => sameVoice(v, b[i]));

/**
 * The voice a speaker is read with: the one they were given, in the dub's language (a model that does not read
 * it gives way to Supertonic), else the dub's.
 */
export const voiceFor = (main: Voice, own: Voice | null | undefined): Voice =>
  own ? fitVoice({ ...own, lang: main.lang }) : main;

/** A voice read back from a project; null when missing or broken. */
export function readVoice(x: unknown): Voice | null {
  const v = x as Partial<Voice> | null;
  if (!v || typeof v !== "object") return null;
  const num = (n: unknown, d: number) => (typeof n === "number" && Number.isFinite(n) ? n : d);
  return fitVoice({
    lang: typeof v.lang === "string" && isMtLang(v.lang) ? v.lang : "tr",
    model: VOICE_MODELS.includes(v.model as VoiceModel) ? (v.model as VoiceModel) : DEFAULT_VOICE.model,
    style: typeof v.style === "string" ? v.style : DEFAULT_VOICE.style,
    pitch: num(v.pitch, 0),
    seed: Math.max(0, Math.floor(num(v.seed, 0))),
  });
}
