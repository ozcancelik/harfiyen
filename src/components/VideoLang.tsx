import type { SpeechLang } from "../engine";
import { MAIN_LANGS, SPEECH_LANGS } from "../engine/languages";
import { LANG_NAMES } from "../i18n/langNames";
import { OPT_NOTE, OPT_TITLE, Select, type Option } from "./Select";
import { T } from "../i18n";

const OPTIONS: Option<SpeechLang>[] = SPEECH_LANGS.map((l) => ({
  value: l.code,
  label: LANG_NAMES[l.code],
  group: MAIN_LANGS.includes(l.code) ? T.videoLang.main : T.videoLang.other,
}));

/** The language spoken in the media, chosen before transcribing. */
export function VideoLang({
  value,
  onChange,
  disabled,
}: {
  value: SpeechLang;
  onChange: (l: SpeechLang) => void;
  disabled?: boolean;
}) {
  return (
    <span className="flex min-w-0 items-center gap-2.5 text-[12px] text-fg-2">
      <span className="flex-none">{T.videoLang.label}</span>
      <Select<SpeechLang>
        label={T.videoLang.label}
        value={value}
        options={OPTIONS}
        onChange={onChange}
        disabled={disabled}
        render={(o, inList) => (
          <span className="flex min-w-0 items-baseline justify-between gap-3">
            <span className={OPT_TITLE}>{o.label}</span>
            {inList && !MAIN_LANGS.includes(o.value) && <span className={`${OPT_NOTE} flex-none`}>{T.videoLang.experimental}</span>}
          </span>
        )}
      />
    </span>
  );
}

/** Why the chosen model cannot transcribe `lang`, if it cannot; `gpuReason`: why Whisper cannot run here. */
export function langProblem(lang: SpeechLang, modelName: string, modelLangs: SpeechLang[], gpuReason: string | null) {
  if (modelLangs.includes(lang)) return null;
  if (gpuReason) return T.videoLang.whisperOnly(LANG_NAMES[lang], gpuReason);
  return T.videoLang.turkishOnly(modelName, LANG_NAMES[lang]);
}
