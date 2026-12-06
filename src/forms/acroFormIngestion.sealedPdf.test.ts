// @vitest-environment node
/**
 * © 2026 AngelBot Ai Pvt Ltd. All rights reserved.
 * Real pdf.js on real sealed PDFs. The fixtures were sealed the way teamsync-signing-service seals (PDFBox 3
 * `addSignature` with an invisible "Signature1" field, saved incrementally) with a throwaway self-signed test
 * certificate. Before 2.4.1 the seal's field was ingested as a signature still to sign ("1 due").
 */

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { extractAcroFormFields } from './acroFormIngestion';

const require = createRequire(import.meta.url);

async function open(name: string) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')).href;
  const data = new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));
  const task = pdfjs.getDocument({ data, isEvalSupported: false });
  return { doc: await task.promise, close: () => task.destroy() };
}

/** The same document without `getSignatures` (what the viewer saw before): proves the fixture has the field. */
const withoutSignatureCall = (doc: any) => ({
  numPages: doc.numPages,
  getFieldObjects: () => doc.getFieldObjects(),
  getPage: (n: number) => doc.getPage(n),
});

describe('sealed PDFs through real pdf.js', () => {
  it('a PDF sealed by signing-service: the seal is not a field to fill (no form, nothing due)', async () => {
    const { doc, close } = await open('sealed.pdf');
    try {
      const signatures = await doc.getSignatures();
      expect(signatures?.map((s: any) => s.fieldName)).toEqual(['Signature1']);

      expect((await extractAcroFormFields(withoutSignatureCall(doc))).fields.map((f) => f.name)).toEqual(['Signature1']);
      const { fields, values } = await extractAcroFormFields(doc);
      expect(fields).toEqual([]);
      expect(values).toEqual({});
    } finally {
      await close();
    }
  }, 30_000);

  it('sealed once with a second signature field still empty: only the empty field is offered', async () => {
    const { doc, close } = await open('sealed-one-of-two.pdf');
    try {
      expect((await extractAcroFormFields(withoutSignatureCall(doc))).fields.map((f) => f.name).sort())
        .toEqual(['Approver2', 'Signature1']);
      const { fields } = await extractAcroFormFields(doc);
      expect(fields.map((f) => [f.name, f.type])).toEqual([['Approver2', 'signature']]);
    } finally {
      await close();
    }
  }, 30_000);
});
