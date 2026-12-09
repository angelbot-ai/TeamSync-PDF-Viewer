// @vitest-environment node
/**
 * © 2026 AngelBot Ai Pvt Ltd. All rights reserved.
 * Real pdf.js: what formMode 'static' relies on (2.5.0). In static mode the viewer draws no field overlay, so a
 * filled field shows only if the page itself paints it. pdf.js paints a widget's own appearance stream (/AP) on the
 * canvas with its default render mode (AnnotationMode.ENABLE, what PageRenderer uses), and paints nothing for a
 * widget without one when the form does not ask for appearances to be generated (NeedAppearances false).
 *
 * The PDF is built like teamsync-signing-service builds an approved record: values written into text fields WITH
 * an appearance stream, NeedAppearances false, fields marked read-only.
 */

import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { PDFBool, PDFDocument, PDFName, StandardFonts } from 'pdf-lib';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);

async function recordPdf(opts: { withAppearance: boolean }): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([612, 792]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const form = pdf.getForm();
  const field = form.createTextField('approvedBy_p1');
  field.setText('Erik Holm');
  field.addToPage(page, { x: 40, y: 700, width: 200, height: 18, font });
  field.enableReadOnly();
  if (!opts.withAppearance) {
    for (const widget of field.acroField.getWidgets()) widget.dict.delete(PDFName.of('AP'));
  }
  form.acroForm.dict.set(PDFName.of('NeedAppearances'), PDFBool.False);
  return pdf.save({ updateFieldAppearances: opts.withAppearance });
}

async function open(data: Uint8Array) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')).href;
  const task = pdfjs.getDocument({ data, isEvalSupported: false });
  return { pdfjs, doc: await task.promise, close: () => task.destroy() };
}

/** Ids of the annotations the canvas render paints, for the given annotation mode. */
async function paintedAnnotations(pdfjs: any, page: any, annotationMode?: number): Promise<string[]> {
  return Object.keys(await paintedAnnotationText(pdfjs, page, annotationMode));
}

/** The text each painted annotation draws (its showText glyphs, between beginAnnotation and endAnnotation). */
async function paintedAnnotationText(pdfjs: any, page: any, annotationMode?: number): Promise<Record<string, string>> {
  const ops = await page.getOperatorList(annotationMode === undefined ? {} : { annotationMode });
  const text: Record<string, string> = {};
  let current: string | null = null;
  ops.fnArray.forEach((fn: number, i: number) => {
    const args = ops.argsArray[i];
    if (fn === pdfjs.OPS.beginAnnotation) text[(current = String(args[0]))] = '';
    else if (fn === pdfjs.OPS.endAnnotation) current = null;
    else if (current !== null && fn === pdfjs.OPS.showText) {
      for (const glyph of args[0] as unknown[]) {
        if (glyph && typeof glyph === 'object' && 'unicode' in glyph) text[current] += (glyph as { unicode: string }).unicode;
      }
    }
  });
  return text;
}

describe('static form premise (real pdf.js)', () => {
  it('a filled read-only field WITH an appearance stream is painted by the default render', async () => {
    const { pdfjs, doc, close } = await open(await recordPdf({ withAppearance: true }));
    try {
      const page = await doc.getPage(1);
      const widgets = (await page.getAnnotations()).filter((a: any) => a.subtype === 'Widget');
      expect(widgets).toHaveLength(1);
      expect(widgets[0]).toMatchObject({ fieldName: 'approvedBy_p1', fieldValue: 'Erik Holm', hasAppearance: true, readOnly: true });

      // The default render (no annotationMode given, as PageRenderer calls it) is AnnotationMode.ENABLE: it paints
      // the widget's appearance stream, value included, on the page canvas.
      expect(await paintedAnnotationText(pdfjs, page)).toEqual({ [widgets[0].id]: 'Erik Holm' });
      expect(await paintedAnnotations(pdfjs, page, pdfjs.AnnotationMode.ENABLE)).toEqual([widgets[0].id]);
      // DISABLE would paint no annotations at all: the assertion above is about the field, not a stray op.
      expect(await paintedAnnotations(pdfjs, page, pdfjs.AnnotationMode.DISABLE)).toEqual([]);
    } finally {
      await close();
    }
  });

  it('a filled field WITHOUT an appearance stream (NeedAppearances false) is not painted', async () => {
    const { pdfjs, doc, close } = await open(await recordPdf({ withAppearance: false }));
    try {
      const page = await doc.getPage(1);
      const widgets = (await page.getAnnotations()).filter((a: any) => a.subtype === 'Widget');
      expect(widgets).toHaveLength(1);
      expect(widgets[0]).toMatchObject({ fieldValue: 'Erik Holm', hasAppearance: false });
      expect(await paintedAnnotations(pdfjs, page)).toEqual([]);
    } finally {
      await close();
    }
  });
});
