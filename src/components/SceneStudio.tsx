import { useRef, useState, type ReactNode } from "react";
import { shownPicture, type CaptionSettings } from "../captions/style";
import type { GroundPreview } from "../lib/groundPreview";
import { removePhoto, setPhotoFile, usePhoto } from "../lib/photo";
import { AURA_PALETTES, AURA_STYLES, paletteById, type AuraPaletteId, type AuraStyleId } from "../render/aura";
import { DEFAULT_KINETIC, kineticPaletteById } from "../render/kinetic";
import { STUDIO } from "./CaptionStudio";
import { KineticControls } from "./KineticStudio";
import { OPT, OPT_TITLE, Select } from "./Select";
import { Hint, LinkButton, RowGroup, RowLabel, Section } from "./ui";
import { T } from "../i18n";

/** What is written over the picture. */
export type TextMode = "captions" | "kinetic" | "none";

/** The text mode as the settings keep it: kinetic.on and hidden. */
const textModeOf = (s: CaptionSettings): TextMode =>
  s.kinetic?.on ? "kinetic" : s.hidden ? "none" : "captions";

/** `video` is the note for a project with a picture. */
const TEXT_MODES: { value: TextMode; label: string; note: string; video: string }[] = [
  {
    value: "captions",
    label: T.scene.captions,
    note: T.scene.captionsNote,
    video: T.scene.captionsVideo,
  },
  {
    value: "kinetic",
    label: T.scene.kinetic,
    note: T.scene.kineticNote,
    video: T.scene.kineticNote,
  },
  {
    value: "none",
    label: T.scene.none,
    note: T.scene.noneNote,
    video: T.scene.noneVideo,
  },
];

/** A video's own picture as the ground; `kinetic` is the note under the kinetic stage. */
const PICTURES: { value: "video" | "blur"; label: string; note: string; kinetic: string }[] = [
  {
    value: "video",
    label: T.scene.picture,
    note: T.scene.pictureNote,
    kinetic: T.scene.pictureKinetic,
  },
  {
    value: "blur",
    label: T.scene.blur,
    note: T.scene.blurNote,
    kinetic: T.scene.blurNote,
  },
];

/** The photo or background video as it is or blurred (a picture's "video" and "blur"). */
const PHOTO_LOOKS: {
  blur: boolean;
  label: string;
  note: string;
  kinetic: string;
  videoNote: string;
  videoKinetic: string;
}[] = [
  {
    blur: false,
    label: T.scene.sharp,
    note: T.scene.photoNote,
    kinetic: T.scene.photoKinetic,
    videoNote: T.scene.photoVideoNote,
    videoKinetic: T.scene.photoVideoKinetic,
  },
  {
    blur: true,
    label: T.scene.blur,
    note: T.scene.photoBlurNote,
    kinetic: T.scene.photoBlurNote,
    videoNote: T.scene.photoBlurVideo,
    videoKinetic: T.scene.photoBlurVideo,
  },
];

const CHOICE =
  "h-[26px] rounded-ui border border-line bg-raised text-[12px] text-fg-2 hover:not-disabled:text-fg aria-pressed:border-cini aria-pressed:text-fg-strong disabled:opacity-45";

/**
 * The Sahne tab: how the picture is made. What is written (captions, kinetic
 * typography or nothing) and what is behind it: one of the auras or the user's
 * photo for an audio project, the picture (as it is or blurred) for a video,
 * or the kinetic palette's own plain ground.
 */
export function SceneStudio({
  settings,
  ground,
  onChange,
  onCaptions,
  video = false,
  disabled,
  children,
}: {
  settings: CaptionSettings;
  /** The project's ground, behind the kinetic cards. */
  ground?: GroundPreview;
  onChange: (s: CaptionSettings) => void;
  /** Opens the Altyazı tab. */
  onCaptions: () => void;
  /** The project has a picture: the kinetic stage goes over it, not over an aura. */
  video?: boolean;
  disabled?: boolean;
  /** More sections, after the scene's own (the faces of a video). */
  children?: ReactNode;
}) {
  const kinetic = settings.kinetic ?? DEFAULT_KINETIC;
  const mode = textModeOf(settings);
  const modeInfo = TEXT_MODES.find((m) => m.value === mode)!;
  // A video's own picture, when it is the ground; else the aura or the plain ground, as in an audio project.
  const pic = shownPicture(settings, video);
  const picInfo = PICTURES.find((p) => p.value === pic);
  const plain = !pic && mode === "kinetic" && kinetic.backdrop === "stage";
  const usesPhoto = !pic && !plain && !!settings.photo;
  const auraStyle = settings.auraStyle ?? "aura";
  const { photo } = usePhoto();
  const photoFile = useRef<HTMLInputElement>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);

  const setMode = (m: TextMode) =>
    onChange({ ...settings, hidden: m === "none", kinetic: { ...kinetic, on: m === "kinetic" } });
  // An aura or the plain ground in a video: the file is used for its sound.
  const leaveOut = video ? { picture: "hidden" as const } : {};
  const setAura = (style: AuraStyleId) =>
    onChange({ ...settings, ...leaveOut, auraStyle: style, photo: false, kinetic: { ...kinetic, backdrop: "aura" } });
  const setPlain = () =>
    onChange({ ...settings, ...leaveOut, photo: false, kinetic: { ...kinetic, backdrop: "stage" } });
  // The photo stands where the aura does, so the kinetic stage goes over it as over the aura.
  const setPhoto = () => {
    onChange({ ...settings, ...leaveOut, photo: true, kinetic: { ...kinetic, backdrop: "aura" } });
    if (!photo) photoFile.current?.click();
  };
  const addPhoto = async (f: File) => {
    setPhotoBusy(true);
    setPhotoError(null);
    try {
      await setPhotoFile(f);
    } catch (e) {
      setPhotoError(e instanceof Error ? e.message : String(e));
    } finally {
      setPhotoBusy(false);
    }
  };

  return (
    <fieldset className={STUDIO} disabled={disabled}>
      <Section title={T.scene.text}>
        <div className="grid grid-cols-3 gap-1.5" role="group" aria-label={T.scene.textLabel}>
          {TEXT_MODES.map((m) => (
            <button
              key={m.value}
              type="button"
              className={CHOICE}
              aria-pressed={mode === m.value}
              onClick={() => setMode(m.value)}
            >
              {m.label}
            </button>
          ))}
        </div>
        <Hint>{video ? modeInfo.video : modeInfo.note}</Hint>
        {mode === "captions" && (
          <LinkButton type="button" className="justify-self-start" onClick={onCaptions}>
            {T.scene.adjustCaptions}
          </LinkButton>
        )}
      </Section>

      {mode === "kinetic" && (
        <KineticControls
          kinetic={kinetic}
          ground={ground}
          onChange={(k) => onChange({ ...settings, kinetic: k })}
          disabled={disabled}
        />
      )}

      <Section title={T.scene.background}>
        {video && (
          <div className="grid grid-cols-2 gap-1.5" role="group" aria-label={T.scene.videoPicture}>
            {PICTURES.map((p) => (
              <button
                key={p.value}
                type="button"
                className={CHOICE}
                aria-pressed={pic === p.value}
                onClick={() => onChange({ ...settings, picture: p.value })}
              >
                {p.label}
              </button>
            ))}
          </div>
        )}
        <div className="grid grid-cols-3 gap-1.5" role="group" aria-label={video ? T.scene.insteadOfPicture : T.scene.background}>
          {AURA_STYLES.map((st) => (
            <button
              key={st.id}
              type="button"
              className={CHOICE}
              aria-pressed={!pic && !plain && !usesPhoto && auraStyle === st.id}
              onClick={() => setAura(st.id)}
            >
              {T.auraStyles[st.id].label}
            </button>
          ))}
          <button type="button" className={CHOICE} aria-pressed={usesPhoto} onClick={setPhoto}>
            {T.scene.media}
          </button>
          {mode === "kinetic" && (
            <button type="button" className={CHOICE} aria-pressed={plain} onClick={setPlain}>
              {T.scene.plain}
            </button>
          )}
        </div>
        <input
          ref={photoFile}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/svg+xml,video/mp4,video/webm,video/quicktime"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = ""; // The same file can be picked again.
            if (f) void addPhoto(f);
          }}
        />
        {picInfo ? (
          <Hint>{mode === "kinetic" ? picInfo.kinetic : picInfo.note}</Hint>
        ) : usesPhoto ? (
          <>
            {photo ? (
              <>
                <div className="flex min-w-0 items-center gap-2.5">
                  <img
                    src={photo.thumbUrl}
                    alt=""
                    className="h-9 w-12 flex-none rounded-ui-sm border border-line object-cover"
                  />
                  <span className="min-w-0 flex-1 truncate text-[12.5px] text-fg-2">{photo.name}</span>
                  <LinkButton type="button" disabled={photoBusy} onClick={() => photoFile.current?.click()}>
                    {T.scene.replace}
                  </LinkButton>
                  <LinkButton
                    type="button"
                    onClick={() => void removePhoto().then(() => onChange({ ...settings, photo: false }))}
                  >
                    {T.scene.remove}
                  </LinkButton>
                </div>
                <div className="grid grid-cols-2 gap-1.5" role="group" aria-label={T.scene.mediaLook}>
                  {PHOTO_LOOKS.map((l) => (
                    <button
                      key={String(l.blur)}
                      type="button"
                      className={CHOICE}
                      aria-pressed={!!settings.photoBlur === l.blur}
                      onClick={() => onChange({ ...settings, photoBlur: l.blur })}
                    >
                      {l.label}
                    </button>
                  ))}
                </div>
                <Hint>
                  {video && T.scene.soundOnly}
                  {(() => {
                    const look = PHOTO_LOOKS.find((l) => l.blur === !!settings.photoBlur)!;
                    if (photo.kind === "video") return mode === "kinetic" ? look.videoKinetic : look.videoNote;
                    return mode === "kinetic" ? look.kinetic : look.note;
                  })()}{" "}
                  {T.scene.kept}
                </Hint>
              </>
            ) : (
              <>
                <div>
                  <LinkButton type="button" disabled={photoBusy} onClick={() => photoFile.current?.click()}>
                    {photoBusy ? T.scene.opening : T.scene.add}
                  </LinkButton>
                </div>
                <Hint>
                  {T.scene.addHint}
                </Hint>
              </>
            )}
            {photoError && <p className="m-0 text-[12px] leading-normal text-mercan">{photoError}</p>}
          </>
        ) : plain ? (
          <Hint>
            {video && T.scene.soundOnly}
            {T.scene.stageNote(T.kineticPalettes[kineticPaletteById(kinetic.palette).id])}
          </Hint>
        ) : (
          <>
            <RowGroup>
              <RowLabel>{T.scene.colors}</RowLabel>
              <Select<AuraPaletteId>
                label={T.scene.colorsLabel}
                value={settings.aura}
                options={AURA_PALETTES.map((p) => ({ value: p.id, label: T.auraPalettes[p.id] }))}
                onChange={(aura) => onChange({ ...settings, aura })}
                disabled={disabled}
                render={(o) => {
                  const [a, b, c] = paletteById(o.value).colors;
                  return (
                    <span className={OPT}>
                      <span
                        className="h-[22px] w-[30px] flex-none rounded-ui-sm"
                        aria-hidden
                        style={{
                          background: `radial-gradient(circle at 30% 40%, ${a}, transparent 60%), radial-gradient(circle at 70% 60%, ${b}, transparent 55%), radial-gradient(circle at 50% 90%, ${c}, transparent 50%), #05070b`,
                        }}
                      />
                      <span className={OPT_TITLE}>{o.label}</span>
                    </span>
                  );
                }}
              />
            </RowGroup>
            <Hint>
              {video && T.scene.soundOnly}
              {T.auraStyles[auraStyle].note}
            </Hint>
          </>
        )}
      </Section>
      {children}
    </fieldset>
  );
}
