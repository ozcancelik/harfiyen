import type { ReactNode } from "react";
import { languageName, localeChoice, T, setLocaleChoice, systemLocale, type LocaleChoice } from "../i18n";
import { setThemeChoice, useThemeChoice, type Theme, type ThemeChoice } from "../lib/theme";
import { IconCheck } from "./icons";
import { Hint } from "./ui";

// Settings → Görünüm: the colour theme, picked from small previews of the app, and the interface language.

const HEADING = "m-0 text-[11px] font-semibold tracking-[0.05em] text-fg-3 uppercase";
const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-cini focus-visible:ring-offset-2 focus-visible:ring-offset-pane";

/**
 * The app in miniature: toolbar, transcript, the dark stage with a caption, the inspector. Drawn with the
 * theme's own tokens: an element with data-theme gets that theme's colours whatever the page's.
 */
function Miniature({ theme }: { theme: Theme }) {
  const line = (w: string) => <span className={`block h-[3px] rounded-full bg-fg-3/45 ${w}`} />;
  return (
    <span data-theme={theme} className="grid size-full grid-rows-[9px_1fr] bg-bg">
      <span className="flex items-center gap-1 border-b border-line-soft bg-pane px-1.5">
        <span className="size-[3px] rounded-full bg-fg-3/60" />
        <span className="h-[3px] w-4 rounded-full bg-fg-3/45" />
        <span className="ml-auto h-[5px] w-3 rounded-[1.5px] bg-cini" />
      </span>
      <span className="grid grid-cols-[26%_1fr_22%]">
        <span className="grid content-start gap-[4px] border-r border-line-soft bg-pane p-1.5">
          {line("w-[85%]")}
          {line("w-[60%]")}
          {line("w-[75%]")}
          {line("w-[45%]")}
        </span>
        <span className="grid place-items-center p-1.5">
          {/* The stage stays dark in both themes, as in the app. */}
          <span data-theme="dark" className="relative grid size-full place-items-end justify-center rounded-[2px] bg-black pb-1.5">
            <span className="flex gap-[2px]">
              <span className="h-[3px] w-2.5 rounded-full bg-white/70" />
              <span className="h-[3px] w-3 rounded-full bg-cini" />
              <span className="h-[3px] w-2 rounded-full bg-white/70" />
            </span>
          </span>
        </span>
        <span className="grid content-start gap-[4px] border-l border-line-soft bg-pane p-1.5">
          <span className="mb-[1px] h-[5px] rounded-[1.5px] bg-raised" />
          {line("w-[70%]")}
          {line("w-[50%]")}
        </span>
      </span>
    </span>
  );
}

const THEMES: { value: ThemeChoice; label: string; preview: ReactNode }[] = [
  {
    value: "system",
    label: T.appearance.system,
    // Light on the left, dark on the right: whichever the device uses.
    preview: (
      <span className="relative block size-full">
        <span className="absolute inset-0">
          <Miniature theme="light" />
        </span>
        <span className="absolute inset-0 [clip-path:polygon(58%_0,100%_0,100%_100%,42%_100%)]">
          <Miniature theme="dark" />
        </span>
      </span>
    ),
  },
  { value: "light", label: T.appearance.light, preview: <Miniature theme="light" /> },
  { value: "dark", label: T.appearance.dark, preview: <Miniature theme="dark" /> },
];

/** The languages are named in themselves, so each can be found whatever the interface is in. */
const LOCALES: { value: LocaleChoice; label: string }[] = [
  { value: "system", label: T.appearance.languageSystem },
  { value: "tr", label: "Türkçe" },
  { value: "en", label: "English" },
];

export function AppearanceSettings({ busy }: { busy: boolean }) {
  const theme = useThemeChoice();
  return (
    <div className="grid gap-7">
      <section className="grid gap-3">
        <h3 className={HEADING}>{T.appearance.theme}</h3>
        <div role="radiogroup" aria-label={T.appearance.theme} className="grid grid-cols-3 gap-3 max-[420px]:gap-2">
          {THEMES.map((t) => {
            const on = theme === t.value;
            return (
              <button
                key={t.value}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setThemeChoice(t.value)}
                className={`group grid gap-2 rounded-[10px] border-0 bg-transparent p-0 text-left ${FOCUS}`}
              >
                <span
                  className={`block aspect-[16/10] overflow-hidden rounded-lg border transition-[border-color,box-shadow] duration-150 ${
                    on
                      ? "border-cini shadow-[0_0_0_1px_var(--cini),0_4px_14px_var(--shadow-pop)]"
                      : "border-line group-hover:border-line-strong"
                  }`}
                  aria-hidden
                >
                  {t.preview}
                </span>
                <span className={`flex items-center gap-1.5 text-[12.5px] ${on ? "font-medium text-fg-strong" : "text-fg-2 group-hover:text-fg"}`}>
                  <span
                    className={`grid size-3.5 flex-none place-items-center rounded-full border transition-colors duration-150 ${
                      on ? "border-cini bg-cini text-white" : "border-line-strong"
                    }`}
                  >
                    {on && <IconCheck size={9} />}
                  </span>
                  {t.label}
                </span>
              </button>
            );
          })}
        </div>
        <Hint>{T.appearance.playerNote}</Hint>
      </section>

      <section className="grid gap-3">
        <h3 className={HEADING}>{T.appearance.language}</h3>
        <div
          role="radiogroup"
          aria-label={T.appearance.language}
          className="grid grid-cols-3 gap-0.5 rounded-lg border border-line-soft bg-well p-0.5 max-[420px]:grid-cols-1"
        >
          {LOCALES.map((l) => {
            const on = localeChoice === l.value;
            return (
              <button
                key={l.value}
                type="button"
                role="radio"
                aria-checked={on}
                lang={l.value === "system" ? undefined : l.value}
                onClick={() => !on && setLocaleChoice(l.value)}
                className={`h-[30px] truncate rounded-[6px] border-0 px-3 text-[12.5px] transition-colors duration-150 ${FOCUS} ${
                  on
                    ? "bg-raised font-[550] text-fg-strong shadow-[0_1px_3px_var(--shadow-pop),inset_0_1px_0_var(--tint)]"
                    : "bg-transparent text-fg-2 hover:text-fg"
                }`}
              >
                {l.label}
              </button>
            );
          })}
        </div>
        <Hint>
          {localeChoice === "system" && `${T.appearance.languageSystemNote(languageName(systemLocale()))} `}
          {busy ? T.appearance.languageBusy : T.appearance.languageNote}
        </Hint>
      </section>
    </div>
  );
}
