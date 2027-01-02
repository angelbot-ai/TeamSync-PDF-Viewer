/**
 * © 2026 AngelBot Ai Pvt Ltd. All rights reserved.
 * Unicode font loading, subset-compatible fontkit adapter, and glyph selection for PDF export.
 */
import type { PDFDocument, PDFFont } from 'pdf-lib';
import * as fontkit from 'fontkit';

export interface ExportFontConfig {
  /** Font family label (informational). */
  family?: string;
  /** Script hints such as `'latin'`, `'devanagari'`, `'symbols'`. */
  scripts?: string[];
  /** Raw TTF/OTF bytes. Takes priority over `url` when supplied. */
  bytes?: Uint8Array | ArrayBuffer;
  /** URL to fetch TTF/OTF font bytes lazily when needed. */
  url?: string;
}

export type ExportFontsOption =
  | ExportFontConfig[]
  | {
      /** Host-supplied Unicode fonts tried in order before any fallback CDN fonts. */
      fonts?: ExportFontConfig[];
      /** Set `false` to disable fetching built-in CDN fallback fonts (default `true`). */
      useDefaultFonts?: boolean;
    };

// Pinned to an immutable commit in notofonts/noto-fonts so CDN bytes cannot shift unexpectedly.
const NOTO_FONTS_PINNED_COMMIT = 'ffebf8c1ee449e544955a7e813c54f9b73848eac';

export const DEFAULT_UNICODE_FONT_URLS: Array<{ scripts: string[]; url: string }> = [
  {
    scripts: ['latin', 'symbols'],
    url: `https://cdn.jsdelivr.net/gh/notofonts/noto-fonts@${NOTO_FONTS_PINNED_COMMIT}/hinted/ttf/NotoSans/NotoSans-Regular.ttf`,
  },
  {
    scripts: ['devanagari'],
    url: `https://cdn.jsdelivr.net/gh/notofonts/noto-fonts@${NOTO_FONTS_PINNED_COMMIT}/hinted/ttf/NotoSansDevanagari/NotoSansDevanagari-Regular.ttf`,
  },
];

export function normalizeExportFontsOption(option?: ExportFontsOption): {
  fonts: ExportFontConfig[];
  useDefaultFonts: boolean;
} {
  if (!option) return { fonts: [], useDefaultFonts: true };
  if (Array.isArray(option)) return { fonts: option, useDefaultFonts: true };
  return {
    fonts: Array.isArray(option.fonts) ? option.fonts : [],
    useDefaultFonts: option.useDefaultFonts !== false,
  };
}

const FONT_FETCH_TIMEOUT_MS = 8000;

const fetchedFontCache = new Map<string, Promise<Uint8Array | null>>();

/**
 * Wraps `fontkit` v3 so `pdf-lib`'s `CustomFontSubsetEmbedder` (which calls `subset.encodeStream()`)
 * works seamlessly alongside `subset.encode()` and supports complex scripts like Devanagari without
 * legacy `regeneratorRuntime` dependencies.
 */
export function createPdfLibFontkit(): any {
  return {
    ...fontkit,
    create(buffer: Uint8Array, postscriptName?: string) {
      const font = fontkit.create(buffer, postscriptName) as any;
      const origCreateSubset = font?.createSubset?.bind(font);
      if (font && typeof origCreateSubset === 'function') {
        font.createSubset = () => {
          const subset = origCreateSubset();
          if (typeof (subset as any).encodeStream !== 'function' && typeof subset.encode === 'function') {
            (subset as any).encodeStream = () => ({
              _buf: null as Uint8Array | null,
              _err: null as unknown,
              on(ev: string, cb: (arg?: any) => void) {
                if (ev === 'data') {
                  try {
                    this._buf = subset.encode();
                    cb(this._buf);
                  } catch (err) {
                    this._err = err;
                  }
                } else if (ev === 'end') {
                  if (!this._err) cb();
                } else if (ev === 'error') {
                  if (this._err) cb(this._err);
                }
                return this;
              },
            });
          }
          return subset;
        };
      }
      return font;
    },
  };
}

export function canWinAnsiEncode(helvetica: PDFFont | null, text: string): boolean {
  if (!text) return true;
  if (!helvetica) return false;
  try {
    helvetica.encodeText(text);
    return true;
  } catch {
    return false;
  }
}

export function fontSupportsText(font: PDFFont, text: string): boolean {
  if (!text) return true;
  try {
    font.encodeText(text);
    const charSet = (font as any)?.embedder?.font?.characterSet;
    if (Array.isArray(charSet)) {
      const set = new Set<number>(charSet);
      for (const ch of text) {
        const cp = ch.codePointAt(0);
        if (cp !== undefined && cp >= 0x20 && !set.has(cp)) {
          return false;
        }
      }
    } else if (typeof (font as any)?.embedder?.font?.hasGlyphForCodePoint === 'function') {
      for (const ch of text) {
        const cp = ch.codePointAt(0);
        if (cp !== undefined && cp >= 0x20 && !(font as any).embedder.font.hasGlyphForCodePoint(cp)) {
          return false;
        }
      }
    }
    return true;
  } catch {
    return false;
  }
}

async function fetchFontBytes(url: string): Promise<Uint8Array | null> {
  if (!fetchedFontCache.has(url)) {
    const req = (async () => {
      try {
        if (typeof fetch !== 'function') return null;
        const signal =
          typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
            ? AbortSignal.timeout(FONT_FETCH_TIMEOUT_MS)
            : undefined;
        const res = await fetch(url, signal ? { signal } : undefined);
        if (!res.ok) return null;
        const buf = await res.arrayBuffer();
        return new Uint8Array(buf);
      } catch {
        return null;
      }
    })();
    fetchedFontCache.set(url, req);
  }
  const bytes = await fetchedFontCache.get(url)!;
  if (!bytes) fetchedFontCache.delete(url);
  return bytes;
}

export class ExportFontResolver {
  private unicodeFonts: PDFFont[] = [];
  private candidates: ExportFontConfig[];
  private nextCandidateIdx = 0;
  private fontkitRegistered = false;
  private pdfDoc: PDFDocument;
  private helvetica: PDFFont | null;

  constructor(pdfDoc: PDFDocument, helvetica: PDFFont | null, option?: ExportFontsOption) {
    this.pdfDoc = pdfDoc;
    this.helvetica = helvetica;
    const { fonts, useDefaultFonts } = normalizeExportFontsOption(option);
    this.candidates = useDefaultFonts
      ? [...fonts, ...DEFAULT_UNICODE_FONT_URLS.map((d) => ({ url: d.url, scripts: d.scripts }))]
      : [...fonts];
  }

  private ensureFontkit(): boolean {
    if (this.fontkitRegistered) return true;
    try {
      this.pdfDoc.registerFontkit(createPdfLibFontkit());
      this.fontkitRegistered = true;
      return true;
    } catch {
      return false;
    }
  }

  private async loadNextCandidate(): Promise<PDFFont | null> {
    if (!this.ensureFontkit()) return null;
    while (this.nextCandidateIdx < this.candidates.length) {
      const cfg = this.candidates[this.nextCandidateIdx++];
      let bytes: Uint8Array | null = null;
      if (cfg.bytes) {
        bytes = cfg.bytes instanceof Uint8Array ? cfg.bytes : new Uint8Array(cfg.bytes);
      } else if (cfg.url) {
        bytes = await fetchFontBytes(cfg.url);
      }
      if (!bytes || bytes.byteLength === 0) continue;
      try {
        const embedded = await this.pdfDoc.embedFont(bytes, { subset: true });
        this.unicodeFonts.push(embedded);
        return embedded;
      } catch {
        // Ignore unusable candidate and continue to next font
      }
    }
    return null;
  }

  /**
   * Resolves a font capable of encoding `text`. Uses Helvetica when WinAnsi succeeds; otherwise
   * loads candidates lazily in order (host fonts first, defaults only if enabled and still needed),
   * stopping on the first font that covers `text` so unnecessary CDN requests never fire.
   */
  async resolveFontForText(text: string, fieldName: string): Promise<PDFFont | null> {
    if (!text || canWinAnsiEncode(this.helvetica, text)) {
      return this.helvetica;
    }

    for (const font of this.unicodeFonts) {
      if (fontSupportsText(font, text)) {
        return font;
      }
    }

    while (this.nextCandidateIdx < this.candidates.length) {
      const loaded = await this.loadNextCandidate();
      if (loaded && fontSupportsText(loaded, text)) {
        return loaded;
      }
    }

    // Fallback: if no single font covers every script in a mixed string, still pick the first Unicode font that encodes it without throwing
    for (const font of this.unicodeFonts) {
      try {
        font.encodeText(text);
        return font;
      } catch {}
    }

    const badChar = Array.from(text).find((c) => !canWinAnsiEncode(this.helvetica, c)) || text[0];
    throw new Error(
      `[teamsync-pdf-viewer] Field "${fieldName}" contains characters ("${badChar}") that cannot be encoded in the PDF export font. Supply a Unicode font via \`exportFonts\`.`
    );
  }
}
