/**
 * allowPrint (2.3.0): with the host withholding print, no route prints — not the menu (covered in HeaderTakeOut),
 * not instance.print(), not any action-print on the bus.
 */
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { TeamSyncViewer } from './TeamSyncViewer';
import type { WebViewerInstance } from '../core/ViewerInstance';

// @ts-ignore
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const printPdfBytes = vi.fn(() => Promise.resolve());
vi.mock('../core/print', () => ({ printPdfBytes: (...args: unknown[]) => printPdfBytes(...(args as [])) }));

vi.mock('pdfjs-dist', () => {
  const mockPage = {
    rotate: 0,
    getViewport: vi.fn(() => ({ width: 612, height: 792 })),
    render: vi.fn(() => ({ promise: Promise.resolve() })),
    getTextContent: vi.fn(() => Promise.resolve({ items: [] })),
    getAnnotations: vi.fn(() => Promise.resolve([])),
  };

  const mockDoc = {
    numPages: 5,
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
  };
});


describe('allowPrint', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    printPdfBytes.mockClear();
    vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve({
        status: 206,
        headers: new Headers({ 'Content-Range': 'bytes 0-524287/1000000', 'Content-Type': 'application/pdf' }),
        arrayBuffer: () => Promise.resolve(new ArrayBuffer(100)),
      } as any),
    );
  });

  afterEach(() => {
    container.remove();
    vi.restoreAllMocks();
  });

  async function viewer(allowPrint: boolean | undefined): Promise<WebViewerInstance> {
    let instance: WebViewerInstance | null = null;
    const root = createRoot(container);
    await act(async () => {
      root.render(
        <TeamSyncViewer
          initialDoc="https://example.com/doc.pdf"
          toolbar={false}
          sidebars={false}
          allowPrint={allowPrint}
          onReady={(inst) => { instance = inst; }}
        />,
      );
    });
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(instance).not.toBeNull();
    // The export itself (annotations baked in by pdf-lib) is not under test: the guard returns before it.
    vi.spyOn(instance as unknown as WebViewerInstance, 'getFileData').mockResolvedValue(new Uint8Array([1]));
    return instance as unknown as WebViewerInstance;
  }

  it('prints by default', async () => {
    const instance = await viewer(undefined);
    await act(async () => { instance.print(); await new Promise((r) => setTimeout(r, 20)); });
    expect(printPdfBytes).toHaveBeenCalledTimes(1);
  });

  it('withheld: instance.print() does nothing, not even the export', async () => {
    const instance = await viewer(false);
    await act(async () => { instance.print(); await new Promise((r) => setTimeout(r, 20)); });
    expect(printPdfBytes).not.toHaveBeenCalled();
    expect(instance.getFileData).not.toHaveBeenCalled();
  });
});
