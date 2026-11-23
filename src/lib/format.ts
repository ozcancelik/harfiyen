import { formatNumber, T } from "../i18n";

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

/** 75.3 -> "01:15", or "1:02:05" past an hour. */
export function clock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${pad(m)}:${pad(s % 60)}`;
}

/** Subtitle timestamp: "00:01:15,300" (SRT) or "00:01:15.300" (VTT). */
export function stamp(sec: number, sep: "," | "."): string {
  const ms = Math.max(0, Math.round(sec * 1000));
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  return `${pad(h)}:${pad(m)}:${pad(s)}${sep}${pad(ms % 1000, 3)}`;
}

export function megabytes(bytes: number): string {
  return formatNumber(bytes / 1_000_000, { maximumFractionDigits: bytes < 10_000_000 ? 1 : 0 });
}

/** 73_000_000 -> "73 MB", 1_500_000_000 -> "1,5 GB". */
export function fileSize(bytes: number): string {
  if (bytes >= 1e9) return `${formatNumber(bytes / 1e9, { maximumFractionDigits: 1 })} GB`;
  return `${megabytes(bytes)} MB`;
}

export function duration(sec: number): string {
  const { s, min, h } = T.time;
  if (sec < 60) return `${Math.round(sec)} ${s}`;
  const m = Math.round(sec / 60);
  if (m < 60) return `${m} ${min}`;
  return `${Math.floor(m / 60)} ${h} ${m % 60} ${min}`;
}

/** Time left, roughly: "1 dakikadan az", "12 dk", "1 sa 5 dk". */
export function remaining(sec: number): string {
  const { min, h } = T.time;
  if (sec < 60) return T.time.lessThanMinute;
  const m = Math.round(sec / 60);
  return m < 60 ? `${m} ${min}` : `${Math.floor(m / 60)} ${h}${m % 60 ? ` ${m % 60} ${min}` : ""}`;
}
