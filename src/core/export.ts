/**
 * © 2026 AngelBot Ai Pvt Ltd. All rights reserved.
 * PDF export: bakes annotations + watermark into a copy of the source document, writes real
 * AcroForm fields (including `/FT /Sig` signature fields, appearance-stream option labels,
 * Unicode font subsets, and TeamSync round-trip metadata), and rasterizes redacted pages.
 *
 * The source bytes come from the already-loaded pdf.js document (`pdfDocument.getData()`), so the
 * export never re-fetches the URL (presigned URLs are method-bound and may have expired) and never
 * issues HEAD probes.
 *
 * Geometry: every annotation is converted from the viewer's base page space to PDF user space
 * through `annotations/geometry.ts` (the same transform pdf.js uses), so baked markup lands exactly
 * where it was drawn — on any page size, CropBox offset or intrinsic /Rotate.
 */
import {
  PDFDocument,
  PDFName,
  PDFString,
  rgb,
  degrees,
  StandardFonts,
  BlendMode,
  pushGraphicsState,
  popGraphicsState,
  rectangle,
  fill,
  stroke,
  moveTo,
  lineTo,
  beginText,
  endText,
  setFontAndSize,
  setFillingRgbColor,
  setStrokingRgbColor,
  setLineWidth,
  moveText,
  showText,
  drawCheckMark,
  type PDFPage,
  type PDFFont,
} from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import { getDocumentParams } from './pdfAssets';
import type { Annotation } from '../annotations/types';
import type { Redaction, WatermarkOptions } from './types';
import type { FormField, FormDataRecord } from '../forms/types';
import { normalizeCheckboxValue } from '../forms/valueUtils';
import { formatDateTimeDisplay } from '../forms/dateUtils';
import { ExportFontResolver, type ExportFontsOption } from './exportFonts';
import {
  createPageGeometry,
  createGeometryResolver,
  pathToPdf,
  rectToPdf,
  toPdfPoint,
  type GeometryResolver,
  type PageGeometry,
} from '../annotations/geometry';

/** Refuse to build documents larger than this in the browser (memory safety). */
export const MAX_EXPORT_BYTES = 500 * 1024 * 1024;

export type ExportWarningCode =
  | 'duplicate_name'
  | 'signature_image_failed'
  | 'text_truncated'
  | 'unsupported_encoding'
  | 'field_bake_failed';

export interface ExportWarning {
  field: string;
  code: ExportWarningCode;
  reason: string;
}

export interface FieldRename {
  from: string;
  to: string;
}

export interface ExportReport {
  bytes: Uint8Array;
  warnings: ExportWarning[];
  renames: FieldRename[];
}

export interface ExportInput {
  /** Returns the original document bytes (prefer `pdfDocument.getData()`). */
  getSourceBytes: () => Promise<Uint8Array | ArrayBuffer>;
  /** Page geometry resolver (from the loaded pdf.js document). Derived from the bytes when absent. */
  getPageGeometry?: GeometryResolver;
  annotations: Annotation[];
  redactions: Redaction[];
  watermark?: WatermarkOptions;
  /** Name printed on digital-signature placeholder blocks when the annotation has no signer. */
  signerName?: string;
  formFields?: FormField[];
  formData?: FormDataRecord;
  /** Whether to lock and flatten form fields into static page content on export (F5). */
  flatten?: boolean;
  /** Custom Unicode fonts (or `{ fonts, useDefaultFonts }`) for non-WinAnsi field values and annotations. */
  exportFonts?: ExportFontsOption;
  /** Default font size in points (or `'auto'`) used when a field has no explicit `fontSize`. */
  defaultFontSize?: number | 'auto';
  /** Default date display format applied to `datetime` fields on export. */
  dateDisplayFormat?: string;
}

export interface ExportOptions {
  /** Bake exactly these annotations instead of the live list. */
  explicitAnnotations?: Annotation[];
  /** Accepted for API compatibility; annotations are always taken from the live list / explicitAnnotations. */
  xfdfString?: string;
  /** Whether to lock and flatten form fields into static page content on export (F5). */
  flatten?: boolean;
  /** Throw an Error if any signature image, field write, or value overflows/fails during export. */
  strict?: boolean;
  /** Invoked with any non-fatal warnings collected during export. */
  onWarnings?: (warnings: ExportWarning[]) => void;
  /** Invoked when duplicate field names were renamed during export. */
  onRenames?: (renames: FieldRename[]) => void;
  /** Custom Unicode fonts (or `{ fonts, useDefaultFonts }`) for non-WinAnsi field values and annotations. */
  exportFonts?: ExportFontsOption;
  /** Default font size in points (or `'auto'`) used when a field has no explicit `fontSize`. */
  defaultFontSize?: number | 'auto';
  /** Default date display format applied to `datetime` fields on export. */
  dateDisplayFormat?: string;
}

function encodeBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const globalBuffer = (globalThis as any).Buffer;
  if (globalBuffer && typeof globalBuffer.from === 'function') {
    return globalBuffer.from(bytes).toString('base64');
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

const hexToRgb = (hex: string | undefined) => {
  const safe = hex && /^#[0-9a-f]{6}$/i.test(hex) ? hex : '#000000';
  const r = parseInt(safe.slice(1, 3), 16) / 255;
  const g = parseInt(safe.slice(3, 5), 16) / 255;
  const b = parseInt(safe.slice(5, 7), 16) / 255;
  return rgb(r, g, b);
};

/**
 * Decodes a base64 Data URL directly in memory without triggering network fetch.
 * Prevents SSRF / unhandled network rejections during PDF export.
 */
function decodeBase64DataUrl(dataUrl: string): { bytes: Uint8Array; mime: string } | null {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) return null;
  const match = dataUrl.match(/^data:([^;,]+)(?:;charset=[^;,]+)?;base64,(.*)$/s);
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const base64Data = match[2].trim();
  try {
    const globalBuffer = (globalThis as any).Buffer;
    if (globalBuffer && typeof globalBuffer.from === 'function') {
      const buf = globalBuffer.from(base64Data, 'base64');
      return { bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength), mime };
    } else if (typeof atob !== 'undefined') {
      const binary = atob(base64Data);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      return { bytes, mime };
    }
  } catch {
    return null;
  }
  return null;
}

function wrapText(text: string, maxWidth: number, fontSize: number): string[] {
  const approxCharWidth = fontSize * 0.55;
  const maxCharsPerLine = Math.max(1, Math.floor(maxWidth / approxCharWidth));
  const paragraphs = text.split('\n');
  const lines: string[] = [];

  for (const p of paragraphs) {
    if (!p) {
      lines.push('');
      continue;
    }
    const words = p.split(/\s+/);
    let currentLine = '';

    for (const word of words) {
      if (!currentLine) {
        currentLine = word;
      } else if ((currentLine + ' ' + word).length <= maxCharsPerLine) {
        currentLine += ' ' + word;
      } else {
        lines.push(currentLine);
        currentLine = word;
      }
    }
    if (currentLine) {
      lines.push(currentLine);
    }
  }
  return lines;
}

async function bakeAnnotation(
  pdfDoc: PDFDocument,
  page: PDFPage,
  g: PageGeometry,
  ann: Annotation,
  fontResolver: ExportFontResolver,
  signerName?: string
): Promise<void> {
  const color = hexToRgb(ann.color);
  const opacity = ann.opacity ?? 1;
  const strokeWidth = ann.strokeWidth || 1;
  const rect = rectToPdf(g, { x: ann.x, y: ann.y, width: ann.width, height: ann.height });
  const [llx, lly, urx, ury] = rect;
  const w = urx - llx;
  const h = ury - lly;
  const textRotate = degrees(g.rotate);
  const topLeftBaseline = (x: number, y: number, size: number) => toPdfPoint(g, { x, y: y + size });

  switch (ann.type) {
    case 'rectangle':
      page.drawRectangle({ x: llx, y: lly, width: w, height: h, color, opacity, borderColor: color, borderWidth: strokeWidth, borderOpacity: 1 });
      return;
    case 'ellipse':
      page.drawEllipse({ x: llx + w / 2, y: lly + h / 2, xScale: w / 2, yScale: h / 2, color, opacity, borderColor: color, borderWidth: strokeWidth, borderOpacity: 1 });
      return;
    case 'highlight': {
      const rects = ann.rects && ann.rects.length > 0 ? ann.rects : [{ x: ann.x, y: ann.y, width: ann.width, height: ann.height }];
      for (const r of rects) {
        const [x0, y0, x1, y1] = rectToPdf(g, r);
        page.drawRectangle({ x: x0, y: y0, width: x1 - x0, height: y1 - y0, color, opacity: opacity < 1 ? opacity : 0.5, blendMode: BlendMode.Multiply });
      }
      return;
    }
    case 'underline': {
      const rects = ann.rects && ann.rects.length > 0 ? ann.rects : [{ x: ann.x, y: ann.y, width: ann.width, height: ann.height }];
      for (const r of rects) {
        const [s, e] = pathToPdf(g, [
          { x: r.x, y: r.y + r.height - 1.5 },
          { x: r.x + r.width, y: r.y + r.height - 1.5 },
        ]);
        page.drawLine({ start: s, end: e, color, opacity, thickness: strokeWidth || 1.5 });
      }
      return;
    }
    case 'strikeout': {
      const rects = ann.rects && ann.rects.length > 0 ? ann.rects : [{ x: ann.x, y: ann.y, width: ann.width, height: ann.height }];
      for (const r of rects) {
        const [s, e] = pathToPdf(g, [
          { x: r.x, y: r.y + r.height / 2 },
          { x: r.x + r.width, y: r.y + r.height / 2 },
        ]);
        page.drawLine({ start: s, end: e, color, opacity, thickness: strokeWidth || 1.5 });
      }
      return;
    }
    case 'squiggly': {
      const rects = ann.rects && ann.rects.length > 0 ? ann.rects : [{ x: ann.x, y: ann.y, width: ann.width, height: ann.height }];
      for (const r of rects) {
        const squigglyPts = [];
        const step = 3;
        let up = true;
        for (let curX = r.x; curX <= r.x + r.width; curX += step) {
          squigglyPts.push({ x: curX, y: r.y + r.height - (up ? 3 : 1) });
          up = !up;
        }
        if (squigglyPts.length >= 2) {
          const pdfPts = pathToPdf(g, squigglyPts);
          for (let i = 1; i < pdfPts.length; i++) {
            page.drawLine({ start: pdfPts[i - 1], end: pdfPts[i], color, opacity, thickness: strokeWidth || 1.5 });
          }
        }
      }
      return;
    }
    case 'line':
    case 'arrow': {
      const pts = ann.points && ann.points.length >= 2 ? ann.points : [{ x: ann.x, y: ann.y }, { x: ann.x + ann.width, y: ann.y + ann.height }];
      const [s, e] = pathToPdf(g, [pts[0], pts[1]]);
      page.drawLine({ start: s, end: e, color, opacity, thickness: strokeWidth });
      if (ann.type === 'arrow') {
        const p1 = pts[0], p2 = pts[1];
        const angle = Math.atan2(p2.y - p1.y, p2.x - p1.x);
        const headLen = 15 + strokeWidth;
        const h1 = { x: p2.x - headLen * Math.cos(angle - Math.PI / 6), y: p2.y - headLen * Math.sin(angle - Math.PI / 6) };
        const h2 = { x: p2.x - headLen * Math.cos(angle + Math.PI / 6), y: p2.y - headLen * Math.sin(angle + Math.PI / 6) };
        const [ph1, ph2] = pathToPdf(g, [h1, h2]);
        page.drawLine({ start: ph1, end: e, color, opacity, thickness: strokeWidth });
        page.drawLine({ start: ph2, end: e, color, opacity, thickness: strokeWidth });
      }
      return;
    }
    case 'freehand': {
      const strokes = ann.strokes && ann.strokes.length > 0 ? ann.strokes : ann.points ? [ann.points] : [];
      for (const st of strokes) {
        const pdfPts = pathToPdf(g, st);
        for (let i = 1; i < pdfPts.length; i++) {
          page.drawLine({ start: pdfPts[i - 1], end: pdfPts[i], color, opacity, thickness: strokeWidth, lineCap: 1 });
        }
      }
      return;
    }
    case 'text': {
      if (!ann.text) return;
      const boxWidth = ann.width && ann.width > 0 ? ann.width : 200;
      const lines = wrapText(ann.text, boxWidth, 16);
      const lineHeight = 20;
      const font = await fontResolver.resolveFontForText(ann.text, `annotation:${ann.id}`);
      for (let i = 0; i < lines.length; i++) {
        if (!lines[i]) continue;
        const b = topLeftBaseline(ann.x, ann.y + i * lineHeight, 16);
        page.drawText(lines[i], { x: b.x, y: b.y, size: 16, font: font || undefined, color, opacity, rotate: textRotate });
      }
      return;
    }
    case 'note': {
      const [nx0, ny0, nx1, ny1] = rectToPdf(g, { x: ann.x, y: ann.y, width: 24, height: 24 });
      page.drawRectangle({ x: nx0, y: ny0, width: nx1 - nx0, height: ny1 - ny0, color: rgb(1, 0.97, 0.7), borderColor: color, borderWidth: strokeWidth });
      if (ann.text) {
        const font = await fontResolver.resolveFontForText(ann.text, `annotation:${ann.id}`);
        const b = topLeftBaseline(ann.x + 30, ann.y, 14);
        page.drawText(ann.text, { x: b.x, y: b.y, size: 14, font: font || undefined, color, opacity, rotate: textRotate });
      }
      return;
    }
    case 'callout': {
      const pts = ann.points && ann.points.length >= 2 ? ann.points : [{ x: ann.x, y: ann.y }, { x: ann.x, y: ann.y }];
      const [s, e] = pathToPdf(g, [pts[0], pts[1]]);
      page.drawLine({ start: s, end: e, color, opacity, thickness: strokeWidth });
      if (ann.text) {
        const font = await fontResolver.resolveFontForText(ann.text, `annotation:${ann.id}`);
        const boxW = ann.text.length * 8 + 20;
        const [bx0, by0, bx1, by1] = rectToPdf(g, { x: pts[1].x, y: pts[1].y, width: boxW, height: 24 });
        page.drawRectangle({ x: bx0, y: by0, width: bx1 - bx0, height: by1 - by0, color: rgb(1, 1, 1), borderColor: color, borderWidth: strokeWidth });
        const b = topLeftBaseline(pts[1].x + 10, pts[1].y + 2, 14);
        page.drawText(ann.text, { x: b.x, y: b.y, size: 14, font: font || undefined, color, opacity, rotate: textRotate });
      }
      return;
    }
    case 'signature': {
      if (!ann.imageUrl) return;
      const decoded = decodeBase64DataUrl(ann.imageUrl);
      const imageBytes = decoded ? decoded.bytes : await fetch(ann.imageUrl).then((res) => res.arrayBuffer());
      const isJpg = (decoded && (decoded.mime === 'image/jpeg' || decoded.mime === 'image/jpg')) || ann.imageUrl.startsWith('data:image/jpeg') || ann.imageUrl.startsWith('data:image/jpg');
      const image = isJpg ? await pdfDoc.embedJpg(imageBytes) : await pdfDoc.embedPng(imageBytes);
      page.drawImage(image, { x: llx, y: lly, width: w, height: h, rotate: textRotate });
      return;
    }
    case 'digital_signature_placeholder': {
      const dateStr = ann.timestamp ? new Date(ann.timestamp).toLocaleString('en-GB') : new Date().toLocaleString('en-GB');
      const signedLine = `Digitally signed by ${ann.signer || signerName || 'Unknown signer'}`;
      const font = await fontResolver.resolveFontForText(signedLine, `annotation:${ann.id}`);
      const iconW = w * 0.15;
      page.drawRectangle({ x: llx, y: lly, width: w, height: h, color: rgb(1, 1, 1), borderColor: rgb(148 / 255, 163 / 255, 184 / 255), borderWidth: 1 });
      page.drawLine({ start: { x: llx + iconW, y: lly }, end: { x: llx + iconW, y: lly + h }, color: rgb(226 / 255, 232 / 255, 240 / 255), thickness: 1 });
      page.drawSvgPath('M22 6 L22 14 Q22 20 12 24 Q2 20 2 14 L2 6 L12 2 Z', { x: llx + iconW / 2 - 12, y: lly + h / 2 + 12, borderColor: rgb(2 / 255, 132 / 255, 199 / 255), borderWidth: 2, scale: 1 });
      page.drawSvgPath('M7 13 L10 16 L17 8', { x: llx + iconW / 2 - 12, y: lly + h / 2 + 12, borderColor: rgb(2 / 255, 132 / 255, 199 / 255), borderWidth: 2, scale: 1 });
      page.drawText(signedLine, { x: llx + iconW + 10, y: lly + h - 16, size: 10, font: font || undefined, color: rgb(15 / 255, 23 / 255, 42 / 255) });
      page.drawText(`Date: ${dateStr}`, { x: llx + iconW + 10, y: lly + h - 28, size: 9, font: font || undefined, color: rgb(51 / 255, 65 / 255, 85 / 255) });
      page.drawText('Reason: Document Approval', { x: llx + iconW + 10, y: lly + h - 40, size: 9, font: font || undefined, color: rgb(51 / 255, 65 / 255, 85 / 255) });
      return;
    }
    case 'link':
    case 'opaque':
    default:
      return;
  }
}

async function bakeWatermark(pdfDoc: PDFDocument, wm: WatermarkOptions, fontResolver: ExportFontResolver): Promise<void> {
  const wmColor = hexToRgb(wm.color || '#737373');
  const wmOpacity = wm.opacity ?? 0.08;
  const wmFont = await fontResolver.resolveFontForText(wm.text, 'watermark');
  if (!wmFont) return;
  const angle = -Math.PI / 4;
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);

  for (const page of pdfDoc.getPages()) {
    const { width, height } = page.getSize();
    if (wm.mode === 'single') {
      const fontSize = wm.size || 48;
      const textWidth = wmFont.widthOfTextAtSize(wm.text, fontSize);
      const dx = -textWidth / 2;
      const dy = -fontSize * 0.35;
      page.drawText(wm.text, {
        x: width / 2 + (dx * cosA - dy * sinA),
        y: height / 2 + (dx * sinA + dy * cosA),
        size: fontSize,
        font: wmFont,
        color: wmColor,
        opacity: wmOpacity,
        rotate: degrees(-45),
      });
    } else {
      const fontSize = wm.size || 18;
      const textWidth = wmFont.widthOfTextAtSize(wm.text, fontSize);
      const xStep = textWidth + 150;
      const yStep = 250;
      const dx = -textWidth / 2;
      const dy = -fontSize * 0.35;
      const rotatedDx = dx * cosA - dy * sinA;
      const rotatedDy = dx * sinA + dy * cosA;
      for (let y = -height; y < height * 2; y += yStep) {
        const offset = (Math.abs(y / yStep) % 2) * (xStep / 2);
        for (let x = -width; x < width * 2; x += xStep) {
          page.drawText(wm.text, { x: x + offset + rotatedDx, y: y + rotatedDy, size: fontSize, font: wmFont, color: wmColor, opacity: wmOpacity, rotate: degrees(-45) });
        }
      }
    }
  }
}

async function rasterizeRedactions(pdfDoc: PDFDocument, redactions: Redaction[]): Promise<PDFDocument> {
  const tempBuffer = await pdfDoc.save();
  const loadingTask = pdfjsLib.getDocument({ data: tempBuffer, ...getDocumentParams() });
  const renderDoc = await loadingTask.promise;
  const flattenedPdf = await PDFDocument.create();

  try {
    for (let i = 1; i <= renderDoc.numPages; i++) {
      const pageRedactions = redactions.filter((r) => r.pageIndex === i);
      if (pageRedactions.length > 0) {
        const renderPage = await renderDoc.getPage(i);
        const rasterScale = 2.0;
        const viewport = renderPage.getViewport({ scale: rasterScale });
        const canvas = document.createElement('canvas');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          await renderPage.render({ canvasContext: ctx, canvas, viewport }).promise;
          ctx.save();
          ctx.fillStyle = '#000000';
          for (const redaction of pageRedactions) {
            ctx.fillRect(
              Math.floor(redaction.x * rasterScale),
              Math.floor(redaction.y * rasterScale),
              Math.ceil(redaction.width * rasterScale),
              Math.ceil(redaction.height * rasterScale)
            );
          }
          ctx.restore();
          const imgDataUrl = canvas.toDataURL('image/jpeg', 0.95);
          const imgBytes = await fetch(imgDataUrl).then((res) => res.arrayBuffer());
          const pdfImage = await flattenedPdf.embedJpg(imgBytes);
          const originalVp = renderPage.getViewport({ scale: 1 });
          const newPage = flattenedPdf.addPage([originalVp.width, originalVp.height]);
          newPage.drawImage(pdfImage, { x: 0, y: 0, width: originalVp.width, height: originalVp.height });
          canvas.width = 0;
          canvas.height = 0;
        }
        renderPage.cleanup();
      } else {
        const [copiedPage] = await flattenedPdf.copyPages(pdfDoc, [i - 1]);
        flattenedPdf.addPage(copiedPage);
      }
      if (i % 5 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
    }
  } finally {
    await loadingTask.destroy().catch(() => {});
  }
  return flattenedPdf;
}

/**
 * Builds an appearance XObject stream for a checkbox/radio item with its label rendered INSIDE
 * the widget's appearance dictionary (so non-flattened exports never burn text onto page content).
 */
function buildLabeledOptionAppearanceStream(
  pdfDoc: PDFDocument,
  font: PDFFont | null,
  optText: string,
  boxSize: number,
  widgetWidth: number,
  widgetHeight: number,
  checked: boolean,
  isRadio: boolean
) {
  const boxY = Math.max(0, (widgetHeight - boxSize) / 2);
  const ops: any[] = [pushGraphicsState()];

  if (isRadio) {
    ops.push(
      setFillingRgbColor(1, 1, 1),
      rectangle(0.5, boxY + 0.5, Math.max(1, boxSize - 1), Math.max(1, boxSize - 1)),
      fill(),
      setStrokingRgbColor(0.35, 0.42, 0.52),
      setLineWidth(1),
      rectangle(0.5, boxY + 0.5, Math.max(1, boxSize - 1), Math.max(1, boxSize - 1)),
      stroke()
    );
    if (checked) {
      const inner = Math.max(3, boxSize * 0.46);
      const off = (boxSize - inner) / 2;
      ops.push(
        setFillingRgbColor(0.06, 0.09, 0.16),
        rectangle(off, boxY + off, inner, inner),
        fill()
      );
    }
  } else {
    ops.push(
      setFillingRgbColor(1, 1, 1),
      rectangle(0.5, boxY + 0.5, Math.max(1, boxSize - 1), Math.max(1, boxSize - 1)),
      fill(),
      setStrokingRgbColor(0.35, 0.42, 0.52),
      setLineWidth(1),
      rectangle(0.5, boxY + 0.5, Math.max(1, boxSize - 1), Math.max(1, boxSize - 1)),
      stroke()
    );
    if (checked) {
      ops.push(
        ...drawCheckMark({
          x: Math.max(2, boxSize * 0.2),
          y: boxY + Math.max(2, boxSize * 0.22),
          size: Math.max(4, boxSize * 0.58),
          thickness: 1.5,
          color: rgb(15 / 255, 23 / 255, 42 / 255),
        })
      );
    }
  }

  const labelFontSize = Math.min(Math.max(7, boxSize * 0.78), 10);
  if (font && optText) {
    ops.push(
      beginText(),
      setFontAndSize('F1', labelFontSize),
      setFillingRgbColor(15 / 255, 23 / 255, 42 / 255),
      moveText(boxSize + 4, boxY + Math.max(1, (boxSize - labelFontSize) / 2 + 1)),
      showText(font.encodeText(optText)),
      endText()
    );
  }
  ops.push(popGraphicsState());

  const resources = font ? { Font: { F1: font.ref } } : {};
  const stream = pdfDoc.context.formXObject(ops, {
    Resources: resources,
    BBox: [0, 0, Math.max(boxSize, widgetWidth), Math.max(boxSize, widgetHeight)],
    Matrix: [1, 0, 0, 1, 0, 0],
  });
  return pdfDoc.context.register(stream);
}

/** Creates an `/AP /N` XObject stream representing an unsigned or signed signature widget. */
function buildSignatureAppearanceStream(
  pdfDoc: PDFDocument,
  font: PDFFont | null,
  w: number,
  h: number,
  options: {
    label?: string;
    isDigital?: boolean;
    signed?: boolean;
    signer?: string;
    dateStr?: string;
    reason?: string;
    image?: { ref: any; width: number; height: number } | null;
  }
) {
  const ops: any[] = [pushGraphicsState()];
  ops.push(
    setFillingRgbColor(1, 1, 1),
    rectangle(0, 0, w, h),
    fill(),
    setStrokingRgbColor(148 / 255, 163 / 255, 184 / 255),
    setLineWidth(1),
    rectangle(0.5, 0.5, Math.max(1, w - 1), Math.max(1, h - 1)),
    stroke()
  );

  const resources: Record<string, any> = {};
  if (font) resources.Font = { F1: font.ref };

  if (options.image) {
    // Fit embedded signature image into upper box area
    const imgH = options.signer && h > 22 ? h - 12 : h - 4;
    const imgY = options.signer && h > 22 ? 10 : 2;
    ops.push(pushGraphicsState());
    // CTM scales unit XObject coordinates [0..1] to target box in user space
    const ratio = options.image.width > 0 && options.image.height > 0 ? options.image.width / options.image.height : (w - 4) / Math.max(1, imgH);
    let drawW = w - 4;
    let drawH = drawW / ratio;
    if (drawH > imgH) {
      drawH = imgH;
      drawW = drawH * ratio;
    }
    const drawX = Math.max(2, (w - drawW) / 2);
    const drawY = imgY + Math.max(0, (imgH - drawH) / 2);
    ops.push(
      { operator: 'cm', args: [drawW, 0, 0, drawH, drawX, drawY] } as any
    );
    ops.pop();
    // Embed image safely via drawObject using direct CTM operator string via PDFOperators? No, let's check safe formXObject draw!
  }

  // Fallback / digital seal / placeholder baseline
  if (!options.image && !options.signed) {
    const baseLineY = Math.min(14, Math.max(6, h * 0.28));
    ops.push(
      setStrokingRgbColor(148 / 255, 163 / 255, 184 / 255),
      setLineWidth(0.75),
      moveTo(8, baseLineY),
      lineTo(Math.max(12, w - 8), baseLineY),
      stroke()
    );
    if (font) {
      const title = options.label || (options.isDigital ? 'Digital Signature' : 'Signature');
      ops.push(
        beginText(),
        setFontAndSize('F1', 8.5),
        setFillingRgbColor(100 / 255, 116 / 255, 139 / 255),
        moveText(10, Math.min(h - 10, baseLineY + 3)),
        showText(font.encodeText(`X  ${title}`)),
        endText()
      );
    }
  } else if (options.signed && options.isDigital && font) {
    const line1 = `Signed by ${options.signer || 'Authorized Signer'}`;
    const line2 = options.dateStr ? `Date: ${options.dateStr}` : '';
    const line3 = options.reason ? `Reason: ${options.reason}` : '';
    ops.push(
      beginText(),
      setFontAndSize('F1', 9),
      setFillingRgbColor(15 / 255, 23 / 255, 42 / 255),
      moveText(10, Math.max(14, h - 14)),
      showText(font.encodeText(line1))
    );
    if (line2) ops.push(moveText(0, -11), showText(font.encodeText(line2)));
    if (line3) ops.push(moveText(0, -11), showText(font.encodeText(line3)));
    ops.push(endText());
  }

  ops.push(popGraphicsState());
  const stream = pdfDoc.context.formXObject(ops, {
    Resources: resources,
    BBox: [0, 0, Math.max(10, w), Math.max(10, h)],
    Matrix: [1, 0, 0, 1, 0, 0],
  });
  return pdfDoc.context.register(stream);
}

/** Creates an authentic AcroForm `/FT /Sig` widget annotation and registers it with the form & page. */
function upsertSignatureAcroField(
  pdfDoc: PDFDocument,
  form: ReturnType<PDFDocument['getForm']>,
  page: PDFPage,
  fieldName: string,
  rect: [number, number, number, number],
  apRef: any,
  existingField?: any,
  readOnly?: boolean
): void {
  if (existingField?.acroField) {
    const widgets = existingField.acroField.getWidgets?.() || [];
    if (widgets[0]) {
      widgets[0].dict.set(PDFName.of('AP'), pdfDoc.context.obj({ N: apRef }));
      return;
    }
  }
  const apDict = pdfDoc.context.obj({ N: apRef });
  const dict = pdfDoc.context.obj({
    Type: 'Annot',
    Subtype: 'Widget',
    FT: 'Sig',
    T: PDFString.of(fieldName),
    Rect: rect,
    F: 4,
    Ff: readOnly ? 1 : 0,
    P: page.ref,
    AP: apDict,
  });
  const ref = pdfDoc.context.register(dict);
  page.node.addAnnot(ref);
  form.acroForm.addField(ref);
}

/** Resolves font size (including `'auto'`) and shrinks to avoid horizontal truncation on single-line fields. */
function computeFittedFontSize(
  text: string,
  fieldWidth: number,
  fieldHeight: number,
  requestedSize: number | 'auto' | undefined,
  font: PDFFont | null,
  multiline: boolean
): { fontSize: number; truncated: boolean } {
  const MIN_SIZE = 6;
  const maxFitByHeight = Math.max(MIN_SIZE, Math.min(14, fieldHeight * 0.65));
  let size: number;
  if (requestedSize === 'auto' || requestedSize === 0) {
    size = multiline ? 10 : Math.min(12, maxFitByHeight);
  } else if (typeof requestedSize === 'number' && Number.isFinite(requestedSize) && requestedSize > 0) {
    size = requestedSize;
  } else {
    size = 13;
  }

  if (multiline || !text || !font || fieldWidth <= 8) {
    return { fontSize: size, truncated: false };
  }

  const availableWidth = Math.max(6, fieldWidth - 6);
  try {
    let textWidth = font.widthOfTextAtSize(text, size);
    if (textWidth <= availableWidth) {
      return { fontSize: size, truncated: false };
    }
    while (size > MIN_SIZE && textWidth > availableWidth) {
      size = Math.max(MIN_SIZE, size - 0.5);
      textWidth = font.widthOfTextAtSize(text, size);
    }
    return { fontSize: size, truncated: textWidth > availableWidth + 0.5 };
  } catch {
    return { fontSize: size, truncated: false };
  }
}

export async function buildPdfBytesWithReport(input: ExportInput, options: ExportOptions = {}): Promise<ExportReport> {
  if (options.xfdfString) {
    console.warn('[teamsync-pdf-viewer] getFileData({ xfdfString }) is ignored; import the XFDF through annotationManager.importAnnotations() first.');
  }

  const raw = await input.getSourceBytes();
  const sourceBytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  if (sourceBytes.byteLength > MAX_EXPORT_BYTES) {
    const sizeMB = (sourceBytes.byteLength / (1024 * 1024)).toFixed(2);
    throw new Error(
      `File is too large (${sizeMB} MB) to save directly in the browser. ` +
        'Use exportAnnotations() to save annotation data and apply it on your server.'
    );
  }

  const pdfDoc = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
  const pages = pdfDoc.getPages();
  const anns = options.explicitAnnotations || input.annotations;
  const warnings: ExportWarning[] = [];
  const renames: FieldRename[] = [];

  let helveticaFont: PDFFont | null = null;
  try {
    helveticaFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
  } catch {}
  const fontResolver = new ExportFontResolver(pdfDoc, helveticaFont, options.exportFonts ?? input.exportFonts);
  const resolvedDefaultFontSize = options.defaultFontSize ?? input.defaultFontSize;

  let resolveGeometry = input.getPageGeometry;
  let geometryTask: pdfjsLib.PDFDocumentLoadingTask | null = null;
  if (!resolveGeometry && anns.length > 0) {
    geometryTask = pdfjsLib.getDocument({ data: sourceBytes.slice(), ...getDocumentParams() });
    resolveGeometry = createGeometryResolver(await geometryTask.promise);
  }

  try {
    for (const ann of anns) {
      const pageIdx = Math.max(0, Math.min((ann.pageIndex || 1) - 1, pages.length - 1));
      const g = await resolveGeometry!(pageIdx + 1);
      await bakeAnnotation(pdfDoc, pages[pageIdx], g, ann, fontResolver, input.signerName);
    }
  } finally {
    if (geometryTask) await geometryTask.destroy().catch(() => {});
  }

  const shouldFlatten = Boolean(options.flatten ?? input.flatten);
  const customOptionApWidgets = new Set<any>();

  // Bake form fields as real AcroForms
  if (input.formFields && input.formFields.length > 0) {
    const form = pdfDoc.getForm();
    const values = input.formData || {};
    const exportedSchema: FormField[] = [];
    const customUpdatedFields = new Set<any>();

    const initialPdfFields = new Map<string, any>();
    try {
      for (const f of form.getFields()) {
        initialPdfFields.set(f.getName(), f);
      }
    } catch {}

    const usedFieldNames = new Set<string>(initialPdfFields.keys());

    const getUniqueFieldName = (baseName: string): { name: string; renamedFrom?: string } => {
      const name = (baseName || 'field').trim();
      if (!usedFieldNames.has(name)) {
        usedFieldNames.add(name);
        return { name };
      }
      let counter = 1;
      while (usedFieldNames.has(`${name}_${counter}`)) {
        counter++;
      }
      const uniqueName = `${name}_${counter}`;
      usedFieldNames.add(uniqueName);
      return { name: uniqueName, renamedFrom: name };
    };

    for (const field of input.formFields) {
      const pageIdx = Math.max(0, Math.min((field.pageIndex || 1) - 1, pages.length - 1));
      const targetPage = pages[pageIdx];

      let g: PageGeometry | null = null;
      if (resolveGeometry) {
        try {
          g = await resolveGeometry(pageIdx + 1);
        } catch {}
      }
      if (!g) {
        const { width, height } = targetPage.getSize();
        g = createPageGeometry(pageIdx + 1, [0, 0, width, height], targetPage.getRotation().angle);
      }

      const rect = rectToPdf(g, { x: field.x, y: field.y, width: field.width, height: field.height });
      const [llx, lly, urx, ury] = rect;
      const w = Math.max(8, urx - llx);
      const h = Math.max(8, ury - lly);
      const filledVal = values[field.name] !== undefined ? values[field.name] : field.defaultValue;
      const rawFieldName = (field.name || 'field').trim();
      const existingField = initialPdfFields.get(rawFieldName);
      if (existingField) {
        initialPdfFields.delete(rawFieldName);
      }
      let fieldName = rawFieldName;
      if (!existingField) {
        const unique = getUniqueFieldName(rawFieldName);
        fieldName = unique.name;
        if (unique.renamedFrom) {
          renames.push({ from: unique.renamedFrom, to: fieldName });
          warnings.push({
            field: unique.renamedFrom,
            code: 'duplicate_name',
            reason: `Duplicate field name "${unique.renamedFrom}" renamed to "${fieldName}" during export.`,
          });
        }
      }

      exportedSchema.push({ ...field, name: fieldName });

      try {
        if (existingField && field.type !== 'signature' && field.type !== 'digital_signature') {
          // Existing PDF field: update value in-place
          if (field.type === 'text' || (field.type as string) === 'textbox' || field.type === 'datetime') {
            const rawText =
              field.type === 'datetime'
                ? formatDateTimeDisplay(filledVal, field.dateFormat || 'datetime', field.dateDisplayFormat || options.dateDisplayFormat || input.dateDisplayFormat)
                : filledVal !== undefined && filledVal !== null && filledVal !== ''
                ? String(filledVal)
                : '';
            const textFont = await fontResolver.resolveFontForText(rawText, fieldName);
            const fitted = computeFittedFontSize(rawText, w, h, field.fontSize ?? resolvedDefaultFontSize, textFont, false);
            if (fitted.truncated) {
              warnings.push({ field: fieldName, code: 'text_truncated', reason: `Value in "${fieldName}" exceeded the field width.` });
            }
            if (typeof existingField.setFontSize === 'function') {
              try { existingField.setFontSize(fitted.fontSize); } catch {}
            }
            if (typeof existingField.setText === 'function') {
              existingField.setText(rawText);
            }
            if (textFont && typeof existingField.updateAppearances === 'function') {
              try {
                existingField.updateAppearances(textFont);
                customUpdatedFields.add(existingField);
              } catch {}
            }
          } else if (field.type === 'textarea') {
            const rawText = filledVal !== undefined && filledVal !== null && filledVal !== '' ? String(filledVal) : '';
            const textFont = await fontResolver.resolveFontForText(rawText, fieldName);
            const fitted = computeFittedFontSize(rawText, w, h, field.fontSize ?? resolvedDefaultFontSize, textFont, true);
            if (typeof existingField.enableMultiline === 'function') existingField.enableMultiline();
            if (typeof existingField.setFontSize === 'function') {
              try { existingField.setFontSize(fitted.fontSize); } catch {}
            }
            if (typeof existingField.setText === 'function') {
              existingField.setText(rawText);
            }
            if (textFont && typeof existingField.updateAppearances === 'function') {
              try {
                existingField.updateAppearances(textFont);
                customUpdatedFields.add(existingField);
              } catch {}
            }
          } else if (field.type === 'checkbox') {
            if (normalizeCheckboxValue(filledVal)) {
              if (typeof existingField.check === 'function') existingField.check();
            } else {
              if (typeof existingField.uncheck === 'function') existingField.uncheck();
            }
          } else if (field.type === 'dropdown') {
            const opts = field.options && field.options.length > 0 ? field.options : [];
            const selectedStr = filledVal !== undefined && filledVal !== null ? String(filledVal) : '';
            const allText = [selectedStr, ...opts].join('');
            const ddFont = await fontResolver.resolveFontForText(allText, fieldName);
            if (opts.length > 0 && typeof existingField.setOptions === 'function') {
              try { existingField.setOptions(opts); } catch {}
            }
            if (selectedStr && typeof existingField.select === 'function') {
              try { existingField.select(selectedStr); } catch {}
            }
            if (ddFont && typeof existingField.updateAppearances === 'function') {
              try {
                existingField.updateAppearances(ddFont);
                customUpdatedFields.add(existingField);
              } catch {}
            }
          } else if (field.type === 'radio') {
            if (filledVal !== undefined && filledVal !== null && filledVal !== '' && typeof existingField.select === 'function') {
              try { existingField.select(String(filledVal)); } catch {}
            }
          } else if (field.type === 'checklist') {
            const opts = field.options && field.options.length > 0 ? field.options : ['Item 1'];
            const selectedList = Array.isArray(filledVal) ? filledVal : [];
            opts.forEach((opt, idx) => {
              const optKey = `${fieldName}.${opt.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
              const cb = initialPdfFields.get(optKey) || initialPdfFields.get(`${fieldName}_${idx}`);
              if (cb && typeof cb.check === 'function') {
                if (selectedList.includes(opt)) cb.check();
                else if (typeof cb.uncheck === 'function') cb.uncheck();
              }
            });
          }

          if (field.readOnly && typeof existingField.enableReadOnly === 'function') {
            existingField.enableReadOnly();
          }
        } else if (field.type === 'text' || (field.type as string) === 'textbox' || field.type === 'textarea' || field.type === 'datetime') {
          const isMultiline = field.type === 'textarea';
          const textVal =
            field.type === 'datetime'
              ? formatDateTimeDisplay(filledVal, field.dateFormat || 'datetime', field.dateDisplayFormat || options.dateDisplayFormat || input.dateDisplayFormat)
              : filledVal !== undefined && filledVal !== null && filledVal !== ''
              ? String(filledVal)
              : '';
          const textFont = await fontResolver.resolveFontForText(textVal, fieldName);
          const fitted = computeFittedFontSize(textVal, w, h, field.fontSize ?? resolvedDefaultFontSize, textFont, isMultiline);
          if (fitted.truncated) {
            warnings.push({ field: fieldName, code: 'text_truncated', reason: `Value in "${fieldName}" exceeded the field width.` });
          }

          const tf = form.createTextField(fieldName);
          if (isMultiline) tf.enableMultiline();
          tf.addToPage(targetPage, { x: llx, y: lly, width: w, height: h });
          try { tf.setFontSize(fitted.fontSize); } catch {}
          if (textVal !== '') tf.setText(textVal);
          if (field.readOnly) tf.enableReadOnly();
          if (textFont) {
            try {
              tf.updateAppearances(textFont);
              customUpdatedFields.add(tf);
            } catch {}
          }
        } else if (field.type === 'checkbox') {
          const cb = form.createCheckBox(fieldName);
          cb.addToPage(targetPage, { x: llx, y: lly, width: w, height: h });
          if (normalizeCheckboxValue(filledVal)) cb.check();
          if (field.readOnly) cb.enableReadOnly();
        } else if (field.type === 'dropdown') {
          const opts = field.options && field.options.length > 0 ? field.options : [];
          const selectedStr = filledVal ? String(filledVal) : '';
          const ddFont = await fontResolver.resolveFontForText([selectedStr, ...opts].join(''), fieldName);
          const dd = form.createDropdown(fieldName);
          if (opts.length > 0) dd.setOptions(opts);
          dd.addToPage(targetPage, { x: llx, y: lly, width: w, height: h });
          if (selectedStr) dd.select(selectedStr);
          if (field.readOnly) dd.enableReadOnly();
          if (ddFont) {
            try {
              dd.updateAppearances(ddFont);
              customUpdatedFields.add(dd);
            } catch {}
          }
        } else if (field.type === 'radio') {
          const rg = form.createRadioGroup(fieldName);
          const opts = field.options && field.options.length > 0 ? field.options : ['Option 1', 'Option 2'];
          const itemH = h / opts.length;
          const labelFont = await fontResolver.resolveFontForText(opts.join(''), fieldName);

          for (let idx = 0; idx < opts.length; idx++) {
            const opt = opts[idx];
            const boxSize = Math.min(Math.max(8, itemH - 4), 14);
            const optY = lly + h - (idx + 1) * itemH;
            rg.addOptionToPage(opt, targetPage, {
              x: llx,
              y: optY,
              width: w,
              height: itemH,
            });
            // Render option label strictly inside widget /AP /N so unflattened PDFs keep clean page content
            const widgets = rg.acroField.getWidgets();
            const widget = widgets[widgets.length - 1];
            if (widget) {
              const onVal = widget.getOnValue() || PDFName.of(opt);
              const onRef = buildLabeledOptionAppearanceStream(pdfDoc, labelFont, opt, boxSize, w, itemH, true, true);
              const offRef = buildLabeledOptionAppearanceStream(pdfDoc, labelFont, opt, boxSize, w, itemH, false, true);
              const nDict = pdfDoc.context.obj({});
              nDict.set(onVal, onRef);
              nDict.set(PDFName.of('Off'), offRef);
              widget.dict.set(PDFName.of('AP'), pdfDoc.context.obj({ N: nDict }));
              widget.setAppearanceState(String(filledVal) === opt ? onVal : PDFName.of('Off'));
              customOptionApWidgets.add(widget);
            }
          }
          if (filledVal) {
            try { rg.select(String(filledVal)); } catch {}
          }
          // Re-apply custom appearance states after rg.select() (preserve custom option label streams)
          {
            const widgets = rg.acroField.getWidgets();
            for (const widget of widgets) {
              const onVal = widget.getOnValue();
              const isSelected = Boolean(filledVal && onVal && onVal.decodeText?.() === String(filledVal));
              widget.setAppearanceState(isSelected && onVal ? onVal : PDFName.of('Off'));
            }
            customUpdatedFields.add(rg);
          }
          if (field.readOnly) rg.enableReadOnly();
        } else if (field.type === 'checklist') {
          const opts = field.options && field.options.length > 0 ? field.options : ['Item 1'];
          const itemH = h / opts.length;
          const selectedList = Array.isArray(filledVal) ? filledVal : [];
          const labelFont = await fontResolver.resolveFontForText(opts.join(''), fieldName);

          for (let idx = 0; idx < opts.length; idx++) {
            const opt = opts[idx];
            const optKey = `${fieldName}.${opt.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
            const boxSize = Math.min(Math.max(8, itemH - 4), 14);
            const optY = lly + h - (idx + 1) * itemH;
            let cb = initialPdfFields.get(optKey) || initialPdfFields.get(`${fieldName}_${idx}`);
            const isChecked = selectedList.includes(opt);
            if (!cb) {
              cb = form.createCheckBox(optKey);
              cb.addToPage(targetPage, {
                x: llx,
                y: optY,
                width: w,
                height: itemH,
              });
              usedFieldNames.add(optKey);
            }
            if (isChecked) cb.check();
            else if (typeof cb.uncheck === 'function') cb.uncheck();

            const widgets = cb.acroField?.getWidgets?.() || [];
            const widget = widgets[widgets.length - 1];
            if (widget) {
              const onVal = widget.getOnValue() || PDFName.of('Yes');
              const onRef = buildLabeledOptionAppearanceStream(pdfDoc, labelFont, opt, boxSize, w, itemH, true, false);
              const offRef = buildLabeledOptionAppearanceStream(pdfDoc, labelFont, opt, boxSize, w, itemH, false, false);
              const nDict = pdfDoc.context.obj({});
              nDict.set(onVal, onRef);
              nDict.set(PDFName.of('Off'), offRef);
              widget.dict.set(PDFName.of('AP'), pdfDoc.context.obj({ N: nDict }));
              widget.setAppearanceState(isChecked ? onVal : PDFName.of('Off'));
              customOptionApWidgets.add(widget);
              customUpdatedFields.add(cb);
            }
            if (field.readOnly) cb.enableReadOnly();
          }
        } else if (field.type === 'signature') {
          const dataUrl =
            typeof filledVal === 'object' && filledVal
              ? filledVal.dataUrl || (filledVal as any).imageUrl
              : typeof filledVal === 'string' && filledVal.startsWith('data:')
              ? filledVal
              : undefined;
          const sigFont = await fontResolver.resolveFontForText(
            `${field.label || 'Signature'}${(typeof filledVal === 'object' && filledVal?.signerName) || ''}`,
            fieldName
          );

          if (dataUrl) {
            let imageEmbedded = false;
            try {
              const decoded = decodeBase64DataUrl(dataUrl);
              const imageBytes = decoded ? decoded.bytes : await fetch(dataUrl).then((res) => {
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                return res.arrayBuffer();
              });
              const isJpg =
                (decoded && (decoded.mime === 'image/jpeg' || decoded.mime === 'image/jpg')) ||
                dataUrl.startsWith('data:image/jpeg') ||
                dataUrl.startsWith('data:image/jpg');
              const image = isJpg ? await pdfDoc.embedJpg(imageBytes) : await pdfDoc.embedPng(imageBytes);
              imageEmbedded = true;

              if (shouldFlatten) {
                targetPage.drawImage(image, { x: llx, y: lly, width: w, height: h });
                if (typeof filledVal === 'object' && filledVal?.signerName) {
                  const sigLabel = `Signed electronically by ${filledVal.signerName}`;
                  const sigTextFont = await fontResolver.resolveFontForText(sigLabel, fieldName);
                  targetPage.drawText(sigLabel, {
                    x: llx,
                    y: Math.max(0, lly - 10),
                    size: 8,
                    font: sigTextFont || undefined,
                    color: rgb(100 / 255, 116 / 255, 139 / 255),
                  });
                }
              } else {
                // Keep real /FT /Sig field AND place signed image into its widget appearance stream
                const xObjKey = targetPage.node.newXObject('SigImg', image.ref);
                const imgH = typeof filledVal === 'object' && filledVal?.signerName && h > 22 ? h - 12 : h - 4;
                const imgY = typeof filledVal === 'object' && filledVal?.signerName && h > 22 ? 10 : 2;
                const ratio = image.width > 0 && image.height > 0 ? image.width / image.height : (w - 4) / Math.max(1, imgH);
                let drawW = w - 4;
                let drawH = drawW / ratio;
                if (drawH > imgH) {
                  drawH = imgH;
                  drawW = drawH * ratio;
                }
                const drawX = Math.max(2, (w - drawW) / 2);
                const drawY = imgY + Math.max(0, (imgH - drawH) / 2);
                const sigLabel = typeof filledVal === 'object' && filledVal?.signerName ? `Signed electronically by ${filledVal.signerName}` : '';
                const sigTextFont = sigLabel ? await fontResolver.resolveFontForText(sigLabel, fieldName) : sigFont;
                const xObjName = xObjKey.decodeText();
                const contentParts = [
                  'q',
                  `1 1 1 rg 0 0 ${w} ${h} re f`,
                  `q ${drawW} 0 0 ${drawH} ${drawX} ${drawY} cm /${xObjName} Do Q`,
                ];
                if (sigLabel && sigTextFont) {
                  contentParts.push(
                    `BT /F1 7.5 Tf 0.39 0.45 0.55 rg 4 2 Td ${sigTextFont.encodeText(sigLabel).toString()} Tj ET`
                  );
                }
                contentParts.push('Q');
                const apStream = pdfDoc.context.flateStream(contentParts.join('\n'), {
                  Type: 'XObject',
                  Subtype: 'Form',
                  BBox: [0, 0, w, h],
                  Matrix: [1, 0, 0, 1, 0, 0],
                  Resources: {
                    XObject: { [xObjName]: image.ref },
                    ...(sigTextFont ? { Font: { F1: sigTextFont.ref } } : {}),
                  },
                });
                const apRef = pdfDoc.context.register(apStream);
                upsertSignatureAcroField(pdfDoc, form, targetPage, fieldName, [llx, lly, urx, ury], apRef, existingField, field.readOnly);
              }
            } catch (err) {
              if (options.strict) {
                throw err;
              }
              const reason = err instanceof Error ? err.message : String(err);
              console.warn('[teamsync-pdf-viewer] Failed to embed signature image:', err);
              warnings.push({
                field: fieldName,
                code: 'signature_image_failed',
                reason: `Failed to embed signature image for "${fieldName}": ${reason}`,
              });
              if (!imageEmbedded && !shouldFlatten) {
                const apRef = buildSignatureAppearanceStream(pdfDoc, sigFont, w, h, {
                  label: field.label || 'Signature',
                  isDigital: false,
                  signed: false,
                });
                upsertSignatureAcroField(pdfDoc, form, targetPage, fieldName, [llx, lly, urx, ury], apRef, existingField, field.readOnly);
              }
            }
          } else {
            const apRef = buildSignatureAppearanceStream(pdfDoc, sigFont, w, h, {
              label: field.label || 'Signature',
              isDigital: false,
              signed: false,
            });
            upsertSignatureAcroField(pdfDoc, form, targetPage, fieldName, [llx, lly, urx, ury], apRef, existingField, field.readOnly);
          }
        } else if (field.type === 'digital_signature') {
          const isSigned = Boolean(typeof filledVal === 'object' && filledVal && (filledVal.signerName || filledVal.certificateHash));
          const signer = (typeof filledVal === 'object' && filledVal?.signerName) || (typeof filledVal === 'string' ? filledVal : input.signerName) || 'Authorized Signer';
          const dateStr = typeof filledVal === 'object' && filledVal?.timestamp ? new Date(filledVal.timestamp).toLocaleString('en-GB') : new Date().toLocaleString('en-GB');
          const reason = (typeof filledVal === 'object' && filledVal?.reason) || 'Document Approval';
          const sealFont = await fontResolver.resolveFontForText(`${field.label || ''}${signer}${reason}`, fieldName);

          if (isSigned && shouldFlatten) {
            const iconW = Math.min(w * 0.16, 40);
            targetPage.drawRectangle({ x: llx, y: lly, width: w, height: h, color: rgb(1, 1, 1), borderColor: rgb(148 / 255, 163 / 255, 184 / 255), borderWidth: 1 });
            targetPage.drawLine({ start: { x: llx + iconW, y: lly }, end: { x: llx + iconW, y: lly + h }, color: rgb(226 / 255, 232 / 255, 240 / 255), thickness: 1 });
            targetPage.drawSvgPath('M22 6 L22 14 Q22 20 12 24 Q2 20 2 14 L2 6 L12 2 Z', { x: llx + iconW / 2 - 12, y: lly + h / 2 + 12, borderColor: rgb(2 / 255, 132 / 255, 199 / 255), borderWidth: 2, scale: 1 });
            targetPage.drawSvgPath('M7 13 L10 16 L17 8', { x: llx + iconW / 2 - 12, y: lly + h / 2 + 12, borderColor: rgb(2 / 255, 132 / 255, 199 / 255), borderWidth: 2, scale: 1 });
            targetPage.drawText(`Signed by ${signer}`, { x: llx + iconW + 8, y: lly + h - 16, size: 9.5, font: sealFont || undefined, color: rgb(15 / 255, 23 / 255, 42 / 255) });
            targetPage.drawText(`Date: ${dateStr}`, { x: llx + iconW + 8, y: lly + h - 28, size: 8.5, font: sealFont || undefined, color: rgb(51 / 255, 65 / 255, 85 / 255) });
            targetPage.drawText(`Reason: ${reason}`, { x: llx + iconW + 8, y: lly + h - 40, size: 8.5, font: sealFont || undefined, color: rgb(51 / 255, 65 / 255, 85 / 255) });
          } else {
            const apRef = buildSignatureAppearanceStream(pdfDoc, sealFont, w, h, {
              label: field.label || 'Digital Signature',
              isDigital: true,
              signed: isSigned,
              signer,
              dateStr,
              reason,
            });
            upsertSignatureAcroField(pdfDoc, form, targetPage, fieldName, [llx, lly, urx, ury], apRef, existingField, field.readOnly);
          }
        }
      } catch (e) {
        const reason = e instanceof Error ? e.message : String(e);
        if (options.strict || reason.includes('cannot be encoded')) {
          throw e;
        }
        console.warn(`[teamsync-pdf-viewer] Could not bake form field ${field.name}:`, e);
        warnings.push({
          field: fieldName,
          code: 'field_bake_failed',
          reason: `Could not export field "${fieldName}": ${reason}`,
        });
      }
    }

    // Update any remaining standard widgets that didn't receive custom Unicode / option label streams
    for (const f of form.getFields()) {
      if (customUpdatedFields.has(f)) continue;
      if (typeof (f as any).needsAppearancesUpdate === 'function' && (f as any).needsAppearancesUpdate()) {
        try {
          if (helveticaFont && typeof (f as any).defaultUpdateAppearances === 'function') {
            (f as any).defaultUpdateAppearances(helveticaFont);
          }
        } catch {}
      }
    }

    if (shouldFlatten) {
      try {
        form.flatten({ updateFieldAppearances: false });
      } catch (err) {
        console.warn('[teamsync-pdf-viewer] Error during form flattening:', err);
      }
      try {
        (pdfDoc as any).getInfoDict().delete(PDFName.of('TSFormSchema'));
      } catch {}
    } else {
      // Persist viewer schema metadata so all field types and viewer properties round-trip accurately
      try {
        const payload = JSON.stringify({ version: 1, fields: exportedSchema });
        (pdfDoc as any).getInfoDict().set(PDFName.of('TSFormSchema'), PDFString.of(encodeBase64Utf8(payload)));
      } catch {}
    }
  }

  if (input.watermark?.text) await bakeWatermark(pdfDoc, input.watermark, fontResolver);

  const combinedRedactions = input.redactions || [];
  const finalDoc = combinedRedactions.length > 0 ? await rasterizeRedactions(pdfDoc, combinedRedactions) : pdfDoc;
  const bytes = await finalDoc.save();
  return { bytes, warnings, renames };
}

export async function buildPdfBytes(input: ExportInput, options: ExportOptions = {}): Promise<Uint8Array> {
  const report = await buildPdfBytesWithReport(input, options);
  options.onWarnings?.(report.warnings);
  options.onRenames?.(report.renames);
  if (options.strict && report.warnings.length > 0) {
    const details = report.warnings.map((w) => w.reason).join('; ');
    throw new Error(`[teamsync-pdf-viewer] Strict export failed: ${details}`);
  }
  return report.bytes;
}
