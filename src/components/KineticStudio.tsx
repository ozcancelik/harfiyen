import { useEffect, useRef, useState } from "react";
import { captionStack, FONTS, fontById, loadCaptionFont, type FontId } from "../captions/fonts";
import { useUserFonts } from "../captions/userFonts";
import type { Word } from "../engine";
import type { GroundPreview } from "../lib/groundPreview";
import {
  backdropFor,
  KINETIC_PALETTES,
  KINETIC_STYLES,
  kineticPaletteById,
  KineticRenderer,
  kineticStyleById,
  type KineticBackdrop,
  type KineticPaletteId,
  type KineticSettings,
  type KineticStyleId,
} from "../render/kinetic";
import { IconCheck } from "./icons";
import { OPT, OPT_TITLE, Select } from "./Select";
import { Hint, RowGroup, RowLabel, Section } from "./ui";
import { T } from "../i18n";

/** Four words, said one after another over 1.5 s. */
const SAMPLE_TIMES = [0, 0.35, 0.7, 1.0, 1.5];
const SAMPLE: Word[] = T.stylePicker.sample
  .split(" ")
  .map((text, i) => ({ text, start: SAMPLE_TIMES[i], end: SAMPLE_TIMES[i + 1] }));

const FRAME = { w: 480, h: 270 };

function KineticCard({
  id,
  label,
  selected,
  kinetic,
  backdrop,
  still,
  onPick,
}: {
  id: KineticStyleId;
  label: string;
  selected: boolean;
  kinetic: KineticSettings;
  /** What the stage goes over; all but "stage" are the still behind the card. */
  backdrop: KineticBackdrop;
  still: string | null;
  onPick: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [fontTick, setFontTick] = useState(0);

  useEffect(() => {
    let live = true;
    loadCaptionFont(kinetic.font, document.fonts).then(() => live && setFontTick((n) => n + 1));
    return () => {
      live = false;
    };
  }, [kinetic.font]);

  useEffect(() => {
    const c = canvas.current!;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(c.clientWidth * dpr);
    c.height = Math.round(c.clientHeight * dpr);
    const g = c.getContext("2d")!;
    g.clearRect(0, 0, c.width, c.height);
    const r = new KineticRenderer(SAMPLE, { ...kinetic, on: true, style: id, backdrop }, FRAME.w, FRAME.h);
    const img = r.frame(1.22, { low: 0.5, mid: 0.65, high: 0.4 });
    if (!img) return;
    g.drawImage(img.source, 0, 0, c.width, c.height);
  }, [id, kinetic.palette, kinetic.font, backdrop, fontTick]);

  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      className="group/card grid gap-1.5 border-0 bg-transparent p-0 text-left"
      onClick={onPick}
    >
      <span
        className={`relative block aspect-video cursor-pointer overflow-hidden rounded-ui transition-all duration-150 ease-[ease] group-hover/card:-translate-y-px ${
          selected
            ? "shadow-[0_0_0_2px_var(--cini),0_4px_12px_rgba(71,109,230,0.35),inset_0_0_0_1px_rgba(255,255,255,0.1)]"
            : "shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)] group-hover/card:shadow-[inset_0_0_0_1px_rgba(255,255,255,0.25)]"
        }`}
      >
        {backdrop !== "stage" && (
          <span
            className="absolute inset-0"
            style={{ background: `center / cover no-repeat url(${still}), #0b0e13` }}
            aria-hidden
          />
        )}
        <canvas ref={canvas} className="absolute inset-0 size-full" aria-hidden />
        {selected && (
          <span
            className="absolute top-1.5 right-1.5 grid size-4.5 place-items-center rounded-full bg-cini text-white shadow-[0_1px_4px_rgba(0,0,0,0.4)]"
            aria-hidden
          >
            <IconCheck size={12} />
          </span>
        )}
      </span>
      <span className={`pl-0.5 text-[12px] font-[550] tracking-[-0.01em] ${selected ? "text-fg-strong" : "text-fg-2"}`}>
        {label}
      </span>
    </button>
  );
}

/** The kinetic stage's own choices: style, palette and font (the Sahne tab turns it on and picks its ground). */
export function KineticControls({
  kinetic,
  ground,
  onChange,
  disabled,
}: {
  kinetic: KineticSettings;
  /** The project's ground, behind the cards; without its still they show the palette's own. */
  ground?: GroundPreview;
  onChange: (k: KineticSettings) => void;
  disabled?: boolean;
}) {
  const userFonts = useUserFonts();
  const set = (patch: Partial<KineticSettings>) => onChange({ ...kinetic, ...patch });
  const styleInfo = kineticStyleById(kinetic.style);
  const backdrop = ground?.url ? backdropFor(kinetic, ground.ground) : "stage";
  const font = fontById(kinetic.font);

  useEffect(() => {
    for (const f of [...FONTS, ...userFonts.fonts]) void loadCaptionFont(f.id, document.fonts);
  }, [userFonts.fonts]);

  const fontOptions = [
    ...userFonts.fonts.map((f) => ({ value: f.id, label: f.label, group: T.kinetic.uploadedFonts })),
    ...FONTS.map((f) => ({ value: f.id, label: f.label, group: userFonts.fonts.length ? T.kinetic.builtInFonts : undefined })),
  ];

  return (
    <>
      <Section title={T.kinetic.style}>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={T.kinetic.styleLabel}>
          {KINETIC_STYLES.map((s) => (
            <KineticCard
              key={s.id}
              id={s.id}
              label={T.kineticStyles[s.id].label}
              selected={kinetic.style === s.id}
              kinetic={kinetic}
              backdrop={backdrop}
              still={ground?.url ?? null}
              onPick={() => set({ style: s.id })}
            />
          ))}
        </div>
        <Hint>{T.kineticStyles[styleInfo.id].note}</Hint>
      </Section>

      <Section title={T.kinetic.look}>
        <RowGroup>
          <RowLabel>{T.kinetic.palette}</RowLabel>
          <Select<KineticPaletteId>
            label={T.kinetic.paletteLabel}
            value={kinetic.palette}
            options={KINETIC_PALETTES.map((p) => ({ value: p.id, label: T.kineticPalettes[p.id] }))}
            onChange={(palette) => set({ palette })}
            disabled={disabled}
            render={(o) => {
              const p = kineticPaletteById(o.value);
              return (
                <span className={OPT}>
                  <span
                    className="grid h-[22px] w-[30px] flex-none place-items-center rounded-ui-sm border border-line text-[11px] font-bold"
                    style={{ background: p.bg, color: p.accent }}
                    aria-hidden
                  >
                    Aa
                  </span>
                  <span className={OPT_TITLE}>{o.label}</span>
                </span>
              );
            }}
          />
        </RowGroup>

        <RowGroup>
          <RowLabel>{T.kinetic.font}</RowLabel>
          <Select<FontId>
            label={T.kinetic.fontLabel}
            value={font.id}
            options={fontOptions}
            onChange={(f) => set({ font: f })}
            disabled={disabled}
            render={(o) => {
              const f = fontById(o.value);
              return (
                <span
                  className={OPT_TITLE}
                  style={{ fontFamily: captionStack(f.id), fontWeight: f.weight }}
                >
                  {f.label}
                </span>
              );
            }}
          />
        </RowGroup>
      </Section>
    </>
  );
}
