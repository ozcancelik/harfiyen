import { Button, Hint, Section } from "./ui";
import { formatNumber, T } from "../i18n";

/** Whole-transcript moves, seconds; [ and ] (with Shift: the bigger one) are read in App. */
export const SHIFT = 0.1;
export const SHIFT_BIG = 0.5;
const STEPS = [-SHIFT_BIG, -SHIFT, SHIFT, SHIFT_BIG];

/**
 * Every caption earlier or later at once; null when there is nothing to move.
 * Adapted from emguts/harfiyen.
 */
export function TimingSection({ onShiftAll }: { onShiftAll: ((seconds: number) => void) | null }) {
  return (
    <Section title={T.timing.title}>
      <div className="flex flex-wrap gap-1.5">
        {STEPS.map((d) => (
          <Button
            key={d}
            disabled={!onShiftAll}
            onClick={() => onShiftAll?.(d)}
            title={`${Math.abs(d) === SHIFT ? "" : "Shift + "}${d < 0 ? "[" : "]"}`}
          >
            {d > 0 ? "+" : "−"}
            {formatNumber(Math.abs(d))} {T.common.seconds}
          </Button>
        ))}
      </div>
      <Hint>
        {T.timing.hintBefore} <b>[</b> {T.timing.hintAnd} <b>]</b>
        {T.timing.hintAfter}
      </Hint>
    </Section>
  );
}
