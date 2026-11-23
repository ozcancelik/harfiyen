import { languageName, localeChoice, T, setLocaleChoice, systemLocale, type LocaleChoice } from "../i18n";
import { setThemeChoice, useThemeChoice, type ThemeChoice } from "../lib/theme";
import { Hint } from "./ui";

// Settings → Görünüm: the colour theme and the interface language.

const CHOICES: { value: ThemeChoice; label: string; note: string }[] = [
  { value: "system", label: T.appearance.system, note: T.appearance.systemNote },
  { value: "light", label: T.appearance.light, note: T.appearance.lightNote },
  { value: "dark", label: T.appearance.dark, note: T.appearance.darkNote },
];

/** Each language is named in itself, so it can be found whatever the interface is in. */
const LOCALES: { value: LocaleChoice; label: string; note?: string }[] = [
  {
    value: "system",
    label: T.appearance.languageSystem,
    note: T.appearance.languageSystemNote(languageName(systemLocale())),
  },
  { value: "tr", label: "Türkçe" },
  { value: "en", label: "English" },
];

const HEADING = "m-0 text-[11px] font-semibold tracking-[0.05em] text-fg-3 uppercase";

const OPTION =
  "grid gap-0.5 rounded-ui border border-line bg-pane-2 px-3 py-2 text-left transition-colors duration-120 hover:border-line-strong aria-checked:border-cini aria-checked:bg-cini-wash";

export function AppearanceSettings({ busy }: { busy: boolean }) {
  const choice = useThemeChoice();
  return (
    <div className="grid gap-3">
      <h3 className={HEADING}>{T.appearance.theme}</h3>
      <div role="radiogroup" aria-label={T.appearance.theme} className="grid grid-cols-3 gap-2 max-[480px]:grid-cols-1">
        {CHOICES.map((c) => (
          <button
            key={c.value}
            type="button"
            role="radio"
            aria-checked={choice === c.value}
            className={OPTION}
            onClick={() => setThemeChoice(c.value)}
          >
            <span className="text-[12.5px] font-medium text-fg">{c.label}</span>
            <span className="text-[11.5px] leading-[1.35] text-fg-3">{c.note}</span>
          </button>
        ))}
      </div>
      <Hint>{T.appearance.playerNote}</Hint>
      <h3 className={`${HEADING} mt-3`}>{T.appearance.language}</h3>
      <div role="radiogroup" aria-label={T.appearance.language} className="grid grid-cols-3 gap-2 max-[480px]:grid-cols-1">
        {LOCALES.map((l) => (
          <button
            key={l.value}
            type="button"
            role="radio"
            aria-checked={localeChoice === l.value}
            className={OPTION}
            onClick={() => l.value !== localeChoice && setLocaleChoice(l.value)}
          >
            <span className="text-[12.5px] font-medium text-fg" lang={l.value === "system" ? undefined : l.value}>
              {l.label}
            </span>
            {l.note && <span className="text-[11.5px] leading-[1.35] text-fg-3">{l.note}</span>}
          </button>
        ))}
      </div>
      <Hint>{busy ? T.appearance.languageBusy : T.appearance.languageNote}</Hint>
    </div>
  );
}
