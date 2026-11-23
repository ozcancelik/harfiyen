// "Şablonlarım" (src/lib/templates.ts): what a template keeps of a project, putting it back on another,
// the frame worked out for a picture, and reading back what was stored.
//
//   npx tsx tests/templates.node.ts
//
// Exits non-zero on failure.

import { registerHooks } from "node:module";
import type { CaptionSettings } from "../src/captions/style";
import type { Crop } from "../src/lib/crop";
import type { Frame } from "../src/lib/templates";

// The caption styles bring their font files in through Vite ("…woff2?url"); here they are only names.
registerHooks({
  resolve: (specifier, context, next) =>
    /\?url$/.test(specifier) ? { url: "data:text/javascript,export default ''", shortCircuit: true } : next(specifier, context),
});
// The kinetic stage makes a canvas as it loads; nothing is drawn here.
const ctx = new Proxy({}, { get: () => () => {} });
(globalThis as Record<string, unknown>).OffscreenCanvas ??= class {
  constructor(
    public width: number,
    public height: number,
  ) {}
  getContext = () => ctx;
};
const { DEFAULT_SETTINGS } = await import("../src/captions/style");
const { cropOf, frameOf, lookOf, readTemplates, withLook } = await import("../src/lib/templates");

let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : `\n        ${detail}`}`);
  if (!ok) failed++;
}
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

// ---- the look: kept without the scene, put back keeping the project's scene ----
{
  const mine: CaptionSettings = {
    ...DEFAULT_SETTINGS,
    font: "anton",
    textColor: "#ff0000",
    size: 0.08,
    overrides: ["font", "size"],
    voiceEmphasis: true,
    hidden: true,
    picture: "blur",
    photo: true,
    photoBlur: true,
    kinetic: { ...DEFAULT_SETTINGS.kinetic!, on: true, palette: DEFAULT_SETTINGS.kinetic!.palette },
  };
  const look = lookOf(mine);
  const keys = Object.keys(look);
  check(
    "look: no scene settings",
    !["voiceEmphasis", "hidden", "picture", "photo", "photoBlur"].some((k) => keys.includes(k)),
    keys.join(","),
  );
  check("look: the kinetic stage is kept, turned off", look.kinetic?.on === false);
  check("look: hand-made changes kept", look.font === "anton" && look.size === 0.08 && look.overrides?.join() === "font,size");

  const project: CaptionSettings = {
    ...DEFAULT_SETTINGS,
    voiceEmphasis: false,
    hidden: false,
    picture: "video",
    photo: false,
    kinetic: { ...DEFAULT_SETTINGS.kinetic!, on: true },
  };
  const put = withLook(project, look);
  check("put: the look comes", put.font === "anton" && put.textColor === "#ff0000" && put.size === 0.08);
  check(
    "put: the project's scene stays",
    put.voiceEmphasis === false && put.hidden === false && put.picture === "video" && put.photo === false,
  );
  check("put: the project's kinetic stage stays on", put.kinetic?.on === true);
  const off = withLook({ ...project, kinetic: { ...project.kinetic!, on: false } }, look);
  check("put: and stays off", off.kinetic?.on === false);
  const unknown = withLook(project, { ...look, preset: "yok" as CaptionSettings["preset"] });
  check("put: an unknown style becomes a known one", unknown.preset !== ("yok" as string), unknown.preset);
  // A look stored before a setting existed gets the setting's default.
  const old = { ...look } as Partial<typeof look>;
  delete old.logo;
  check("put: a missing setting is the default", JSON.stringify(withLook(project, old as typeof look).logo) === JSON.stringify(DEFAULT_SETTINGS.logo));
}

// ---- the frame: its shape kept, placed again on each picture ----
{
  const crop: Crop = { aspect: "9:16", x: 0.1, y: 0, w: 0.3164, h: 1, fit: "fill", backdrop: "blur", follow: true };
  check("frame: shape only", JSON.stringify(frameOf(crop)) === '{"aspect":"9:16","fit":"fill","backdrop":"blur","follow":true}');
  check("frame: none is null", frameOf(null) === null);
  check("frame: a free crop is not a shape", frameOf({ ...crop, aspect: "free" }) === undefined);

  const reels: Frame = { aspect: "9:16", fit: "fill", backdrop: "blur", follow: true };
  const c = cropOf(reels, { w: 1920, h: 1080 })!;
  check("place: 9:16 on a 16:9 video, centred", near(c.w, (1080 * 9) / 16 / 1920) && near(c.h, 1) && near(c.x + c.w / 2, 0.5) && c.follow === true);
  check("place: 16:9 on a 16:9 video cuts nothing", cropOf({ ...reels, aspect: "16:9" }, { w: 1920, h: 1080 }) === null);
  check("place: fit on the same shape is nothing", cropOf({ ...reels, aspect: "16:9", fit: "fit" }, { w: 1280, h: 720 }) === null);
  const fit = cropOf({ ...reels, fit: "fit", backdrop: "black" }, { w: 1920, h: 1080 })!;
  check("place: fit keeps the whole picture", fit.fit === "fit" && fit.backdrop === "black");
  check("place: no frame is null", cropOf(null, { w: 1920, h: 1080 }) === null);
  const audio = cropOf(reels, null)!;
  check("place: audio is fitted, as the viewer does", audio.aspect === "9:16" && audio.fit === "fit");
  check("place: audio 16:9 is the plain frame", cropOf({ ...reels, aspect: "16:9" }, null) === null);
  const upright = cropOf(reels, { w: 1080, h: 1920 });
  check("place: 9:16 on an upright video cuts nothing", upright === null);
}

// ---- reading back ----
{
  const good = { id: "a", name: " Reels ", frame: { aspect: "9:16", fit: "fit", backdrop: "black", follow: true } };
  const s = readTemplates({
    list: [
      good,
      { id: "b", name: "Boş" }, // nothing in it
      { id: "c", name: "", jumpCut: { on: true } }, // no name
      { id: 4, name: "x", frame: null },
      null,
      "x",
      { id: "d", name: "Yatay", frame: null, jumpCut: { on: true, gap: "çok", pad: 0.2, fillers: false } },
      { id: "e", name: "Bozuk kadraj", frame: { aspect: "3:2" } },
      { id: "f", name: "Görünüm", look: { font: "inter", voiceEmphasis: true } },
    ],
    defaultId: "d",
  });
  check("read: junk dropped", s.list.map((t) => t.id).join() === "a,d,f", s.list.map((t) => t.id).join());
  check("read: name trimmed", s.list[0].name === "Reels");
  check("read: frame read", JSON.stringify(s.list[0].frame) === '{"aspect":"9:16","fit":"fit","backdrop":"black","follow":true}');
  check("read: no frame is kept as no frame", s.list[1].frame === null);
  const jc = s.list[1].jumpCut!;
  check("read: bad lengths are the defaults", jc.on && jc.gap === 0.6 && jc.pad === 0.2 && !jc.fillers, JSON.stringify(jc));
  check("read: a look without the scene", s.list[2].look?.font === "inter" && !("voiceEmphasis" in s.list[2].look!));
  check("read: default kept", s.defaultId === "d");
  check("read: a default that is gone is none", readTemplates({ list: [good], defaultId: "zzz" }).defaultId === null);
  check("read: nothing stored", readTemplates(null).list.length === 0 && readTemplates("x").defaultId === null);
}

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nall passed");
