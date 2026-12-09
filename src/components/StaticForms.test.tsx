/**
 * © 2026 AngelBot Ai Pvt Ltd. All rights reserved.
 * formMode 'static' (2.5.0): the page as the PDF draws it. No AcroForm ingestion, no field overlay, no filler bar,
 * no Forms tab, and the page's canvas render call is the same as in interactive mode (pdf.js default annotationMode,
 * which paints each field's own appearance). The default stays 'interactive'.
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

const extractAcroFormFields = vi.fn(async () => ({ fields: [FIELD], values: { approvedBy_p1: 'Erik Holm' } }));
vi.mock('../forms/acroFormIngestion', () => ({
  extractAcroFormFields: (...args: unknown[]) => extractAcroFormFields(...(args as [])),
}));

vi.mock('pdfjs-dist', () => {
  const mockPage = {
    rotate: 0,
    getViewport: vi.fn(() => ({ width: 612, height: 792 })),
    render: vi.fn(() => ({ promise: Promise.resolve() })),
    getTextContent: vi.fn(() => Promise.resolve({ items: [] })),
    getAnnotations: vi.fn(() => Promise.resolve([])),
  };
  const mockDoc = {
    numPages: 1,
    getPage: vi.fn(() => Promise.resolve(mockPage)),
    getData: vi.fn(() => Promise.resolve(new Uint8Array([1, 2, 3]))),
    destroy: vi.fn(() => Promise.resolve()),
  };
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
      promise: Promise.resolve(mockDoc),
      destroy: vi.fn(() => Promise.resolve()),
    })),
    __mockPage: mockPage,
  };
});

const mockPage = (pdfjs as any).__mockPage as { render: ReturnType<typeof vi.fn> };
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 60)); });

describe('formMode', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;
  let getContextSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    extractAcroFormFields.mockClear();
    mockPage.render.mockClear();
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

  async function mount(props: { formMode?: FormMode; formFields?: FormField[]; toolbar?: boolean }) {
    let instance: WebViewerInstance | null = null;
    const r = createRoot(container);
    root = r;
    const render = async (p: typeof props) => {
      await act(async () => {
        r.render(
          <TeamSyncViewer
            initialDoc="https://example.com/doc.pdf"
            toolbar={p.toolbar ?? true}
            sidebars={false}
            formMode={p.formMode}
            formFields={p.formFields}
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
  const fillerBar = () => (container.textContent ?? '').includes('Export JSON');
  // Header tabs are plain divs with the tab name as their text.
  const formsTab = () =>
    [...container.querySelectorAll('div')].some((d) => d.textContent === 'Forms' && d.style.cursor === 'pointer');

  it('default (interactive): the fields are read and drawn, with the filler bar and the Forms tab', async () => {
    await mount({});
    expect(extractAcroFormFields).toHaveBeenCalledTimes(1);
    expect(fieldLayer()).not.toBeNull();
    expect(fillerBar()).toBe(true);
    expect(formsTab()).toBe(true);
  });

  it('static: nothing is read, no field layer, no filler bar, no Forms tab', async () => {
    const { instance } = await mount({ formMode: 'static' });
    expect(mockPage.render).toHaveBeenCalled(); // the page itself is drawn
    expect(extractAcroFormFields).not.toHaveBeenCalled();
    expect(fieldLayer()).toBeNull();
    expect(fillerBar()).toBe(false);
    expect(formsTab()).toBe(false);
    // Asked for through the instance API, the Forms tab is refused too.
    await act(async () => { instance().UI.setActiveTab('Forms'); });
    await settle();
    expect(container.querySelector('[title="Export Form Schema (JSON)"]')).toBeNull();
    expect(fieldLayer()).toBeNull();
  });

  it('static: the canvas render call is the interactive one (pdf.js default annotationMode, which paints the fields)', async () => {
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

  it('static: fields given by the host are not drawn either', async () => {
    await mount({ formMode: 'static', formFields: [FIELD] });
    expect(fieldLayer()).toBeNull();
    expect(fillerBar()).toBe(false);
  });

  it('static, then interactive while the document is open: its fields are read then, once', async () => {
    const { rerender } = await mount({ formMode: 'static' });
    expect(extractAcroFormFields).not.toHaveBeenCalled();
    await rerender({ formMode: 'interactive' });
    expect(extractAcroFormFields).toHaveBeenCalledTimes(1);
    expect(fieldLayer()).not.toBeNull();
    expect(fillerBar()).toBe(true);
    await rerender({ formMode: 'interactive' });
    expect(extractAcroFormFields).toHaveBeenCalledTimes(1);
  });

  it('interactive, then static: the fields already read stay in the FormManager but are no longer drawn', async () => {
    const { rerender, instance } = await mount({});
    expect(fieldLayer()).not.toBeNull();
    await rerender({ formMode: 'static' });
    expect(fieldLayer()).toBeNull();
    expect(fillerBar()).toBe(false);
    expect(instance().formManager?.getFields().map((f) => f.name)).toEqual(['approvedBy_p1']);
  });
});
