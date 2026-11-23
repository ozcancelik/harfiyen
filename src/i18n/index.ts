// The interface language: Turkish or English. Chosen once at load, before any component module runs, so the
// strings can be read anywhere (module constants included); changing it in Settings reloads the page.
//
// This is the language of the buttons, menus and messages only. The transcript has its own language (the
// project's), and what works on its text — upper-casing captions, the dotted i — follows that one, not this.

import { en } from "./en";
import { tr, type Messages } from "./tr";
import { LOCALE_MESSAGE, setWorkerLocale } from "./worker";

export type { Messages };
export type Locale = "tr" | "en";
/** What Settings holds: a language, or the browser's ("system"). */
export type LocaleChoice = "system" | Locale;

const KEY = "harfiyen.locale";
const DICTS: Record<Locale, Messages> = { tr, en };

const inBrowser = typeof window !== "undefined" && typeof document !== "undefined";

/** The browser's first language the app speaks; English when it speaks none of them. */
export function systemLocale(): Locale {
  if (typeof navigator === "undefined") return "tr";
  const langs = navigator.languages?.length ? navigator.languages : [navigator.language];
  for (const l of langs) {
    const base = l?.toLowerCase().split("-")[0];
    if (base === "tr" || base === "en") return base;
  }
  return "en";
}

function loadChoice(): LocaleChoice {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "tr" || saved === "en") return saved;
  } catch {
    // Unreadable: the browser's.
  }
  return "system";
}

/** Outside a browser (the tests, the MCP server) the app's own language stays Turkish. */
export const localeChoice: LocaleChoice = inBrowser ? loadChoice() : "tr";
export const locale: Locale = localeChoice === "system" ? systemLocale() : localeChoice;
/** The interface's strings. */
export const T: Messages = DICTS[locale];

setWorkerLocale(locale);
if (inBrowser) {
  document.documentElement.lang = locale;
  // index.html is written in Turkish for search engines; the tab follows the interface.
  if (locale !== "tr") document.title = T.meta.title;
}

/** Saves the choice and reloads, so every string (module constants too) is read again in the new language. */
export function setLocaleChoice(next: LocaleChoice) {
  try {
    if (next === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, next);
  } catch {
    // Not remembered: nothing to reload into.
    return;
  }
  location.reload();
}

/** Numbers as the interface writes them (1,5 in Turkish, 1.5 in English). */
export const formatNumber = (n: number, options?: Intl.NumberFormatOptions) => n.toLocaleString(locale, options);

/** The name of a language (by its code) in the interface's language. */
const displayNames = new Intl.DisplayNames([locale], { type: "language" });
export const languageName = (code: string) => displayNames.of(code) ?? code;

/** Sends the interface language to a worker that reads its messages from ./worker. */
export function tellWorkerLocale(w: Worker) {
  w.postMessage({ type: LOCALE_MESSAGE, locale });
}
