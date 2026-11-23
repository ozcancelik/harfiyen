import { useEffect, useRef } from "react";
import { facesAt, type Faces } from "../faces";
import { boxOnFrame } from "../faces/avoid";
import type { Placement } from "../lib/crop";
import { faceColor } from "./FacesSection";
import { T } from "../i18n";

/**
 * The faces found, as boxes over the player, following the media's time. Only on the screen: the export never
 * draws them. `rect` is where the frame shows on the stage, in CSS pixels.
 */
export function FaceOverlay({
  faces,
  media,
  placement,
  rect,
}: {
  faces: Faces;
  media: HTMLMediaElement | null;
  /** Where the picture goes on the frame; for a crop that moves, where it goes at a time. */
  placement: Placement | null | ((t: number) => Placement | null);
  rect: { left: number; top: number; width: number; height: number };
}) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const c = canvas.current;
    const g = c?.getContext("2d");
    if (!c || !g || !media) return;
    const dpr = window.devicePixelRatio || 1;
    const W = Math.max(1, Math.round(rect.width * dpr));
    const H = Math.max(1, Math.round(rect.height * dpr));
    c.width = W;
    c.height = H;
    let raf = 0;
    let last = -1;
    const draw = () => {
      const t = media.currentTime;
      if (t !== last) {
        last = t;
        g.clearRect(0, 0, W, H);
        g.lineWidth = 2 * dpr;
        g.font = `600 ${11 * dpr}px system-ui, sans-serif`;
        g.textBaseline = "bottom";
        for (const { id, box } of facesAt(faces, t)) {
          const b = boxOnFrame(box, typeof placement === "function" ? placement(t) : placement);
          const x = b.x * W;
          const y = b.y * H;
          const color = faceColor(id);
          g.strokeStyle = color;
          g.strokeRect(x, y, b.w * W, b.h * H);
          const label = T.faces.face(id + 1);
          const pad = 4 * dpr;
          const tw = g.measureText(label).width + pad * 2;
          const th = 16 * dpr;
          const ly = y > th ? y - th : y;
          g.fillStyle = color;
          g.fillRect(x - g.lineWidth / 2, ly, tw, th);
          g.fillStyle = "#fff";
          g.fillText(label, x - g.lineWidth / 2 + pad, ly + th - 3 * dpr);
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [faces, media, placement, rect.width, rect.height]);

  return (
    <canvas
      ref={canvas}
      aria-hidden
      className="pointer-events-none absolute"
      style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }}
    />
  );
}
