// Time stretching without a change of pitch (WSOLA: waveform-similarity overlap-add), for a voice model that cannot
// be asked to speak faster (Chatterbox): the line is made at its own pace, then played `speed` times faster.
// Windows of 40 ms are laid down every 20 ms of output, each taken where it best continues the one before, within
// 10 ms of where the nominal speed would take it, so the pitch periods line up instead of smearing.

const FRAME = 0.04;
const TOLERANCE = 0.01;

/** `x` (at `rate`) `speed` times faster (shorter above 1), at the same pitch. */
export function stretch(x: Float32Array, speed: number, rate: number): Float32Array {
  if (Math.abs(speed - 1) < 0.005 || x.length === 0) return x;
  const n = 2 * Math.round((FRAME * rate) / 2);
  const hop = n / 2;
  const tol = Math.round(TOLERANCE * rate);
  const outLen = Math.max(1, Math.round(x.length / speed));
  if (x.length < n + 2 * tol) return x;
  const win = new Float32Array(n);
  for (let i = 0; i < n; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / n);
  const y = new Float32Array(outLen + n);
  const weight = new Float32Array(outLen + n);
  const last = x.length - n;
  let prev = 0;
  for (let k = 0; k * hop < outLen; k++) {
    let pos = 0;
    if (k > 0) {
      // What would follow the previous window naturally, and the window near the nominal place most like it.
      const natural = prev + hop;
      const nominal = Math.round(k * hop * speed);
      const lo = Math.max(0, nominal - tol);
      const hi = Math.min(last, nominal + tol);
      if (lo > hi) pos = Math.min(last, Math.max(0, nominal));
      else {
        let best = -Infinity;
        pos = lo;
        for (let p = lo; p <= hi; p++) {
          let c = 0;
          // Every other sample: half the work, the same choice in practice.
          for (let i = 0; i < hop && natural + i < x.length; i += 2) c += x[p + i] * x[natural + i];
          if (c > best) {
            best = c;
            pos = p;
          }
        }
      }
    }
    const at = k * hop;
    for (let i = 0; i < n; i++) {
      y[at + i] += x[pos + i] * win[i];
      weight[at + i] += win[i];
    }
    prev = pos;
  }
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) out[i] = weight[i] > 1e-3 ? y[i] / weight[i] : y[i];
  return out;
}
