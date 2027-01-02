/**
 * © 2026 AngelBot Ai Pvt Ltd. All rights reserved.
 * UI & Viewer regression suite verifying all interactive form, canvas, modal, theming, localization,
 * toolbar customization, StrictMode lifecycle, and PDF.js annotationMode fixes.
 */
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import React, { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as pdfjs from 'pdfjs-dist';
import { TeamSyncViewer } from './TeamSyncViewer';
import { FormFieldLayer } from './FormFieldLayer';
import { FormFieldEditorModal } from './FormFieldEditorModal';
import PageRenderer from './PageRenderer';
import { FormManager } from '../forms/FormManager';
import type { WebViewerInstance } from '../core/ViewerInstance';
import type { FormField } from '../forms/types';

// @ts-ignore
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const DOC_A_FIELD: FormField = {
  id: 'docA_1',
  name: 'docA_name',
  type: 'text',
  pageIndex: 1,
  x: 40,
  y: 40,
  width: 140,
  height: 28,
};

let extractBehavior: 'fields' | 'empty' = 'fields';
const extractAcroFormFieldsMock = vi.fn(async (_doc: unknown, ..._rest: unknown[]) =>
  extractBehavior === 'empty'
    ? { fields: [], values: {} }
    : { fields: [DOC_A_FIELD], values: { docA_name: 'From PDF' } }
);
vi.mock('../forms/acroFormIngestion', () => ({
  extractAcroFormFields: (...args: unknown[]) => extractAcroFormFieldsMock(...(args as [unknown])),
}));

vi.mock('pdfjs-dist', () => {
  const mockPage = {
    rotate: 0,
    getViewport: vi.fn(({ scale = 1 } = {}) => ({ width: 600 * scale, height: 800 * scale })),
    render: vi.fn(() => ({ promise: Promise.resolve() })),
    getTextContent: vi.fn(() => Promise.resolve({ items: [] })),
    getAnnotations: vi.fn(() => Promise.resolve([])),
    cleanup: vi.fn(),
  };
  const newDoc = () => ({
    numPages: 1,
    getPage: vi.fn(() => Promise.resolve(mockPage)),
    getData: vi.fn(() => Promise.resolve(new Uint8Array([1, 2, 3]))),
    destroy: vi.fn(() => Promise.resolve()),
  });
  return {
    GlobalWorkerOptions: { workerSrc: '/pdf.worker.min.mjs' },
    version: '4.10.38',
    AnnotationMode: { DISABLE: 0, ENABLE: 1, ENABLE_FORMS: 2, ENABLE_STORAGE: 3 },
    PDFWorker: class MockPDFWorker {
      destroyed = false;
      destroy() {
        this.destroyed = true;
      }
    },
    PDFDataRangeTransport: class MockPDFDataRangeTransport {
      constructor() {}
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
    getDocument: vi.fn(() => ({
      promise: Promise.resolve(newDoc()),
      destroy: vi.fn(() => Promise.resolve()),
    })),
    __mockPage: mockPage,
  };
});

async function flushMicrotasks(rounds = 6) {
  for (let i = 0; i < rounds; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 15));
    });
  }
}

describe('Feedback fixes — UI Components, Viewer Lifecycle & Customization', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;
  let origGetContext: any;

  beforeEach(() => {
    extractBehavior = 'fields';
    extractAcroFormFieldsMock.mockClear();
    (pdfjs as any).__mockPage.render.mockClear();

    origGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
      fillStyle: '#fff',
      fillRect: vi.fn(),
      drawImage: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      setTransform: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      fillText: vi.fn(),
      imageSmoothingEnabled: true,
      imageSmoothingQuality: 'high',
    })) as any;

    if (typeof (globalThis as any).IntersectionObserver === 'undefined') {
      (globalThis as any).IntersectionObserver = class {
        constructor(private cb: any) {}
        observe(target: any) {
          this.cb([{ isIntersecting: true, target }]);
        }
        disconnect() {}
        unobserve() {}
      };
    }

    container = document.createElement('div');
    container.style.width = '1000px';
    container.style.height = '800px';
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root!.unmount();
      });
      root = null;
    }
    container.remove();
    HTMLCanvasElement.prototype.getContext = origGetContext;
    vi.restoreAllMocks();
  });

  it('#5 + #6 + #7: clears stale fields on doc switch, merges ingestPdfFields="always", and emits formFieldsReady even for 0 fields', async () => {
    const fm = new FormManager();
    const readyEvents: Array<{ source: string; count: number }> = [];
    extractBehavior = 'empty';

    await act(async () => {
      root!.render(
        <TeamSyncViewer
          fileUrl="https://example.com/empty.pdf"
          formManager={fm}
          onFormFieldsReady={(info) => readyEvents.push(info)}
        />
      );
    });
    await flushMicrotasks();

    await vi.waitFor(async () => {
      await flushMicrotasks(2);
      expect(readyEvents).toEqual([{ source: 'pdf', count: 0 }]);
    });
    await expect(fm.whenReady()).resolves.toBeUndefined();

    // Now switch document with fields present -> host fields shouldn't leak from old doc when doc switches
    extractBehavior = 'fields';
    await act(async () => {
      fm.addField({ id: 'stale', name: 'stale_field', type: 'text', pageIndex: 1, x: 10, y: 10, width: 80, height: 20 });
      root!.render(
        <TeamSyncViewer
          fileUrl="https://example.com/with-fields.pdf"
          formManager={fm}
          ingestPdfFields="always"
          onFormFieldsReady={(info) => readyEvents.push(info)}
        />
      );
    });
    await flushMicrotasks();

    await vi.waitFor(async () => {
      await flushMicrotasks(2);
      expect(fm.getFields().map((f) => f.name)).toEqual(['docA_name']);
      expect(readyEvents[readyEvents.length - 1]).toEqual({ source: 'pdf', count: 1 });
    });
  });

  it('#8 + #27: fires onReady under React StrictMode and does not snap back after leaving initialTab', async () => {
    const onReady = vi.fn();
    let instance: WebViewerInstance | null = null;

    await act(async () => {
      root!.render(
        <StrictMode>
          <TeamSyncViewer
            fileUrl="https://example.com/a.pdf"
            initialTab="Forms"
            onReady={(inst) => {
              instance = inst;
              onReady(inst);
            }}
          />
        </StrictMode>
      );
    });
    await flushMicrotasks();

    expect(onReady.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(instance).not.toBeNull();
    expect(instance!.getActiveTab()).toBe('Forms');

    // User clicks "View" tab -> must NOT snap back to "Forms"
    const viewTabEl = Array.from(container.querySelectorAll('div')).find((d) => d.textContent === 'View');
    expect(viewTabEl).toBeDefined();
    await act(async () => {
      viewTabEl!.click();
    });
    await flushMicrotasks();
    expect(instance!.getActiveTab()).toBe('View');
  });

  it('#10 + #20: formMode="readonly" hides Forms/Filler bar cleanly and modals portal into document.body', async () => {
    const fields: FormField[] = [
      { id: 'f1', name: 'buyer', type: 'text', pageIndex: 1, x: 40, y: 40, width: 140, height: 28, label: 'Buyer' },
    ];
    await act(async () => {
      root!.render(
        <TeamSyncViewer
          fileUrl="https://example.com/readonly.pdf"
          formMode="readonly"
          formFields={fields}
          formData={{ buyer: 'Vikram Singh' }}
        />
      );
    });
    await flushMicrotasks();

    expect(container.querySelector('.tspdf-filler-bar')).toBeNull();
    expect(container.textContent).not.toContain('Form Mode');
    const inp = container.querySelector('#tspdf-field-f1') as HTMLInputElement;
    expect(inp).not.toBeNull();
    expect(inp.disabled).toBe(true);
    expect(inp.value).toBe('Vikram Singh');

    // Verify Settings modal portals outside container directly into document.body wrapped in .tspdf-root.tspdf-portal-host
    const menuBtn = container.querySelector('button[title="Menu"]') as HTMLButtonElement;
    await act(async () => {
      menuBtn.click();
    });
    const settingsBtn = Array.from(container.querySelectorAll('div, button')).find((el) => el.textContent === 'Settings') as HTMLElement;
    await act(async () => {
      settingsBtn.click();
    });
    expect(container.querySelector('.tspdf-portal-host')).toBeNull();
    expect(document.body.querySelector('.tspdf-root.tspdf-portal-host .tspdf-modal')).not.toBeNull();
  });

  it('#13 + #14: emits fieldValueChanged with source="user" and lockedFieldClicked on locked fields', async () => {
    const fields: FormField[] = [
      { id: 'f_open', name: 'open_name', type: 'text', pageIndex: 1, x: 40, y: 40, width: 140, height: 28 },
      { id: 'f_lock', name: 'locked_id', type: 'text', pageIndex: 1, x: 40, y: 90, width: 140, height: 28, readOnly: true, lockedReason: 'Fixed by contract' },
    ];
    const fm = new FormManager(fields);
    const changes: any[] = [];
    const lockedClicks: any[] = [];
    fm.onFieldValueChanged((e) => changes.push(e));
    fm.onLockedFieldClicked((e) => lockedClicks.push(e));

    await act(async () => {
      root!.render(
        <FormFieldLayer
          pageNum={1}
          scale={1}
          rotation={0}
          basePageWidth={600}
          basePageHeight={800}
          activeTab="View"
          activeTool="select"
          setActiveTool={vi.fn()}
          formManager={fm}
        />
      );
    });

    const inputs = container.querySelectorAll('input[type="text"]');
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(inputs[0], 'Sonia');
      inputs[0].dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(changes).toContainEqual({
      fieldName: 'open_name',
      oldValue: undefined,
      newValue: 'Sonia',
      source: 'user',
    });

    const lockOverlay = container.querySelector('[data-tspdf-locked-overlay]') as HTMLElement;
    expect(lockOverlay).not.toBeNull();
    await act(async () => {
      lockOverlay.click();
    });
    expect(lockedClicks).toEqual([
      {
        fieldId: 'f_lock',
        fieldName: 'locked_id',
        type: 'text',
        reason: 'readOnly',
        lockedReason: 'Fixed by contract',
      },
    ]);
  });

  it('#15 + #21: PageRenderer passes ENABLE_FORMS when renderPdfFormFields=false and hides unrendered black canvas', async () => {
    const mockPdfDoc = await pdfjs.getDocument('https://example.com/a.pdf' as any).promise;

    await act(async () => {
      root!.render(
        <PageRenderer
          pageNum={1}
          pdfDoc={mockPdfDoc as any}
          scale={1}
          rotation={0}
          basePageWidth={600}
          basePageHeight={800}
          containerWidth={800}
          containerHeight={800}
          scrollTop={0}
          scrollLeft={0}
          pageTop={0}
          activeTab="View"
          activeTool="select"
          annotations={[]}
          selectedAnnotationId={null}
          activeSearchResult={null}
          onMouseDown={vi.fn()}
          onMouseMove={vi.fn()}
          onMouseUp={vi.fn()}
          onAnnotationClick={vi.fn()}
          onAnnotationMouseEnter={vi.fn()}
          onClearSelection={vi.fn()}
          isInViewport={false}
          renderPdfFormFields={false}
        />
      );
    });

    const canvas = container.querySelector('canvas') as HTMLCanvasElement;
    // Before rendering (not in viewport), canvas must stay hidden so alpha:false buffer never shows black
    expect(canvas.style.visibility).toBe('hidden');

    // Now enter viewport -> renders with annotationMode: ENABLE_FORMS (2) and reveals canvas
    await act(async () => {
      root!.render(
        <PageRenderer
          pageNum={1}
          pdfDoc={mockPdfDoc as any}
          scale={1}
          rotation={0}
          basePageWidth={600}
          basePageHeight={800}
          containerWidth={800}
          containerHeight={800}
          scrollTop={0}
          scrollLeft={0}
          pageTop={0}
          activeTab="View"
          activeTool="select"
          annotations={[]}
          selectedAnnotationId={null}
          activeSearchResult={null}
          onMouseDown={vi.fn()}
          onMouseMove={vi.fn()}
          onMouseUp={vi.fn()}
          onAnnotationClick={vi.fn()}
          onAnnotationMouseEnter={vi.fn()}
          onClearSelection={vi.fn()}
          isInViewport={true}
          renderPdfFormFields={false}
        />
      );
    });
    await flushMicrotasks();

    const renderArgs = (pdfjs as any).__mockPage.render.mock.calls[0]?.[0];
    expect(renderArgs.annotationMode).toBe(2);
    expect(canvas.style.visibility).toBe('visible');
  });

  it('#16 + #23 + #25: FormFieldEditorModal fixes dark-mode contrast, preserves party borderColor, includes fontSize 13 & radius 3, and hides + New Role when allowRoleCreation=false', async () => {
    const field: FormField = {
      id: 'f1',
      name: 'party_a_name',
      type: 'text',
      pageIndex: 1,
      x: 50,
      y: 50,
      width: 150,
      height: 30,
      fontSize: 13,
      borderRadius: 3,
      roleId: 'tenant',
    };
    const onSave = vi.fn();

    await act(async () => {
      root!.render(
        <FormFieldEditorModal
          field={field}
          roles={[{ id: 'tenant', name: 'Tenant', color: '#2563eb' }]}
          allowRoleCreation={false}
          onSave={onSave}
          onClose={vi.fn()}
        />
      );
    });

    expect(container.textContent).not.toContain('+ New Role');

    const nameInput = container.querySelector('input[type="text"]') as HTMLInputElement;
    expect(nameInput.style.colorScheme).toBe('light');
    expect(nameInput.style.backgroundColor).toBe('rgb(255, 255, 255)');

    // Switch to Style tab & verify fontSize 13 and borderRadius 3 are present and preserved
    const styleTab = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Style'))!;
    await act(async () => {
      styleTab.click();
    });
    const selects = Array.from(container.querySelectorAll('select'));
    expect(selects.some((s) => Array.from(s.options).some((o) => o.value === '13'))).toBe(true);
    expect(selects.some((s) => Array.from(s.options).some((o) => o.value === '3'))).toBe(true);

    const saveBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Save Changes'))!;
    await act(async () => {
      saveBtn.click();
    });

    expect(onSave).toHaveBeenCalledTimes(1);
    const saved = onSave.mock.calls[0][0];
    // Did NOT pollute field.borderColor with #94a3b8
    expect(saved.borderColor).toBeUndefined();
    expect(saved.fontSize).toBe(13);
    expect(saved.borderRadius).toBe(3);
  });

  it('#17 + #18 + #19 + #22: sticky tools, Escape reset, fieldLabels, minFieldSize clamping, and fieldTags collision/hover', async () => {
    const f1: FormField = { id: 'f1', name: 'top_box', type: 'text', pageIndex: 1, x: 50, y: 50, width: 160, height: 24, roleId: 'user_a', flowOrder: 1 };
    const f2: FormField = { id: 'f2', name: 'adjacent_box', type: 'text', pageIndex: 1, x: 50, y: 78, width: 160, height: 24, roleId: 'user_a', flowOrder: 2 };
    const fm = new FormManager([f1, f2], {}, undefined, {
      stickyFieldTools: true,
      fieldLabels: ['name'],
      minFieldSize: { width: 12, height: 8 },
      fieldTags: 'full',
    });
    const setActiveTool = vi.fn();

    await act(async () => {
      root!.render(
        <FormFieldLayer
          pageNum={1}
          scale={1}
          rotation={0}
          basePageWidth={600}
          basePageHeight={800}
          activeTab="Forms"
          activeTool="textbox"
          setActiveTool={setActiveTool}
          formManager={fm}
        />
      );
    });

    // Builder mode shows fieldLabels=['name'] only (no Anyone / type / flowOrder badges)
    const builderEl = container.querySelector('.tspdf-form-field-builder') as HTMLElement;
    expect(builderEl.textContent).toContain('top_box');
    expect(builderEl.textContent).not.toContain('User A');

    // Drag create smaller than minFieldSize clamps to 12x8 & stickyFieldTools keeps activeTool!='select'
    const layer = container.querySelector('.tspdf-form-field-layer') as HTMLElement;
    vi.spyOn(layer, 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, right: 600, bottom: 800, width: 600, height: 800, x: 0, y: 0, toJSON: () => {},
    });

    await act(async () => {
      layer.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 200, clientY: 200 }));
    });
    await act(async () => {
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: 206, clientY: 203 }));
    });
    await act(async () => {
      window.dispatchEvent(new MouseEvent('mouseup', { clientX: 206, clientY: 203 }));
    });
    const created = fm.getFields().find((f) => f.id !== 'f1' && f.id !== 'f2');
    expect(created).toBeDefined();
    expect(created!.width).toBe(12);
    expect(created!.height).toBe(8);
    expect(setActiveTool).not.toHaveBeenCalledWith('select');

    // Escape resets active tool
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(setActiveTool).toHaveBeenCalledWith('select');

    // Switch to View mode -> adjacent_box collides with top_box so its tag flips below (top: calc(100% + 2px))
    await act(async () => {
      root!.render(
        <FormFieldLayer
          pageNum={1}
          scale={3}
          rotation={0}
          basePageWidth={600}
          basePageHeight={800}
          activeTab="View"
          activeTool="select"
          setActiveTool={setActiveTool}
          formManager={fm}
        />
      );
    });
    const tags = Array.from(container.querySelectorAll('.tspdf-field-tag')) as HTMLElement[];
    expect(tags.length).toBeGreaterThanOrEqual(2);
    // At 3x zoom, tag font size is capped at 11px
    expect(parseFloat(tags[0].style.fontSize)).toBeLessThanOrEqual(11);
    // Adjacent overlapping box flips below
    expect(tags[1].style.top).toBe('calc(100% + 2px)');
  });

  it('#28 + #30: supports tabs, headerButtons, UI.setVisibleTabs, colorScheme dark, theme, locale="hi", and PageBar slot', async () => {
    let instance: WebViewerInstance | null = null;
    await act(async () => {
      root!.render(
        <TeamSyncViewer
          fileUrl="https://example.com/a.pdf"
          tabs={['View', 'Forms']}
          headerButtons={{ about: false, comments: false }}
          colorScheme="dark"
          theme={{ primaryColor: '#ef4444' }}
          locale="hi"
          onReady={(inst) => {
            instance = inst;
          }}
        />
      );
    });
    await flushMicrotasks();

    const viewerRoot = container.querySelector('.tspdf-root') as HTMLElement;
    expect(viewerRoot.getAttribute('data-color-scheme')).toBe('dark');
    expect(viewerRoot.style.getPropertyValue('--primary')).toBe('#ef4444');
    // Localized Hindi tab names
    expect(container.textContent).toContain('देखें');
    expect(container.textContent).toContain('फ़ॉर्म');
    expect(container.textContent).not.toContain('एनोटेट');
    // Hidden header buttons
    expect(container.querySelector('button[title="About / Info"]')).toBeNull();
    expect(container.querySelector('button[title="Comments"]')).toBeNull();

    // UI.setVisibleTabs restricts header tabs dynamically
    await act(async () => {
      instance!.UI.setVisibleTabs(['View']);
    });
    const header = container.querySelector('.tspdf-header') as HTMLElement;
    expect(header.textContent).toContain('देखें');
    expect(header.textContent).not.toContain('फ़ॉर्म');
  });
});
