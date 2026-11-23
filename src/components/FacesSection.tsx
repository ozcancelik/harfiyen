import { screenTime, type Faces } from "../faces";
import { duration as fmtDuration } from "../lib/format";
import { speakerColor } from "../lib/speakers";
import { facesProgress, type FacesState } from "../lib/useFaces";
import { IconTrash } from "./icons";
import { Progress } from "./Indicators";
import { OPT, OPT_TITLE, Select, type Option } from "./Select";
import { Button, Hint, IconButton, Row, RowLabel, Section, SectionActions, Switch } from "./ui";
import { T } from "../i18n";

/** A face's colour, on its box in the preview and next to it in the list. */
export const faceColor = speakerColor;

/** Who a face is: guessed, a speaker by number, or nobody who speaks. */
type Who = "auto" | "none" | `s${number}`;

/**
 * Finding the faces of the video; `unavailable` says why it cannot be done now. The faces found are listed, each
 * with its picture and who of the speakers it is, and can be shown as boxes over the preview or left out. The crop
 * can follow whoever speaks.
 */
export function FacesSection({
  faces,
  state,
  unavailable,
  stale,
  show,
  onShow,
  onRun,
  onCancel,
  onClear,
  onRemove,
  speakers,
  guessed,
  onSpeaker,
  follow,
  followUnavailable,
  followNote,
  onFollow,
}: {
  faces: Faces | null;
  state: FacesState;
  unavailable: string | null;
  /** The part in use reaches outside what was scanned. */
  stale: boolean;
  show: boolean;
  onShow: (show: boolean) => void;
  onRun: () => void;
  onCancel: () => void;
  onClear: () => void;
  /** Leave face `i` out (not a face, or not wanted). */
  onRemove: (i: number) => void;
  /** The speakers' names, once told apart; null before. */
  speakers: string[] | null;
  /** Per face, the speaker it was guessed to be, or -1 (faces/reframe.ts: matchSpeakers). */
  guessed: number[];
  /** Face `i` is `speaker` (-1: nobody who speaks); undefined: guess. */
  onSpeaker: (i: number, speaker: number | undefined) => void;
  /** The crop follows whoever speaks. */
  follow: boolean;
  /** Why the crop cannot follow now; null when it can. */
  followUnavailable: string | null;
  /** How the crop finds whoever speaks, or why it cannot follow. */
  followNote: string;
  onFollow: (on: boolean) => void;
}) {
  const progress = facesProgress(state);
  const times = faces ? screenTime(faces) : [];
  const whoOptions = (i: number): Option<Who>[] => [
    { value: "auto", label: T.faces.auto(guessed[i] >= 0 && speakers ? speakers[guessed[i]] : null) },
    ...(speakers ?? []).map((name, s) => ({ value: `s${s}` as Who, label: name })),
    { value: "none", label: T.faces.notSpeaking },
  ];
  const whoOf = (sp: number | undefined): Who => (sp === undefined ? "auto" : sp < 0 ? "none" : `s${sp}`);
  return (
    <Section title={T.faces.title}>
      {progress && <Progress {...progress} />}
      {state.status === "error" && (
        <Hint>
          {T.faces.failed} {state.message}
        </Hint>
      )}
      <SectionActions>
        {progress ? (
          <Button onClick={onCancel}>{T.faces.stop}</Button>
        ) : (
          <>
            <Button variant={faces && !stale ? "default" : "primary"} disabled={!!unavailable} onClick={onRun}>
              {faces ? T.faces.rerun : T.faces.run}
            </Button>
            {faces && <Button onClick={onClear}>{T.faces.remove}</Button>}
          </>
        )}
      </SectionActions>
      {faces && !progress && (
        <>
          {faces.tracks.length ? (
            <div className="grid gap-1.5">
              {faces.tracks.map((tr, i) => (
                <div key={i} className="flex items-center gap-2">
                  {tr.thumb ? (
                    <img
                      src={tr.thumb}
                      alt=""
                      className="size-8 shrink-0 rounded-ui-sm object-cover"
                      style={{ boxShadow: `0 0 0 2px ${faceColor(i)}` }}
                    />
                  ) : (
                    <span className="size-2.5 shrink-0 rounded-full" style={{ background: faceColor(i) }} />
                  )}
                  <div className="min-w-0 flex-1">
                    <Select<Who>
                      label={T.faces.who(i + 1)}
                      value={whoOf(tr.speaker)}
                      options={whoOptions(i)}
                      onChange={(v) => onSpeaker(i, v === "auto" ? undefined : v === "none" ? -1 : Number(v.slice(1)))}
                      render={(o) => (
                        <span className={OPT}>
                          <span className={OPT_TITLE}>{o.label}</span>
                        </span>
                      )}
                    />
                  </div>
                  <span
                    className="text-right text-[11.5px] text-fg-3 tabular-nums [font-feature-settings:'tnum'_1]"
                    title={T.faces.inView}
                  >
                    {fmtDuration(times[i])}
                  </span>
                  <IconButton onClick={() => onRemove(i)} title={T.faces.removeFace} aria-label={T.faces.removeFaceLabel(i + 1)}>
                    <IconTrash />
                  </IconButton>
                </div>
              ))}
            </div>
          ) : (
            <Hint>{T.faces.none}</Hint>
          )}
          {faces.tracks.length > 0 && (
            <>
              <Row>
                <RowLabel wide>{T.faces.show}</RowLabel>
                <Switch checked={show} onChange={(e) => onShow(e.target.checked)} />
              </Row>
              <Row>
                <RowLabel wide>{T.faces.follow}</RowLabel>
                <Switch checked={follow && !followUnavailable} disabled={!!followUnavailable} onChange={(e) => onFollow(e.target.checked)} />
              </Row>
              <Hint>{followNote}</Hint>
            </>
          )}
        </>
      )}
      {unavailable ? (
        <Hint>{unavailable}</Hint>
      ) : stale ? (
        <Hint>{T.faces.stale}</Hint>
      ) : (
        <Hint>{faces?.tracks.length ? T.faces.doneHint : T.faces.hint}</Hint>
      )}
    </Section>
  );
}
