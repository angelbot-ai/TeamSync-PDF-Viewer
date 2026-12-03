/**
 * allowPrint / allowDownload (2.3.0): a host may let a document be viewed but not taken out. The menu then shows
 * Print, Download and Save As disabled (no handler), and clicking them does nothing.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import Header from './Header';
import { ViewerBus } from '../core/eventBus';
import { ViewerBusContext } from '../core/busContext';

// @ts-ignore
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

describe('Header take-out actions', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
    vi.restoreAllMocks();
  });

  const renderHeader = async (props: Partial<React.ComponentProps<typeof Header>>) => {
    const base: React.ComponentProps<typeof Header> = {
      activeTab: 'View', setActiveTab: vi.fn(), leftSidebarOpen: false, setLeftSidebarOpen: vi.fn(),
      rightSidebarOpen: false, setRightSidebarOpen: vi.fn(), sidebarTab: 'Comments', scale: 1,
      onZoomIn: vi.fn(), onZoomOut: vi.fn(), onZoomSet: vi.fn(), onFullScreen: vi.fn(),
      onOpenSettings: vi.fn(), onOpenAbout: vi.fn(), onOpenSidebarTab: vi.fn(),
      pageTransition: 'continuous', setPageTransition: vi.fn(), pageLayout: 'single', setPageLayout: vi.fn(),
      rotation: 0, setRotation: vi.fn(),
      ...props,
    };
    const root = createRoot(container);
    await act(async () => {
      root.render(
        <ViewerBusContext.Provider value={new ViewerBus()}>
          <Header {...base} />
        </ViewerBusContext.Provider>,
      );
    });
    const menu = container.querySelector('[title="Menu"]') as HTMLElement;
    await act(async () => { menu.click(); });
    return root;
  };

  const option = (label: string) =>
    Array.from(container.querySelectorAll('span')).find((s) => s.textContent === label)?.parentElement as HTMLElement;

  it('with handlers, Print, Download and Save As are enabled and act', async () => {
    const onPrint = vi.fn();
    const onDownload = vi.fn();
    await renderHeader({ onPrint, onDownload, onSaveAs: vi.fn() });
    expect(option('Print').style.cursor).toBe('pointer');
    await act(async () => { option('Download').click(); });
    expect(onDownload).toHaveBeenCalledTimes(1);
  });

  it('without handlers (allowPrint / allowDownload false), they are disabled and inert', async () => {
    await renderHeader({ onPrint: undefined, onDownload: undefined, onSaveAs: undefined });
    for (const label of ['Print', 'Download', 'Save As']) {
      const el = option(label);
      expect(el, label).toBeTruthy();
      expect(el.style.cursor, label).toBe('default');
      await act(async () => { el.click(); });
    }
    // Still open: a disabled item does not act (it would have closed the menu).
    expect(option('Print')).toBeTruthy();
  });
});
