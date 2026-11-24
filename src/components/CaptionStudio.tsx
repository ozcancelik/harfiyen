import { useEffect, useRef, useState, type ReactNode } from "react";
import { captionStack, captionWeight, FONTS, fontById, isUserFont, loadCaptionFont, weightBounds, type FontId } from "../captions/fonts";
import {
  ACCENT_COLORS,
  presetById,
  settingsFor,
  TEXT_COLORS,
  withOverrides,
  type CaptionSettings,
} from "../captions/style";
import { addFontFile, removeFont, useUserFonts } from "../captions/userFonts";
import type { GroundPreview } from "../lib/groundPreview";
import { hasDottedI, TRANSCRIPT_LANG } from "../lib/lang";
import { OPT, OPT_NOTE, OPT_TEXT, OPT_TITLE, Select } from "./Select";
import { LogoSection } from "./LogoSection";
import { StylePicker } from "./StylePicker";
import { Hint, LinkButton, Range, Row, RowGroup, RowLabel, RowValue, Section, Switch } from "./ui";
import { T } from "../i18n";

const SWATCH =
  "relative size-[22px] cursor-pointer rounded-full border border-line-strong p-0 transition-[transform,outline-color] duration-150 ease-[ease] hover:scale-112";

/** Small preview tile at the start of an option. */
const TILE = "grid h-6 w-[30px] flex-none place-items-center rounded-ui-sm";
const BAR_AT = { top: "top-[3px]", middle: "top-2", bottom: "bottom-[3px]" };
const BG_LOOK = {
  box: "shadow-[inset_0_0_0_5px_rgba(10,16,22,0.75)]",
  outline: "[-webkit-text-stroke:1px_#000] [paint-order:stroke_fill]",
  shadow: "[text-shadow:0_1px_4px_rgba(0,0,0,0.9)]",
  glass: "shadow-[inset_0_0_0_5px_rgba(255,255,255,0.25)] [text-shadow:0_1px_2px_rgba(0,0,0,0.5)]",
};

/** Inspector body: no border or padding of its own; dims while disabled. */
export const STUDIO = "m-0 min-w-0 border-0 p-0 pb-5 disabled:opacity-50";

function Swatches({
  label,
  colors,
  value,
  onChange,
}: {
  label: string;
  colors: string[];
  value: string;
  onChange: (c: string) => void;
}) {
  return (
    <RowGroup wrap role="radiogroup" aria-label={label}>
      <RowLabel>{label}</RowLabel>
      {colors.map((c) => (
        <button
          key={c}
          className={`${SWATCH} aria-checked:outline-2 aria-checked:outline-offset-2 aria-checked:outline-cini`}
          role="radio"
          aria-checked={value === c}
          aria-label={c}
          style={{ background: c }}
          onClick={() => onChange(c)}
        />
      ))}
      <label
        className={`${SWATCH} overflow-hidden bg-[conic-gradient(#ff5a5f,#ffd60a,#7ed957,#5ce1e6,#4f74e8,#ff5a5f)]`}
        title={T.captionStudio.otherColor}
      >
        <input
          type="color"
          className="absolute inset-0 cursor-pointer opacity-0"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-label={T.captionStudio.customColor(label)}
        />
      </label>
    </RowGroup>
  );
}

const POSITIONS = [
  { value: "top" as const, label: T.captionStudio.top },
  { value: "middle" as const, label: T.captionStudio.middle },
  { value: "bottom" as const, label: T.captionStudio.bottom },
];

const CENSORS = [
  { value: "stars" as const, label: T.captionStudio.stars, note: T.captionStudio.starsNote },
  { value: "blur" as const, label: T.captionStudio.pixelate, note: T.captionStudio.pixelateNote },
  { value: "bar" as const, label: T.captionStudio.bar, note: T.captionStudio.barNote },
  { value: "hide" as const, label: T.captionStudio.hide, note: T.captionStudio.hideNote },
  { value: "off" as const, label: T.captionStudio.shown, note: T.captionStudio.shownNote },
];

const BACKGROUNDS = [
  { value: "box" as const, label: T.captionStudio.box, note: T.captionStudio.boxNote },
  { value: "outline" as const, label: T.captionStudio.outline, note: T.captionStudio.outlineNote },
  { value: "shadow" as const, label: T.captionStudio.shadow, note: T.captionStudio.shadowNote },
  { value: "glass" as const, label: T.captionStudio.glass, note: T.captionStudio.glassNote },
];

export function CaptionStudio({
  settings,
  ground,
  onChange,
  disabled,
  lang = TRANSCRIPT_LANG,
  onScene,
  speakerCount = 0,
  bleepCount = 0,
  hasFaces = false,
  children,
}: {
  settings: CaptionSettings;
  /** The project's ground, behind the style cards. */
  ground?: GroundPreview;
  onChange: (s: CaptionSettings) => void;
  disabled?: boolean;
  /** The captions' language; decides how they are uppercased. */
  lang?: string;
  /** Opens the Sahne tab, where captions are turned on or off. */
  onScene: () => void;
  /** How many speakers the open transcript tells apart; their names can be shown from two. */
  speakerCount?: number;
  /** How many words are censored: the choice of how the captions show them comes with the first. */
  bleepCount?: number;
  /** Faces were found: the captions can be kept off them. */
  hasFaces?: boolean;
  /** Shown first (the templates); disabled with the rest. */
  children?: ReactNode;
}) {
  const userFonts = useUserFonts();
  const fontFile = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState(false);
  const [fontError, setFontError] = useState<string | null>(null);

  // Font options render in their own typeface.
  useEffect(() => {
    for (const f of [...FONTS, ...userFonts.fonts]) void loadCaptionFont(f.id, document.fonts);
  }, [userFonts.fonts]);

  const set = (patch: Partial<CaptionSettings>) => onChange(withOverrides(settings, patch));
  /** Back to the preset's own look. */
  const resetLook = () =>
    onChange(settingsFor(settings.preset, { ...settings, overrides: [], weight: undefined, italic: undefined, tracking: undefined }));
  const preset = presetById(settings.preset);
  const font = fontById(settings.font);
  const weights = weightBounds(font);
  const capsOnly = !!font.capsOnly && hasDottedI(lang);
  const added = userFonts.fonts.find((f) => f.id === settings.font);
  // A project whose added font was deleted, or opened in another browser.
  const lost = userFonts.ready && font.id !== settings.font;

  const addFont = async (file: File) => {
    setAdding(true);
    setFontError(null);
    try {
      const f = await addFontFile(file);
      set({ font: f.id, weight: undefined });
    } catch (e) {
      setFontError(e instanceof Error ? e.message : String(e));
    } finally {
      setAdding(false);
    }
  };

  const fontOptions = [
    ...userFonts.fonts.map((f) => ({ value: f.id, label: f.label, group: T.kinetic.uploadedFonts })),
    ...FONTS.map((f) => ({ value: f.id, label: f.label, group: userFonts.fonts.length ? T.kinetic.builtInFonts : undefined })),
  ];

  return (
    <fieldset className={STUDIO} disabled={disabled}>
      {children}
      {/* The Sahne tab decides what is written; here only a note when it is not captions. */}
      {(settings.kinetic?.on || settings.hidden) && (
        <Section title={T.captionStudio.captions}>
          <Hint>
            {settings.kinetic?.on
              ? T.captionStudio.kineticOn
              : T.captionStudio.hidden}{" "}
            {T.captionStudio.usedLater}
          </Hint>
          <LinkButton type="button" className="justify-self-start" onClick={onScene}>
            {T.captionStudio.toScene}
          </LinkButton>
        </Section>
      )}
      {bleepCount > 0 && (
        <Section title={T.captionStudio.bleeped}>
          <RowGroup>
            <RowLabel>{T.captionStudio.inCaptions}</RowLabel>
            <Select
              label={T.captionStudio.bleepedWord}
              value={settings.censor ?? "stars"}
              options={CENSORS}
              onChange={(censor) => onChange({ ...settings, censor })}
              disabled={disabled}
              render={(o, inList) => (
                <span className={OPT_TEXT}>
                  <span className={OPT_TITLE}>{o.label}</span>
                  {inList && <span className={OPT_NOTE}>{CENSORS.find((c) => c.value === o.value)!.note}</span>}
                </span>
              )}
            />
          </RowGroup>
          <Hint>
            {T.captionStudio.bleepHint(bleepCount)}
            {settings.kinetic?.on && (settings.censor === "blur" || settings.censor === "bar")
              ? T.captionStudio.bleepKinetic
              : ""}
          </Hint>
        </Section>
      )}
      {speakerCount > 1 && (
        <Section title={T.captionStudio.speakers}>
          <Row>
            <RowLabel wide>{T.captionStudio.showSpeaker}</RowLabel>
            <Switch checked={!!settings.speakerNames} onChange={(e) => onChange({ ...settings, speakerNames: e.target.checked })} />
          </Row>
          <Hint>
            {T.captionStudio.speakerHint}
          </Hint>
        </Section>
      )}
      <Section title={T.captionStudio.style}>
        <StylePicker settings={settings} ground={ground} onChange={onChange} />
        <Hint>{T.presets[preset.id].note}</Hint>
        {!!settings.overrides?.length && (
          <LinkButton type="button" className="justify-self-start" onClick={resetLook}>
            {T.captionStudio.resetStyle}
          </LinkButton>
        )}
        <RowGroup>
          <RowLabel>{T.captionStudio.background}</RowLabel>
          <Select
            label={T.captionStudio.background}
            value={settings.background}
            options={BACKGROUNDS}
            onChange={(background) => set({ background })}
            disabled={disabled}
            render={(o, inList) => (
              <span className={OPT}>
                <span
                  className={`${TILE} bg-[linear-gradient(160deg,#6f8796,#2b3640)] text-[13px] font-extrabold text-white ${BG_LOOK[o.value]}`}
                  aria-hidden
                >
                  Aa
                </span>
                <span className={OPT_TEXT}>
                  <span className={OPT_TITLE}>{o.label}</span>
                  {inList && <span className={OPT_NOTE}>{BACKGROUNDS.find((b) => b.value === o.value)!.note}</span>}
                </span>
              </span>
            )}
          />
        </RowGroup>
        <Row>
          <RowLabel wide>{T.captionStudio.voiceEmphasis}</RowLabel>
          <Switch checked={settings.voiceEmphasis} onChange={(e) => set({ voiceEmphasis: e.target.checked })} />
        </Row>
        {settings.voiceEmphasis && (
          <Hint>{T.captionStudio.voiceEmphasisHint}</Hint>
        )}
      </Section>

      <Section title={T.captionStudio.text}>
        <Select<FontId>
          label={T.captionStudio.font}
          value={font.id}
          options={fontOptions}
          onChange={(font) => set({ font, weight: undefined })}
          disabled={disabled}
          canRemove={isUserFont}
          onRemove={(id) => {
            if (!isUserFont(id)) return;
            // The preset's font again, and no longer the user's choice.
            if (id === settings.font)
              onChange({
                ...settings,
                font: preset.defaults.font,
                weight: undefined,
                overrides: settings.overrides?.filter((k) => k !== "font"),
              });
            void removeFont(id);
          }}
          render={(o, inList) => {
            const f = fontById(o.value);
            const style = { fontFamily: captionStack(f.id), fontWeight: f.weight };
            // A caps-only font shows the sample uppercased, by the transcript's rules (i → İ in Turkish).
            const sample = (t: string) => (f.capsOnly ? t.toLocaleUpperCase(lang) : t);
            return inList ? (
              <span className="grid min-w-0 gap-px">
                <span className="text-[17px] leading-[1.2] text-balance" style={style}>
                  {sample(T.captionStudio.sample)}
                </span>
                <span className={OPT_NOTE}>{f.label}</span>
              </span>
            ) : (
              <span className={OPT}>
                <span className={`${TILE} bg-bg text-[15px]`} style={style}>
                  {sample(T.captionStudio.sampleShort)}
                </span>
                <span className={OPT_TITLE}>{f.label}</span>
              </span>
            );
          }}
        />
        <input
          ref={fontFile}
          type="file"
          accept=".ttf,.otf,.woff,.woff2"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = ""; // The same file can be picked again.
            if (file) void addFont(file);
          }}
        />
        <div>
          <LinkButton type="button" disabled={adding} onClick={() => fontFile.current?.click()}>
            {adding ? T.captionStudio.inspectingFont : T.captionStudio.addFont}
          </LinkButton>
        </div>
        {fontError && <p className="m-0 text-[12px] leading-normal text-mercan">{fontError}</p>}
        {lost && <Hint>{T.captionStudio.fontLost(font.label)}</Hint>}
        {added?.missing && (
          <Hint>
            {T.captionStudio.fontMissing([...added.missing].join(" "), FONTS[0].label)}
          </Hint>
        )}
        {weights && (
          <Row>
            <RowLabel>{T.captionStudio.weight}</RowLabel>
            <Range
              min={weights[0]}
              max={weights[1]}
              step={10}
              value={captionWeight(font, settings.weight)}
              onChange={(e) => set({ weight: Number(e.target.value) })}
            />
            <RowValue>{captionWeight(font, settings.weight)}</RowValue>
          </Row>
        )}
        <Row>
          <RowLabel>{T.captionStudio.italic}</RowLabel>
          <Switch checked={!!settings.italic} onChange={(e) => set({ italic: e.target.checked })} />
        </Row>
        <Row>
          <RowLabel>{T.captionStudio.tracking}</RowLabel>
          <Range
            min={-0.05}
            max={0.2}
            step={0.005}
            value={settings.tracking ?? 0}
            onChange={(e) => set({ tracking: Number(e.target.value) })}
          />
          <RowValue>{Math.round((settings.tracking ?? 0) * 100)}</RowValue>
        </Row>
        <Row>
          <RowLabel>{T.captionStudio.size}</RowLabel>
          <Range
            min={0.03}
            max={0.14}
            step={0.002}
            value={settings.size}
            onChange={(e) => set({ size: Number(e.target.value) })}
          />
          <RowValue>{Math.round(settings.size * 1000) / 10}</RowValue>
        </Row>
        <Row>
          <RowLabel>{T.captionStudio.uppercase}</RowLabel>
          <Switch
            checked={settings.uppercase || capsOnly}
            disabled={capsOnly}
            onChange={(e) => set({ uppercase: e.target.checked })}
          />
        </Row>
        {capsOnly && <Hint>{T.captionStudio.capsOnly}</Hint>}
      </Section>

      <Section title={T.captionStudio.layout}>
        <RowGroup>
          <RowLabel>{T.captionStudio.position}</RowLabel>
          <Select
            label={T.captionStudio.position}
            value={settings.position}
            options={POSITIONS}
            onChange={(position) => set({ position })}
            disabled={disabled}
            render={(o) => (
              <span className={OPT}>
                <span className="relative h-5 w-[30px] flex-none rounded-[3px] border border-line bg-bg" aria-hidden>
                  <span className={`absolute inset-x-1.5 h-[3px] rounded-[2px] bg-fg-2 ${BAR_AT[o.value]}`} />
                </span>
                <span className={OPT_TITLE}>{o.label}</span>
              </span>
            )}
          />
        </RowGroup>
        {hasFaces && (
          <>
            <Row>
              <RowLabel wide>{T.captionStudio.avoidFaces}</RowLabel>
              <Switch
                checked={settings.avoidFaces !== false}
                onChange={(e) => onChange({ ...settings, avoidFaces: e.target.checked })}
                disabled={disabled}
              />
            </Row>
            <Hint>{settings.avoidFaces !== false ? T.captionStudio.avoidFacesHint : T.captionStudio.avoidFacesOff}</Hint>
          </>
        )}
      </Section>

      <Section title={T.captionStudio.color}>
        <Swatches label={T.captionStudio.textColor} colors={TEXT_COLORS} value={settings.textColor} onChange={(textColor) => set({ textColor })} />
        {(preset.effect !== "none" || settings.voiceEmphasis) && (
          <Swatches label={T.captionStudio.accent} colors={ACCENT_COLORS} value={settings.accentColor} onChange={(accentColor) => set({ accentColor })} />
        )}
      </Section>

      <LogoSection value={settings.logo} onChange={(logo) => set({ logo })} />
    </fieldset>
  );
}
