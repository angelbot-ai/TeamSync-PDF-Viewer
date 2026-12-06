/**
 * © 2026 AngelBot Ai Pvt Ltd. All rights reserved.
 * acroFormIngestion — detects and extracts pre-existing AcroForm / Widget annotations
 * from loaded PDF documents into interactive FormField models (F12, Item 8).
 */

import type { FormField, FormDataRecord } from './types';
import { generateSecureId } from '../annotations/ids';
import { rectFromPdf, type GeometryResolver, type PageGeometry } from '../annotations/geometry';

export interface AcroFormIngestionOptions {
  /** Page number currently in view to prioritize scanning outward from (default: 1) */
  viewportPage?: number;
  /** Number of pages to scan per idle slice (default: 6) */
  sliceSize?: number;
  /** Optional cancellation checker */
  isCancelled?: () => boolean;
}

export async function extractAcroFormFields(
  pdfDoc: any,
  resolver?: GeometryResolver,
  options?: AcroFormIngestionOptions
): Promise<{ fields: FormField[]; values: FormDataRecord }> {
  const fields: FormField[] = [];
  const values: FormDataRecord = {};
  if (!pdfDoc) return { fields, values };

  let candidatePages: Set<number> | null = null;
  // Kept for the sealed-signature check: pdf.js files every field object under its full name.
  let fieldObjectsSeen: unknown = null;

  // Item 8a: Cheaply check if the document catalog has an /AcroForm entry
  if (typeof pdfDoc.getFieldObjects === 'function') {
    try {
      const fieldObjects = await pdfDoc.getFieldObjects();
      fieldObjectsSeen = fieldObjects;
      // null / undefined means catalog has no /AcroForm dictionary — 0 page reads needed!
      if (fieldObjects === null || fieldObjects === undefined) {
        return { fields, values };
      }

      let hasEntries = false;
      candidatePages = new Set<number>();

      if (fieldObjects instanceof Map) {
        hasEntries = fieldObjects.size > 0;
        for (const items of fieldObjects.values()) {
          if (Array.isArray(items)) {
            for (const item of items) {
              if (typeof item?.page === 'number' && item.page >= 0) {
                candidatePages.add(item.page + 1);
              }
            }
          }
        }
      } else if (typeof fieldObjects === 'object') {
        const entries = Object.values(fieldObjects);
        hasEntries = entries.length > 0;
        for (const items of entries) {
          if (Array.isArray(items as any[])) {
            for (const item of items as any[]) {
              if (typeof item?.page === 'number' && item.page >= 0) {
                candidatePages.add(item.page + 1);
              }
            }
          }
        }
      }

      // If getFieldObjects resolved with an empty map/object or no page widgets
      if (!hasEntries || candidatePages.size === 0) {
        return { fields, values };
      }
    } catch (err) {
      console.warn('[teamsync-pdf-viewer] doc.getFieldObjects() check failed, falling back to page scan:', err);
      candidatePages = null;
    }
  }

  if (typeof pdfDoc.getPage !== 'function') {
    return { fields, values };
  }

  const numPages = pdfDoc.numPages || 1;
  const viewportPage = Math.max(1, Math.min(numPages, options?.viewportPage ?? 1));
  const sliceSize = Math.max(1, options?.sliceSize ?? 6);

  let pagesToScan: number[];
  if (candidatePages !== null) {
    pagesToScan = Array.from(candidatePages).filter((p) => p >= 1 && p <= numPages);
  } else {
    pagesToScan = [];
    for (let p = 1; p <= numPages; p++) {
      pagesToScan.push(p);
    }
  }

  // Sort candidate pages viewport-outward so visible pages resolve first
  pagesToScan.sort((a, b) => {
    const distA = Math.abs(a - viewportPage);
    const distB = Math.abs(b - viewportPage);
    if (distA !== distB) return distA - distB;
    return a - b;
  });

  const seenFieldNames = new Set<string>();

  const yieldIdle = (): Promise<void> => {
    return new Promise((resolve) => {
      if (typeof requestIdleCallback !== 'undefined') {
        requestIdleCallback(() => resolve(), { timeout: 100 });
      } else {
        setTimeout(resolve, 0);
      }
    });
  };

  for (let i = 0; i < pagesToScan.length; i += sliceSize) {
    if (options?.isCancelled?.()) break;

    // Yield to the event loop between slices after the first slice
    if (i > 0) {
      await yieldIdle();
      if (options?.isCancelled?.()) break;
    }

    const slice = pagesToScan.slice(i, i + sliceSize);
    for (const pageNum of slice) {
      if (options?.isCancelled?.()) break;
      try {
        const page = await pdfDoc.getPage(pageNum);
        if (options?.isCancelled?.()) break;
        const viewport = page.getViewport({ scale: 1 });
        const annotations = await page.getAnnotations({ intent: 'display' });
        let g: PageGeometry | null = null;
        if (resolver) {
          try {
            g = await resolver(pageNum);
          } catch {}
        }

        for (const a of annotations) {
          if (a.subtype !== 'Widget' || !a.rect || a.rect.length !== 4) continue;
          const name = (a.fieldName || a.id || `field_${pageNum}_${fields.length + 1}`).trim();
          if (seenFieldNames.has(name)) continue;
          seenFieldNames.add(name);

          let x = a.rect[0];
          let width = Math.max(10, a.rect[2] - a.rect[0]);
          let height = Math.max(10, a.rect[3] - a.rect[1]);
          let y = viewport.height - a.rect[3];

          if (g) {
            try {
              const unrot = rectFromPdf(g, a.rect);
              x = unrot.x;
              y = unrot.y;
              width = unrot.width;
              height = unrot.height;
            } catch {}
          }

          let type: FormField['type'] = 'text';
          if (a.fieldType === 'Btn') {
            if (a.radioButton) {
              type = 'radio';
            } else {
              type = 'checkbox';
            }
          } else if (a.fieldType === 'Ch') {
            type = 'dropdown';
          } else if (a.fieldType === 'Sig') {
            type = 'signature';
          } else if (a.fieldType === 'Tx') {
            type = a.multiLine ? 'textarea' : 'text';
          }

          let fieldVal = a.fieldValue !== undefined ? a.fieldValue : a.defaultFieldValue;
          if (type === 'checkbox') {
            fieldVal = Boolean(a.fieldValue === true || a.fieldValue === 'Yes' || a.fieldValue === 'On');
          }

          const fieldOptions = Array.isArray(a.options)
            ? a.options.map((o: any) => (typeof o === 'string' ? o : o.displayValue || o.exportValue))
            : undefined;

          fields.push({
            id: a.id || generateSecureId('field'),
            name,
            type,
            pageIndex: pageNum,
            x: Math.round(x),
            y: Math.round(y),
            width: Math.round(width),
            height: Math.round(height),
            label: a.alternativeText || name,
            required: Boolean(a.required),
            readOnly: Boolean(a.readOnly),
            defaultValue: fieldVal,
            options: fieldOptions,
          });

          if (fieldVal !== undefined && fieldVal !== null && fieldVal !== '') {
            values[name] = fieldVal;
          }
        }
      } catch (err) {
        console.warn(`[teamsync-pdf-viewer] Failed to scan AcroForms on page ${pageNum}:`, err);
      }
    }
  }

  // Only a PDF with a signature field asks pdf.js for its signatures (one worker round trip).
  if (!options?.isCancelled?.() && fields.some((f) => f.type === 'signature')) {
    const sealedRefs = await readSealedSignatureRefs(pdfDoc);
    if (sealedRefs.length > 0) {
      return withoutSealedSignatureFields(fields, values, sealedRefs, fullNamesByRef(fieldObjectsSeen));
    }
  }
  return { fields, values };
}

/**
 * The object refs (pdf.js ids such as "15R") of the PDF's signature fields that already hold a signature (a /V
 * signature dictionary with a sane byte range and contents), from pdf.js `getSignatures()`. pdf.js clears every
 * signature field's value before it reaches the viewer, so this is the only per-field signal. It says the field is
 * filled, not that the signature is valid: nothing here may be shown as "verified". Empty when the PDF has none, or
 * the pdf.js build lacks the call (before 6.x), or the call fails.
 */
async function readSealedSignatureRefs(pdfDoc: any): Promise<string[]> {
  if (typeof pdfDoc?.getSignatures !== 'function') return [];
  try {
    const signatures = await pdfDoc.getSignatures();
    if (!Array.isArray(signatures)) return [];
    // An entry id is "<field ref>:<byte range>"; an inline (unreferenced) field gives "inline", which matches nothing.
    return signatures
      .map((s: any) => (typeof s?.id === 'string' ? s.id.split(':')[0] : ''))
      .filter((ref: string) => ref !== '');
  } catch (err) {
    console.warn('[teamsync-pdf-viewer] doc.getSignatures() failed; signature fields are shown as fillable:', err);
    return [];
  }
}

/**
 * Per field object ref, its full name, from pdf.js `getFieldObjects()`: pdf.js walks the form's field tree and files
 * every field object (a field and each of its widgets) under the field's full name (parent names joined with ".").
 */
function fullNamesByRef(fieldObjects: unknown): Map<string, string> {
  const names = new Map<string, string>();
  const entries: Array<[unknown, unknown]> =
    fieldObjects instanceof Map
      ? Array.from(fieldObjects.entries())
      : fieldObjects && typeof fieldObjects === 'object'
      ? Object.entries(fieldObjects as Record<string, unknown>)
      : [];
  for (const [name, items] of entries) {
    if (typeof name !== 'string' || !Array.isArray(items)) continue;
    for (const item of items) {
      if (typeof item?.id === 'string') names.set(item.id, name.trim());
    }
  }
  return names;
}

/**
 * A signed signature field is part of the signed content, not a field to fill: it is dropped from the form, so it is
 * never offered for signing, never counted as due, and nothing is drawn over the seal (the page renders the seal's
 * own appearance). A form field is dropped when it is the signed field itself (a field that is its own widget, the
 * usual case: same object ref), or when its full name is the signed field's full name as pdf.js resolves it from the
 * signed field's object ref (a field whose widgets are separate objects; widgets carry their field's full name).
 * The viewer never compares partial names (/T), so a different field that merely shares one is not dropped. Only a
 * malformed field tree that makes pdf.js give two fields the same full name (duplicate full names, or /Fields listing
 * a child without its parent) could merge them; ingestion already shows one field per full name.
 */
export function withoutSealedSignatureFields(
  fields: FormField[],
  values: FormDataRecord,
  sealedRefs: string[],
  fullNameByRef: Map<string, string> = new Map()
): { fields: FormField[]; values: FormDataRecord } {
  const refs = new Set(sealedRefs);
  const names = new Set<string>();
  for (const ref of sealedRefs) {
    const name = fullNameByRef.get(ref);
    if (name) names.add(name);
  }
  const drop = new Set(
    fields.filter((f) => f.type === 'signature' && (refs.has(f.id) || names.has(f.name))).map((f) => f.id)
  );
  if (drop.size === 0) return { fields, values };
  const kept = fields.filter((f) => !drop.has(f.id));
  const keptValues: FormDataRecord = { ...values };
  for (const f of fields) {
    if (drop.has(f.id)) delete keptValues[f.name];
  }
  return { fields: kept, values: keptValues };
}
