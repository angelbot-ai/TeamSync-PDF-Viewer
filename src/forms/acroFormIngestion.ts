/**
 * © 2026 AngelBot Ai Pvt Ltd. All rights reserved.
 * acroFormIngestion — detects and extracts pre-existing AcroForm / Widget annotations
 * from loaded PDF documents into interactive FormField models (F12, Item 8), restoring
 * TeamSync round-trip metadata (`TSFormSchema`) when present.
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

function decodeBase64Utf8(b64: string): string | null {
  try {
    const globalBuffer = (globalThis as any).Buffer;
    if (globalBuffer && typeof globalBuffer.from === 'function') {
      return globalBuffer.from(b64, 'base64').toString('utf8');
    }
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

async function readStoredSchema(pdfDoc: any): Promise<FormField[] | null> {
  if (typeof pdfDoc?.getMetadata !== 'function') return null;
  try {
    const meta = await pdfDoc.getMetadata();
    const custom = meta?.info?.Custom;
    const raw =
      custom instanceof Map
        ? custom.get('TSFormSchema')
        : custom && typeof custom === 'object'
        ? custom.TSFormSchema
        : undefined;
    if (typeof raw !== 'string' || !raw.trim()) return null;
    const jsonText = raw.trim().startsWith('{') ? raw : decodeBase64Utf8(raw);
    if (!jsonText) return null;
    const parsed = JSON.parse(jsonText);
    if (parsed && Array.isArray(parsed.fields)) {
      return parsed.fields as FormField[];
    }
  } catch {
    return null;
  }
  return null;
}

export async function extractAcroFormFields(
  pdfDoc: any,
  resolver?: GeometryResolver,
  options?: AcroFormIngestionOptions
): Promise<{ fields: FormField[]; values: FormDataRecord }> {
  const fields: FormField[] = [];
  const values: FormDataRecord = {};
  if (!pdfDoc) return { fields, values };

  const storedSchema = await readStoredSchema(pdfDoc);
  if (options?.isCancelled?.()) return { fields, values };
  const storedByName = new Map<string, FormField>();
  if (storedSchema) {
    for (const sf of storedSchema) {
      if (sf && typeof sf.name === 'string') {
        storedByName.set(sf.name.trim(), sf);
      }
    }
  }

  let candidatePages: Set<number> | null = null;
  // Kept for the sealed-signature check: pdf.js files every field object under its full name.
  let fieldObjectsSeen: unknown = null;

  // Item 8a: Cheaply check if the document catalog has an /AcroForm entry
  if (typeof pdfDoc.getFieldObjects === 'function') {
    try {
      const fieldObjects = await pdfDoc.getFieldObjects();
      if (options?.isCancelled?.()) return { fields, values };
      fieldObjectsSeen = fieldObjects;
      // null / undefined means catalog has no /AcroForm dictionary — 0 page reads needed unless schema exists!
      if ((fieldObjects === null || fieldObjects === undefined) && !storedSchema?.length) {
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
      } else if (fieldObjects && typeof fieldObjects === 'object') {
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

      if (storedSchema?.length) {
        for (const sf of storedSchema) {
          if (typeof sf.pageIndex === 'number' && sf.pageIndex >= 1) {
            candidatePages.add(sf.pageIndex);
          }
        }
        hasEntries = true;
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
  const checklistSelectedByName = new Map<string, Set<string>>();
  const seenChecklistParentNames = new Set<string>();

  const yieldIdle = (): Promise<void> => {
    return new Promise((resolve) => {
      if (typeof requestIdleCallback !== 'undefined') {
        requestIdleCallback(() => resolve(), { timeout: 100 });
      } else {
        setTimeout(resolve, 0);
      }
    });
  };

  // Pre-index checklist children stored in TSFormSchema (`parent.sanitizedOpt` -> `{ parent, optLabel }`)
  const checklistChildLookup = new Map<string, { parent: FormField; optLabel: string }>();
  if (storedSchema) {
    for (const sf of storedSchema) {
      if (sf.type === 'checklist') {
        const opts = sf.options && sf.options.length > 0 ? sf.options : ['Item 1'];
        opts.forEach((opt, idx) => {
          const safeKey = `${sf.name}.${opt.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
          checklistChildLookup.set(safeKey, { parent: sf, optLabel: opt });
          checklistChildLookup.set(`${sf.name}_${idx}`, { parent: sf, optLabel: opt });
        });
      }
    }
  }

  for (let i = 0; i < pagesToScan.length; i += sliceSize) {
    if (options?.isCancelled?.()) break;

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

          // Restore checklist group from individual AcroForm checkboxes using stored TSFormSchema (#2)
          const checklistMatch = checklistChildLookup.get(name);
          if (checklistMatch) {
            const { parent, optLabel } = checklistMatch;
            const isChecked = Boolean(a.fieldValue === true || a.fieldValue === 'Yes' || a.fieldValue === 'On');
            if (!checklistSelectedByName.has(parent.name)) {
              checklistSelectedByName.set(parent.name, new Set());
            }
            if (isChecked) {
              checklistSelectedByName.get(parent.name)!.add(optLabel);
            }
            if (!seenChecklistParentNames.has(parent.name)) {
              seenChecklistParentNames.add(parent.name);
              fields.push({ ...parent });
            }
            continue;
          }

          if (seenFieldNames.has(name)) continue;
          seenFieldNames.add(name);

          const stored = storedByName.get(name);

          let x = a.rect[0];
          let width = Math.max(8, a.rect[2] - a.rect[0]);
          let height = Math.max(8, a.rect[3] - a.rect[1]);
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
            type = a.radioButton ? 'radio' : 'checkbox';
          } else if (a.fieldType === 'Ch') {
            type = 'dropdown';
          } else if (a.fieldType === 'Sig') {
            type = stored?.type === 'digital_signature' || stored?.signatureType === 'digital' ? 'digital_signature' : 'signature';
          } else if (a.fieldType === 'Tx') {
            type = a.multiLine ? 'textarea' : 'text';
          }
          if (stored?.type) {
            type = stored.type;
          }

          let fieldVal = a.fieldValue !== undefined ? a.fieldValue : a.defaultFieldValue;
          if (type === 'checkbox') {
            fieldVal = Boolean(a.fieldValue === true || a.fieldValue === 'Yes' || a.fieldValue === 'On');
          }

          const fieldOptions =
            stored?.options ??
            (Array.isArray(a.options)
              ? a.options.map((o: any) => (typeof o === 'string' ? o : o.displayValue || o.exportValue))
              : undefined);

          const baseField: FormField = {
            id: (type === 'signature' || type === 'digital_signature' ? a.id : stored?.id || a.id) || generateSecureId('field'),
            name,
            type,
            pageIndex: stored?.pageIndex ?? pageNum,
            x: stored ? stored.x : Math.round(x),
            y: stored ? stored.y : Math.round(y),
            width: stored ? stored.width : Math.round(width),
            height: stored ? stored.height : Math.round(height),
            label: stored?.label ?? (a.alternativeText || name),
            required: stored?.required ?? Boolean(a.required),
            readOnly: stored?.readOnly ?? Boolean(a.readOnly),
            defaultValue: fieldVal,
            options: fieldOptions,
          };

          if (stored) {
            if (stored.placeholder !== undefined) baseField.placeholder = stored.placeholder;
            if (stored.flowOrder !== undefined) baseField.flowOrder = stored.flowOrder;
            if (stored.signTagText !== undefined) baseField.signTagText = stored.signTagText;
            if (stored.signatureType !== undefined) baseField.signatureType = stored.signatureType;
            if (stored.roleId !== undefined) baseField.roleId = stored.roleId;
            if (stored.dateFormat !== undefined) baseField.dateFormat = stored.dateFormat;
            if (stored.dateDisplayFormat !== undefined) baseField.dateDisplayFormat = stored.dateDisplayFormat;
            if (stored.lockedReason !== undefined) baseField.lockedReason = stored.lockedReason;
            if (stored.textColor !== undefined) baseField.textColor = stored.textColor;
            if (stored.backgroundColor !== undefined) baseField.backgroundColor = stored.backgroundColor;
            if (stored.borderColor !== undefined) baseField.borderColor = stored.borderColor;
            if (stored.borderWidth !== undefined) baseField.borderWidth = stored.borderWidth;
            if (stored.borderRadius !== undefined) baseField.borderRadius = stored.borderRadius;
            if (stored.fontFamily !== undefined) baseField.fontFamily = stored.fontFamily;
            if (stored.fontSize !== undefined) baseField.fontSize = stored.fontSize;
            if (stored.fontWeight !== undefined) baseField.fontWeight = stored.fontWeight;
            if (stored.fontStyle !== undefined) baseField.fontStyle = stored.fontStyle;
            if (stored.textAlign !== undefined) baseField.textAlign = stored.textAlign;
          }

          fields.push(baseField);

          if (fieldVal !== undefined && fieldVal !== null && fieldVal !== '') {
            values[name] = fieldVal;
          }
        }
      } catch (err) {
        console.warn(`[teamsync-pdf-viewer] Failed to scan AcroForms on page ${pageNum}:`, err);
      }
    }
  }

  for (const [parentName, selectedOpts] of checklistSelectedByName.entries()) {
    if (selectedOpts.size > 0) {
      values[parentName] = Array.from(selectedOpts);
    }
  }

  // Only a PDF with a signature field asks pdf.js for its signatures (one worker round trip).
  if (!options?.isCancelled?.() && fields.some((f) => f.type === 'signature' || f.type === 'digital_signature')) {
    const sealedRefs = await readSealedSignatureRefs(pdfDoc);
    if (sealedRefs.length > 0) {
      return withoutSealedSignatureFields(fields, values, sealedRefs, fullNamesByRef(fieldObjectsSeen));
    }
  }
  return { fields, values };
}

/**
 * The object refs (pdf.js ids such as "15R") of the PDF's signature fields that already hold a signature (a /V
 * signature dictionary with a sane byte range and contents), from pdf.js `getSignatures()`.
 */
async function readSealedSignatureRefs(pdfDoc: any): Promise<string[]> {
  if (typeof pdfDoc?.getSignatures !== 'function') return [];
  try {
    const signatures = await pdfDoc.getSignatures();
    if (!Array.isArray(signatures)) return [];
    return signatures
      .map((s: any) => (typeof s?.id === 'string' ? s.id.split(':')[0] : ''))
      .filter((ref: string) => ref !== '');
  } catch (err) {
    console.warn('[teamsync-pdf-viewer] doc.getSignatures() failed; signature fields are shown as fillable:', err);
    return [];
  }
}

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
 * Drops cryptographically sealed signature fields from interactive form offerings.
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
    fields.filter((f) => (f.type === 'signature' || f.type === 'digital_signature') && (refs.has(f.id) || names.has(f.name))).map((f) => f.id)
  );
  if (drop.size === 0) return { fields, values };
  const kept = fields.filter((f) => !drop.has(f.id));
  const keptValues: FormDataRecord = { ...values };
  for (const f of fields) {
    if (drop.has(f.id)) delete keptValues[f.name];
  }
  return { fields: kept, values: keptValues };
}
