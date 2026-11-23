// "Özel kelimeler" (src/lib/vocabulary.ts, src/engine/context.ts): the hotword graph the transducers search with,
// and putting a transcript right afterwards, without a model.
//
//   npx tsx tests/vocabulary.node.ts
//
// Exits non-zero on failure.

import { ContextGraph, HOTWORD_SCORE, spell } from "../src/engine/context";
import type { Word } from "../src/engine";
import { cleanTerm, countFixes, fixWords, joinTerms, putTerm, readTerms, splitHeard, type Term } from "../src/lib/vocabulary";

let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : `\n        ${detail}`}`);
  if (!ok) failed++;
}
const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;
const words = (s: string): Word[] => s.split(" ").map((text, i) => ({ text, start: i, end: i + 0.8 }));
const text = (w: Word[]) => w.map((x) => x.text).join(" ");

// A small vocabulary: whole words and pieces.
const PIECES = ["▁", "▁har", "▁harf", "iyen", "i", "y", "e", "n", "▁l", "o", "s", "m", "a", "t", "r", "d", "▁los", "oma", "ler", "▁ka", "▁kal", "em", "yen"];
const pieces = new Map(PIECES.map((p, i) => [p, i + 3]));
const id = (p: string) => pieces.get(p)!;
const S = HOTWORD_SCORE;

// ---- spelling a word with the pieces ----
{
  const longest = Math.max(...PIECES.map((p) => p.length));
  const show = (s: number[][]) => s.map((x) => x.map((t) => PIECES[t - 3]).join("|"));
  const h = show(spell("▁harfiyen", pieces, longest));
  check("fewest pieces first", h[0] === "▁harf|iyen", h.join(", "));
  check("one more piece is followed too", h.includes("▁harf|i|yen"), h.join(", "));
  check("never more than one over the fewest", h.every((x) => x.split("|").length <= 3), h.join(", "));
  check("unspellable: none", spell("▁qx", pieces, longest).length === 0);
}

// ---- the graph ----
{
  const g = ContextGraph.build(["Harfiyen"], pieces)!;
  check("built", !!g);
  let st = 0;
  let total = 0;
  for (const t of [id("▁harf"), id("iyen")]) {
    const r = g.step(st, t);
    st = r.state;
    total += r.score;
  }
  check("a whole word earns a bonus per piece", near(total, 2 * S), String(total));
  check("a whole word keeps it at the end", near(g.finish(st), 0));
  const r = g.step(st, id("ler"));
  check("a suffix after the word keeps it", near(r.score, 0) && r.state === 0, JSON.stringify(r));

  const a = g.step(0, id("▁harf"));
  const b = g.step(a.state, id("▁ka"));
  check("a word left unfinished gives the bonus back", near(a.score + b.score, 0), `${a.score} ${b.score}`);
  check("unfinished at the end: taken back", near(g.finish(a.state), -S));
  const c = g.step(a.state, id("▁harf"));
  check("leaving one word may start another", near(a.score + c.score, S) && c.state === a.state, JSON.stringify(c));
  check("other words: nothing", near(g.step(0, id("▁ka")).score, 0));
}
{
  // A longer word that goes on from a shorter one: the shorter one's bonus is kept if the longer one stops.
  const g = ContextGraph.build(["kalem", "kal"], pieces)!;
  const a = g.step(0, id("▁kal"));
  const b = g.step(a.state, id("em"));
  check("the longer word: both pieces", near(a.score + b.score, 2 * S));
  const c = g.step(a.state, id("ler"));
  check("past the shorter word, stopping keeps it", near(a.score + c.score, S), `${a.score} ${c.score}`);
  check("graph of nothing spellable is null", ContextGraph.build(["qx", "  "], pieces) === null);
  const tr = ContextGraph.build(["İSTANBUL"], new Map([["▁istanbul", 3]]), "tr")!;
  check("Turkish lower case (İ -> i)", near(tr.step(0, 3).score, S));
}

// ---- putting a transcript right ----
{
  const terms: Term[] = [{ text: "Losomatirid", heard: ["lo so ma tirit"] }, { text: "Harfiyen" }, { text: "iPhone" }];
  const fixed = fixWords(words("bugün lo so ma tirit aldım harfiyen ile yazdım"), terms);
  check("misheard words become the word", text(fixed) === "bugün Losomatirid aldım Harfiyen ile yazdım", text(fixed));
  check("words before keep their timing", fixed[0].start === 0 && fixed[2].text === "aldım" && fixed[2].start === 5, JSON.stringify(fixed[2]));
  check("the new word spans what it replaced", fixed[1].start === 1 && near(fixed[1].end, 4.8), JSON.stringify(fixed[1]));

  // The punctuation model capitalises "iphone" the Turkish way.
  const caps = fixWords(words("İphone aldım. Harfiyen, iyi."), terms);
  check("spelled as written, even at a sentence's start", text(caps) === "iPhone aldım. Harfiyen, iyi.", text(caps));

  const suffix = fixWords(words("harfiyenin sesi losomatiridden geldi harfiyenci"), terms);
  check("a name with a suffix gets its apostrophe", text(suffix) === "Harfiyen'in sesi Losomatirid'den geldi harfiyenci", text(suffix));
  const apos = fixWords(words("harfiyen'in"), terms);
  check("an apostrophe already there stays", text(apos) === "Harfiyen'in", text(apos));
  const en = fixWords(words("harfiyenin"), terms, "en");
  check("no Turkish suffixes in English", text(en) === "harfiyenin", text(en));

  const plain = fixWords(words("Kripto ve kripto"), [{ text: "kripto", heard: ["kiripto"] }]);
  check("a word in small letters keeps a sentence's capital", text(plain) === "Kripto ve kripto", text(plain));
  const plain2 = fixWords(words("Kiripto ve kiripto"), [{ text: "kripto", heard: ["kiripto"] }]);
  check("its misheard form too", text(plain2) === "Kripto ve kripto", text(plain2));

  const same = words("Harfiyen iyi");
  check("nothing to fix: the same words", fixWords(same, terms) === same);
  check("nothing to fix: none counted", countFixes(same, fixWords(same, terms)) === 0);
  const w = words("harfiyen iyi");
  check("one fix counted", countFixes(w, fixWords(w, terms)) === 1);
  const long = fixWords(words("özcan çelik ve özcan"), [{ text: "Özcan" }, { text: "Özcan Çelik" }]);
  check("longer names first", text(long) === "Özcan Çelik ve Özcan", text(long));
  const inside = fixWords(words("alim ali"), [{ text: "Ali" }]);
  check("not inside another word", text(inside) === "alim Ali", text(inside));
}

// ---- the lists ----
{
  check("heard forms split", JSON.stringify(splitHeard(" a b , ,c ")) === '["a b","c"]');
  const t = cleanTerm("  Harfiyen  ", ["harfiyen", "har fiyen", "Har Fiyen"]);
  check("clean: no repeats, not the word itself", JSON.stringify(t) === '{"text":"Harfiyen","heard":["har fiyen"]}', JSON.stringify(t));
  check("clean: empty is null", cleanTerm("   ") === null);
  const list = putTerm([{ text: "harfiyen" }, { text: "B" }], { text: "Harfiyen" });
  check("put: replaces in place", JSON.stringify(list) === '[{"text":"Harfiyen"},{"text":"B"}]', JSON.stringify(list));
  const joined = joinTerms([{ text: "Harfiyen", heard: ["x"] }], [{ text: "harfiyen" }, { text: "Mine" }]);
  check("join: the project's first, no repeats", JSON.stringify(joined) === '[{"text":"Harfiyen","heard":["x"]},{"text":"Mine"}]', JSON.stringify(joined));
  check("read: junk is dropped", JSON.stringify(readTerms([{ text: "A", heard: ["b", 3] }, { text: 4 }, null, "x"])) === '[{"text":"A","heard":["b"]}]');
  check("read: none is undefined", readTerms([]) === undefined && readTerms("x") === undefined);
}

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nall passed");
