// What the interface says about each model: its tag, note and size, and the names of the helper packs. Kept out
// of models.ts, which the workers load too, so they do not carry the interface's strings.

import { T } from "../i18n";
import type { ModelId, ModelInfo, ModelPack } from "../models";
import { fileSize } from "./format";

export const modelTier = (m: ModelInfo) => T.models[m.id as ModelId].tier;
export const modelNote = (m: ModelInfo) => T.models[m.id as ModelId].note;
/** The first download, roughly: "190 MB", "1,5 GB". */
export const modelSize = (m: ModelInfo) => fileSize(m.downloadMb * 1e6);

/** A pack's name and note, as Settings → Modeller lists it. */
export function packText(p: ModelPack): { name: string; note: string } {
  switch (p.kind) {
    case "asr":
      return { name: p.name ?? p.id, note: T.models[p.id as ModelId].note };
    case "tts":
      return { name: p.name ?? p.id, note: T.voicePacks[p.id as keyof typeof T.voicePacks] ?? T.voicePacks.default };
    case "punct":
      return T.packs.punct;
    case "speakers":
      return T.packs.speakers;
    case "faces":
      return T.packs.faces;
    case "mt": {
      const [from, to] = (p.pair ?? "tr-en").split("-");
      return { name: T.packs.mtName(from, to), note: T.packs.mtNote(p.dir, from, to) };
    }
  }
}
