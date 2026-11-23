// "Özel kelimeler": words the speech models do not know (names, brands, terms), and how they get them wrong. Kept
// in two lists: one of the user's own, in Settings, for every project, and one of the project's. Both are used:
//   1. Before: the models are told to expect them (DecodeOptions.hotwords): the transducers favour their spelling
//      (engine/context.ts), Whisper reads them first (whisper/model.ts).
//   2. After: the transcript is put right (fixWords): what was heard instead is replaced, the spelling and
//      capitals are made as written, and in Turkish a suffix on a name gets its apostrophe ("Harfiyen'in").

import { useSyncExternalStore } from "react";
import type { Word } from "../engine";
import { findMatches, replaceMatches, squash } from "./find";

export interface Term {
  /** As it is written: "Losomatirid", "iPhone", "Özcan Çelik". */
  text: string;
  /** What the models write instead ("lo so ma tirit"); replaced by `text`. */
  heard?: string[];
}

/** Words in a list at most. */
export const MAX_TERMS = 300;
/** A word (or a name of a few words) at most this long. */
const MAX_LENGTH = 60;

const KEY = "harfiyen.words";

const fold = (s: string, lang: string) => s.toLocaleLowerCase(lang);

/** "a, b , ,c" -> ["a", "b", "c"]. */
export const splitHeard = (s: string) => s.split(",").map(squash).filter(Boolean);

/** A term made tidy: spaces squashed, heard forms without repeats or the word itself; null when empty. */
export function cleanTerm(text: string, heard: string[] = [], lang = "tr"): Term | null {
  const t = squash(text).slice(0, MAX_LENGTH);
  if (!t) return null;
  const seen = new Set([fold(t, lang)]);
  const h: string[] = [];
  for (const x of heard.map(squash)) {
    const k = fold(x, lang);
    if (x && x.length <= MAX_LENGTH && !seen.has(k)) {
      seen.add(k);
      h.push(x);
    }
  }
  return h.length ? { text: t, heard: h } : { text: t };
}

/** `list` with `term` in it: a word already there (whatever its capitals) is replaced, keeping its place. */
export function putTerm(list: Term[], term: Term, lang = "tr"): Term[] {
  const k = fold(term.text, lang);
  const i = list.findIndex((t) => fold(t.text, lang) === k);
  if (i >= 0) return list.map((t, j) => (j === i ? term : t));
  return [...list, term].slice(-MAX_TERMS);
}

/** A list read from a project or storage; undefined when there is none. */
export function readTerms(x: unknown): Term[] | undefined {
  if (!Array.isArray(x)) return undefined;
  let out: Term[] = [];
  for (const v of x) {
    if (!v || typeof v !== "object") continue;
    const { text, heard } = v as { text?: unknown; heard?: unknown };
    if (typeof text !== "string") continue;
    const t = cleanTerm(text, Array.isArray(heard) ? heard.filter((h): h is string => typeof h === "string") : []);
    if (t) out = putTerm(out, t);
  }
  return out.length ? out : undefined;
}

/** The project's words and the user's own, the project's first where both have a word. */
export function joinTerms(project: Term[], mine: Term[], lang = "tr"): Term[] {
  let out = [...project];
  const have = new Set(project.map((t) => fold(t.text, lang)));
  for (const t of mine) if (!have.has(fold(t.text, lang))) out.push(t);
  if (out.length > MAX_TERMS) out = out.slice(0, MAX_TERMS);
  return out;
}

/** What the models are told to expect. */
export const hotwords = (terms: Term[]) => terms.map((t) => t.text);

/**
 * Turkish suffixes a name may take, after the apostrophe: cases, plural, "-ki", "-dir", "-di". A word written as a
 * name and one of these is the name with a suffix ("harfiyenin" -> "Harfiyen'in").
 */
const SUFFIXES = new Set(
  (
    "in ın un ün nin nın nun nün i ı u ü yi yı yu yü e a ye ya de da te ta den dan ten tan " +
    "le la yle yla ler lar leri ları lerin ların lere lara lerde larda lerden lardan " +
    "deki daki teki taki ndeki ndaki nin nın dir dır dur dür tir tır tur tür " +
    "di dı du dü ti tı tu tü ydi ydı ydu ydü yla yle ca ce ça çe"
  ).split(" "),
);

/** Names this short are too often the start of ordinary words to get a suffix ("Can" in "cana"). */
const MIN_SUFFIXED = 3;

/** A word's letters and what stands before and after them ("«Harfiyen»,"). */
const PARTS = /^([^\p{L}\p{N}]*)([\p{L}\p{N}]+)([^\p{L}\p{N}]*)$/u;

/**
 * `words` put right by `terms`: what was heard instead becomes the term, the term is spelled as written, and in
 * Turkish a name with a suffix gets its apostrophe. Words left alone are the same objects (so a change can be
 * counted); timing is kept as in find and replace.
 */
export function fixWords(words: Word[], terms: Term[], lang = "tr"): Word[] {
  let out = words;
  // Longer first, so "Özcan Çelik" is put right before "Özcan".
  const sorted = [...terms].sort((a, b) => b.text.length - a.text.length);
  for (const term of sorted) {
    // A word written all in small letters ("kripto") is capitalised at a sentence's start like any other.
    const lower = fold(term.text, lang) === term.text;
    for (const h of term.heard ?? []) {
      const hits = findMatches(out, h, true, lang);
      if (hits.length) out = replaceMatches(out, hits, term.text, lang, !lower);
    }
    if (lower) continue;
    const text = out.map((w) => w.text).join(" ");
    const wrong = findMatches(out, term.text, true, lang).filter((m) => text.slice(m.from, m.to) !== term.text);
    if (wrong.length) out = replaceMatches(out, wrong, term.text, lang, true);
  }
  if (lang !== "tr") return out;
  // Names with a suffix, written as one word by the model.
  const names = sorted.filter((t) => !t.text.includes(" ") && t.text.length >= MIN_SUFFIXED && fold(t.text, lang) !== t.text);
  if (!names.length) return out;
  let changed = false;
  const next = out.map((w) => {
    const m = PARTS.exec(w.text);
    if (!m) return w;
    const core = fold(m[2], lang);
    for (const n of names) {
      const k = fold(n.text, lang);
      if (core.length > k.length && core.startsWith(k) && SUFFIXES.has(core.slice(k.length))) {
        changed = true;
        return { ...w, text: `${m[1]}${n.text}'${core.slice(k.length)}${m[3]}` };
      }
    }
    return w;
  });
  return changed ? next : out;
}

/** How many words of `fixed` are new or changed against `words` (fixWords keeps the rest as they were). */
export function countFixes(words: Word[], fixed: Word[]): number {
  if (fixed === words) return 0;
  const before = new Set(words);
  return fixed.filter((w) => !before.has(w)).length;
}

// ---- the user's own list, in Settings ----

function load(): Term[] {
  try {
    return readTerms(JSON.parse(localStorage.getItem(KEY) ?? "[]")) ?? [];
  } catch {
    return [];
  }
}

let mine = load();
const listeners = new Set<() => void>();

export function setMyTerms(next: Term[]) {
  mine = next.slice(0, MAX_TERMS);
  try {
    if (mine.length) localStorage.setItem(KEY, JSON.stringify(mine));
    else localStorage.removeItem(KEY);
  } catch {
    // Not remembered; still used now.
  }
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** The user's own words now, outside React. */
export const myTerms = () => mine;

/** The user's own words, for every project. */
export const useMyTerms = () => useSyncExternalStore(subscribe, () => mine);
