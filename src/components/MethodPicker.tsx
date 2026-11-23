import type { DecodingMethod } from "../engine";
import { OPT, OPT_NOTE, OPT_TEXT, OPT_TITLE, Select } from "./Select";
import { T } from "../i18n";

/** Bars lit per method: one, two or three. */
const LEVEL: Record<DecodingMethod, number> = { greedy: 1, beam: 2, "beam-lm": 3 };
const BAR_HEIGHTS = ["h-1.5", "h-2.5", "h-3.5"];

const METHODS: { value: DecodingMethod; label: string; note: string }[] = [
  { value: "beam-lm", label: T.method.best, note: T.method.bestNote },
  { value: "beam", label: T.method.balanced, note: T.method.balancedNote },
  { value: "greedy", label: T.method.fast, note: T.method.fastNote },
];

export function MethodPicker({
  value,
  onChange,
  disabled,
}: {
  value: DecodingMethod;
  onChange: (m: DecodingMethod) => void;
  disabled?: boolean;
}) {
  return (
    <Select
      label={T.method.label}
      value={value}
      options={METHODS}
      onChange={onChange}
      disabled={disabled}
      render={(o, inList) => (
        <span className={OPT}>
          <span className="flex h-3.5 flex-none items-end gap-0.5" aria-hidden>
            {BAR_HEIGHTS.map((h, i) => (
              <span key={h} className={`w-1 rounded-[1px] ${h} ${i < LEVEL[o.value] ? "bg-wave-played" : "bg-line"}`} />
            ))}
          </span>
          <span className={OPT_TEXT}>
            <span className={OPT_TITLE}>{o.label}</span>
            {inList && <span className={OPT_NOTE}>{METHODS.find((m) => m.value === o.value)!.note}</span>}
          </span>
        </span>
      )}
    />
  );
}

export const methodTitle = (id: DecodingMethod) => METHODS.find((m) => m.value === id)!.label;
