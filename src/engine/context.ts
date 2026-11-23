// Words the transducer is told to expect ("Özel kelimeler"): the beam search gives a hypothesis a bonus for each
// token that goes on spelling one of them, and takes the bonus back if the word is left unfinished, so only whole
// words gain (sherpa-onnx's hotwords, context-graph.cc, without its mid-word matches: a word here always starts at
// a word's start). A word is spelled by the model's own pieces; since tokens.txt carries no merge order, every
// spelling with the fewest pieces (and one more) is followed, so the model's own split is among them.
//
// A hypothesis holding the bonus of an unfinished word can crowd the others out of a narrow beam, and the words
// said meanwhile are lost: the search runs wider with hotwords (engine/index.ts: HOTWORD_BEAM), and gives up a word
// that waits too long for its next piece (search.ts: HOTWORD_HOLD).

/** Bonus per piece, in log-probability (sherpa-onnx's default hotwords score). */
export const HOTWORD_SCORE = 1.5;
/** Spellings followed per word. */
const MAX_SPELLINGS = 8;
/** Words followed at most. */
const MAX_WORDS = 300;

/** A node of the trie: its children, whether a word ends here, and the bonus lost by stopping here. */
interface Node {
  /** By token: the child, and the bonus for going there. */
  next: Map<number, { to: number; score: number }>;
  end: boolean;
  /** Bonus gained since the last whole word on the way here; taken back if the path stops here. */
  lose: number;
}

/** The state of a hypothesis in the graph: a node; 0 is the start, outside any word. */
export type ContextState = number;

export class ContextGraph {
  private nodes: Node[] = [{ next: new Map(), end: false, lose: 0 }];

  private constructor() {}

  /**
   * The graph for `words` (as written, and lower-cased in `lang`) over the model's pieces (`pieces`: piece -> id,
   * "▁" starting a word); null when none of them can be spelled.
   */
  static build(words: string[], pieces: Map<string, number>, lang = "tr", score = HOTWORD_SCORE): ContextGraph | null {
    const g = new ContextGraph();
    let longest = 1;
    for (const p of pieces.keys()) longest = Math.max(longest, p.length);
    for (const w of words.slice(0, MAX_WORDS)) {
      // As written, for models that write capitals (Mihu), and in small letters, for those that do not (Seda).
      for (const text of new Set([spellable(w), spellable(w.toLocaleLowerCase(lang))])) {
        if (text) for (const s of spell(text, pieces, longest)) g.add(s, score);
      }
    }
    if (g.nodes.length === 1) return null;
    // What stopping costs: what was gained since the last whole word (a word that ends keeps its bonus, even
    // where a longer word goes on). Parents come before their children in `nodes`.
    for (const n of g.nodes) {
      for (const { to, score } of n.next.values()) g.nodes[to].lose = g.nodes[to].end ? 0 : n.lose + score;
    }
    return g;
  }

  private add(tokens: number[], score: number) {
    let at = 0;
    for (const t of tokens) {
      const arc = this.nodes[at].next.get(t);
      if (arc) {
        // Shared by several spellings: the largest bonus.
        arc.score = Math.max(arc.score, score);
        at = arc.to;
      } else {
        const to = this.nodes.push({ next: new Map(), end: false, lose: 0 }) - 1;
        this.nodes[at].next.set(t, { to, score });
        at = to;
      }
    }
    this.nodes[at].end = true;
  }

  /** The state after `token`, and the bonus (or, leaving a word unfinished, the penalty) it brings. */
  step(state: ContextState, token: number): { state: ContextState; score: number } {
    const arc = this.nodes[state].next.get(token);
    if (arc) return { state: arc.to, score: arc.score };
    // Off the path: back to the start, where this token may begin another word.
    const lost = -this.nodes[state].lose;
    const first = this.nodes[0].next.get(token);
    return first ? { state: first.to, score: lost + first.score } : { state: 0, score: lost };
  }

  /** The bonus taken back when a hypothesis ends in `state`. */
  finish(state: ContextState): number {
    return -this.nodes[state].lose;
  }
}

/** `word`'s parts joined the way the model writes them ("▁a▁b"); empty when nothing is left. */
function spellable(word: string): string {
  const parts = word.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return parts.map((p) => `▁${p}`).join("");
}

/** The ways to write `text` with `pieces`: the fewest pieces, and one more, at most MAX_SPELLINGS. */
export function spell(text: string, pieces: Map<string, number>, longest: number): number[][] {
  const n = text.length;
  // fewest[i]: the fewest pieces that write text[i..].
  const fewest = new Array<number>(n + 1).fill(Infinity);
  fewest[n] = 0;
  for (let i = n - 1; i >= 0; i--) {
    for (let len = 1; len <= longest && i + len <= n; len++) {
      if (pieces.has(text.slice(i, i + len))) fewest[i] = Math.min(fewest[i], 1 + fewest[i + len]);
    }
  }
  if (fewest[0] === Infinity) return [];
  const limit = fewest[0] + 1;
  const out: number[][] = [];
  const path: number[] = [];
  const walk = (i: number) => {
    if (out.length >= MAX_SPELLINGS) return;
    if (i === n) {
      out.push(path.slice());
      return;
    }
    // Longer pieces first: the likelier spellings come first.
    for (let len = Math.min(longest, n - i); len >= 1; len--) {
      const id = pieces.get(text.slice(i, i + len));
      if (id === undefined || path.length + 1 + fewest[i + len] > limit) continue;
      path.push(id);
      walk(i + len);
      path.pop();
    }
  };
  walk(0);
  return out;
}
