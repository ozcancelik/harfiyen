import { useState } from "react";
import { duration as fmtDuration } from "../lib/format";
import { speakerColor, talkTime, type Speakers } from "../lib/speakers";
import { speakersProgress, type SpeakersState } from "../lib/useSpeakers";
import { IconMore } from "./icons";
import { Progress } from "./Indicators";
import { Menu, MenuGroup, MenuItem, MenuTitle } from "./Menu";
import { OPT, OPT_TITLE, Select } from "./Select";
import { Button, Hint, IconButton, Row, RowLabel, Section, SectionActions } from "./ui";
import { T } from "../i18n";
import { rich } from "../i18n/rich";

type Count = "auto" | "2" | "3" | "4" | "5" | "6";

const COUNTS: { value: Count; label: string }[] = [
  { value: "auto", label: T.speakers.auto },
  ...(["2", "3", "4", "5", "6"] as const).map((n) => ({ value: n, label: T.speakers.people(n) })),
];

/** A speaker's name, changed once the field is left or Enter is pressed. Keyed by the name, so it starts over when that changes. */
function NameField({ name, onRename }: { name: string; onRename: (name: string) => void }) {
  const [value, setValue] = useState(name);
  const commit = () => {
    if (value.trim() !== name) onRename(value);
    else setValue(name);
  };
  return (
    <input
      className="h-7 min-w-0 flex-1 rounded-ui-sm border border-line bg-bg px-2 text-[12.5px] text-fg outline-none focus:border-cini"
      value={value}
      aria-label={T.speakers.name}
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        else if (e.key === "Escape") {
          setValue(name);
          e.currentTarget.blur();
        }
      }}
    />
  );
}

function MergeMenu({ names, from, onMerge }: { names: string[]; from: number; onMerge: (into: number) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Menu
      open={open}
      onOpenChange={setOpen}
      width="w-[220px]"
      trigger={
        <IconButton onClick={() => setOpen((o) => !o)} title={T.speakers.mergeTip} aria-label={T.speakers.mergeLabel(names[from])}>
          <IconMore />
        </IconButton>
      }
    >
      <MenuGroup>
        <MenuTitle>{T.speakers.mergeTitle}</MenuTitle>
        {names.map((n, i) =>
          i === from ? null : (
            <MenuItem
              key={i}
              onClick={() => {
                setOpen(false);
                onMerge(i);
              }}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span className="size-2 shrink-0 rounded-full" style={{ background: speakerColor(i) }} />
                <span className="truncate">{n}</span>
              </span>
            </MenuItem>
          ),
        )}
      </MenuGroup>
    </Menu>
  );
}

/**
 * Telling who speaks when; `unavailable` says why it cannot be done now.
 * The transcript shows each speaker's name above their lines.
 */
export function SpeakersSection({
  speakers,
  state,
  unavailable,
  onRun,
  onCancel,
  onRename,
  onMerge,
  onClear,
}: {
  speakers: Speakers | undefined;
  state: SpeakersState;
  unavailable: string | null;
  /** `count`: how many speak, or undefined to guess. */
  onRun: (count: number | undefined) => void;
  onCancel: () => void;
  onRename: (speaker: number, name: string) => void;
  onMerge: (from: number, into: number) => void;
  onClear: () => void;
}) {
  const [count, setCount] = useState<Count>("auto");
  const progress = speakersProgress(state);
  const talk = speakers ? talkTime(speakers) : [];
  return (
    <Section title={T.speakers.title}>
      <Row>
        <RowLabel>{T.speakers.howMany}</RowLabel>
        <div className="min-w-0 flex-1">
          <Select<Count>
            label={T.speakers.howManyLabel}
            value={count}
            options={COUNTS}
            onChange={setCount}
            disabled={!!progress}
            render={(o) => (
              <span className={OPT}>
                <span className={OPT_TITLE}>{o.label}</span>
              </span>
            )}
          />
        </div>
      </Row>
      {progress && <Progress {...progress} />}
      {state.status === "error" && <Hint>{T.speakers.failed} {state.message}</Hint>}
      <SectionActions>
        {progress ? (
          <Button onClick={onCancel}>{T.speakers.stop}</Button>
        ) : (
          <>
            <Button
              variant={speakers ? "default" : "primary"}
              disabled={!!unavailable}
              onClick={() => onRun(count === "auto" ? undefined : Number(count))}
            >
              {speakers ? T.speakers.rerun : T.speakers.run}
            </Button>
            {speakers && <Button onClick={onClear}>{T.speakers.remove}</Button>}
          </>
        )}
      </SectionActions>
      {speakers && !progress && (
        <div className="grid gap-1.5">
          {speakers.names.map((n, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className="size-2.5 shrink-0 rounded-full" style={{ background: speakerColor(i) }} />
              <NameField key={n} name={n} onRename={(name) => onRename(i, name)} />
              <span className="w-[46px] text-right text-[11.5px] text-fg-3 tabular-nums [font-feature-settings:'tnum'_1]">
                {fmtDuration(talk[i])}
              </span>
              {speakers.names.length > 1 && <MergeMenu names={speakers.names} from={i} onMerge={(into) => onMerge(i, into)} />}
            </div>
          ))}
        </div>
      )}
      {unavailable ? (
        <Hint>{unavailable}</Hint>
      ) : speakers ? (
        <Hint>
          {rich(T.speakers.doneHint)}
        </Hint>
      ) : (
        <Hint>
          {T.speakers.hint}
        </Hint>
      )}
    </Section>
  );
}
