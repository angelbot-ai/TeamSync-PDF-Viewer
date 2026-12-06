/**
 * © 2026 AngelBot Ai Pvt Ltd. All rights reserved.
 * Geometry helpers for the click-to-place signature tool.
 *
 * All values are in "base page space" (PDF points, top-left origin, intrinsic /Rotate applied),
 * the same space `Annotation` uses.
 */

/** Default signature box a placed signature is fitted into (PDF points). */
export const SIGNATURE_DEFAULT_WIDTH = 180;
export const SIGNATURE_DEFAULT_HEIGHT = 60;

export interface SizePx {
  width: number;
  height: number;
}

/** Fit an image of `natural` size inside the default box, keeping its aspect ratio. */
export function fitSignatureSize(natural: SizePx | null): SizePx {
  if (!natural || !(natural.width > 0) || !(natural.height > 0)) {
    return { width: SIGNATURE_DEFAULT_WIDTH, height: SIGNATURE_DEFAULT_HEIGHT };
  }
  const k = Math.min(SIGNATURE_DEFAULT_WIDTH / natural.width, SIGNATURE_DEFAULT_HEIGHT / natural.height);
  return { width: natural.width * k, height: natural.height * k };
}

/** Centre a box of `size` on (cx, cy) and clamp it fully inside the page. */
export function placeCentered(
  cx: number,
  cy: number,
  size: SizePx,
  page: SizePx,
): { x: number; y: number; width: number; height: number } {
  const width = Math.min(size.width, page.width);
  const height = Math.min(size.height, page.height);
  const x = Math.max(0, Math.min(cx - width / 2, page.width - width));
  const y = Math.max(0, Math.min(cy - height / 2, page.height - height));
  return { x, y, width, height };
}

/** Synchronously read the pixel size from a PNG data URL (IHDR), or null if it is not a PNG. */
export function pngSizeFromDataUrl(dataUrl: string): SizePx | null {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)/.exec(dataUrl);
  if (!m) return null;
  try {
    const bin = atob(m[1].slice(0, 44));
    if (bin.length < 24 || bin.slice(1, 4) !== 'PNG') return null;
    const u32 = (o: number) =>
      ((bin.charCodeAt(o) << 24) | (bin.charCodeAt(o + 1) << 16) | (bin.charCodeAt(o + 2) << 8) | bin.charCodeAt(o + 3)) >>> 0;
    return { width: u32(16), height: u32(20) };
  } catch {
    return null;
  }
}

/** Natural size of an image data URL: PNG header fast path, else decode; null on failure/timeout. */
export function readImageSize(dataUrl: string, timeoutMs = 2000): Promise<SizePx | null> {
  const png = pngSizeFromDataUrl(dataUrl);
  if (png) return Promise.resolve(png);
  if (typeof Image === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    const timer = setTimeout(() => resolve(null), timeoutMs);
    img.onload = () => {
      clearTimeout(timer);
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    img.src = dataUrl;
  });
}

/**
 * Re-encode any raster/SVG data URL as a PNG data URL (signing needs a PNG/JPEG raster; the dialog can
 * return WebP uploads or an SVG typed fallback). PNG input is returned untouched. Null if it cannot be decoded.
 */
export async function toPngDataUrl(dataUrl: string, timeoutMs = 3000): Promise<string | null> {
  if (/^data:image\/png;base64,/.test(dataUrl)) return dataUrl;
  if (typeof Image === 'undefined' || typeof document === 'undefined') return null;
  return new Promise((resolve) => {
    const img = new Image();
    const timer = setTimeout(() => resolve(null), timeoutMs);
    img.onload = () => {
      clearTimeout(timer);
      try {
        const w = img.naturalWidth || 480;
        const h = img.naturalHeight || 150;
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const g = c.getContext('2d');
        if (!g) return resolve(null);
        g.drawImage(img, 0, 0, w, h);
        const out = c.toDataURL('image/png');
        resolve(out.startsWith('data:image/png') ? out : null);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    img.src = dataUrl;
  });
}
