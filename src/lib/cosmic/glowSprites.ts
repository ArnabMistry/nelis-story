/**
 * Pre-baked offscreen glow sprite stamps to eliminate per-frame
 * `ctx.createRadialGradient()` heap allocations inside hot particle loops.
 * Guards `document` cleanly so Node unit tests remain DOM-free.
 */

export type GlowTone = "ivory" | "champagne" | "rose" | "pinpoint";

const SPRITE_SIZE = 64;
const HALF_SPRITE = SPRITE_SIZE * 0.5;

const spriteCache: Partial<Record<GlowTone, HTMLCanvasElement>> = {};

function createGlowSprite(tone: GlowTone): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const cached = spriteCache[tone];
  if (cached) return cached;

  const canvas = document.createElement("canvas");
  canvas.width = SPRITE_SIZE;
  canvas.height = SPRITE_SIZE;
  const gctx = canvas.getContext("2d");
  if (!gctx) return null;

  const grad = gctx.createRadialGradient(
    HALF_SPRITE,
    HALF_SPRITE,
    0,
    HALF_SPRITE,
    HALF_SPRITE,
    HALF_SPRITE
  );

  if (tone === "pinpoint") {
    grad.addColorStop(0, "rgba(255, 250, 244, 1)");
    grad.addColorStop(0.18, "rgba(245, 237, 228, 0.72)");
    grad.addColorStop(0.42, "rgba(232, 211, 180, 0.28)");
    grad.addColorStop(0.68, "rgba(178, 31, 59, 0.06)");
    grad.addColorStop(0.86, "rgba(178, 31, 59, 0.012)");
    grad.addColorStop(1, "rgba(178, 31, 59, 0)");
  } else if (tone === "ivory") {
    grad.addColorStop(0, "rgba(255, 250, 244, 1)");
    grad.addColorStop(0.16, "rgba(245, 237, 228, 0.68)");
    grad.addColorStop(0.38, "rgba(232, 211, 180, 0.24)");
    grad.addColorStop(0.64, "rgba(232, 211, 180, 0.055)");
    grad.addColorStop(0.84, "rgba(232, 211, 180, 0.01)");
    grad.addColorStop(1, "rgba(232, 211, 180, 0)");
  } else if (tone === "champagne") {
    grad.addColorStop(0, "rgba(255, 246, 234, 1)");
    grad.addColorStop(0.18, "rgba(232, 211, 180, 0.62)");
    grad.addColorStop(0.42, "rgba(232, 211, 180, 0.2)");
    grad.addColorStop(0.68, "rgba(232, 211, 180, 0.045)");
    grad.addColorStop(0.86, "rgba(232, 211, 180, 0.008)");
    grad.addColorStop(1, "rgba(232, 211, 180, 0)");
  } else {
    grad.addColorStop(0, "rgba(252, 226, 232, 1)");
    grad.addColorStop(0.18, "rgba(214, 134, 150, 0.52)");
    grad.addColorStop(0.44, "rgba(178, 31, 59, 0.16)");
    grad.addColorStop(0.7, "rgba(178, 31, 59, 0.038)");
    grad.addColorStop(0.88, "rgba(178, 31, 59, 0.007)");
    grad.addColorStop(1, "rgba(178, 31, 59, 0)");
  }

  gctx.fillStyle = grad;
  gctx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
  spriteCache[tone] = canvas;
  return canvas;
}

export function drawGlowSprite(
  ctx: CanvasRenderingContext2D,
  tone: GlowTone,
  x: number,
  y: number,
  radius: number,
  alpha: number
): void {
  if (alpha <= 0.004 || radius <= 0.05) return;
  const sprite = createGlowSprite(tone);
  if (!sprite) return;

  const prevAlpha = ctx.globalAlpha;
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  const diameter = radius * 2;
  ctx.drawImage(sprite, x - radius, y - radius, diameter, diameter);
  ctx.globalAlpha = prevAlpha;
}
