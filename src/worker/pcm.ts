import type { AudioSampleSink } from "mediabunny";
import { downmix, Resampler } from "../engine/resampler";

/** Mono audio of from..to seconds of a track at `outRate` (16 kHz unless told), a piece at a time. */
export async function* pcmChunks(
  sink: AudioSampleSink,
  rate: number,
  from: number,
  to: number,
  outRate = 16000,
): AsyncGenerator<Float32Array> {
  const resampler = new Resampler(rate, outRate);
  for await (const sample of sink.samples(from, to)) {
    const frames = sample.numberOfFrames;
    const skip = Math.max(0, Math.min(frames, Math.round((from - sample.timestamp) * sample.sampleRate)));
    const stop = Math.max(skip, Math.min(frames, Math.round((to - sample.timestamp) * sample.sampleRate)));
    const channels: Float32Array[] = [];
    for (let ch = 0; ch < sample.numberOfChannels; ch++) {
      const buf = new Float32Array(frames);
      sample.copyTo(buf, { planeIndex: ch, format: "f32-planar" });
      channels.push(buf.subarray(skip, stop));
    }
    sample.close();
    if (skip < stop) yield resampler.process(downmix(channels));
  }
  yield resampler.process(new Float32Array(0), true);
}

/** Mono audio of from..to seconds of a track at `outRate` (16 kHz unless told). */
export async function readPcm(
  sink: AudioSampleSink,
  rate: number,
  from: number,
  to: number,
  outRate = 16000,
): Promise<Float32Array> {
  const parts: Float32Array[] = [];
  for await (const p of pcmChunks(sink, rate, from, to, outRate)) parts.push(p);
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
