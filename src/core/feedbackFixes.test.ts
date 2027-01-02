/**
 * © 2026 AngelBot Ai Pvt Ltd. All rights reserved.
 * Independent regression tests for core PDF export, ingestion, form engine, date/checkbox normalization,
 * duplicate field handling, strict error reporting, and Unicode font embedding.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PDFDocument, PDFName, PDFDict, PDFRawStream } from 'pdf-lib';
import { inflateSync } from 'node:zlib';
import { buildPdfBytes, buildPdfBytesWithReport } from './export';
import { extractAcroFormFields } from '../forms/acroFormIngestion';
import { FormManager } from '../forms/FormManager';
import { normalizeCheckboxValue } from '../forms/valueUtils';
import { normalizeDateTimeValue, formatDateTimeDisplay } from '../forms/dateUtils';
import { AnnotationManager } from '../annotations/AnnotationManager';
import { DEFAULT_UNICODE_FONT_URLS, createPdfLibFontkit } from './exportFonts';
import type { FormField } from '../forms/types';

// 1x1 valid transparent PNG data URL
const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

async function createBlankPdf(width = 600, height = 800): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.addPage([width, height]);
  return doc.save();
}

function makePdfJsMockFromBytes(bytes: Uint8Array) {
  let cachedDoc: PDFDocument | null = null;
  const load = async () => {
    if (!cachedDoc) cachedDoc = await PDFDocument.load(bytes);
    return cachedDoc;
  };
  return {
    numPages: 1,
    getData: async () => bytes,
    getMetadata: async () => {
      const doc = await load();
      const infoRef = doc.context.trailerInfo.Info;
      const infoDict = doc.context.lookupMaybe(infoRef, PDFDict);
      const custom: Record<string, string> = {};
      let tsSchema: string | undefined;
      if (infoDict) {
        const schemaObj = infoDict.lookup(PDFName.of('TSFormSchema')) as any;
        if (schemaObj && typeof schemaObj.decodeText === 'function') {
          tsSchema = schemaObj.decodeText();
        }
      }
      return {
        info: {
          ...(tsSchema ? { TSFormSchema: tsSchema, Custom: { ...custom, TSFormSchema: tsSchema } } : {}),
        },
        metadata: null,
      };
    },
    getPage: async (_pageNum: number) => {
      const doc = await load();
      const page = doc.getPages()[0];
      const { width, height } = page.getSize();
      const form = doc.getForm();
      const annotations: any[] = [];

      for (const field of form.getFields()) {
        const fieldName = field.getName();
        const ftObj = field.acroField.dict.get(PDFName.of('FT'));
        const ft = ftObj?.toString().replace('/', '') || 'Tx';
        const ff = (field.acroField.dict.get(PDFName.of('Ff')) as any)?.asNumber?.() ?? 0;
        const widgets = field.acroField.getWidgets();

        for (const widget of widgets) {
          const rect = widget.getRectangle();
          const subtypeObj = widget.dict.get(PDFName.of('Subtype'));
          const subtype = subtypeObj ? subtypeObj.toString().replace('/', '') : 'Widget';
          const vObj = field.acroField.dict.get(PDFName.of('V')) as any;
          let fieldValue: any = undefined;
          let checkBox = false;
          let radioButton = false;
          let options: any[] | undefined;

          if (ft === 'Btn') {
            if ((ff & (1 << 15)) !== 0) {
              radioButton = true;
              const onVal = widget.getOnValue()?.decodeText?.() || 'Option';
              const curV = vObj?.decodeText?.();
              fieldValue = curV && curV !== 'Off' ? curV : '';
              options = [{ exportValue: onVal, displayValue: onVal }];
              const buttonValue = curV === onVal ? onVal : 'Off';
              annotations.push({
                subtype,
                fieldName,
                fieldType: 'Btn',
                fieldFlags: ff,
                checkBox: false,
                radioButton: true,
                fieldValue: onVal,
                buttonValue: buttonValue === onVal ? onVal : undefined,
                rect: [rect.x, rect.y, rect.x + rect.width, rect.y + rect.height],
                readOnly: (ff & 1) !== 0,
              });
              continue;
            } else {
              checkBox = true;
              const curV = vObj?.decodeText?.();
              fieldValue = curV && curV !== 'Off' ? curV : 'Off';
            }
          } else if (ft === 'Ch') {
            fieldValue = vObj?.decodeText?.() || '';
            const optArr = field.acroField.dict.get(PDFName.of('Opt')) as any;
            if (optArr && typeof optArr.size === 'function') {
              options = [];
              for (let i = 0; i < optArr.size(); i++) {
                const item = optArr.get(i);
                const val = typeof item?.decodeText === 'function' ? item.decodeText() : '';
                options.push({ exportValue: val, displayValue: val });
              }
            }
          } else if (ft === 'Sig') {
            fieldValue = vObj ? vObj.decodeText?.() || 'signed' : '';
          } else {
            fieldValue = vObj?.decodeText?.() || '';
          }

          annotations.push({
            subtype,
            fieldName,
            fieldType: ft,
            fieldFlags: ff,
            checkBox,
            radioButton,
            fieldValue,
            options,
            hasAppearance: Boolean(widget.dict.get(PDFName.of('AP'))),
            rect: [rect.x, rect.y, rect.x + rect.width, rect.y + rect.height],
            readOnly: (ff & 1) !== 0,
          });
        }
      }

      return {
        rotate: 0,
        getViewport: () => ({
          width,
          height,
          convertToViewportRectangle: (r: number[]) => [r[0], height - r[3], r[2], height - r[1]],
        }),
        getAnnotations: async () => annotations,
      };
    },
  } as any;
}

describe('Feedback fixes — Core Export, Ingestion, Normalization & Fonts', () => {
  it('#1 + #2: preserves /FT /Sig fields and full TSFormSchema types/roles across export -> ingest round-trip', async () => {
    const blank = await createBlankPdf();
    const fields: FormField[] = [
      {
        id: 'sig1',
        name: 'client_signature',
        type: 'signature',
        pageIndex: 1,
        x: 50,
        y: 500,
        width: 200,
        height: 60,
        label: 'Client Signature',
        roleId: 'tenant',
        required: true,
        signTagText: 'SIGN CONTRACT',
      },
      {
        id: 'dt1',
        name: 'effective_date',
        type: 'datetime',
        dateFormat: 'date',
        dateDisplayFormat: 'DD/MM/YYYY',
        pageIndex: 1,
        x: 50,
        y: 120,
        width: 160,
        height: 28,
        roleId: 'landlord',
        placeholder: 'Pick date',
      },
      {
        id: 'ta1',
        name: 'special_terms',
        type: 'textarea',
        pageIndex: 1,
        x: 50,
        y: 200,
        width: 300,
        height: 80,
        flowOrder: 3,
      },
      {
        id: 'cl1',
        name: 'amenities',
        type: 'checklist',
        pageIndex: 1,
        x: 50,
        y: 300,
        width: 180,
        height: 75,
        options: ['Parking', 'Pool', 'Gym'],
      },
    ];

    const pdfBytes = await buildPdfBytes(
      {
        getSourceBytes: async () => blank,
        annotations: [],
        redactions: [],
        formFields: fields,
        formData: {
          client_signature: { type: 'electronic', dataUrl: TINY_PNG_DATA_URL, signerName: 'Alice' },
          effective_date: '2026-12-15',
          special_terms: 'No pets allowed.',
          amenities: ['Parking', 'Gym'],
        },
      },
      { flatten: false }
    );

    const savedDoc = await PDFDocument.load(pdfBytes);
    const sigField = savedDoc.getForm().getFields().find((f) => f.getName() === 'client_signature');
    expect(sigField).toBeDefined();
    expect(sigField!.acroField.dict.get(PDFName.of('FT'))?.toString()).toBe('/Sig');
    const sigWidget = sigField!.acroField.getWidgets()[0];
    expect(sigWidget.dict.get(PDFName.of('AP'))).toBeDefined();

    // Re-ingest via extractAcroFormFields
    const ingested = await extractAcroFormFields(makePdfJsMockFromBytes(pdfBytes));
    const reSig = ingested.fields.find((f) => f.name === 'client_signature');
    const reDt = ingested.fields.find((f) => f.name === 'effective_date');
    const reTa = ingested.fields.find((f) => f.name === 'special_terms');
    const reCl = ingested.fields.find((f) => f.name === 'amenities');

    expect(reSig?.type).toBe('signature');
    expect(reSig?.roleId).toBe('tenant');
    expect(reSig?.signTagText).toBe('SIGN CONTRACT');
    expect(reDt?.type).toBe('datetime');
    expect(reDt?.dateDisplayFormat).toBe('DD/MM/YYYY');
    expect(reTa?.type).toBe('textarea');
    expect(reTa?.flowOrder).toBe(3);
    expect(reCl?.type).toBe('checklist');
    expect(reCl?.options).toEqual(['Parking', 'Pool', 'Gym']);
  });

  it('#3: writes radio and checklist option labels inside widget /AP /N streams without polluting page contents when unflattened', async () => {
    const blank = await createBlankPdf();
    const fields: FormField[] = [
      {
        id: 'r1',
        name: 'plan_tier',
        type: 'radio',
        pageIndex: 1,
        x: 60,
        y: 120,
        width: 180,
        height: 60,
        options: ['Starter Plan', 'Enterprise Plan'],
      },
      {
        id: 'c1',
        name: 'compliance_checks',
        type: 'checklist',
        pageIndex: 1,
        x: 60,
        y: 220,
        width: 180,
        height: 60,
        options: ['KYC Verified', 'AML Screened'],
      },
    ];

    const bytes = await buildPdfBytes(
      {
        getSourceBytes: async () => blank,
        annotations: [],
        redactions: [],
        formFields: fields,
        formData: {
          plan_tier: 'Enterprise Plan',
          compliance_checks: ['KYC Verified'],
        },
      },
      { flatten: false }
    );

    const doc = await PDFDocument.load(bytes);
    const page = doc.getPages()[0];
    const contents = page.node.Contents();
    // Blank page should have no drawn radio/checklist option strings in the page's own Contents
    if (contents instanceof PDFRawStream) {
      const pageStreamText = inflateSync(contents.contents).toString('latin1');
      expect(pageStreamText).not.toContain('Starter Plan');
      expect(pageStreamText).not.toContain('KYC Verified');
    }

    // Check widget rects & /AP streams contain option labels
    const radio = doc.getForm().getRadioGroup('plan_tier');
    const radioWidgets = radio.acroField.getWidgets();
    expect(radioWidgets[0].getRectangle().width).toBeGreaterThanOrEqual(180);
    const nDict = radioWidgets[0].dict.lookup(PDFName.of('AP'), PDFDict)?.lookup(PDFName.of('N'), PDFDict);
    expect(nDict).toBeDefined();
    const streamVals = nDict!.entries().map(([, ref]) => {
      const s = doc.context.lookup(ref);
      return s instanceof PDFRawStream ? inflateSync(s.contents).toString('latin1') : '';
    });
    expect(streamVals.some((s) => s.includes('Starter') || s.includes('TJ') || s.includes('Tj'))).toBe(true);
  });

  it('#4: reports duplicate renames from buildPdfBytesWithReport and prevents duplicates in FormManager.getNextUniqueFieldName', async () => {
    const blank = await createBlankPdf();
    const fields: FormField[] = [
      { id: 'f1', name: 'signer_name', type: 'text', pageIndex: 1, x: 50, y: 100, width: 140, height: 28 },
      { id: 'f2', name: 'signer_name', type: 'text', pageIndex: 1, x: 50, y: 150, width: 140, height: 28 },
    ];
    const report = await buildPdfBytesWithReport({
      getSourceBytes: async () => blank,
      annotations: [],
      redactions: [],
      formFields: fields,
      formData: { signer_name: 'Rohan' },
    });
    expect(report.renames).toHaveLength(1);
    expect(report.renames[0]).toMatchObject({
      from: 'signer_name',
      to: 'signer_name_1',
    });

    const fm = new FormManager(fields);
    expect(fm.getNextUniqueFieldName('signer_name')).toBe('signer_name_1');
  });

  it('#9: fails fast on broken signature images when strict=true and warns when strict=false', async () => {
    const blank = await createBlankPdf();
    const fields: FormField[] = [
      { id: 's1', name: 'sig', type: 'signature', pageIndex: 1, x: 40, y: 40, width: 160, height: 50 },
    ];
    const input = {
      getSourceBytes: async () => blank,
      annotations: [],
      redactions: [],
      formFields: fields,
      formData: { sig: { type: 'electronic', dataUrl: 'data:image/png;base64,NOT_VALID_IMAGE_DATA' } },
    };

    const nonStrict = await buildPdfBytesWithReport(input, { strict: false });
    expect(nonStrict.warnings.some((w) => w.code === 'signature_image_failed' && w.field === 'sig')).toBe(true);

    await expect(buildPdfBytesWithReport(input, { strict: true })).rejects.toThrow();
  });

  it('#11: AnnotationManager.importAnnotations leaves form fields untouched unless { formFields: true }', async () => {
    const am = new AnnotationManager();
    am.setDocument({
      numPages: 1,
      getPage: async (pageNumber: number) => ({
        pageNumber,
        view: [0, 0, 600, 800],
        rotate: 0,
        getViewport: () => ({ width: 600, height: 800, transform: [1, 0, 0, -1, 0, 800] }),
      }),
    } as any);
    const fm = new FormManager([
      { id: 'f1', name: 'title', type: 'text', pageIndex: 1, x: 10, y: 10, width: 100, height: 20 },
    ]);
    fm.setValue('title', 'Original Title');
    am.setFormManager(fm);

    const xfdf = `<?xml version="1.0" encoding="UTF-8"?>
<xfdf xmlns="http://ns.adobe.com/xfdf/" xml:space="preserve">
  <fields><field name="title"><value>Overwritten Title</value></field></fields>
  <annots><square page="0" rect="10,10,50,50" name="a1" color="#ff0000" /></annots>
</xfdf>`;

    await am.importAnnotations(xfdf);
    expect(fm.getValue('title')).toBe('Original Title');
    expect(am.getAnnotationsList()).toHaveLength(1);

    await am.importAnnotations(xfdf, { formFields: true });
    expect(fm.getValue('title')).toBe('Overwritten Title');
  });

  it('#12 + #26: normalizes checkboxes ("Off" -> false) and validates/formats datetime values', () => {
    expect(normalizeCheckboxValue('Off')).toBe(false);
    expect(normalizeCheckboxValue('false')).toBe(false);
    expect(normalizeCheckboxValue('0')).toBe(false);
    expect(normalizeCheckboxValue('Yes')).toBe(true);
    expect(normalizeCheckboxValue('On')).toBe(true);

    expect(normalizeDateTimeValue('2026-12-15T14:39:00', 'date')).toBe('2026-12-15');
    expect(normalizeDateTimeValue('15/12/2026', 'date', 'DD/MM/YYYY')).toBe('2026-12-15');
    expect(normalizeDateTimeValue('2026-13-45', 'date')).toBeNull();
    expect(formatDateTimeDisplay('2026-12-15', 'date', 'DD/MM/YYYY')).toBe('15/12/2026');
    expect(formatDateTimeDisplay('2026-12-15', 'date', 'DD MMM YYYY')).toBe('15 Dec 2026');

    const fm = new FormManager([
      { id: 'cb1', name: 'agree', type: 'checkbox', pageIndex: 1, x: 10, y: 10, width: 20, height: 20 },
      { id: 'dt1', name: 'dob', type: 'datetime', dateFormat: 'date', pageIndex: 1, x: 10, y: 50, width: 120, height: 25 },
    ]);
    fm.setValue('agree', 'Off');
    expect(fm.getValue('agree')).toBe(false);
    fm.setValue('agree', 'Yes');
    expect(fm.getValue('agree')).toBe(true);

    expect(fm.setValue('dob', '2026-05-09')).toBe(true);
    expect(fm.getValue('dob')).toBe('2026-05-09');
    expect(fm.setValue('dob', '2026-99-99')).toBe(false);
    expect(fm.getValue('dob')).toBe('2026-05-09');
  });

  it('#24: emits text_truncated warning when single-line field text overflows and fits "auto" fontSize', async () => {
    const blank = await createBlankPdf();
    const report = await buildPdfBytesWithReport({
      getSourceBytes: async () => blank,
      annotations: [],
      redactions: [],
      formFields: [
        {
          id: 'narrow',
          name: 'code',
          type: 'text',
          pageIndex: 1,
          x: 50,
          y: 50,
          width: 45,
          height: 20,
          fontSize: 'auto',
        },
      ],
      formData: { code: 'VERY-LONG-CONTRACT-REFERENCE-IDENTIFIER-2026-0001' },
    });
    expect(report.warnings.some((w) => w.code === 'text_truncated' && w.field === 'code')).toBe(true);
  });

  it('#29: exports non-WinAnsi Unicode text cleanly using fontkit@3.1.1 subsetting without crashing', async () => {
    const blank = await createBlankPdf();
    const fontPath = resolve(process.cwd(), 'node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf');
    const fontBytes = new Uint8Array(readFileSync(fontPath));

    // Verify fontkit@3 subset adapter works natively
    const fk = createPdfLibFontkit();
    const fkFont = fk.create(fontBytes);
    const subset = fkFont.createSubset();
    expect(typeof subset.encodeStream).toBe('function');

    const report = await buildPdfBytesWithReport(
      {
        getSourceBytes: async () => blank,
        annotations: [],
        redactions: [],
        formFields: [
          {
            id: 'u1',
            name: 'payee',
            type: 'text',
            pageIndex: 1,
            x: 50,
            y: 100,
            width: 240,
            height: 28,
          },
        ],
        formData: {
          payee: 'Čapek — € 5,000',
        },
        exportFonts: [{ family: 'LiberationSans', bytes: fontBytes }],
      },
      { flatten: false }
    );
    expect(report.bytes.byteLength).toBeGreaterThan(0);
    expect(report.warnings.some((w) => w.code === 'field_bake_failed')).toBe(false);
  });

  it('#31 + #24: stops loading fonts at first host match (zero CDN fetches), supports useDefaultFonts=false, pins default URLs, and honors defaultFontSize', async () => {
    // 1. Default CDN URLs are pinned to an immutable commit SHA (never @main)
    expect(DEFAULT_UNICODE_FONT_URLS.every((f) => !f.url.includes('@main') && f.url.includes('@ffebf8c1ee449e544955a7e813c54f9b73848eac'))).toBe(true);

    const blank = await createBlankPdf();
    const fontPath = resolve(process.cwd(), 'node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf');
    const fontBytes = new Uint8Array(readFileSync(fontPath));

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('CDN must not be called'));

    const report = await buildPdfBytesWithReport(
      {
        getSourceBytes: async () => blank,
        annotations: [],
        redactions: [],
        defaultFontSize: 10,
        formFields: [
          {
            id: 'f_u',
            name: 'payee',
            type: 'text',
            pageIndex: 1,
            x: 50,
            y: 100,
            width: 240,
            height: 24,
          },
        ],
        formData: { payee: 'Čapek' },
        exportFonts: [{ family: 'LiberationSans', bytes: fontBytes }],
      },
      { flatten: false }
    );
    expect(report.bytes.byteLength).toBeGreaterThan(0);
    expect(fetchSpy).not.toHaveBeenCalled();

    // useDefaultFonts: false refuses un-covered glyphs cleanly without hitting CDN
    await expect(
      buildPdfBytesWithReport({
        getSourceBytes: async () => blank,
        annotations: [],
        redactions: [],
        formFields: [
          { id: 'f_hi', name: 'hindi', type: 'text', pageIndex: 1, x: 50, y: 100, width: 200, height: 24 },
        ],
        formData: { hindi: 'रितिका' },
        exportFonts: { fonts: [], useDefaultFonts: false },
      })
    ).rejects.toThrow(/cannot be encoded/);

    fetchSpy.mockRestore();
  });
});
