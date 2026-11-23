// "Şablonlarım": a caption look, a frame and a jump cut the user saved under a name, to start every new project
// with (the default one) or to put on the open project. A template is a copy: changing it later does not
// change the projects made with it. Kept in this browser (localStorage), like the user's own words.
//
// What is left out belongs to the video, not to a habit: the transcript, the trim, where the frame sits on
// the picture, the faces, the project's words, and the scene choices a new project starts without
// (voice emphasis, hidden captions, the kinetic stage turned on, the picture left out, the photo).

import { useSyncExternalStore } from "react";
import { DEFAULT_SETTINGS, presetById, type CaptionSettings } from "../captions/style";
import { cropFor, framing, RATIO, wholeCrop, type Aspect, type Backdrop, type Crop, type Fit } from "./crop";
import { readJumpCut, type JumpCut } from "./cuts";

const KEY = "harfiyen.templates";
const MAX_TEMPLATES = 50;
export const MAX_NAME = 60;

/** Settings that belong to the project's scene, not to its look: a template neither keeps nor changes them. */
const SCENE_KEYS = ["voiceEmphasis", "hidden", "picture", "photo", "photoBlur"] as const;

/** The caption look a template keeps (the kinetic stage's look too, but not whether it is on). */
export type Look = Omit<CaptionSettings, (typeof SCENE_KEYS)[number]>;

/** The frame's shape; where it sits is worked out for each video. */
export interface Frame {
  aspect: Exclude<Aspect, "free">;
  fit: Fit;
  backdrop: Backdrop;
  follow: boolean;
}

export interface Template {
  id: string;
  name: string;
  /** Missing: the parts are left as they are when the template is put on a project. */
  look?: Look;
  /** null: the whole picture, not framed. */
  frame?: Frame | null;
  jumpCut?: JumpCut;
}

export type TemplatePart = "look" | "frame" | "jumpCut";

// ---- the parts, from and onto a project ----

export function lookOf(s: CaptionSettings): Look {
  const look: Partial<CaptionSettings> = { ...s };
  for (const k of SCENE_KEYS) delete look[k];
  if (look.kinetic) look.kinetic = { ...look.kinetic, on: false };
  return look as Look;
}

/** The look put on `current`, which keeps its scene (and whether its kinetic stage is on). */
export function withLook(current: CaptionSettings, look: Look): CaptionSettings {
  const s: CaptionSettings = { ...DEFAULT_SETTINGS, ...look, preset: presetById(look.preset).id };
  for (const k of SCENE_KEYS) (s as unknown as Record<string, unknown>)[k] = current[k];
  return { ...s, kinetic: s.kinetic && { ...s.kinetic, on: current.kinetic?.on ?? false } };
}

/** The frame's shape; null for no frame, undefined for a free one (its shape is the video's, not a habit). */
export function frameOf(c: Crop | null): Frame | null | undefined {
  if (!c) return null;
  if (c.aspect === "free") return undefined;
  return { aspect: c.aspect, fit: c.fit, backdrop: c.backdrop, follow: !!c.follow };
}

/**
 * The frame for a picture of `size` (null for audio, framed as the viewer frames it), centred; null when it
 * would cut nothing away (a 16:9 frame on a 16:9 video).
 */
export function cropOf(f: Frame | null, size: { w: number; h: number } | null): Crop | null {
  if (!f) return null;
  if (!size) return f.aspect === "16:9" ? null : { ...wholeCrop(f.aspect), fit: "fit" };
  const c: Crop = { ...cropFor(f.aspect, size.w, size.h), fit: f.fit, backdrop: f.backdrop, follow: f.follow };
  return framing(c, size.w, size.h).none ? null : c;
}

/** The displayed size of the file's picture; null when it has none (audio). Throws when it cannot be read. */
export async function pictureSize(file: File): Promise<{ w: number; h: number } | null> {
  const { ALL_FORMATS, BlobSource, Input } = await import("mediabunny");
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    return track ? { w: track.displayWidth, h: track.displayHeight } : null;
  } finally {
    input.dispose();
  }
}

// ---- reading back what was stored ----

const FITS: Fit[] = ["fill", "fit"];
const BACKDROPS: Backdrop[] = ["black", "blur"];

function readFrame(x: unknown): Frame | null | undefined {
  if (x === null) return null;
  const f = x as Partial<Frame> | undefined;
  if (!f || typeof f !== "object" || !f.aspect || !(f.aspect in RATIO)) return undefined;
  return {
    aspect: f.aspect,
    fit: FITS.includes(f.fit as Fit) ? (f.fit as Fit) : "fill",
    backdrop: BACKDROPS.includes(f.backdrop as Backdrop) ? (f.backdrop as Backdrop) : "blur",
    follow: f.follow === true,
  };
}

function readTemplate(x: unknown): Template | null {
  const t = x as Partial<Record<keyof Template, unknown>> | null;
  if (!t || typeof t !== "object" || typeof t.id !== "string" || typeof t.name !== "string") return null;
  const name = t.name.trim().slice(0, MAX_NAME);
  if (!name) return null;
  const look =
    t.look && typeof t.look === "object" ? lookOf({ ...DEFAULT_SETTINGS, ...(t.look as Partial<CaptionSettings>) }) : undefined;
  const frame = readFrame(t.frame);
  const jumpCut = readJumpCut(t.jumpCut);
  // A template with nothing in it does nothing.
  if (!look && frame === undefined && !jumpCut) return null;
  return {
    id: t.id,
    name,
    ...(look && { look }),
    ...(frame !== undefined && { frame }),
    ...(jumpCut && { jumpCut }),
  };
}

interface Store {
  list: Template[];
  /** The template every new project starts with; null for none (the look last chosen, as before). */
  defaultId: string | null;
}

/** The templates as stored; what cannot be read is dropped, and a default that is gone is none. */
export function readTemplates(x: unknown): Store {
  const d = x as { list?: unknown; defaultId?: unknown } | null;
  const stored = d?.list;
  const raw: unknown[] = Array.isArray(stored) ? stored : [];
  const list = raw.map(readTemplate).filter((t): t is Template => !!t).slice(0, MAX_TEMPLATES);
  const id = d?.defaultId;
  const defaultId = typeof id === "string" && list.some((t) => t.id === id) ? id : null;
  return { list, defaultId };
}

function load(): Store {
  try {
    return readTemplates(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    return { list: [], defaultId: null };
  }
}

// ---- the store ----

let store = load();
const listeners = new Set<() => void>();

function publish(next: Store) {
  store = next;
  try {
    if (next.list.length) localStorage.setItem(KEY, JSON.stringify(next));
    else localStorage.removeItem(KEY);
  } catch {
    // Not remembered; still used now.
  }
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** The user's templates, oldest first, and the default one. */
export const useTemplates = () => useSyncExternalStore(subscribe, () => store);

/** Whether another template is already called `name` (names are told apart without case). */
export const nameTaken = (name: string, except?: string) =>
  store.list.some((t) => t.id !== except && t.name.toLocaleLowerCase() === name.trim().toLocaleLowerCase());

/** Whether one more template can be saved. */
export const canAddTemplate = () => store.list.length < MAX_TEMPLATES;

export const templateById = (id: string | null) => store.list.find((t) => t.id === id) ?? null;

/** The template new projects start with, if one is chosen. */
export const defaultTemplate = () => store.list.find((t) => t.id === store.defaultId) ?? null;

export function addTemplate(t: Omit<Template, "id">, asDefault: boolean): Template {
  const made: Template = { ...t, name: t.name.trim().slice(0, MAX_NAME), id: crypto.randomUUID() };
  publish({ list: [...store.list, made].slice(0, MAX_TEMPLATES), defaultId: asDefault ? made.id : store.defaultId });
  return made;
}

/** Replaces the parts in `patch` (the name too); the others stay. */
export function updateTemplate(id: string, { name: rawName, ...parts }: Partial<Omit<Template, "id">>) {
  // An empty name keeps the old one.
  const name = rawName?.trim().slice(0, MAX_NAME);
  publish({
    ...store,
    list: store.list.map((t) => (t.id === id ? { ...t, ...parts, ...(name && { name }) } : t)),
  });
}

export function removeTemplate(id: string) {
  publish({ list: store.list.filter((t) => t.id !== id), defaultId: store.defaultId === id ? null : store.defaultId });
}

export function setDefaultTemplate(id: string | null) {
  publish({ ...store, defaultId: id && store.list.some((t) => t.id === id) ? id : null });
}
