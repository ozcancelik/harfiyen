import { useEffect, useState, type RefObject } from "react";
import type { SpeechLang } from "../engine";
import { MT_LANGS } from "../engine/languages";
import { hasTranslation as canTranslateLang } from "../lib/lang";
import { LANG_NAMES } from "../i18n/langNames";
import { translateProgress, type TranslateState } from "../lib/useTranslator";
import {
  DEFAULT_VOICE,
  MAX_ORIGINAL,
  type DubLang,
  type DubState,
  type PreviewState,
  type Voice,
  type VoiceModel,
  voiceFor,
} from "../lib/useDubber";
import { gpuSupport, unavailable, type GpuSupport } from "../lib/modelLibrary";
import { speakerColor } from "../lib/speakers";
import { VOICE_PACKS } from "../models";
import { CHATTERBOX_VOICES, keepsPitch, OWN_VOICE } from "../tts/voice";
import { STUDIO } from "./CaptionStudio";
import { Progress } from "./Indicators";
import { OPT_NOTE, OPT_TEXT, OPT_TITLE, Select, type Option } from "./Select";
import {
  Button,
  Hint,
  Range,
  Row,
  RowGroup,
  RowLabel,
  RowValue,
  Section,
  SectionActions,
  Switch,
} from "./ui";
import { formatNumber, T } from "../i18n";

const MODELS: Record<
  VoiceModel,
  {
    name: string;
    size: string;
    link: string;
    note: string;
    /** One line in the model list. */
    short: string;
  }
> = {
  ema: {
    name: "EMA Lightning",
    size: "36 MB",
    link: "https://huggingface.co/canberkkkkkk/ema-lightning",
    note: T.dub.emaNote,
    short: T.dub.emaShort,
  },
  mini: {
    name: "Antalia Mini",
    size: "23 MB",
    link: "https://huggingface.co/cloud0day3/antalia-mini",
    note: T.dub.miniNote,
    short: T.dub.miniShort,
  },
  ahenk: {
    name: "Ahenk Cep",
    size: "18 MB",
    link: "https://huggingface.co/ozgurguler/ahenk-cep-tr",
    note: T.dub.ahenkNote,
    short: T.dub.ahenkShort,
  },
  supertonic: {
    name: "Supertonic 3",
    size: "203 MB",
    link: "https://huggingface.co/Supertone/supertonic-3",
    note: T.dub.supertonicNote,
    short: T.dub.supertonicShort,
  },
  chatterbox: {
    name: "Chatterbox",
    size: "865 MB",
    link: "https://huggingface.co/ResembleAI/chatterbox",
    note: T.dub.chatterboxNote,
    short: T.dub.chatterboxShort,
  },
};

/** The models that read each language. */
const LANG_MODELS: Record<DubLang, VoiceModel[]> = {
  tr: ["ema", "mini", "ahenk", "supertonic", "chatterbox"],
  en: ["supertonic", "chatterbox"],
  de: ["supertonic", "chatterbox"],
  fr: ["supertonic", "chatterbox"],
  es: ["supertonic", "chatterbox"],
  ru: ["supertonic", "chatterbox"],
};

/** Chatterbox's voices: the speaker's own from the video, and the ready-made ones. */
const CHATTERBOX: Record<string, { name: string; note: string }> = {
  [OWN_VOICE]: { name: T.dub.ownVoice, note: T.dub.ownVoiceNote },
  male: { name: T.dub.presetMale, note: T.dub.presetNote },
  female: { name: T.dub.presetFemale, note: T.dub.presetNote },
};

const LANG_OPTIONS: Option<DubLang>[] = MT_LANGS.map((l) => ({ value: l, label: LANG_NAMES[l] }));

/** Supertonic's voices, with the names and notes its demo gives them. */
const STYLES: Record<string, { name: string; note: string; group: string }> = {
  M1: { name: "Alex", note: T.dub.voices.M1, group: T.dub.male },
  M2: { name: "James", note: T.dub.voices.M2, group: T.dub.male },
  M3: { name: "Robert", note: T.dub.voices.M3, group: T.dub.male },
  M4: { name: "Sam", note: T.dub.voices.M4, group: T.dub.male },
  M5: { name: "Daniel", note: T.dub.voices.M5, group: T.dub.male },
  F1: { name: "Sarah", note: T.dub.voices.F1, group: T.dub.female },
  F2: { name: "Lily", note: T.dub.voices.F2, group: T.dub.female },
  F3: { name: "Jessica", note: T.dub.voices.F3, group: T.dub.female },
  F4: { name: "Olivia", note: T.dub.voices.F4, group: T.dub.female },
  F5: { name: "Emily", note: T.dub.voices.F5, group: T.dub.female },
};

const STYLE_OPTIONS = Object.entries(STYLES).map(([value, s]) => ({ value, label: s.name, group: s.group }));

const PITCHES = [
  { pitch: -2.5, label: T.dub.deep },
  { pitch: 0, label: T.dub.normal },
  { pitch: 3, label: T.dub.high },
];

/** "main" for the dub's own voice, else a speaker's number. */
type Whose = "main" | `${number}`;

/** A short name for a voice, to tell speakers' voices apart in the list. */
function voiceName(v: Voice) {
  if (v.model === "supertonic") return STYLES[v.style]?.name ?? v.style;
  if (v.model === "chatterbox") return CHATTERBOX[v.style]?.name ?? CHATTERBOX.male.name;
  const pitch = v.pitch ? ` ${v.pitch > 0 ? "+" : "−"}${Math.abs(v.pitch)}` : "";
  return `${MODELS[v.model].name}${pitch}`;
}

/**
 * A voice for a speaker given one of their own, unlike the others': with Supertonic the first of its voices no one
 * has yet, the other sex's first; with Chatterbox their own (where it may be used), else a ready-made one no one
 * has; with a model of one voice, the same voice higher or deeper.
 */
function suggestVoice(main: Voice, taken: Voice[], ownAllowed: boolean): Voice {
  if (main.model === "chatterbox") {
    const order = ownAllowed ? [OWN_VOICE, ...CHATTERBOX_VOICES] : [...CHATTERBOX_VOICES];
    const style = order.find((st) => !taken.some((v) => v.model === "chatterbox" && v.style === st));
    return { ...main, style: style ?? main.style };
  }
  if (main.model === "supertonic") {
    const other = main.style.startsWith("M") ? "F" : "M";
    const order = Object.keys(STYLES).sort((a, b) => Number(b[0] === other) - Number(a[0] === other));
    const style = order.find((st) => !taken.some((v) => v.model === "supertonic" && v.style === st));
    return { ...main, style: style ?? main.style };
  }
  const pitch = [3, -2.5, 1.5, -1.5, 2, -1].find((p) => !taken.some((v) => v.model === main.model && v.pitch === p));
  return { ...main, pitch: pitch ?? main.pitch };
}

const PRESET =
  "h-[26px] flex-1 rounded-ui border border-line bg-raised text-[12px] text-fg-2 hover:not-disabled:text-fg aria-pressed:border-cini aria-pressed:text-fg-strong disabled:opacity-45";

function previewLabel(p: PreviewState) {
  if (p.status === "download")
    return T.dub.previewModel(Math.floor((p.loaded / (p.total || 1)) * 100));
  if (p.status === "running") return T.dub.preparing;
  if (p.status === "playing") return T.dub.stop;
  return T.dub.listen;
}

/** The inspector's dubbing tab: read the transcript aloud with a synthetic voice. */
export function DubPanel({
  state,
  stale,
  canDub,
  busy,
  onDub,
  onCancel,
  on,
  onOn,
  original,
  onOriginal,
  onOverflow,
  onExtendTrim,
  fileName,
  voice,
  onVoice,
  preview,
  onListen,
  speakerVoices,
  translation,
  translationLang,
  sourceLang,
  translationStale,
  translate,
  canTranslateDub,
  onTranslateDub,
  onCancelTranslate,
  textMode = false,
  customText = "",
  onCustomText,
  textRef,
}: {
  state: DubState;
  /** The transcript changed after the dub was made. */
  stale: boolean;
  canDub: boolean;
  /** A video export is running. */
  busy: boolean;
  onDub: () => void;
  onCancel: () => void;
  on: boolean;
  onOn: (on: boolean) => void;
  /** How loud the file's own sound stays under the dub, 0 to MAX_ORIGINAL. */
  original: number;
  onOriginal: (v: number) => void;
  /** Shows the line that runs past the end. */
  onOverflow: () => void;
  /** Lengthens the trim so the dub fits; null when there is no more video after it. */
  onExtendTrim: (() => void) | null;
  fileName: string;
  voice: Voice;
  onVoice: (v: Voice) => void;
  preview: PreviewState;
  /** Reads a line in the voice being set: the first line, or the first `speaker` says. */
  onListen: (speaker?: number) => void;
  /**
   * The speakers, when there is more than one: each may be dubbed in a voice of their own (null: in `voice`).
   * Null when the speakers were not told apart.
   */
  speakerVoices?: {
    names: string[];
    voices: (Voice | null)[];
    onChange: (speaker: number, voice: Voice | null) => void;
  } | null;
  /** The job has a translation, into `translationLang`. */
  translation: boolean;
  translationLang: string | null;
  /** The transcript's language. */
  sourceLang: SpeechLang;
  /** The transcript changed after it was translated. */
  translationStale: boolean;
  translate: TranslateState;
  /** There is a transcript to translate and then read. */
  canTranslateDub: boolean;
  /** Translate, then dub the translation. */
  onTranslateDub: () => void;
  onCancelTranslate: () => void;
  /** Standalone text-to-speech (no underlying media file). */
  textMode?: boolean;
  customText?: string;
  onCustomText?: (text: string) => void;
  textRef?: RefObject<HTMLTextAreaElement | null>;
}) {
  const translating = translateProgress(translate);
  // While translating for the dub too: it starts with the voice chosen when it was asked for.
  const working = state.status === "download" || state.status === "running" || !!translating;
  // Whose voice the section below sets: the dub's own, or one speaker's.
  const [whosePick, setWhose] = useState<Whose>("main");
  const who = speakerVoices && whosePick !== "main" && Number(whosePick) < speakerVoices.names.length ? Number(whosePick) : null;
  const own = who !== null ? (speakerVoices!.voices[who] ?? null) : null;
  /** The voice the section below shows and sets. */
  const editing = own ? voiceFor(voice, own) : voice;
  /** Read in the dub's own voice, with none of their own yet. */
  const inMain = who !== null && !own;
  const setVoice = (v: Partial<Voice>) =>
    who !== null && own ? speakerVoices!.onChange(who, { ...editing, ...v }) : onVoice({ ...voice, ...v });
  const model = MODELS[voice.model];
  // Chatterbox needs a graphics card with 16-bit floats: why it cannot run here, once that is known.
  const [gpu, setGpu] = useState<GpuSupport | null>(null);
  useEffect(() => {
    let live = true;
    void gpuSupport().then((g) => live && setGpu(g));
    return () => {
      live = false;
    };
  }, []);
  const chatterboxIssue = gpu ? unavailable(VOICE_PACKS.chatterbox, gpu) : null;
  // A dub in the other language reads the translation into it.
  const fromTranslation = (!textMode || canTranslateDub) && voice.lang !== sourceLang;
  const hasTranslation = translation && translationLang === voice.lang;
  // The transcript is translated into the voice's language, when a model covers both.
  const translatable = canTranslateLang(sourceLang) && sourceLang !== voice.lang;
  // The one button translates first.
  const needsTranslation = fromTranslation && !hasTranslation && translatable;
  const ready = textMode && !fromTranslation ? customText.trim().length > 0 : needsTranslation ? canTranslateDub : canDub;
  // The language is the dub's, whoever's voice is being set.
  const setLang = (lang: DubLang) =>
    onVoice({ ...voice, lang, model: LANG_MODELS[lang].includes(voice.model) ? voice.model : LANG_MODELS[lang][0] });
  const whoseOptions: Option<Whose>[] = speakerVoices
    ? [
        { value: "main", label: T.dub.mainVoice },
        ...speakerVoices.names.map((name, i) => ({ value: `${i}` as Whose, label: name })),
      ]
    : [];
  // A speaker's own voice is only taken for a dub into another language than the file's.
  const ownAllowed = !textMode && voice.lang !== sourceLang;
  const giveOwn = () => {
    if (!speakerVoices || who === null) return;
    const taken = [voice, ...speakerVoices.voices.map((v) => voiceFor(voice, v))];
    speakerVoices.onChange(who, suggestVoice(voice, taken, ownAllowed));
  };
  // Chatterbox is offered where it can run (or when it is already chosen, to say why it cannot).
  const modelOptions = LANG_MODELS[voice.lang]
    .filter((id) => id !== "chatterbox" || (gpu && !chatterboxIssue) || editing.model === "chatterbox")
    .map((id) => ({ value: id, label: MODELS[id].name }));
  const chatterboxOptions = Object.entries(CHATTERBOX)
    .filter(([id]) => id !== OWN_VOICE || ownAllowed)
    .map(([value, v]) => ({ value, label: v.name }));
  /** The Chatterbox voice that reads: the own voice gives way to the ready-made male one where it may not be used. */
  const chatterboxStyle =
    editing.style === OWN_VOICE
      ? ownAllowed
        ? OWN_VOICE
        : CHATTERBOX_VOICES[0]
      : editing.style in CHATTERBOX
        ? editing.style
        : CHATTERBOX_VOICES[0];
  /** A model chosen for the voice, with a voice of its own that suits it. */
  const chooseModel = (id: VoiceModel) => {
    let style = editing.style;
    if (id === "chatterbox" && !(style in CHATTERBOX)) style = ownAllowed ? OWN_VOICE : CHATTERBOX_VOICES[0];
    if (id === "supertonic" && !(style in STYLES)) style = DEFAULT_VOICE.style;
    setVoice({ model: id, style });
  };
  return (
    <div className={STUDIO}>
      <Section title={T.dub.title}>
        <Hint>
          {textMode && !fromTranslation
            ? T.dub.textNote
            : fromTranslation
              ? T.dub.translationNote(LANG_NAMES[voice.lang])
              : T.dub.transcriptNote}{" "}
          {T.dub.downloadNote(model.size)}
        </Hint>
        <RowGroup>
          <RowLabel>{T.dub.language}</RowLabel>
          <Select<DubLang>
            label={T.dub.languageLabel}
            value={voice.lang}
            options={LANG_OPTIONS}
            onChange={setLang}
            disabled={working}
            render={(o) => <span className={OPT_TITLE}>{o.label}</span>}
          />
        </RowGroup>
        {textMode && !fromTranslation && (
          <textarea
            ref={textRef}
            rows={5}
            className="block w-full resize-y rounded-ui border border-line bg-bg px-2.5 py-2 text-[13px] leading-[1.55] text-fg outline-none focus:border-cini disabled:opacity-45 [font-family:inherit]"
            placeholder={
              voice.lang === "tr"
                ? "Okunacak metni buraya yaz ya da yapıştır…"
                : "Write or paste the text to read aloud…"
            }
            value={customText}
            disabled={working}
            aria-label={T.dub.textLabel}
            onChange={(e) => onCustomText?.(e.target.value)}
          />
        )}
        {fromTranslation && !hasTranslation && !translatable && (
          <Hint>
            {T.dub.noModel(LANG_NAMES[voice.lang], LANG_NAMES[sourceLang])}
          </Hint>
        )}
        {needsTranslation && (
          <Hint>
            {T.dub.needsTranslation(LANG_NAMES[voice.lang])}
          </Hint>
        )}
        {fromTranslation && hasTranslation && translationStale && (
          <Hint>
            {T.dub.translationStale}
          </Hint>
        )}
        {translating && <Progress {...translating} />}
        {state.status === "download" && (
          <Progress
            label={T.dub.downloading(Math.floor((state.loaded / (state.total || 1)) * 100))}
            value={state.loaded / (state.total || 1)}
          />
        )}
        {state.status === "running" && (
          <Progress
            label={state.total ? T.dub.speaking(state.done, state.total) : T.dub.modelPreparing}
            value={state.total ? state.done / state.total : 0}
          />
        )}
        {needsTranslation && translate.status === "error" && (
          <Hint>{T.dub.translateFailed} {translate.message}</Hint>
        )}
        {state.status === "error" && (
          <Hint>{T.dub.failed} {state.message}</Hint>
        )}
        {state.status === "done" && state.overflow && !stale && (
          <>
            <Hint>
              {T.dub.overflow(
                !!onExtendTrim,
                formatNumber(state.overflow.seconds, { maximumFractionDigits: 1 }),
                !!onExtendTrim,
              )}
            </Hint>
            <SectionActions>
              <Button onClick={onOverflow}>{T.dub.goToSentence}</Button>
              {onExtendTrim && (
                <Button onClick={onExtendTrim}>{T.dub.extend}</Button>
              )}
            </SectionActions>
          </>
        )}
        {state.status === "done" && stale && (
          <Hint>
            {textMode && !fromTranslation
              ? T.dub.staleText
              : T.dub.staleTranscript(!!fromTranslation)}
          </Hint>
        )}
        <SectionActions>
          {working ? (
            <Button onClick={translating ? onCancelTranslate : onCancel}>{T.dub.stop}</Button>
          ) : (
            <Button
              variant={
                state.status === "done" && !stale ? "default" : "primary"
              }
              disabled={!ready || busy}
              onClick={needsTranslation ? onTranslateDub : onDub}
            >
              {needsTranslation
                ? T.dub.translateAndDub
                : state.status === "done"
                  ? T.dub.redub
                  : T.dub.dub}
            </Button>
          )}
          {state.status === "done" && (
            <a
              className="inline-flex h-7.25 items-center rounded-ui border border-line bg-raised px-3 text-[12.5px] font-medium text-fg no-underline hover:border-line-strong hover:bg-raised-hover hover:text-fg-strong"
              href={state.url}
              download={fileName}
            >
              {T.dub.downloadWav}
            </a>
          )}
        </SectionActions>
        {!ready && !textMode && state.status === "idle" && !(fromTranslation && !hasTranslation && !translatable) && (
          <Hint>{T.dub.transcribeFirst}</Hint>
        )}
      </Section>
      <Section title={T.dub.voice}>
        {speakerVoices && (
          <>
            <RowGroup>
              <RowLabel>{T.dub.whose}</RowLabel>
              <Select<Whose>
                label={T.dub.whoseLabel}
                value={who === null ? "main" : `${who}`}
                options={whoseOptions}
                onChange={setWhose}
                disabled={working}
                render={(o, inList) => {
                  const i = o.value === "main" ? null : Number(o.value);
                  const v = i === null ? voice : speakerVoices.voices[i];
                  return (
                    <span className="flex min-w-0 items-center gap-2">
                      {i !== null && (
                        <span className="size-2 shrink-0 rounded-full" style={{ background: speakerColor(i) }} />
                      )}
                      <span className={OPT_TEXT}>
                        <span className={OPT_TITLE}>{o.label}</span>
                        {inList && (
                          <span className={OPT_NOTE}>
                            {i === null ? T.dub.mainVoiceNote : v ? voiceName(voiceFor(voice, v)) : T.dub.mainVoice}
                          </span>
                        )}
                      </span>
                    </span>
                  );
                }}
              />
            </RowGroup>
            <Hint>
              {who === null
                ? T.dub.speakersHint
                : inMain
                  ? T.dub.speakerInMain(speakerVoices.names[who])
                  : T.dub.speakerOwn(speakerVoices.names[who])}
            </Hint>
            {who !== null && (
              <SectionActions>
                {inMain ? (
                  <Button disabled={working} onClick={giveOwn}>
                    {T.dub.giveOwn}
                  </Button>
                ) : (
                  <Button disabled={working} onClick={() => speakerVoices.onChange(who, null)}>
                    {T.dub.backToMain}
                  </Button>
                )}
              </SectionActions>
            )}
          </>
        )}
        {!inMain && (
          <>
        <RowGroup>
          <RowLabel>{T.dub.model}</RowLabel>
          <Select<VoiceModel>
            label={T.dub.modelLabel}
            value={editing.model}
            options={modelOptions}
            onChange={chooseModel}
            disabled={working}
            render={(o, inList) => (
              <span className="flex min-w-0 items-baseline justify-between gap-3">
                <span className={OPT_TEXT}>
                  <span className={OPT_TITLE}>{o.label}</span>
                  {inList && (
                    <span className={OPT_NOTE}>{MODELS[o.value].short}</span>
                  )}
                </span>
                <span className={`${OPT_NOTE} flex-none tabular-nums`}>
                  {MODELS[o.value].size}
                </span>
              </span>
            )}
          />
        </RowGroup>
        {editing.model === "supertonic" && (
          <RowGroup>
            <RowLabel>{T.dub.voice}</RowLabel>
            <Select<string>
              label={T.dub.supertonicVoice}
              value={editing.style}
              options={STYLE_OPTIONS}
              onChange={(style) => setVoice({ style })}
              disabled={working}
              render={(o, inList) => (
                <span className={OPT_TEXT}>
                  <span className={OPT_TITLE}>{o.label}</span>
                  {inList && (
                    <span className={OPT_NOTE}>{STYLES[o.value].note}</span>
                  )}
                </span>
              )}
            />
          </RowGroup>
        )}
        {editing.model === "chatterbox" && (
          <>
            {chatterboxIssue && <Hint>{T.dub.chatterboxGpu(chatterboxIssue)}</Hint>}
            <RowGroup>
              <RowLabel>{T.dub.voice}</RowLabel>
              <Select<string>
                label={T.dub.chatterboxVoice}
                value={chatterboxStyle}
                options={chatterboxOptions}
                onChange={(style) => setVoice({ style })}
                disabled={working}
                render={(o, inList) => (
                  <span className={OPT_TEXT}>
                    <span className={OPT_TITLE}>{o.label}</span>
                    {inList && <span className={OPT_NOTE}>{CHATTERBOX[o.value].note}</span>}
                  </span>
                )}
              />
            </RowGroup>
            <Hint>{editing.style === OWN_VOICE && !ownAllowed ? T.dub.ownSameLang : T.dub.ownVoiceHint}</Hint>
          </>
        )}
        {/*
          Supertonic has ten voices instead, and its pitch shift would speed it up past where it stays clear;
          Chatterbox reads in the speaker's own voice, or a ready-made one.
        */}
        {!keepsPitch(editing.model) && (
          <>
            <RowGroup role="group" aria-label={T.dub.presets}>
              <RowLabel>{T.dub.tone}</RowLabel>
              {PITCHES.map((p) => (
                <button
                  key={p.pitch}
                  type="button"
                  className={PRESET}
                  aria-pressed={editing.pitch === p.pitch}
                  disabled={working}
                  onClick={() => setVoice({ pitch: p.pitch })}
                >
                  {p.label}
                </button>
              ))}
            </RowGroup>
            <Row>
              <RowLabel>{T.dub.semitones}</RowLabel>
              <Range
                min={-4}
                max={4}
                step={0.5}
                value={editing.pitch}
                disabled={working}
                onChange={(e) => setVoice({ pitch: Number(e.target.value) })}
                onDoubleClick={() => setVoice({ pitch: DEFAULT_VOICE.pitch })}
              />
              <RowValue>
                {editing.pitch > 0 ? `+${editing.pitch}` : editing.pitch}
              </RowValue>
            </Row>
            <Hint>
              {T.dub.pitchHint}
            </Hint>
          </>
        )}
        <RowGroup>
          <RowLabel>Seed</RowLabel>
          <input
            type="number"
            min={0}
            className="h-6.5 w-0 min-w-0 flex-1 rounded-ui border border-line bg-bg px-2 text-[12.5px] text-fg tabular-nums"
            value={editing.seed}
            disabled={working}
            aria-label="Seed"
            onChange={(e) =>
              setVoice({
                seed: Math.max(0, Math.floor(Number(e.target.value) || 0)),
              })
            }
          />
          <Button
            disabled={working}
            onClick={() =>
              setVoice({ seed: Math.floor(Math.random() * 100000) })
            }
          >
            {T.dub.random}
          </Button>
        </RowGroup>
        <Hint>
          {T.dub.seedHint}
        </Hint>
          </>
        )}
        <SectionActions>
          <Button disabled={working || busy} onClick={() => onListen(who ?? undefined)}>
            {previewLabel(preview)}
          </Button>
        </SectionActions>
      </Section>
      {!textMode && (
        <Section title={T.dub.playback}>
          <Row>
            <RowLabel wide>{T.dub.useVoice}</RowLabel>
            <Switch
              checked={on}
              disabled={state.status !== "done" || busy}
              onChange={(e) => onOn(e.target.checked)}
            />
          </Row>
          <Row>
            <RowLabel>{T.dub.original}</RowLabel>
            <Range
              min={0}
              max={MAX_ORIGINAL}
              step={0.05}
              value={original}
              disabled={busy}
              onChange={(e) => onOriginal(Number(e.target.value))}
              onDoubleClick={() => onOriginal(0)}
            />
            <RowValue>{T.dub.percent(Math.round(original * 100))}</RowValue>
          </Row>
          <Hint>
            {original > 0 ? T.dub.mixOn(Math.round(original * 100)) : T.dub.mixOff}
          </Hint>
        </Section>
      )}
      <Section title={T.dub.model}>
        <Hint>
          <a href={model.link}>{model.name}</a>, {model.note} {T.dub.disclosure}
        </Hint>
      </Section>
    </div>
  );
}
