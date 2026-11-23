import { useState, type KeyboardEvent } from "react";
import { cleanTerm, putTerm, setMyTerms, splitHeard, useMyTerms, type Term } from "../lib/vocabulary";
import { IconTrash } from "./icons";
import { Button, Hint, IconButton, LinkButton, Section, SectionActions } from "./ui";
import { T } from "../i18n";

// "Özel kelimeler": the words the models do not know. The same editor serves the project's list (in the
// inspector's transcription tab) and the user's own (Settings → Sözlüğüm); src/lib/vocabulary.ts uses them.

const FIELD =
  "h-7 min-w-0 rounded-ui-sm border border-line bg-bg px-2 text-[12.5px] text-fg outline-none placeholder:text-fg-3 focus:border-cini";

/** A list of words: a field to add one (and how it is misheard), and the words, each to change or take out. */
function TermsEditor({ terms, onChange, lang }: { terms: Term[]; onChange: (t: Term[]) => void; lang: string }) {
  const [text, setText] = useState("");
  const [heard, setHeard] = useState("");
  const add = () => {
    const t = cleanTerm(text, splitHeard(heard), lang);
    if (!t) return;
    onChange(putTerm(terms, t, lang));
    setText("");
    setHeard("");
  };
  const keys = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      add();
    }
  };
  return (
    <div className="grid gap-2">
      <div className="grid gap-1.5">
        <input
          className={FIELD}
          value={text}
          placeholder={T.words.wordPlaceholder}
          aria-label={T.words.word}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={keys}
        />
        <div className="flex gap-1.5">
          <input
            className={`${FIELD} flex-1`}
            value={heard}
            placeholder={T.words.heardPlaceholder}
            aria-label={T.words.heard}
            onChange={(e) => setHeard(e.target.value)}
            onKeyDown={keys}
          />
          <Button disabled={!text.trim()} onClick={add}>
            {T.words.add}
          </Button>
        </div>
      </div>
      {terms.length > 0 && (
        <ul className="m-0 grid list-none gap-0.5 p-0">
          {terms.map((t) => (
            <li key={t.text} className="flex min-h-7 items-center gap-2">
              <button
                type="button"
                className="min-w-0 flex-1 truncate rounded-ui-sm border-0 bg-transparent px-0 py-0.5 text-left text-[12.5px] text-fg hover:text-fg-strong"
                title={T.words.editTip}
                onClick={() => {
                  setText(t.text);
                  setHeard(t.heard?.join(", ") ?? "");
                }}
              >
                <span className="font-medium">{t.text}</span>
                {t.heard && <span className="text-fg-3"> ← {t.heard.join(", ")}</span>}
              </button>
              <IconButton
                onClick={() => onChange(terms.filter((x) => x !== t))}
                title={T.words.remove}
                aria-label={T.words.removeLabel(t.text)}
              >
                <IconTrash />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The project's words, in the transcription tab. */
export function WordsSection({
  terms,
  onChange,
  lang,
  usesContext,
  fixes,
  onFix,
  onOpenMine,
}: {
  terms: Term[];
  onChange: (t: Term[]) => void;
  lang: string;
  /** The chosen model is told the words before it writes (Duyu is not). */
  usesContext: boolean;
  /** How many words of the open transcript the words would change; null when there is none to change. */
  fixes: number | null;
  onFix: () => void;
  onOpenMine: () => void;
}) {
  const mine = useMyTerms();
  return (
    <Section title={T.words.title}>
      <TermsEditor terms={terms} onChange={onChange} lang={lang} />
      <Hint>
        {usesContext ? T.words.hint : T.words.hintAfterOnly}{" "}
        {mine.length ? T.words.mineUsed(mine.length) : T.words.mineNone}{" "}
        <LinkButton onClick={onOpenMine}>{T.words.openMine}</LinkButton>
      </Hint>
      {fixes !== null && (
        <SectionActions>
          <Button disabled={!fixes} onClick={onFix}>
            {fixes ? T.words.fix(fixes) : T.words.noFixes}
          </Button>
        </SectionActions>
      )}
    </Section>
  );
}

/** Settings → Sözlüğüm: the user's own words, for every project. */
export function MyWordsSettings() {
  const mine = useMyTerms();
  return (
    <div className="grid gap-3">
      <h3 className="m-0 text-[11px] font-semibold tracking-[0.05em] text-fg-3 uppercase">{T.words.mine}</h3>
      <Hint>{T.words.mineHint}</Hint>
      <TermsEditor terms={mine} onChange={setMyTerms} lang="tr" />
    </div>
  );
}
