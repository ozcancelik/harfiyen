import { clock, duration as fmtDuration, megabytes, remaining } from "../lib/format";
import type { BurnState } from "../lib/useBurner";
import { isContinued, type EngineState, type Job, type PunctState } from "../lib/useTranscriber";
import { Meter, RecDot } from "./Indicators";
import { T } from "../i18n";

const ITEM =
  "inline-flex min-w-0 items-center gap-[7px] overflow-hidden text-ellipsis tabular-nums [font-feature-settings:'tnum'_1]";
const ERROR = `${ITEM} text-mercan`;
const DIM = "text-fg-3";

function EngineItem({ engine }: { engine: EngineState }) {
  switch (engine.phase) {
    case "idle":
      return <span className={ITEM}>{T.status.modelOnFirstFile}</span>;
    case "downloading": {
      const pct = engine.total ? engine.loaded / engine.total : 0;
      return (
        <span className={ITEM} role="status">
          {engine.fromCache ? T.status.modelFromCache : T.status.modelDownloading(megabytes(engine.loaded), megabytes(engine.total))}
          <Meter value={pct} />
        </span>
      );
    }
    case "compiling":
      return <span className={ITEM}>{T.status.modelCompiling}</span>;
    case "ready":
      return (
        <span className={ITEM} title={engine.gpu ?? engine.fallbackReason ?? undefined}>
          <span
            className={`size-[7px] flex-none rounded-full ${
              engine.provider === "webgpu"
                ? "bg-cini shadow-[0_0_6px_rgba(71,109,230,0.6)]"
                : "bg-firuze shadow-[0_0_6px_rgba(54,194,180,0.6)]"
            }`}
            aria-hidden
          />
          {engine.provider === "webgpu" ? "WebGPU" : T.status.cpu}
          {engine.gpu && <span className={DIM}>{engine.gpu}</span>}
          {engine.provider === "wasm" && engine.fallbackReason && <span className={DIM}>{engine.fallbackReason}</span>}
        </span>
      );
    case "error":
      return (
        <span className={ERROR} role="alert">
          {T.status.modelFailed} {engine.message}
        </span>
      );
  }
}

function JobItem({ job, engine, liveWaiting }: { job: Job | null; engine: EngineState; liveWaiting: boolean }) {
  // The model progress is on the right; the job itself has not started yet.
  if (liveWaiting) return <span className={ITEM} role="status">{T.status.recordWhenReady}</span>;
  if (!job) return null;
  if (job.status === "running" && !job.live && engine.phase !== "ready" && engine.phase !== "error") {
    return <span className={ITEM} role="status">{T.status.transcribeWhenReady}</span>;
  }
  if (job.live && job.status === "running") {
    return (
      <span className={ITEM} role="status">
        {job.recording ? (
          <>
            <RecDot /> {T.status.listening(clock(job.decoded))}
          </>
        ) : (
          T.status.lastWords
        )}
      </span>
    );
  }
  switch (job.status) {
    case "idle":
      return <span className={ITEM}>{T.status.waiting}</span>;
    case "running": {
      // Of the range being transcribed, or of the whole file.
      const from = job.range?.start ?? 0;
      const to = job.range?.end ?? job.duration;
      const pct = to ? Math.min(99, Math.max(0, Math.floor(((job.decoded - from) / (to - from)) * 100))) : 0;
      return (
        <span className={ITEM} role="status">
          {T.status.transcribing(pct)}
          <Meter value={pct / 100} />
          {job.speed > 0.5 && <span className={DIM}>{T.status.speed(job.speed.toFixed(1))}</span>}
        </span>
      );
    }
    case "done":
      return (
        <span className={ITEM}>
          {T.status.words(job.words.length)}
          <span className={DIM}>
            {job.imported === "tts"
              ? T.status.tts(fmtDuration(job.duration ?? job.decoded), fmtDuration(job.elapsed ?? 0))
              : job.imported
                ? T.status.fromSubtitles(job.imported)
                : T.status.transcribed(
                    fmtDuration(job.range ? job.range.end - job.range.start : (job.duration ?? job.decoded)),
                    !!job.range,
                    fmtDuration(job.elapsed ?? 0),
                  )}
          </span>
        </span>
      );
    case "cancelled":
      return <span className={ITEM}>{T.status.stoppedAt(clock(job.decoded))}</span>;
    case "error":
      return (
        <span className={ERROR} role="alert">
          {job.error}
        </span>
      );
  }
}

function PunctItem({ punct }: { punct: PunctState }) {
  if (punct.phase === "idle") return null;
  if (punct.phase === "error") {
    return (
      <span className={ERROR} role="alert">
        {T.status.punctFailed} {punct.message}
      </span>
    );
  }
  const pct = punct.total ? punct.done / punct.total : 0;
  return (
    <span className={ITEM} role="status">
      {punct.phase === "download"
        ? T.status.punctDownloading(megabytes(punct.done), megabytes(punct.total))
        : T.status.punctuating}
      <Meter value={pct} />
    </span>
  );
}

function BurnItem({ burn }: { burn: BurnState }) {
  if (burn.status !== "running") return null;
  return (
    <span className={ITEM} role="status">
      {T.status.rendering(Math.floor(burn.progress * 100))}
      {burn.remaining !== null && T.status.left(remaining(burn.remaining))}
      <Meter value={burn.progress} />
    </span>
  );
}

const ACTION =
  "cursor-pointer rounded-ui-sm border border-line bg-transparent px-1.5 py-px text-[11px] leading-[15px] text-fg-2 hover:bg-line hover:text-fg";

export function StatusBar({
  engine,
  job,
  burn,
  notice,
  punct,
  liveWaiting,
  onStop,
  onDiscard,
  onResume,
}: {
  engine: EngineState;
  job: Job | null;
  liveWaiting: boolean;
  burn: BurnState;
  punct: PunctState;
  /** One-off problem to show, e.g. microphone permission denied. */
  notice: string | null;
  /** Stop the transcription and keep what is written. */
  onStop: () => void;
  /** Stop it and drop the job: nothing is saved. */
  onDiscard: () => void;
  /** Go on with a stopped transcription; missing when it cannot. */
  onResume?: () => void;
}) {
  const transcribing = job?.status === "running" && !job.live;
  return (
    <footer className="flex items-center gap-[18px] border-t border-line-soft bg-well px-3.5 text-[11px] tracking-[-0.005em] whitespace-nowrap text-fg-2 max-[860px]:order-5 max-[860px]:mt-auto max-[860px]:h-[26px]">
      {notice && (
        <span className={ERROR} role="alert">
          {notice}
        </span>
      )}
      <JobItem job={job} engine={engine} liveWaiting={liveWaiting} />
      {transcribing && (
        <span className="inline-flex flex-none gap-1.5">
          <button type="button" className={ACTION} title={T.status.stopTip} onClick={onStop}>
            {T.status.stop}
          </button>
          {/* A continued job is already saved as a project: only stopping makes sense. */}
          {!isContinued(job) && (
            <button type="button" className={ACTION} title={T.status.discardTip} onClick={onDiscard}>
              {T.status.discard}
            </button>
          )}
        </span>
      )}
      {onResume && (
        <button type="button" className={`${ACTION} flex-none`} title={T.status.resumeTip} onClick={onResume}>
          {T.status.resume}
        </button>
      )}
      <PunctItem punct={punct} />
      <BurnItem burn={burn} />
      <span className="flex-1" />
      <EngineItem engine={engine} />
    </footer>
  );
}
