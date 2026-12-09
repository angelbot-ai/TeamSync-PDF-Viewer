/**
 * © 2026 AngelBot Ai Pvt Ltd. All rights reserved.
 * formMode 'static' (2.5.0): the page as the PDF draws it. No AcroForm ingestion, no field overlay, no filler bar,
 * no Forms tab, no signature index flags, no form fields in an export, and the page's canvas render call is the same
 * as in interactive mode (pdf.js default annotationMode, which paints each field's own appearance). The default stays
 * 'interactive'.
 */
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as pdfjs from 'pdfjs-dist';
import { TeamSyncViewer } from './TeamSyncViewer';
import type { WebViewerInstance } from '../core/ViewerInstance';
import type { FormField } from '../forms/types';
import type { FormMode } from '../core/types';

// @ts-ignore
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const FIELD: FormField = {
  id: 'approvedBy_p1', name: 'approvedBy_p1', type: 'text', pageIndex: 1, x: 40, y: 40, width: 160, height: 18,
};
const SIGNATURE: FormField = {
  id: 'sig_p1', name: 'sig_p1', type: 'signature', pageIndex: 1, x: 40, y: 80, width: 160, height: 40,
};

const extractAcroFormFields = vi.fn(async (_doc: unknown, ..._rest: unknown[]) => ({
  fields: [FIELD],
  values: { approvedBy_p1: 'Erik Holm' },
}));
vi.mock('../forms/acroFormIngestion', () => ({
  extractAcroFormFields: (...args: unknown[]) => extractAcroFormFields(...(args as [unknown])),
}));

// getFileData's input is what matters here; the real bake needs a real PDF.
const buildPdfBytes = vi.fn(async (..._args: unknown[]) => new Uint8Array([1]));
vi.mock('../core/export', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../core/export')>()),
  buildPdfBytes: (...args: unknown[]) => buildPdfBytes(...args),
}));

vi.mock('pdfjs-dist', () => {
  const mockPage = {
    rotate: 0,
    getViewport: vi.fn(() => ({ width: 612, height: 792 })),
    render: vi.fn(() => ({ promise: Promise.resolve() })),
    getTextContent: vi.fn(() => Promise.resolve({ items: [] })),
    getAnnotations: vi.fn(() => Promise.resolve([])),
  };
  // A distinct document object per load, so a test can tell which document had its fields read.
  const newDoc = () => ({
    numPages: 1,
    getPage: vi.fn(() => Promise.resolve(mockPage)),
    getData: vi.fn(() => Promise.resolve(new Uint8Array([1, 2, 3]))),
    destroy: vi.fn(() => Promise.resolve()),
  });
  return {
    GlobalWorkerOptions: { workerSrc: '/pdf.worker.min.mjs' },
    version: '4.10.38',
    PDFWorker: class MockPDFWorker {
      destroyed = false;
      destroy() {
        this.destroyed = true;
      }
    },
    PDFDataRangeTransport: class MockPDFDataRangeTransport {
      length: number;
      initialData: any;
      constructor(length: number, initialData: any) {
        this.length = length;
        this.initialData = initialData;
      }
      onDataRange() {}
      onDataProgressiveRead() {}
      onDataProgressiveDone() {}
      transportReady() {}
      requestDataRange() {}
      abort() {}
    },
    TextLayer: class MockTextLayer {
      render() {
        return Promise.resolve();
      }
      cancel() {}
    },
    getDocument: vi.fn((_params: any) => ({
      promise: Promise.resolve(newDoc()),
      destroy: vi.fn(() => Promise.resolve()),
    })),
    __mockPage: mockPage,
  };
});

const mockPage = (pdfjs as any).__mockPage as { render: ReturnType<typeof vi.fn> };
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 60)); });

interface MountProps {
  doc?: string;
  formMode?: FormMode;
  formFields?: FormField[];
  toolbar?: boolean;
  initialTab?: string;
}

describe('formMode', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;
  let getContextSpy: ReturnType<typeof vi.spyOn>;
  let tabChanges: string[];

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    extractAcroFormFields.mockClear();
    buildPdfBytes.mockClear();
    mockPage.render.mockClear();
    tabChanges = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve({
        status: 206,
        headers: new Headers({ 'Content-Range': 'bytes 0-524287/1000000', 'Content-Type': 'application/pdf' }),
        arrayBuffer: () => Promise.resolve(new ArrayBuffer(100)),
      } as any),
    );
    const ctx = {
      fillStyle: '', fillRect: vi.fn(), drawImage: vi.fn(), save: vi.fn(), restore: vi.fn(), setTransform: vi.fn(),
      fillText: vi.fn(), strokeRect: vi.fn(), beginPath: vi.fn(), translate: vi.fn(), rotate: vi.fn(),
      imageSmoothingEnabled: false, imageSmoothingQuality: 'low',
    };
    getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      ((id: string) => (id === '2d' ? ctx : null)) as any,
    );
  });

  afterEach(async () => {
    if (root) {
      const r = root;
      await act(async () => r.unmount());
      root = null;
    }
    getContextSpy.mockRestore();
    container.remove();
    vi.restoreAllMocks();
  });

  async function mount(props: MountProps) {
    let instance: WebViewerInstance | null = null;
    const r = createRoot(container);
    root = r;
    const render = async (p: MountProps) => {
      await act(async () => {
        r.render(
          <TeamSyncViewer
            initialDoc={p.doc ?? 'https://example.com/doc.pdf'}
            toolbar={p.toolbar ?? true}
            sidebars={false}
            formMode={p.formMode}
            formFields={p.formFields}
            initialTab={p.initialTab}
            onTabChanged={({ tab }) => { tabChanges.push(tab); }}
            onReady={(inst) => { instance = inst; }}
          />,
        );
      });
      await settle();
    };
    await render(props);
    return { instance: () => instance as unknown as WebViewerInstance, rerender: render };
  }

  const fieldLayer = () => container.querySelector('.tspdf-form-field-layer');
  const fieldInput = () => container.querySelector<HTMLInputElement>('#tspdf-field-approvedBy_p1');
  const fillerBar = () => (container.textContent ?? '').includes('Export JSON');
  const signatureFlags = () => container.querySelector('.tspdf-signature-index-flags, .tspdf-sticky-flags-collapsed');
  // Header tabs are plain divs with the tab name as their text.
  const formsTab = () =>
    [...container.querySelectorAll('div')].some((d) => d.textContent === 'Forms' && d.style.cursor === 'pointer');

  it('default (interactive): the fields are read and drawn, with the filler bar and the Forms tab', async () => {
    await mount({});
    expect(extractAcroFormFields).toHaveBeenCalledTimes(1);
    expect(fieldInput()?.value).toBe('Erik Holm');
    expect(fillerBar()).toBe(true);
    expect(formsTab()).toBe(true);
  });

  it('static: nothing is read, no field layer, no filler bar, no Forms tab', async () => {
    await mount({ formMode: 'static' });
    expect(mockPage.render).toHaveBeenCalled(); // the page itself is drawn
    expect(extractAcroFormFields).not.toHaveBeenCalled();
    expect(fieldLayer()).toBeNull();
    expect(fillerBar()).toBe(false);
    expect(formsTab()).toBe(false);
  });

  it('static: the Forms tab asked for through the instance API is refused', async () => {
    const { instance } = await mount({ formMode: 'static' });
    await act(async () => { instance().UI.setActiveTab('Forms'); });
    await settle();
    expect(instance().UI.getActiveTab()).toBe('View');
    expect(tabChanges).not.toContain('Forms');
  });

  // The tab starts as initialTab. Before 2.5.0 a refused initialTab flipped Forms -> View -> Forms ... forever.
  it('static with initialTab "Forms": moves to View once and stays there', async () => {
    const { instance } = await mount({ formMode: 'static', initialTab: 'Forms' });
    await settle();
    expect(instance().UI.getActiveTab()).toBe('View');
    expect(tabChanges).toEqual(['View']);
  });

  it('interactive with initialTab "Forms" still opens on Forms', async () => {
    const { instance } = await mount({ initialTab: 'Forms' });
    expect(instance().UI.getActiveTab()).toBe('Forms');
    expect(tabChanges).toEqual([]);
  });

  it('regression guard: the canvas render call is the same in both modes (no annotationMode: pdf.js default)', async () => {
    await mount({});
    const interactive = mockPage.render.mock.calls.map((c: any[]) => Object.keys(c[0]).sort());
    await act(async () => root?.unmount());
    root = null;
    mockPage.render.mockClear();
    await mount({ formMode: 'static' });
    const statik = mockPage.render.mock.calls.map((c: any[]) => Object.keys(c[0]).sort());
    expect(statik.length).toBeGreaterThan(0);
    expect(statik[0]).toEqual(interactive[0]);
    for (const call of mockPage.render.mock.calls) {
      expect(call[0]).not.toHaveProperty('annotationMode');
    }
  });

  it('host fields: drawn (with signature flags) in interactive mode, not in static mode', async () => {
    await mount({ formFields: [FIELD, SIGNATURE] });
    expect(fieldInput()).not.toBeNull();
    expect(signatureFlags()).not.toBeNull();
    await act(async () => root?.unmount());
    root = null;

    await mount({ formMode: 'static', formFields: [FIELD, SIGNATURE] });
    expect(fieldLayer()).toBeNull();
    expect(fillerBar()).toBe(false);
    expect(signatureFlags()).toBeNull();
  });

  it('export: no form fields are written in static mode; written as before in interactive mode', async () => {
    const { instance, rerender } = await mount({ formMode: 'static', formFields: [FIELD] });
    await instance().getFileData();
    expect(buildPdfBytes).toHaveBeenCalledTimes(1);
    expect(buildPdfBytes.mock.calls[0][0]).toMatchObject({ formFields: [], formData: {} });

    await rerender({ formMode: 'interactive', formFields: [FIELD] });
    await instance().getFileData();
    expect((buildPdfBytes.mock.calls[1][0] as any).formFields.map((f: FormField) => f.name)).toEqual(['approvedBy_p1']);
  });

  it('static, then interactive while the document is open: its fields are read then, once', async () => {
    const { rerender } = await mount({ formMode: 'static' });
    expect(extractAcroFormFields).not.toHaveBeenCalled();
    await rerender({ formMode: 'interactive' });
    expect(extractAcroFormFields).toHaveBeenCalledTimes(1);
    expect(fieldInput()?.value).toBe('Erik Holm');
    expect(fillerBar()).toBe(true);
    await rerender({ formMode: 'interactive' });
    expect(extractAcroFormFields).toHaveBeenCalledTimes(1);
  });

  it('static, then interactive together with another document: only the new document is read', async () => {
    const { rerender, instance } = await mount({ formMode: 'static', doc: 'https://example.com/a.pdf' });
    const docA = instance().getPdfDocument();
    expect(docA).not.toBeNull();
    await rerender({ formMode: 'interactive', doc: 'https://example.com/b.pdf' });
    const docB = instance().getPdfDocument();
    expect(docB).not.toBe(docA);
    expect(extractAcroFormFields.mock.calls.map((c) => c[0])).toEqual([docB]);
  });

  it('interactive, then static: the fields already read stay in the FormManager but are no longer drawn', async () => {
    const { rerender, instance } = await mount({});
    expect(fieldInput()).not.toBeNull();
    await rerender({ formMode: 'static' });
    expect(fieldLayer()).toBeNull();
    expect(fillerBar()).toBe(false);
    expect(instance().formManager?.getFields().map((f) => f.name)).toEqual(['approvedBy_p1']);
  });
});
