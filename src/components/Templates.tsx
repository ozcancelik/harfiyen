import { useEffect, useState, type KeyboardEvent } from "react";
import { fontById } from "../captions/fonts";
import { presetById } from "../captions/style";
import { useUserFonts } from "../captions/userFonts";
import type { JumpCut } from "../lib/cuts";
import {
  addTemplate,
  canAddTemplate,
  MAX_NAME,
  nameTaken,
  removeTemplate,
  setDefaultTemplate,
  updateTemplate,
  useTemplates,
  type Frame,
  type Look,
  type Template,
} from "../lib/templates";
import { IconCheck, IconEdit, IconStar, IconTrash } from "./icons";
import { Button, Hint, IconButton, LinkButton, Row, RowLabel, Section, SectionActions, Switch } from "./ui";
import { T } from "../i18n";

// Templates (src/lib/templates.ts): the Şablon section at the top of the Altyazı tab puts one on the open
// project or saves the project's settings as one; Settings → Şablonlarım names, deletes and picks the default.

const FIELD =
  "h-7 min-w-0 rounded-ui-sm border border-line bg-bg px-2 text-[12.5px] text-fg outline-none placeholder:text-fg-3 focus:border-cini";
const BADGE = "rounded-[10px] border border-line-soft bg-tint px-1.5 text-[10.5px] font-medium text-fg-3";

/** The open project's parts a template can take; `frame` is undefined for a free crop. */
export interface TemplateParts {
  look: Look;
  frame: Frame | null | undefined;
  jumpCut: JumpCut;
}

/** What a template holds, in a line: "Karaoke, Inter · 9:16 Doldur · Sessizlikler atılır". */
function summary(t: Template): string {
  const parts: string[] = [];
  if (t.look) parts.push(`${T.presets[presetById(t.look.preset).id].label}, ${fontById(t.look.font).label}`);
  if (t.frame !== undefined)
    parts.push(
      t.frame
        ? `${t.frame.aspect} ${t.frame.fit === "fill" ? T.crop.fill : T.crop.contain}${t.frame.follow ? `, ${T.templates.follows}` : ""}`
        : T.templates.noFrame,
    );
  if (t.jumpCut) parts.push(t.jumpCut.on ? T.templates.cutOn : T.templates.cutOff);
  return parts.join(" · ");
}

/** A button that asks first: the first press arms it, the second does it; leaving it disarms. */
function useArmed() {
  const [armed, setArmed] = useState<string | null>(null);
  return {
    armed,
    press: (key: string, act: () => void) => {
      if (armed === key) {
        setArmed(null);
        act();
      } else setArmed(key);
    },
    disarm: () => setArmed(null),
  };
}

/** Saving the open project as a new template: its name, what goes in it, and whether new projects start with it. */
function SaveForm({ parts, onSaved, onCancel }: { parts: TemplateParts; onSaved: (t: Template) => void; onCancel: () => void }) {
  const { defaultId } = useTemplates();
  const [name, setName] = useState("");
  const [look, setLook] = useState(true);
  // The frame goes in when the project has one; a free crop cannot.
  const [frame, setFrame] = useState(!!parts.frame);
  const [cut, setCut] = useState(parts.jumpCut.on);
  // The first template is the one new projects start with, unless the user says otherwise.
  const [asDefault, setAsDefault] = useState(!defaultId);
  const [error, setError] = useState<string | null>(null);
  const canFrame = parts.frame !== undefined;

  const save = () => {
    const n = name.trim();
    if (!n) return setError(T.templates.nameEmpty);
    if (nameTaken(n)) return setError(T.templates.nameTaken);
    if (!look && !(frame && canFrame) && !cut) return setError(T.templates.nothing);
    if (!canAddTemplate()) return setError(T.templates.tooMany);
    onSaved(
      addTemplate(
        {
          name: n,
          ...(look && { look: parts.look }),
          ...(frame && canFrame && { frame: parts.frame }),
          ...(cut && { jumpCut: parts.jumpCut }),
        },
        asDefault,
      ),
    );
  };
  const keys = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      save();
    } else if (e.key === "Escape") onCancel();
  };

  return (
    <div className="grid gap-2 rounded-ui-sm border border-line-soft p-2.5">
      <input
        className={FIELD}
        value={name}
        maxLength={MAX_NAME}
        placeholder={T.templates.namePlaceholder}
        aria-label={T.templates.name}
        autoFocus
        onChange={(e) => {
          setName(e.target.value);
          setError(null);
        }}
        onKeyDown={keys}
      />
      <div className="grid gap-0.5" role="group" aria-label={T.templates.parts}>
        <Row>
          <RowLabel wide>{T.templates.look}</RowLabel>
          <Switch checked={look} onChange={(e) => setLook(e.target.checked)} />
        </Row>
        {look && <Hint>{T.templates.lookNote}</Hint>}
        <Row>
          <RowLabel wide>{T.templates.frame}</RowLabel>
          <Switch checked={frame && canFrame} disabled={!canFrame} onChange={(e) => setFrame(e.target.checked)} />
        </Row>
        {!canFrame ? (
          <Hint>{T.templates.frameFree}</Hint>
        ) : (
          frame && (
            <Hint>
              {parts.frame
                ? summary({ id: "", name: "", frame: parts.frame })
                : T.templates.frameNone}
            </Hint>
          )
        )}
        <Row>
          <RowLabel wide>{T.templates.cut}</RowLabel>
          <Switch checked={cut} onChange={(e) => setCut(e.target.checked)} />
        </Row>
        {cut && <Hint>{parts.jumpCut.on ? T.templates.cutOn : T.templates.cutOff}</Hint>}
      </div>
      <Row>
        <RowLabel wide>{T.templates.asDefault}</RowLabel>
        <Switch checked={asDefault} onChange={(e) => setAsDefault(e.target.checked)} />
      </Row>
      {error && <p className="m-0 text-[12px] leading-normal text-mercan">{error}</p>}
      <SectionActions>
        <Button variant="primary" onClick={save}>
          {T.templates.save}
        </Button>
        <Button onClick={onCancel}>{T.common.cancel}</Button>
      </SectionActions>
    </div>
  );
}

/** Altyazı → Şablon: the user's templates, one click puts one on the project; and saving this project as one. */
export function TemplateSection({
  current,
  parts,
  onApply,
  canUndo,
  onUndo,
  onSaved,
  onOpenMine,
}: {
  /** The template last put on the project; null for none. */
  current: string | null;
  parts: TemplateParts;
  onApply: (t: Template) => void;
  /** The last template put on can be taken off again. */
  canUndo: boolean;
  onUndo: () => void;
  /** A template was made from the project: it counts as the one put on it. */
  onSaved: (id: string) => void;
  onOpenMine: () => void;
}) {
  const { list, defaultId } = useTemplates();
  useUserFonts(); // The summaries name added fonts once they are read.
  const [saving, setSaving] = useState(false);
  const [updated, setUpdated] = useState(false);
  const { armed, press, disarm } = useArmed();
  const chosen = list.find((t) => t.id === current) ?? null;

  // "Güncellendi" shows for a moment.
  useEffect(() => {
    if (!updated) return;
    const id = setTimeout(() => setUpdated(false), 2500);
    return () => clearTimeout(id);
  }, [updated]);

  /** The chosen template's parts, from the project as it is now (only the parts it has). */
  const update = (t: Template) =>
    updateTemplate(t.id, {
      ...(t.look && { look: parts.look }),
      // A free crop cannot go in: the template keeps its frame.
      ...(t.frame !== undefined && parts.frame !== undefined && { frame: parts.frame }),
      ...(t.jumpCut && { jumpCut: parts.jumpCut }),
    });

  return (
    <Section title={T.templates.title}>
      {list.length > 0 && (
        <ul className="m-0 grid list-none gap-1 p-0">
          {list.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                aria-pressed={t.id === current}
                onClick={() => onApply(t)}
                className="grid w-full gap-px rounded-ui-sm border border-line bg-bg px-2.5 py-1.5 text-left transition-colors duration-120 hover:not-disabled:border-line-strong aria-pressed:border-cini aria-pressed:bg-cini-wash"
              >
                <span className="flex min-w-0 items-center gap-1.5 text-[12.5px] font-medium text-fg">
                  {t.id === current && <IconCheck size={13} />}
                  <span className="truncate">{t.name}</span>
                  {t.id === defaultId && <span className={BADGE}>{T.templates.isDefault}</span>}
                </span>
                <span className="truncate text-[11.5px] text-fg-3">{summary(t)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {canUndo && chosen && (
        <Hint>
          {T.templates.applied(chosen.name)}{" "}
          <LinkButton type="button" onClick={onUndo}>
            {T.templates.undo}
          </LinkButton>
        </Hint>
      )}
      {updated && <Hint>{T.templates.updated}</Hint>}
      {saving ? (
        <SaveForm
          parts={parts}
          onCancel={() => setSaving(false)}
          onSaved={(t) => {
            setSaving(false);
            onSaved(t.id);
          }}
        />
      ) : (
        <>
          <Hint>
            {list.length ? T.templates.hint : T.templates.hintEmpty}{" "}
            {list.length > 0 && <LinkButton type="button" onClick={onOpenMine}>{T.templates.openMine}</LinkButton>}
          </Hint>
          <SectionActions>
            <Button type="button" onClick={() => setSaving(true)}>
              {T.templates.saveNew}
            </Button>
            {chosen && (
              <Button
                type="button"
                title={T.templates.updateTip(chosen.name)}
                onBlur={disarm}
                onClick={() =>
                  press(chosen.id, () => {
                    update(chosen);
                    setUpdated(true);
                  })
                }
              >
                {armed === chosen.id ? T.templates.updateConfirm : T.templates.update}
              </Button>
            )}
          </SectionActions>
        </>
      )}
    </Section>
  );
}

/** One template in Settings: its name (renamed in place), whether it is the default, and deleting it. */
function TemplateRow({ t, isDefault }: { t: Template; isDefault: boolean }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(t.name);
  const [error, setError] = useState<string | null>(null);
  const { armed, press, disarm } = useArmed();

  const rename = () => {
    const n = name.trim();
    if (!n) return setError(T.templates.nameEmpty);
    if (nameTaken(n, t.id)) return setError(T.templates.nameTaken);
    updateTemplate(t.id, { name: n });
    setEditing(false);
  };
  const keys = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      rename();
    } else if (e.key === "Escape") {
      setName(t.name);
      setError(null);
      setEditing(false);
    }
  };

  return (
    <li className="grid gap-1 border-b border-line-soft py-2 last:border-b-0">
      <div className="flex min-h-7 items-center gap-2">
        {editing ? (
          <input
            className={`${FIELD} flex-1`}
            value={name}
            maxLength={MAX_NAME}
            aria-label={T.templates.name}
            autoFocus
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
            }}
            onKeyDown={keys}
            onBlur={() => (name.trim() === t.name ? setEditing(false) : rename())}
          />
        ) : (
          <div className="grid min-w-0 flex-1 gap-px">
            <span className="flex min-w-0 items-center gap-1.5 text-[12.5px] font-medium text-fg">
              <span className="truncate">{t.name}</span>
              {isDefault && <span className={BADGE}>{T.templates.isDefault}</span>}
            </span>
            <span className="truncate text-[11.5px] text-fg-3">{summary(t)}</span>
          </div>
        )}
        <IconButton
          onClick={() => setDefaultTemplate(isDefault ? null : t.id)}
          title={isDefault ? T.templates.unmakeDefault : T.templates.makeDefault}
          aria-label={isDefault ? T.templates.unmakeDefault : T.templates.makeDefault}
          aria-pressed={isDefault}
          className={isDefault ? "text-cini! hover:text-cini!" : ""}
        >
          <IconStar />
        </IconButton>
        <IconButton
          onClick={() => {
            setName(t.name);
            setEditing(true);
          }}
          title={T.templates.rename}
          aria-label={T.templates.renameLabel(t.name)}
        >
          <IconEdit size={14} />
        </IconButton>
        <IconButton
          onClick={() => press(t.id, () => removeTemplate(t.id))}
          onBlur={disarm}
          title={armed === t.id ? T.templates.removeConfirm : T.templates.remove}
          aria-label={armed === t.id ? T.templates.removeConfirm : T.templates.removeLabel(t.name)}
          className={armed === t.id ? "text-mercan! hover:text-mercan!" : ""}
        >
          <IconTrash />
        </IconButton>
      </div>
      {armed === t.id && <Hint>{T.templates.removeConfirm}</Hint>}
      {error && <p className="m-0 text-[12px] leading-normal text-mercan">{error}</p>}
    </li>
  );
}

/** Settings → Şablonlarım. */
export function MyTemplatesSettings() {
  const { list, defaultId } = useTemplates();
  useUserFonts(); // The summaries name added fonts once they are read.
  return (
    <div className="grid gap-3">
      <h3 className="m-0 text-[11px] font-semibold tracking-[0.05em] text-fg-3 uppercase">{T.templates.mine}</h3>
      <Hint>{T.templates.mineHint}</Hint>
      {list.length ? (
        <ul className="m-0 grid list-none p-0">
          {list.map((t) => (
            <TemplateRow key={t.id} t={t} isDefault={t.id === defaultId} />
          ))}
        </ul>
      ) : (
        <Hint>{T.templates.none}</Hint>
      )}
    </div>
  );
}
