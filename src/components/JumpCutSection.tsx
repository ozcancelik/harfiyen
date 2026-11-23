import type { JumpCut } from "../lib/cuts";
import { clock, duration as fmtDuration } from "../lib/format";
import { Hint, Range, Row, RowLabel, Section, Switch } from "./ui";
import { formatNumber, T } from "../i18n";
import { rich } from "../i18n/rich";

/** What the jump cut does to the video: how many cuts, and its length before and after. */
export interface JumpCutSummary {
  count: number;
  before: number;
  after: number;
}

const secs = (s: number) => `${formatNumber(Number(s.toFixed(2)))} ${T.common.seconds}`;

/** A value in seconds beside its slider ("0,15 sn" is wider than RowValue). */
const Secs = ({ value }: { value: number }) => (
  <span className="w-[50px] text-right text-[12px] text-fg-3 tabular-nums [font-feature-settings:'tnum'_1]">{secs(value)}</span>
);

/**
 * Cutting out the quiet between words (and filler sounds) of the transcript;
 * `unavailable` says why it cannot be done now.
 */
export function JumpCutSection({
  value,
  onChange,
  unavailable,
  summary,
  hasManualCuts,
  onRestoreManual,
}: {
  value: JumpCut;
  onChange: (j: JumpCut) => void;
  unavailable: string | null;
  summary: JumpCutSummary | null;
  hasManualCuts?: boolean;
  onRestoreManual?: () => void;
}) {
  const set = (p: Partial<JumpCut>) => onChange({ ...value, ...p });
  const off = !!unavailable;
  return (
    <Section title={T.jumpCut.title}>
      <Row>
        <RowLabel wide>{T.jumpCut.auto}</RowLabel>
        <Switch checked={value.on} disabled={off} onChange={(e) => set({ on: e.target.checked })} />
      </Row>
      <Row>
        <RowLabel>{T.jumpCut.shortest}</RowLabel>
        <Range
          min={0.3}
          max={2}
          step={0.1}
          value={value.gap}
          disabled={off}
          aria-label={T.jumpCut.shortestLabel}
          onChange={(e) => set({ gap: Number(e.target.value) })}
        />
        <Secs value={value.gap} />
      </Row>
      <Row>
        <RowLabel>{T.jumpCut.pad}</RowLabel>
        <Range
          min={0}
          max={0.4}
          step={0.05}
          value={value.pad}
          disabled={off}
          aria-label={T.jumpCut.padLabel}
          onChange={(e) => set({ pad: Number(e.target.value) })}
        />
        <Secs value={value.pad} />
      </Row>
      <Row>
        <RowLabel wide>{T.jumpCut.fillers}</RowLabel>
        <Switch checked={value.fillers} disabled={off || !value.on} onChange={(e) => set({ fillers: e.target.checked })} />
      </Row>
      {unavailable ? (
        <Hint>{unavailable}</Hint>
      ) : (value.on || hasManualCuts) && summary ? (
        <Hint>
          {summary.count
            ? T.jumpCut.summary(summary.count, fmtDuration(summary.before - summary.after), clock(summary.before), clock(summary.after))
            : T.jumpCut.nothing}{" "}
          {T.jumpCut.skipped}
          {hasManualCuts && onRestoreManual && (
            <>
              {" "}
              <button
                type="button"
                onClick={onRestoreManual}
                className="cursor-pointer border-0 bg-transparent p-0 font-medium text-cini underline underline-offset-2 hover:text-fg"
              >
                {T.jumpCut.restoreManual}
              </button>
            </>
          )}
        </Hint>
      ) : (
        <Hint>
          {rich(T.jumpCut.hint)}
        </Hint>
      )}
    </Section>
  );
}
