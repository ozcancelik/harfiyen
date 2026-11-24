// Chatterbox Multilingual's text side: its preparation (upstream MTLTokenizer: lowercase, NFKD, a language tag)
// and its tokenizer.json (Hugging Face tokenizers: added tokens, a " " -> "[SPACE]" normalizer, a Whitespace
// pre-tokenizer, a small BPE and a template of special tokens), ported so a line reads exactly as upstream reads
// it. No dependency: the BPE has 265 merges.

export interface TokenizerJson {
  added_tokens: { id: number; content: string; normalized: boolean }[];
  normalizer: { type: "Sequence"; normalizers: { type: "Replace"; pattern: { String: string }; content: string }[] };
  model: { type: "BPE"; vocab: Record<string, number>; merges: (string | [string, string])[]; unk_token: string };
  post_processor: {
    single: ({ SpecialToken: { id: string } } | { Sequence: { id: string } })[];
    special_tokens: Record<string, { ids: number[] }>;
  };
}

/** Unicode word characters as the Rust regex crate has them (\w): the Whitespace pre-tokenizer's split. */
const WORD = /[\p{Alphabetic}\p{M}\p{Nd}\p{Pc}\p{Join_Control}]+|[^\p{Alphabetic}\p{M}\p{Nd}\p{Pc}\p{Join_Control}\s]+/gu;

export class ChatterboxTokenizer {
  private vocab: Map<string, number>;
  private ranks = new Map<string, number>();
  private unk: number;
  /** Added tokens matched in the raw text, and in the normalized text; longest first. */
  private raw: { content: string; id: number }[];
  private norm: { content: string; id: number }[];
  private replaces: [string, string][];
  private before: number[] = [];
  private after: number[] = [];

  constructor(t: TokenizerJson) {
    this.vocab = new Map(Object.entries(t.model.vocab));
    t.model.merges.forEach((m, i) => this.ranks.set(Array.isArray(m) ? m.join(" ") : m, i));
    this.unk = this.vocab.get(t.model.unk_token) ?? 1;
    const byLength = (a: { content: string }, b: { content: string }) => b.content.length - a.content.length;
    this.raw = t.added_tokens.filter((a) => !a.normalized).sort(byLength);
    this.norm = t.added_tokens.filter((a) => a.normalized).sort(byLength);
    this.replaces = t.normalizer.normalizers.map((n) => [n.pattern.String, n.content]);
    let seen = false;
    for (const part of t.post_processor.single) {
      if ("Sequence" in part) seen = true;
      else (seen ? this.after : this.before).push(...t.post_processor.special_tokens[part.SpecialToken.id].ids);
    }
  }

  /** Token ids of already prepared text (see prepare), special tokens of the template around them. */
  encode(text: string): number[] {
    const ids: number[] = [];
    for (const [piece, id] of this.split(text, this.raw)) {
      if (id !== undefined) {
        ids.push(id);
        continue;
      }
      let n = piece;
      for (const [from, to] of this.replaces) n = n.split(from).join(to);
      for (const [p, nid] of this.split(n, this.norm)) {
        if (nid !== undefined) ids.push(nid);
        else for (const w of p.match(WORD) ?? []) ids.push(...this.bpe(w));
      }
    }
    return [...this.before, ...ids, ...this.after];
  }

  /** `text` cut around the added tokens it holds: [piece] for plain text, [content, id] for a token. */
  private split(text: string, tokens: { content: string; id: number }[]): [string, number?][] {
    const out: [string, number?][] = [];
    let plain = "";
    for (let i = 0; i < text.length; ) {
      const hit = text[i] === "[" ? tokens.find((t) => text.startsWith(t.content, i)) : undefined;
      if (hit) {
        if (plain) out.push([plain]);
        plain = "";
        out.push([hit.content, hit.id]);
        i += hit.content.length;
      } else plain += text[i++];
    }
    if (plain) out.push([plain]);
    return out;
  }

  private bpe(word: string): number[] {
    let parts = [...word];
    for (;;) {
      let best = -1;
      let rank = Infinity;
      for (let i = 0; i + 1 < parts.length; i++) {
        const r = this.ranks.get(`${parts[i]} ${parts[i + 1]}`);
        if (r !== undefined && r < rank) {
          rank = r;
          best = i;
        }
      }
      if (best < 0) break;
      const merged = parts[best] + parts[best + 1];
      const next: string[] = [];
      for (let i = 0; i < parts.length; i++) {
        if (i + 1 < parts.length && parts[i] === parts[best] && parts[i + 1] === parts[best + 1]) {
          next.push(merged);
          i++;
        } else next.push(parts[i]);
      }
      parts = next;
    }
    return parts.map((p) => this.vocab.get(p) ?? this.unk);
  }
}

/** Upstream's punctuation clean-up (punc_norm), then MTLTokenizer's lowercase + NFKD and the language tag. */
export function prepare(text: string, lang: string): string {
  let t = text.replace(/\s+/g, " ").trim();
  if (!t) t = "You need to add some text for me to talk.";
  t = t.charAt(0).toUpperCase() + t.slice(1);
  for (const [from, to] of [
    ["...", ", "],
    ["…", ", "],
    [":", ","],
    [" - ", ", "],
    [";", ", "],
    ["—", "-"],
    ["–", "-"],
    [" ,", ","],
    ["“", '"'],
    ["”", '"'],
    ["‘", "'"],
    ["’", "'"],
  ] as const)
    t = t.split(from).join(to);
  t = t.trimEnd();
  if (!/[.!?\-,、，。？！]$/.test(t)) t += ".";
  return `[${lang}]${t.toLowerCase().normalize("NFKD")}`;
}
