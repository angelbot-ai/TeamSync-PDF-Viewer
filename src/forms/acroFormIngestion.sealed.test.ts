/**
 * © 2026 AngelBot Ai Pvt Ltd. All rights reserved.
 * A signature field that already holds a signature (a sealed PDF) is part of the signed content: it is not a field to
 * fill, so it is not ingested. pdf.js clears every signature field's value; `getSignatures()` is the signal.
 */

import { describe, expect, it, vi } from 'vitest';
import { extractAcroFormFields, withoutSealedSignatureFields } from './acroFormIngestion';
import type { FormField } from './types';

type Widget = { id: string; fieldName: string; fieldType: string; fieldValue?: unknown };

function doc(widgets: Widget[], getSignatures?: () => Promise<unknown>) {
  const fieldMap = new Map<string, Array<{ id: string; page: number }>>();
  for (const w of widgets) fieldMap.set(w.fieldName, [{ id: w.id, page: 0 }]);
  return {
    numPages: 1,
    getFieldObjects: vi.fn().mockResolvedValue(fieldMap),
    getPage: vi.fn().mockResolvedValue({
      getViewport: () => ({ width: 612, height: 792 }),
      getAnnotations: () => widgets.map((w) => ({ subtype: 'Widget', rect: [50, 50, 250, 110], ...w })),
    }),
    ...(getSignatures ? { getSignatures: vi.fn(getSignatures) } : {}),
  };
}

/** What pdf.js getSignatures() returns for a signed field: id "<field ref>:<byte range>", the field's own /T. */
const signed = (ref: string, fieldName: string) => ({ id: `${ref}:0-1000-3000-500`, fieldName, signerName: 'Erik Holm' });

describe('sealed signature fields', () => {
  it('a sealed signature field is not a field to fill; an empty signature field and a text field still are', async () => {
    const pdf = doc(
      [
        { id: '15R', fieldName: 'Signature1', fieldType: 'Sig' },
        { id: '16R', fieldName: 'Signature2', fieldType: 'Sig' },
        { id: '17R', fieldName: 'Remarks', fieldType: 'Tx', fieldValue: 'ok' },
      ],
      async () => [signed('15R', 'Signature1')]
    );

    const { fields, values } = await extractAcroFormFields(pdf);

    expect(fields.map((f) => f.name)).toEqual(['Signature2', 'Remarks']);
    expect(values).toEqual({ Remarks: 'ok' });
  });

  it('the only field sealed (the signed copy of Sign & Approve): no form at all, so nothing is "due"', async () => {
    const pdf = doc([{ id: '15R', fieldName: 'Signature1', fieldType: 'Sig' }], async () => [signed('15R', 'Signature1')]);
    const { fields, values } = await extractAcroFormFields(pdf);
    expect(fields).toEqual([]);
    expect(values).toEqual({});
  });

  it('two signers, both sealed: neither is offered', async () => {
    const pdf = doc(
      [
        { id: '15R', fieldName: 'Signature1', fieldType: 'Sig' },
        { id: '21R', fieldName: 'Signature2', fieldType: 'Sig' },
      ],
      async () => [signed('21R', 'Signature2'), signed('15R', 'Signature1')]
    );
    expect((await extractAcroFormFields(pdf)).fields).toEqual([]);
  });

  it('a PDF without a signature field never asks pdf.js for signatures', async () => {
    const getSignatures = vi.fn(async () => []);
    const pdf = doc([{ id: '17R', fieldName: 'Remarks', fieldType: 'Tx' }], getSignatures);
    await extractAcroFormFields(pdf);
    expect(getSignatures).not.toHaveBeenCalled();
  });

  it('no getSignatures (pdf.js older than 6.2), null, or a failure: signature fields stay as before', async () => {
    const widgets = [{ id: '15R', fieldName: 'Signature1', fieldType: 'Sig' }];
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      for (const pdf of [
        doc(widgets),
        doc(widgets, async () => null),
        doc(widgets, async () => { throw new Error('worker gone'); }),
      ]) {
        expect((await extractAcroFormFields(pdf)).fields.map((f) => f.name)).toEqual(['Signature1']);
      }
    } finally {
      warn.mockRestore();
    }
  });

  it('a cancelled scan does not ask for signatures', async () => {
    const getSignatures = vi.fn(async () => [signed('15R', 'Signature1')]);
    const pdf = doc([{ id: '15R', fieldName: 'Signature1', fieldType: 'Sig' }], getSignatures);
    let calls = 0;
    // Not cancelled while scanning, cancelled by the time the scan is done.
    await extractAcroFormFields(pdf, undefined, { isCancelled: () => ++calls > 3 });
    expect(getSignatures).not.toHaveBeenCalled();
  });
});

describe('withoutSealedSignatureFields', () => {
  const field = (id: string, name: string, type: FormField['type'] = 'signature'): FormField =>
    ({ id, name, type, pageIndex: 1, x: 0, y: 0, width: 10, height: 10 }) as FormField;

  it('a field whose widget is a separate object is matched by its name', () => {
    const fields = [field('30R', 'approval.Signature1'), field('31R', 'Signature2')];
    const out = withoutSealedSignatureFields(fields, {}, [{ ref: '29R', name: 'Signature1' }]);
    expect(out.fields.map((f) => f.name)).toEqual(['Signature2']);
  });

  it('an ambiguous name never hides a field (an unsigned field must stay signable)', () => {
    const fields = [field('30R', 'a.Signature1'), field('31R', 'Signature1')];
    const out = withoutSealedSignatureFields(fields, {}, [{ ref: '29R', name: 'Signature1' }]);
    expect(out.fields).toHaveLength(2);
  });

  it('a non-signature field with the sealed name is never dropped', () => {
    const fields = [field('17R', 'Signature1', 'text')];
    const out = withoutSealedSignatureFields(fields, { Signature1: 'x' }, [{ ref: '15R', name: 'Signature1' }]);
    expect(out.fields).toHaveLength(1);
    expect(out.values).toEqual({ Signature1: 'x' });
  });
});
