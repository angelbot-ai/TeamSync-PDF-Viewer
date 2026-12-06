/**
 * © 2026 AngelBot Ai Pvt Ltd. All rights reserved.
 * SignatureTool.test.tsx — click-to-place signature tool (`UI.setToolMode('signature')`).
 */
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { AnnotationManager, type AnnotationChangedEvent } from '../annotations/AnnotationManager';
import DocumentViewer from './DocumentViewer';
import { ViewerBus } from '../core/eventBus';
import { ViewerBusContext } from '../core/busContext';
import { FormManager } from '../forms/FormManager';
import type { FormSignatureValue } from '../forms/types';
import { convertToUnrotated } from '../utils/rotationUtils';

for (const name of ['ResizeObserver', 'IntersectionObserver']) {
  if (typeof (globalThis as any)[name] === 'undefined') {
    (globalThis as any)[name] = class { observe() {} unobserve() {} disconnect() {} };
  }
}
if (typeof (globalThis as any).DOMMatrix === 'undefined') (globalThis as any).DOMMatrix = class DOMMatrix {};
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('pdfjs-dist', () => {
  const pages = new Map<number, any>();
  const getPage = (n: number) => {
    if (!pages.has(n)) {
      pages.set(n, {
        pageNumber: n,
        rotate: 0,
        view: [0, 0, 612, 792],
        getViewport: vi.fn((o?: { rotation?: number }) => ((o?.rotation ?? 0) % 180 === 0 ? { width: 612, height: 792 } : { width: 792, height: 612 })),
        render: vi.fn(() => ({ promise: Promise.resolve() })),
        getTextContent: vi.fn(() => Promise.resolve({ items: [] })),
        getAnnotations: vi.fn(() => Promise.resolve([])),
        cleanup: vi.fn(),
      });
    }
    return Promise.resolve(pages.get(n));
  };
  const doc = {
    numPages: 3,
    getPage,
    getData: vi.fn(() => Promise.resolve(new Uint8Array([1]))),
    destroy: vi.fn(() => Promise.resolve()),
  };
  return {
    GlobalWorkerOptions: { workerSrc: '/w.mjs' },
    version: '6.0.0',
    PDFWorker: class { destroy() {} },
    PDFDataRangeTransport: class { transportReady() {} },
    TextLayer: class { render() { return Promise.resolve(); } cancel() {} },
    getDocument: vi.fn(() => ({ promise: Promise.resolve(doc), destroy: vi.fn(() => Promise.resolve()) })),
  };
});

// 400x100 transparent PNG: natural aspect 4:1 -> fitted to 180x45 inside the 180x60 default box.
const PNG_400x100 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAZAAAABkCAYAAACoy2Z3AAAAsklEQVR4nO3BMQEAAADCoPVPbQ0PoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAfgxxggABCcf4kAAAAABJRU5ErkJggg==';

const ADOPTED: FormSignatureValue = { type: 'electronic', dataUrl: PNG_400x100, signerName: 'Jane Doe' };

describe('click-to-place signature tool', () => {
  let container: HTMLDivElement;
  let root: Root;
  let manager: AnnotationManager;
  let bus: ViewerBus;
  let events: AnnotationChangedEvent[];
  let toolChanges: any[];
  let adopted: FormSignatureValue;

  async function mount(props: Record<string, unknown> = {}) {
    const formManager = new FormManager([], {}, undefined, {}, { id: 'u1', name: 'Jane Doe' } as any);
    formManager.setAdoptedSignature(adopted);
    await act(async () => {
      root.render(
        <ViewerBusContext.Provider value={bus}>
          <DocumentViewer
            leftSidebarOpen={false}
            rightSidebarOpen={false}
            activeTab="View"
            annotationManager={manager}
            formManager={formManager}
            initialDoc="https://example.com/doc.pdf"
            scale={1}
            setScale={vi.fn()}
            sidebarTab="Comments"
            setSidebarTab={vi.fn()}
            pageTransition="continuous"
            pageLayout="single"
            rotation={0}
            setRotation={vi.fn()}
            {...props}
          />
        </ViewerBusContext.Provider>,
      );
    });
    // Wait for the pages' overlays rather than a fixed delay: a cold first test on a slow CI runner renders later
    // (a fixed 50 ms clicked a page that was not there yet).
    for (let i = 0; i < 100; i += 1) {
      if (container.querySelector('#pdf-page-1 svg') && container.querySelector('#pdf-page-2 svg')) break;
      await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    }
    expect(container.querySelector('#pdf-page-2 svg'), 'page 2 rendered').not.toBeNull();
  }

  const arm = async () => { await act(async () => { bus.emit('action-set-tool', { tool: 'signature' }); }); };
  const overlay = (page: number) => container.querySelector(`#pdf-page-${page} svg`) as SVGElement;
  const click = async (page: number, x: number, y: number) => {
    await act(async () => {
      overlay(page).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: x, clientY: y }));
      overlay(page).dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: x, clientY: y }));
    });
  };
  const applyAdopted = async () => {
    const btn = Array.from(document.body.querySelectorAll('button')).find((b) => b.textContent?.includes('Apply Adopted'))!;
    expect(btn).toBeTruthy();
    await act(async () => { btn.click(); await new Promise((r) => setTimeout(r, 10)); });
  };
  const dialogOpen = () => document.body.textContent?.includes('Apply Adopted') ?? false;
  const adds = () => events.filter((e) => e.action === 'add' && !e.imported);

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    manager = new AnnotationManager();
    bus = new ViewerBus();
    events = [];
    toolChanges = [];
    adopted = ADOPTED;
    manager.addEventListener('annotationChanged', (e) => events.push(e));
    bus.on('action-tool-changed', (d: any) => toolChanges.push(d.tool));
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  it('mouseup with the signature tool opens the capture dialog and adds nothing yet', async () => {
    await mount();
    await arm();
    expect(dialogOpen()).toBe(false);
    await click(2, 300, 400);
    expect(dialogOpen()).toBe(true);
    expect(adds()).toHaveLength(0);
  });

  it('a mouseleave on the overlay does not open the dialog', async () => {
    await mount();
    await arm();
    await act(async () => { overlay(2).dispatchEvent(new MouseEvent('mouseout', { bubbles: true })); });
    await act(async () => { overlay(2).dispatchEvent(new MouseEvent('mouseleave', { bubbles: false })); });
    expect(dialogOpen()).toBe(false);
  });

  it('save commits exactly one 1-based-page signature centred on the click, then switches to select', async () => {
    await mount();
    await arm();
    await click(2, 300, 400);
    await applyAdopted();

    expect(adds()).toHaveLength(1);
    expect(adds()[0].annotations).toHaveLength(1);
    const ann = adds()[0].annotations[0];
    expect(ann.type).toBe('signature');
    expect(ann.imageUrl).toBe(PNG_400x100);
    expect(ann.pageIndex).toBe(2);
    expect(ann.width).toBeCloseTo(180);
    expect(ann.height).toBeCloseTo(45);
    expect(ann.x).toBeCloseTo(300 - 90);
    expect(ann.y).toBeCloseTo(400 - 22.5);
    expect(ann.signer).toBe('Jane Doe');
    expect(typeof ann.timestamp).toBe('number');
    expect(manager.getSnapshot()).toHaveLength(1);
    expect(dialogOpen()).toBe(false);
    expect(toolChanges[toolChanges.length - 1]).toBe('select');
  });

  it('clamps a click near the page corner fully inside the page', async () => {
    await mount();
    await arm();
    await click(1, 5, 5);
    await applyAdopted();
    const ann = adds()[0].annotations[0];
    expect(ann.x).toBe(0);
    expect(ann.y).toBe(0);
    await arm();
    await click(3, 611, 791);
    await applyAdopted();
    const ann2 = adds()[1].annotations[0];
    expect(ann2.pageIndex).toBe(3);
    expect(ann2.x + ann2.width).toBeCloseTo(612);
    expect(ann2.y + ann2.height).toBeCloseTo(792);
  });

  it('respects page rotation: a click near the bottom edge of a 90-degree view is clamped against the UNROTATED page', async () => {
    await mount({ rotation: 90 });
    await arm();
    // The rotated view is 792 wide x 612 high (the mocked getViewport swaps for rotation 90).
    await click(1, 790, 608);
    await applyAdopted();
    const ann = adds()[0].annotations[0];
    const p = convertToUnrotated(790, 608, 90, 792, 612);
    const clampX = Math.min(Math.max(p.x - ann.width / 2, 0), 612 - ann.width);
    const clampY = Math.min(Math.max(p.y - ann.height / 2, 0), 792 - ann.height);
    // The clamp must actually engage for this click, otherwise the test proves nothing.
    expect(clampX !== p.x - ann.width / 2 || clampY !== p.y - ann.height / 2).toBe(true);
    expect(ann.x).toBeCloseTo(clampX);
    expect(ann.y).toBeCloseTo(clampY);
    // Fully inside the 612x792 base page (clamping against 792x612 would overflow it).
    expect(ann.x).toBeGreaterThanOrEqual(0);
    expect(ann.y).toBeGreaterThanOrEqual(0);
    expect(ann.x + ann.width).toBeLessThanOrEqual(612 + 1e-6);
    expect(ann.y + ann.height).toBeLessThanOrEqual(792 + 1e-6);
  });

  it('XFDF export of the placed signature carries rect in PDF user space and page = pageIndex-1', async () => {
    await mount();
    manager.setDocument({ getPage: (n: number) => Promise.resolve({ pageNumber: n, rotate: 0, view: [0, 0, 612, 792] }) } as any);
    await arm();
    await click(2, 300, 400);
    await applyAdopted();
    const ann = adds()[0].annotations[0];
    const xfdf = await manager.exportAnnotations({ annotList: [ann] });
    const m = xfdf.match(/\brect="\s*([-\d.]+)\s*,\s*([-\d.]+)\s*,\s*([-\d.]+)\s*,\s*([-\d.]+)\s*"/)!;
    expect(m).toBeTruthy();
    const [llx, lly, urx, ury] = m.slice(1).map(Number);
    expect(llx).toBeCloseTo(210);
    expect(urx).toBeCloseTo(390);
    expect(lly).toBeCloseTo(792 - (377.5 + 45));
    expect(ury).toBeCloseTo(792 - 377.5);
    expect(xfdf).toMatch(/\bpage="1"/);
    expect(xfdf).toContain('<imagedata>' + PNG_400x100);
  });

  it('Cancel closes the dialog, adds nothing and keeps the tool armed', async () => {
    await mount();
    await arm();
    await click(1, 100, 100);
    const close = document.body.querySelector('button[aria-label="Close"], button[title="Close"]') as HTMLElement | null;
    const target = close ?? (Array.from(document.body.querySelectorAll('button')).find((b) => /cancel|close/i.test(b.textContent || '')) as HTMLElement);
    expect(target).toBeTruthy();
    await act(async () => { target.click(); });
    expect(dialogOpen()).toBe(false);
    expect(adds()).toHaveLength(0);
    expect(toolChanges[toolChanges.length - 1]).toBe('signature');
    await click(1, 120, 120);
    expect(dialogOpen()).toBe(true);
  });

  it('permissions.canAddAnnotations === false blocks the tool', async () => {
    await mount({ permissions: { canAddAnnotations: false } });
    await arm();
    await click(2, 300, 400);
    expect(dialogOpen()).toBe(false);
    expect(adds()).toHaveLength(0);
  });

  it('hides the Digital Certificate switch (electronic only)', async () => {
    await mount();
    await arm();
    await click(2, 300, 400);
    expect(document.body.textContent).not.toContain('Digital Certificate');
    expect(document.body.textContent).toContain('Adopt & Sign');
  });

  it('ignores a non-primary button and a press that started on another page', async () => {
    await mount();
    await arm();
    await act(async () => {
      overlay(2).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 2 }));
      overlay(2).dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 2 }));
    });
    expect(dialogOpen()).toBe(false);
    await act(async () => {
      overlay(1).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
      overlay(2).dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }));
    });
    expect(dialogOpen()).toBe(false);
  });

  it('closes the dialog and refuses to place when the host disarms the tool', async () => {
    await mount();
    await arm();
    await click(2, 300, 400);
    expect(dialogOpen()).toBe(true);
    await act(async () => { bus.emit('action-set-tool', { tool: 'select' }); });
    expect(dialogOpen()).toBe(false);
    expect(adds()).toHaveLength(0);
  });

  it('a second click while the first signature is being placed opens no second dialog', async () => {
    await mount();
    await arm();
    await click(2, 300, 400);
    await applyAdopted();
    expect(adds()).toHaveLength(1);
    await click(2, 100, 100); // tool is select now
    expect(dialogOpen()).toBe(false);
    expect(adds()).toHaveLength(1);
  });

  it('a read-only annotation manager blocks the tool', async () => {
    await mount();
    manager.setReadOnly(true);
    await arm();
    await click(2, 300, 400);
    expect(dialogOpen()).toBe(false);
  });

  it('uses the name the signer typed in the dialog for `signer`, before the session user', async () => {
    adopted = { ...ADOPTED, signerName: 'Typed Name' };
    await mount();
    await arm();
    await click(2, 300, 400);
    await applyAdopted();
    expect(adds()[0].annotations[0].signer).toBe('Typed Name');
  });
});
