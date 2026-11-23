// Names of the languages the app speaks, as the interface writes them: the Turkish ones are our own, the rest
// come from the browser (Intl.DisplayNames). Apart from lib/lang, which the video worker loads.

import { SPEECH_LANGS } from "../engine/languages";
import { languageName, locale } from ".";

export const LANG_NAMES: Record<string, string> = Object.fromEntries(
  SPEECH_LANGS.map((l) => [l.code, locale === "tr" ? l.name : languageName(l.code)]),
);
