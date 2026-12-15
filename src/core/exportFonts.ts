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

export const DEFAULT_UNICODE_FONT_URLS: Array<{ scripts: string[]; url: string }> = [
  {
    scripts: ['latin', 'symbols'],
    url: 'https://cdn.jsdelivr.net/gh/notofonts/noto-fonts@main/hinted/ttf/NotoSans/NotoSans-Regular.ttf',
  },
  {
    scripts: ['devanagari'],
    url: 'https://cdn.jsdelivr.net/gh/notofonts/noto-fonts@main/hinted/ttf/NotoSansDevanagari/NotoSansDevanagari-Regular.ttf',
  },
];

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
    fetchedFontCache.set(
      url,
      (async () => {
        try {
          if (typeof fetch !== 'function') return null;
          const res = await fetch(url);
          if (!res.ok) return null;
          const buf = await res.arrayBuffer();
          return new Uint8Array(buf);
        } catch {
          return null;
        }
      })()
    );
  }
  return fetchedFontCache.get(url)!;
}

export class ExportFontResolver {
  private unicodeFonts: PDFFont[] = [];
  private loaded = false;
  private fontkitRegistered = false;
  private configs: ExportFontConfig[];
  private pdfDoc: PDFDocument;
  private helvetica: PDFFont | null;

  constructor(pdfDoc: PDFDocument, helvetica: PDFFont | null, configs: ExportFontConfig[] = []) {
    this.pdfDoc = pdfDoc;
    this.helvetica = helvetica;
    this.configs = configs;
  }

  private async ensureUnicodeFontsLoaded(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;

    if (!this.fontkitRegistered) {
      try {
        this.pdfDoc.registerFontkit(createPdfLibFontkit());
        this.fontkitRegistered = true;
      } catch {
        return;
      }
    }

    const candidates: ExportFontConfig[] = [
      ...this.configs,
      ...DEFAULT_UNICODE_FONT_URLS.map((d) => ({ url: d.url, scripts: d.scripts })),
    ];

    for (const cfg of candidates) {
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
      } catch {
        // Ignore unusable candidate and continue
      }
    }
  }

  /**
   * Resolves a font capable of encoding `text`. Uses Helvetica when WinAnsi succeeds; otherwise
   * lazily loads and embeds custom / default Unicode fonts and checks glyph coverage.
   */
  async resolveFontForText(text: string, fieldName: string): Promise<PDFFont | null> {
    if (!text || canWinAnsiEncode(this.helvetica, text)) {
      return this.helvetica;
    }

    await this.ensureUnicodeFontsLoaded();

    for (const font of this.unicodeFonts) {
      if (fontSupportsText(font, text)) {
        return font;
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
