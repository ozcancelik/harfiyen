// The messages the workers send to the user (and the code they share with the page, like the model store), kept
// apart from the interface's strings so a worker carries only these. A worker cannot read the choice in Settings
// (localStorage): the page sends it as the worker's first message (tellWorkerLocale), which is taken here before
// the worker's own handler sees it. Until then, and outside a browser, the browser's language decides.

export const LOCALE_MESSAGE = "harfiyen:locale";

const tr = {
  noWebGpu: "Bu tarayıcı WebGPU desteklemiyor.",
  noGpuAdapter: "WebGPU açık ama uygun bir GPU bulunamadı.",
  noGpuForWebGpu: "WebGPU için uygun bir GPU bulunamadı.",
  noModelJson: "model.json bulunamadı. Önce `npm run models` çalıştırılmalı.",
  gpuSession: "WebGPU oturumu açılamadı.",
  needsGpu: (model: string, reason: string | null) =>
    reason ? `${model} ekran kartı gerektirir. ${reason}` : `${model} işlemcide (WASM) çalışmaz, ekran kartı gerekir.`,
  noF16: (model: string) => `Bu ekran kartı ${model} için gereken 16 bit hesaplamayı (shader-f16) desteklemiyor.`,
  noPunctModel: "Noktalama modeli bulunamadı. `npm run models` çalıştırılmalı.",
  noMtModel: "Çeviri modeli bulunamadı. Önce `npm run models` çalıştırılmalı.",
  noSpeakerModel: "Konuşmacı modeli bulunamadı. Önce `npm run models` çalıştırılmalı.",
  noFaceModel: "Yüz modeli bulunamadı. Önce `npm run models` çalıştırılmalı.",
  noTtsModel: "Seslendirme modeli bulunamadı. Önce `npm run models` çalıştırılmalı.",
  gpuFailedTranscribing: "Ekran kartı (WebGPU) yazıya dökme sırasında hata verdi.",
  unknownFormat: "Dosya biçimi tanınmadı.",
  noAudioTrack: "Bu dosyada ses kanalı yok.",
  noVideoTrack: "Bu dosyada görüntü yok.",
  unknownCodec: "bilinmiyor",
  audioCodec: (codec: string) => `Sesin kodlaması (${codec}) bu tarayıcıda çözülemiyor.`,
  videoCodec: (codec: string) => `Videonun kodlaması (${codec}) bu tarayıcıda çözülemiyor.`,
  alignNeedsWhisper: "Sesle ince ayar yalnızca Whisper ile çalışır; model olarak Whisper'ı seç.",
  cannotConvert: (why: string) => `Bu video dönüştürülemiyor (${why}).`,
  noAudioEncoder: "Bu tarayıcı MP4 için ses kodlayamıyor (AAC veya Opus gerekli).",
  // The model store.
  wrongSize: (got: number, expected: number) => `${got} bayt geldi, ${expected} bekleniyordu`,
  gotWebPage: "model yerine bir web sayfası geldi",
  notOnnx: "dosya bir ONNX modeli değil",
  offline:
    "İnternet bağlantısı yok (veya sunucuya ulaşılamıyor) ve bu model henüz indirilmemiş. Modeller bir kez indirildikten sonra çevrimdışı çalışır.",
  noSpace: "Tarayıcıda yer kalmadı.",
  cutShort: (file: string) => `${file} yarıda kesildi; yeniden denenince kaldığı yerden devam eder.`,
  downloadFailed: (file: string, why: string) => `${file} indirilemedi: ${why}.`,
  noStorage: "Bu tarayıcı dosya saklamaya izin vermiyor.",
};

export type WorkerMessages = typeof tr;

const en: WorkerMessages = {
  noWebGpu: "This browser does not support WebGPU.",
  noGpuAdapter: "WebGPU is on, but no suitable GPU was found.",
  noGpuForWebGpu: "No suitable GPU was found for WebGPU.",
  noModelJson: "model.json was not found. Run `npm run models` first.",
  gpuSession: "Could not open a WebGPU session.",
  needsGpu: (model, reason) =>
    reason ? `${model} needs a graphics card. ${reason}` : `${model} does not run on the processor (WASM); it needs a graphics card.`,
  noF16: (model) => `This graphics card does not support the 16-bit math (shader-f16) ${model} needs.`,
  noPunctModel: "The punctuation model was not found. Run `npm run models`.",
  noMtModel: "The translation model was not found. Run `npm run models` first.",
  noSpeakerModel: "The speaker model was not found. Run `npm run models` first.",
  noFaceModel: "The face model was not found. Run `npm run models` first.",
  noTtsModel: "The voice model was not found. Run `npm run models` first.",
  gpuFailedTranscribing: "The graphics card (WebGPU) failed while transcribing.",
  unknownFormat: "The file format was not recognised.",
  noAudioTrack: "This file has no audio track.",
  noVideoTrack: "This file has no picture.",
  unknownCodec: "unknown",
  audioCodec: (codec) => `This browser cannot decode the audio codec (${codec}).`,
  videoCodec: (codec) => `This browser cannot decode the video codec (${codec}).`,
  alignNeedsWhisper: "Fine-tuning to the audio only works with Whisper; choose Whisper as the model.",
  cannotConvert: (why) => `This video cannot be converted (${why}).`,
  noAudioEncoder: "This browser cannot encode audio for MP4 (AAC or Opus is needed).",
  wrongSize: (got, expected) => `got ${got} bytes, expected ${expected}`,
  gotWebPage: "a web page came instead of the model",
  notOnnx: "the file is not an ONNX model",
  offline:
    "There is no internet connection (or the server cannot be reached), and this model has not been downloaded yet. Once downloaded, models work offline.",
  noSpace: "The browser is out of storage space.",
  cutShort: (file) => `${file} was cut short; trying again resumes where it stopped.`,
  downloadFailed: (file, why) => `${file} could not be downloaded: ${why}.`,
  noStorage: "This browser does not allow storing files.",
};

const DICTS = { tr, en };

function fromNavigator(): "tr" | "en" {
  if (typeof navigator === "undefined") return "tr";
  for (const l of navigator.languages?.length ? navigator.languages : [navigator.language]) {
    const base = l?.toLowerCase().split("-")[0];
    if (base === "tr" || base === "en") return base;
  }
  return "en";
}

/** The workers' messages, in the interface language. */
export let W: WorkerMessages = DICTS[fromNavigator()];

export function setWorkerLocale(locale: "tr" | "en") {
  W = DICTS[locale];
}

// In a worker: the page's choice arrives as the first message. This listener is added when the module is
// imported, before the worker sets its own onmessage, so it runs first and keeps the message from it.
if (typeof WorkerGlobalScope !== "undefined") {
  self.addEventListener("message", (ev: MessageEvent) => {
    if (ev.data?.type !== LOCALE_MESSAGE) return;
    ev.stopImmediatePropagation();
    if (ev.data.locale === "tr" || ev.data.locale === "en") setWorkerLocale(ev.data.locale);
  });
}
