/**
 * © 2026 AngelBot Ai Pvt Ltd. All rights reserved.
 */
import React, { useEffect, useRef, useState, useCallback, useMemo, useSyncExternalStore } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import 'pdfjs-dist/web/pdf_viewer.css';
import { Pen, Type, Minus, Eraser, Square, Circle as CircleIcon, Highlighter, ChevronLeft, ChevronRight, Brush, MessageSquareQuote, ArrowUpRight, ShieldCheck, Link as LinkIcon, EyeOff, Trash2, Undo2, Redo2, Underline, Strikethrough } from 'lucide-react';
import AnnotationContextMenu from './AnnotationContextMenu';
import InsertLinkModal from './InsertLinkModal';
import { matchShortcut, useShortcuts } from '../hooks/useShortcuts';
import Sidebar from './Sidebar';
import LeftSidebar from './LeftSidebar';
import { usePdfSearch, type SearchResult } from '../hooks/usePdfSearch';
import PageRenderer from './PageRenderer';
import type { Annotation } from '../annotations/types';
import { newAnnotationId, generateSecureId } from '../annotations/ids';
import type { AnnotationManager } from '../annotations/AnnotationManager';
import type { Redaction, WatermarkOptions, SDKPermissions, PdfAssetPaths, TransientHighlight, ToolMode, InitialScale, LinkClickEvent, WebViewerInstance, LoadProgressInfo, AnnotationToolName } from '../core/types';
import { useViewerCustomization } from '../core/customization';
import { ViewerModalPortal } from './ViewerModalPortal';
import { parseLinkTarget, sanitizeLinkUrl } from '../utils/linkUtils';
import TextSelectionTooltip from './TextSelectionTooltip';
import { findRegexRedactions } from '../utils/findRegexRedactions';
import { convertToUnrotated, convertToRotated, normalizeRotation } from '../utils/rotationUtils';
import { clampScale, calculateFitWidthScale, calculateFitPageScale, calculateScrollCompensation } from '../utils/zoomUtils';
import { estimatePageDimensions, computeRowLayout, DEFAULT_FALLBACK_DIMS } from '../utils/layoutUtils';
import { useViewerBus, useBusEvent } from '../hooks/useViewerBus';
import { assertWorkerConfigured, configurePdfAssets, getDocumentParams, getSharedPdfWorker } from '../core/pdfAssets';
import { prepareDocumentLoading, FetchRangeTransport } from '../core/fetchRangeTransport';
import SideBySideViewer from './SideBySideViewer';
import CompareToolbar from './CompareToolbar';
import DiffSummarySidebar from './DiffSummarySidebar';
import CompareCurtainSlider from './CompareCurtainSlider';
import DiffHighlightOverlay from './DiffHighlightOverlay';
import type { CompareState, TextDiffSegment, DiffItem, DiffBoundingBox } from '../types/compare';
import { computeTextDiff, computePageDiffBoxes } from '../utils/pdfDiffEngine';
import { FormsToolbar } from './FormsToolbar';
import { FormFillerActions } from './FormFillerActions';
import { SignatureIndexFlags } from './SignatureIndexFlags';
import type { FormManager } from '../forms/FormManager';
import type { FormToolType, FormField } from '../forms/types';
import { FormSignatureModal } from './FormSignatureModal';
import { fitSignatureSize, placeCentered, readImageSize, toPngDataUrl, SIGNATURE_DEFAULT_WIDTH, SIGNATURE_DEFAULT_HEIGHT } from '../annotations/signaturePlacement';

export interface DocumentLoadErrorInfo {
  url: string;
  passwordRequired: boolean;
}

interface DocumentViewerProps {
  leftSidebarOpen: boolean;
  rightSidebarOpen: boolean;
  activeTab: string;
  /** Canonical annotation list, history, permissions and XFDF (owned by the viewer instance). */
  annotationManager: AnnotationManager;
  initialDoc?: string;
  /** Bump to force a reload of the same URL (retry after a load error). */
  loadNonce?: number;
  /** Send cookies with the document request. */
  withCredentials?: boolean;
  /** Custom HTTP headers sent with every document request (e.g. Authorization: Bearer <token>). */
  httpHeaders?: Record<string, string>;
  /** Alias for `httpHeaders` providing an alternative headers option. */
  customHeaders?: Record<string, string>;
  /** Maximum number of bytes fetched per HTTP 206 range request. Default is 524288 (512 KB). */
  rangeChunkSize?: number;
  /** Disable chunked streaming of PDF file data. Default true. */
  disableStream?: boolean;
  /** Disable automatic background pre-fetching of remaining PDF file chunks. Default false. */
  disableAutoFetch?: boolean;
  /** Disable HTTP 206 range requests entirely, forcing full PDF download. Default false. */
  disableRange?: boolean;
  /** Optional dedicated or pre-warmed pdf.js worker instance. Defaults to shared worker singleton. */
  worker?: pdfjsLib.PDFWorker;
  /** Password for password-protected PDFs. */
  password?: string;
  /** pdf.js asset locations, applied right before the document is opened. */
  assets?: PdfAssetPaths;
  /** Render the thumbnails (left) and comments/search (right) panels. Default true. */
  sidebars?: boolean;
  redactions?: Redaction[];
  regexRedactions?: RegExp[];
  scale: number;
  setScale: (scale: number | ((prev: number) => number)) => void;
  sidebarTab: 'Comments' | 'Search';
  setSidebarTab: (tab: 'Comments' | 'Search') => void;
  onAnnotationsChange?: (annotations: Annotation[]) => void;
  /** Reports the combined (prop + regex + manual) redaction list whenever it changes. */
  onRedactionsChange?: (redactions: Redaction[]) => void;
  /** Fires once per user click of Apply in the confirmation modal with all applied redactions. */
  onRedactionsApplied?: (redactions: Redaction[]) => void;
  onDocumentLoaded?: (doc: pdfjsLib.PDFDocumentProxy, url: string) => void;
  onLoadError?: (error: Error, info: DocumentLoadErrorInfo) => void;
  /** Fires once per loaded document, after the first page canvas has been painted. */
  onFirstPageRendered?: (pageNumber: number, telemetry?: LoadProgressInfo) => void;
  /** Telemetry callback reporting download progress and range requests. */
  onLoadProgress?: (info: LoadProgressInfo) => void;
  /** Fires whenever any page canvas has finished rendering. */
  onPageRendered?: (pageNumber: number) => void;
  onPageChange?: (pageNumber: number, numPages: number) => void;
  pageTransition: 'continuous' | 'page-by-page';
  pageLayout: 'single' | 'double' | 'cover-facing';
  rotation: number;
  setRotation: (r: number | ((prev: number) => number)) => void;
  watermark?: WatermarkOptions;
  watermarkText?: string;
  enableAnnotations?: boolean;
  initialPage?: number;
  page?: number;
  transientHighlights?: TransientHighlight[];
  permissions?: SDKPermissions;
  /** Whether to hide annotations and transient highlights until the page canvas has finished rendering. Default: true. */
  hideAnnotationsUntilPageRendered?: boolean;
  enableTextSelection?: boolean;
  defaultTool?: 'select' | 'pan';
  showSelectionTooltip?: boolean;
  initialScale?: InitialScale;
  initialWidthRatio?: number;
  responsive?: boolean;
  instance?: WebViewerInstance;
  targetViewer?:
    | WebViewerInstance
    | React.RefObject<WebViewerInstance | null>
    | (() => WebViewerInstance | null)
    | string;
  resolveLinkUrl?: (
    linkUrl: string,
    context: { sourceViewer: WebViewerInstance; annotation?: Annotation }
  ) => string | { url: string; page?: number } | Promise<string | { url: string; page?: number } | null> | null;
  onLinkClick?: (event: LinkClickEvent) => boolean | void | Promise<void>;
  formManager?: FormManager;
  /**
   * Static form mode (WebViewerOptions.formMode 'static'): no form layer at all. The page shows the fields as the PDF
   * draws them; no field overlay, no Forms toolbar, no filler bar, no signature index flags. The FormManager still
   * serves the signature tool's signer defaults.
   */
  staticForms?: boolean;
  /** Read-only form mode (`formMode === 'readonly'`): renders host fields and values non-editably without the filler bar. */
  readonlyForms?: boolean;
  /** Controls whether PDF.js paints native AcroForm widgets inside page canvases. */
  renderPdfFormFields?: boolean;
  annotationTools?: AnnotationToolName[];
  formTools?: FormToolType[];
  disabledTools?: Set<string>;
  setActiveTab?: (tab: string) => void;
  onDownloadFilledPdf?: () => void;
  highlightedRoleId?: string | null;
}

export default function DocumentViewer({
  leftSidebarOpen, rightSidebarOpen, activeTab, annotationManager, initialDoc, loadNonce = 0,
  withCredentials = false, httpHeaders, customHeaders, rangeChunkSize, disableStream, disableAutoFetch, disableRange, password,
  assets, sidebars = true,
  redactions, regexRedactions, scale, setScale, sidebarTab, setSidebarTab, onAnnotationsChange, onRedactionsChange, onRedactionsApplied,
  onDocumentLoaded, onLoadError, onFirstPageRendered, onLoadProgress, onPageRendered, onPageChange,
  pageTransition, pageLayout, rotation, setRotation, watermark, watermarkText, enableAnnotations: _enableAnnotations, initialPage, page, transientHighlights, permissions,
  hideAnnotationsUntilPageRendered = true,
  enableTextSelection = true,
  defaultTool = 'select',
  showSelectionTooltip = true,
  initialScale,
  initialWidthRatio,
  responsive = true,
  instance,
  targetViewer,
  resolveLinkUrl,
  onLinkClick,
  formManager,
  staticForms = false,
  readonlyForms = false,
  renderPdfFormFields = true,
  annotationTools,
  formTools,
  disabledTools,
  setActiveTab,
  onDownloadFilledPdf,
  highlightedRoleId,
  worker,
}: DocumentViewerProps) {
  const { labels, components } = useViewerCustomization();
  // The form layer (overlay, toolbars, flags) works on this; the signature tool keeps using formManager itself.
  const formLayerManager = staticForms ? undefined : formManager;
  const isAnnotToolVisible = (tool: AnnotationToolName) => !annotationTools || annotationTools.includes(tool);
  const isToolDisabled = (tool: string) => Boolean(disabledTools?.has(tool));
  const containerRef = useRef<HTMLDivElement>(null);
  const bus = useViewerBus();
  const [activeFormTool, setActiveFormTool] = useState<FormToolType>('select');
  const [showFlowOrder, setShowFlowOrder] = useState<boolean>(true);
  const [selectedRoleFilter, setSelectedRoleFilter] = useState<string | null>(null);
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [loadError, setLoadError] = useState<Error | null>(null);
  const [pageNum, setPageNum] = useState(1);
  const [manualRedactions, setManualRedactions] = useState<Redaction[]>([]);
  const { getCommand } = useShortcuts();

  // Compare Mode State
  const [pdfDocB, setPdfDocB] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [compareState, setCompareState] = useState<CompareState>({
    isActive: false,
    mode: 'side-by-side',
    colorA: '#e11d48',
    colorB: '#2563eb',
    opacityA: 0.8,
    opacityB: 0.8,
    blendMode: 'difference',
    showCurtain: false,
    curtainPosition: 50,
    diffItems: [],
    currentDiffIndex: 0
  });
  const [textDiffs, setTextDiffs] = useState<TextDiffSegment[]>([]);
  const [isDiffSidebarOpen, setIsDiffSidebarOpen] = useState(false);
  const [isCompare90Fit, setIsCompare90Fit] = useState<boolean>(true);
  const [compareZoomMultiplier, setCompareZoomMultiplier] = useState<number>(1.0);

  const handleCompareZoomIn = useCallback(() => {
    setCompareZoomMultiplier(prev => Math.min(Number((prev + 0.15).toFixed(2)), 3.0));
  }, []);

  const handleCompareZoomOut = useCallback(() => {
    setCompareZoomMultiplier(prev => Math.max(Number((prev - 0.15).toFixed(2)), 0.3));
  }, []);

  const handleCompareFit90 = useCallback(() => {
    setIsCompare90Fit(true);
    setCompareZoomMultiplier(1.0);
  }, []);

  // Latest-callback refs: parents may pass inline functions without re-triggering effects.
  const callbacksRef = useRef({ onRedactionsChange, onRedactionsApplied, onDocumentLoaded, onLoadError, onFirstPageRendered, onLoadProgress, onPageRendered, onPageChange });
  const assetsRef = useRef(assets);
  const workerRef = useRef(worker);

  const resolveWorker = useCallback(() => {
    if (workerRef.current && !(workerRef.current as any).destroyed) {
      return workerRef.current;
    }
    return getSharedPdfWorker();
  }, []);

  const httpHeadersRef = useRef(httpHeaders);
  const customHeadersRef = useRef(customHeaders);
  const rangeChunkSizeRef = useRef(rangeChunkSize);
  const disableStreamRef = useRef(disableStream);
  const disableAutoFetchRef = useRef(disableAutoFetch);
  const disableRangeRef = useRef(disableRange);
  const passwordRef = useRef(password);

  const setScaleRef = useRef(setScale);
  useEffect(() => {
    callbacksRef.current = { onRedactionsChange, onRedactionsApplied, onDocumentLoaded, onLoadError, onFirstPageRendered, onLoadProgress, onPageRendered, onPageChange };
    assetsRef.current = assets;
    workerRef.current = worker;
    httpHeadersRef.current = httpHeaders;
    customHeadersRef.current = customHeaders;
    rangeChunkSizeRef.current = rangeChunkSize;
    disableStreamRef.current = disableStream;
    disableAutoFetchRef.current = disableAutoFetch;
    disableRangeRef.current = disableRange;
    passwordRef.current = password;
    setScaleRef.current = setScale;
  });

  const resolveNetworkParams = useCallback(() => {
    const headers = { ...(customHeadersRef.current || {}), ...(httpHeadersRef.current || {}) };
    const params: Record<string, any> = {};
    if (Object.keys(headers).length > 0) {
      params.httpHeaders = headers;
    }
    // Default rangeChunkSize to 512 KiB (524288) to minimize round-trip latency on HTTP/2
    if (typeof rangeChunkSizeRef.current === 'number' && rangeChunkSizeRef.current > 0) {
      params.rangeChunkSize = rangeChunkSizeRef.current;
    } else {
      params.rangeChunkSize = 512 * 1024;
    }
    // Default disableStream to true to avoid full-file download stream contention
    if (typeof disableStreamRef.current === 'boolean') {
      params.disableStream = disableStreamRef.current;
    } else {
      params.disableStream = true;
    }
    if (typeof disableAutoFetchRef.current === 'boolean') {
      params.disableAutoFetch = disableAutoFetchRef.current;
      // Per PDF.js: disabling auto-fetch also requires disabling streaming
      if (params.disableStream === undefined && disableAutoFetchRef.current) {
        params.disableStream = true;
      }
    }
    if (typeof disableRangeRef.current === 'boolean') {
      params.disableRange = disableRangeRef.current;
    }
    if (passwordRef.current) {
      params.password = passwordRef.current;
    }
    return params;
  }, []);

  const loadDocA = useCallback(async (docSource: string | ArrayBuffer | Uint8Array) => {
    try {
      assertWorkerConfigured();
      if (assetsRef.current) configurePdfAssets(assetsRef.current);
      const networkParams = resolveNetworkParams();
      const otherParams = getDocumentParams();
      let docParams: any;
      if (typeof docSource === 'string') {
        const prepared = await prepareDocumentLoading(docSource, { ...networkParams, ...otherParams }, { withCredentials });
        docParams = prepared.docParams;
      } else {
        docParams = { data: docSource, ...networkParams, ...otherParams };
      }
      if (withCredentials) docParams.withCredentials = true;
      const workerInstance = resolveWorker();
      if (workerInstance) docParams.worker = workerInstance;
      const loadingTask = pdfjsLib.getDocument(docParams);
      const loadedDocA = await loadingTask.promise;
      setPdfDoc(loadedDocA);
      callbacksRef.current.onDocumentLoaded?.(loadedDocA, typeof docSource === 'string' ? docSource : 'documentA.pdf');
    } catch (err: any) {
      console.error('Failed to load comparison document A:', err);
    }
  }, [withCredentials, resolveNetworkParams, resolveWorker]);

  const loadCompareDoc = useCallback(async (docSource: string | ArrayBuffer | Uint8Array) => {
    try {
      assertWorkerConfigured();
      if (assetsRef.current) configurePdfAssets(assetsRef.current);
      const networkParams = resolveNetworkParams();
      const otherParams = getDocumentParams();
      let docParams: any;
      if (typeof docSource === 'string') {
        const prepared = await prepareDocumentLoading(docSource, { ...networkParams, ...otherParams }, { withCredentials });
        docParams = prepared.docParams;
      } else {
        docParams = { data: docSource, ...networkParams, ...otherParams };
      }
      if (withCredentials) docParams.withCredentials = true;
      const workerInstance = resolveWorker();
      if (workerInstance) docParams.worker = workerInstance;
      const loadingTask = pdfjsLib.getDocument(docParams);
      const loadedDocB = await loadingTask.promise;
      setPdfDocB(loadedDocB);
      setCompareState(prev => ({
        ...prev,
        isActive: true,
        diffItems: [
          { id: 'diff-1', pageIndex: 1, type: 'modification', description: 'Page 1 Differences detected' }
        ]
      }));
      setIsDiffSidebarOpen(true);
    } catch (err: any) {
      console.error('Failed to load comparison document B:', err);
    }
  }, [withCredentials, resolveNetworkParams, resolveWorker]);

  useEffect(() => {
    if (compareState.isActive && pdfDoc && pdfDocB) {
      let cancelled = false;
      const computeAllDiffs = async () => {
        try {
          const totalPages = Math.min(pdfDoc.numPages, pdfDocB.numPages);
          let allSummary: DiffItem[] = [];
          const mapA: Record<number, DiffBoundingBox[]> = {};
          const mapB: Record<number, DiffBoundingBox[]> = {};

          for (let p = 1; p <= totalPages; p++) {
            const { diffsA, diffsB, summary } = await computePageDiffBoxes(pdfDoc, pdfDocB, p);
            if (cancelled) return;
            mapA[p] = diffsA;
            mapB[p] = diffsB;
            allSummary = allSummary.concat(summary);
          }

          if (!cancelled) {
            setCompareState(prev => ({
              ...prev,
              diffItems: allSummary,
              pageDiffsA: mapA,
              pageDiffsB: mapB
            }));
          }

          const pA = await pdfDoc.getPage(pageNum);
          const pB = await pdfDocB.getPage(Math.min(pageNum, pdfDocB.numPages));
          const textContentA = await pA.getTextContent();
          const textContentB = await pB.getTextContent();

          const strA = textContentA.items.map((i: any) => i.str).join(' ');
          const strB = textContentB.items.map((i: any) => i.str).join(' ');

          const diffs = computeTextDiff(strA, strB, pageNum);
          if (!cancelled) setTextDiffs(diffs);
        } catch (e) {
          console.error('Error computing document diffs:', e);
        }
      };
      computeAllDiffs();
      return () => { cancelled = true; };
    }
  }, [compareState.isActive, pdfDoc, pdfDocB, pageNum]);

  // Public Event Listeners for Compare APIs
  useEffect(() => {
    const handleStartCompare = (data: any) => {
      const { docA, docB, options } = data || {};
      setIsCompare90Fit(true);
      setCompareZoomMultiplier(1.0);
      setCompareState(prev => ({
        ...prev,
        isActive: true,
        mode: options?.mode || 'side-by-side',
        colorA: options?.colorA || prev.colorA,
        colorB: options?.colorB || prev.colorB,
        opacityA: options?.opacityA || prev.opacityA,
        opacityB: options?.opacityB || prev.opacityB,
        blendMode: options?.blendMode || prev.blendMode
      }));
      if (docA) {
        loadDocA(docA);
      }
      if (docB) {
        loadCompareDoc(docB);
      }
    };

    const handleStopCompare = () => {
      setCompareState(prev => ({ ...prev, isActive: false }));
      setPdfDocB(null);
      setTextDiffs([]);
      setIsCompare90Fit(true);
      setCompareZoomMultiplier(1.0);
    };

    const handleSetCompareMode = (mode: string) => {
      if (mode) setCompareState(prev => ({ ...prev, mode: mode as any }));
    };

    const handleSetCompareColors = (colorA: string, colorB: string) => {
      if (colorA && colorB) setCompareState(prev => ({ ...prev, colorA, colorB }));
    };

    const offStart = bus.on('action-start-compare', handleStartCompare);
    const offStop = bus.on('action-stop-compare', handleStopCompare);
    const offMode = bus.on<{ mode: string }>('action-set-compare-mode', (d) => d && handleSetCompareMode(d.mode));
    const offColors = bus.on<{ colorA: string; colorB: string }>('action-set-compare-colors', (d) => d && handleSetCompareColors(d.colorA, d.colorB));

    const windowStart = (e: any) => handleStartCompare(e.detail);
    const windowStop = () => handleStopCompare();
    const windowMode = (e: any) => handleSetCompareMode(e.detail?.mode);
    const windowColors = (e: any) => handleSetCompareColors(e.detail?.colorA, e.detail?.colorB);

    window.addEventListener('action-start-compare', windowStart);
    window.addEventListener('action-stop-compare', windowStop);
    window.addEventListener('action-set-compare-mode', windowMode);
    window.addEventListener('action-set-compare-colors', windowColors);

    return () => {
      offStart(); offStop(); offMode(); offColors();
      window.removeEventListener('action-start-compare', windowStart);
      window.removeEventListener('action-stop-compare', windowStop);
      window.removeEventListener('action-set-compare-mode', windowMode);
      window.removeEventListener('action-set-compare-colors', windowColors);
    };
  }, [bus, loadDocA, loadCompareDoc]);

  // Provide combinedRedactions to usePdfSearch but wait, combinedRedactions is computed later in the file.
  // We can just move the combinedRedactions useMemo up before usePdfSearch, 
  // or we can pass an empty array initially and it will update.
  // Let's just move usePdfSearch below combinedRedactions.
  const [activeSearchResult, setActiveSearchResult] = useState<SearchResult | null>(null);

  // Per-page base dimensions (scale 1, UI rotation composed with the page's /Rotate). Index =
  // pageNumber - 1. Populated progressively after load so mixed-size documents lay out correctly.
  const [pageDims, setPageDims] = useState<Array<{ width: number; height: number }>>([]);
  const fallbackDims = pageDims[0] ?? DEFAULT_FALLBACK_DIMS;
  const dimsFor = useCallback(
    (p: number) => pageDims[p - 1] ?? fallbackDims,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pageDims, fallbackDims.width, fallbackDims.height]
  );
  const [scrollPos, setScrollPos] = useState({ top: 0, left: 0 });
  const [containerDimensions, setContainerDimensions] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });

  useEffect(() => {
    if (containerRef.current) {
      const c = containerRef.current;
      setContainerDimensions({ width: c.clientWidth, height: c.clientHeight });
    }
  }, []);
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef<{ x: number, y: number, scrollLeft: number, scrollTop: number } | null>(null);

  const GAP = 16;

  // Rows of pages (1 or 2 per row depending on layout)
  const rows = useMemo(() => {
    const r: number[][] = [];
    if (!pdfDoc) return r;
    if (pageLayout === 'single') {
      for (let i = 1; i <= pdfDoc.numPages; i++) r.push([i]);
    } else if (pageLayout === 'double') {
      for (let i = 1; i <= pdfDoc.numPages; i += 2) {
        r.push([i, i + 1].filter(p => p <= pdfDoc.numPages));
      }
    } else if (pageLayout === 'cover-facing') {
      r.push([1]);
      for (let i = 2; i <= pdfDoc.numPages; i += 2) {
        r.push([i, i + 1].filter(p => p <= pdfDoc.numPages));
      }
    }
    return r;
  }, [pdfDoc, pageLayout]);

  // Row geometry in scaled pixels: each row is as tall as its tallest page (+ gap).
  const rowLayout = useMemo(() => {
    return computeRowLayout(rows, dimsFor, scale, GAP);
  }, [rows, scale, dimsFor]);

  const rowsRef = useRef(rows);
  const scaleRef = useRef(scale);
  const rowLayoutRef = useRef(rowLayout);
  const pageTransitionRef = useRef(pageTransition);
  const [visibleRow, setVisibleRow] = useState(0);
  const visibleRowRef = useRef(0);
  useEffect(() => {
    rowsRef.current = rows;
    scaleRef.current = scale;
    rowLayoutRef.current = rowLayout;
    pageTransitionRef.current = pageTransition;
  });

  const rowIndexOfPage = useCallback((p: number) => rows.findIndex(row => row.includes(p)), [rows]);

  const rowIndexAtOffset = useCallback((y: number) => {
    const tops = rowLayout.tops;
    if (tops.length === 0) return 0;
    let lo = 0, hi = tops.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (tops[mid] <= y) lo = mid; else hi = mid - 1;
    }
    return lo;
  }, [rowLayout]);

  const scrollToPage = useCallback((p: number, options: { smooth?: boolean } = {}) => {
    const clampedPage = pdfDoc ? Math.max(1, Math.min(p, pdfDoc.numPages)) : Math.max(1, p);
    setPageNum(clampedPage);
    const i = rowIndexOfPage(clampedPage);
    if (i >= 0 && containerRef.current) {
      if (options.smooth) {
        containerRef.current.scrollTo({ top: rowLayout.tops[i], behavior: 'smooth' });
      } else {
        containerRef.current.scrollTop = rowLayout.tops[i];
      }
    }
  }, [pdfDoc, rowIndexOfPage, rowLayout]);

  useEffect(() => {
    const handleGoToPage = (detail?: { page: number; smooth?: boolean }) => {
      if (detail?.page) {
        scrollToPage(detail.page, { smooth: detail.smooth ?? true });
      }
    };
    const offGoToPage = bus.on<{ page: number; smooth?: boolean }>('action-go-to-page', (d) => handleGoToPage(d));
    const windowGoToPage = (e: any) => handleGoToPage(e.detail);
    window.addEventListener('action-go-to-page', windowGoToPage);

    return () => {
      offGoToPage();
      window.removeEventListener('action-go-to-page', windowGoToPage);
    };
  }, [bus, scrollToPage]);

  const handleSearchResultClick = (result: SearchResult) => {
    setPageNum(result.pageIndex);
    setActiveSearchResult(result);
    scrollToPage(result.pageIndex);
  };

  const handleSelectDiff = useCallback((idx: number, item?: DiffItem) => {
    const diffItem = item || compareState.diffItems[idx];
    setCompareState(prev => ({ ...prev, currentDiffIndex: idx }));

    if (!diffItem) return;

    if (diffItem.pageIndex && diffItem.pageIndex !== pageNum) {
      setPageNum(diffItem.pageIndex);
    }

    const targetY = (diffItem.y ?? 0) * scale;
    const targetX = (diffItem.x ?? 0) * scale;

    if (containerRef.current) {
      const p = diffItem.pageIndex || pageNum;
      const rIdx = rowIndexOfPage(p);
      const rowTop = pageTransition === 'continuous' && rIdx >= 0 ? (rowLayout.tops[rIdx] ?? 0) : 0;
      const viewHeight = containerRef.current.clientHeight || 600;
      const viewWidth = containerRef.current.clientWidth || 800;

      const scrollToY = Math.max(0, rowTop + targetY - viewHeight / 3);
      const scrollToX = Math.max(0, targetX - viewWidth / 4);

      containerRef.current.scrollTo({
        top: scrollToY,
        left: scrollToX,
        behavior: 'smooth'
      });
    }
  }, [compareState.diffItems, pageNum, scale, pageTransition, rowIndexOfPage, rowLayout.tops]);

  // Smooth scroll document to active form field during form flow navigation
  useEffect(() => {
    if (!formLayerManager) return;
    const unsub = formLayerManager.onActiveFieldChange((fieldId) => {
      if (!fieldId) return;
      const target = formLayerManager.getFields().find((f) => f.id === fieldId);
      if (!target) return;

      if (pageTransition !== 'continuous' && target.pageIndex !== pageNum) {
        setPageNum(target.pageIndex);
      }

      if (containerRef.current) {
        const p = target.pageIndex;
        const rIdx = rowIndexOfPage(p);
        const rowTop = pageTransition === 'continuous' && rIdx >= 0 ? (rowLayout.tops[rIdx] ?? 0) : 0;
        const viewHeight = containerRef.current.clientHeight || 600;
        const viewWidth = containerRef.current.clientWidth || 800;

        const targetY = target.y * scale;
        const targetX = target.x * scale;

        const scrollToY = Math.max(0, rowTop + targetY - viewHeight / 3);
        const scrollToX = Math.max(0, targetX - viewWidth / 4);

        containerRef.current.scrollTo({
          top: scrollToY,
          left: scrollToX,
          behavior: 'smooth',
        });
      }
    });
    return unsub;
  }, [formLayerManager, pageTransition, pageNum, rowIndexOfPage, rowLayout.tops, scale]);

  // Style State (declared before effects referencing its setters)
  const [currentColor, setCurrentColor] = useState('#d32f2f');
  const [currentStrokeWidth, setCurrentStrokeWidth] = useState(2);
  const [currentOpacity, setCurrentOpacity] = useState(0.8);

  // The annotation list lives in the AnnotationManager (undo/redo, permissions, events, XFDF).
  const annotations = useSyncExternalStore(annotationManager.subscribe, annotationManager.getSnapshot, annotationManager.getSnapshot);
  const [activeTool, setActiveTool] = useState<ToolMode>(() => {
    if (activeTab === 'Annotate') return 'highlight';
    if (activeTab === 'Shapes') return 'rectangle';
    if (activeTab === 'Fill and Sign') return 'signature';
    return defaultTool;
  });

  // Click-to-place signature tool: where the signer clicked (unrotated base page space) while the capture dialog is open.
  const [pendingSignature, setPendingSignature] = useState<{ pageIndex: number; x: number; y: number } | null>(null);

  // Adjust default tool synchronously when activeTab / defaultTool props change (without cascading effect renders)
  const [prevToolSync, setPrevToolSync] = useState({ activeTab, defaultTool });
  if (prevToolSync.activeTab !== activeTab || prevToolSync.defaultTool !== defaultTool) {
    setPrevToolSync({ activeTab, defaultTool });
    if (activeTab === 'Annotate') {
      setActiveTool('highlight');
      setCurrentColor('#fbc02d');
      setCurrentOpacity(0.5);
      setCurrentStrokeWidth(16);
    } else if (activeTab === 'Shapes') {
      setActiveTool('rectangle');
      setCurrentOpacity(1);
      setCurrentStrokeWidth(2);
    } else if (activeTab === 'Fill and Sign') {
      setActiveTool('signature');
    } else if (activeTab === 'View') {
      setActiveTool(defaultTool);
      setPendingSignature(null);
    }
  }

  useEffect(() => {
    bus.emit('action-tool-changed', { tool: activeTool });
  }, [activeTool, bus]);
  

  const [isDrawing, setIsDrawing] = useState(false);
  const [activeDrawingPageNum, setActiveDrawingPageNum] = useState<number | null>(null);
  const [startPos, setStartPos] = useState({ x: 0, y: 0 });
  const [currentPos, setCurrentPos] = useState({ x: 0, y: 0 });
  const [freehandPoints, setFreehandPoints] = useState<{ x: number, y: number }[]>([]);
  
  // Text Tool State
  const [activeTextEditor, setActiveTextEditor] = useState<{ x: number, y: number, type: 'text' | 'note' | 'callout' | 'link', annId?: string, points?: {x: number, y: number}[], pageIndex: number } | null>(null);
  const [currentText, setCurrentText] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(null);
  const [contextMenuPos, setContextMenuPos] = useState<{ top: number; left: number } | null>(null);
  const [isLinkModalOpen, setIsLinkModalOpen] = useState(false);
  const justCreatedLinkRef = useRef(false);
  // Page a signature-tool mousedown started on, and a guard so a slow image decode cannot admit a second dialog.
  const signatureDownPageRef = useRef<number | null>(null);
  const signaturePlacingRef = useRef(false);
  const activeToolRef = useRef<ToolMode>(null);
  const clipboardAnnotationRef = useRef<Annotation | null>(null);


  // Sync activeToolRef & disarm signature dialog cleanly without effect-delayed teardown
  const selectTool = useCallback((tool: ToolMode) => {
    activeToolRef.current = tool;
    setActiveTool(tool);
    if (tool !== 'signature') {
      setPendingSignature(null);
    }
  }, []);

  useEffect(() => {
    activeToolRef.current = activeTool;
  }, [activeTool]);

  useBusEvent<{ tool: ToolMode }>('action-set-tool', (d) => {
    const requested = d?.tool ?? null;
    if (requested === null || requested === 'select' || requested === 'pan') {
      if (requested && isToolDisabled(requested)) return;
      selectTool(requested);
      return;
    }
    if (isToolDisabled(requested)) return;
    if (requested === 'signature') {
      selectTool(requested);
      return;
    }
    if (permissions?.canAddAnnotations === false) return;
    if (annotationTools && !annotationTools.includes(requested as AnnotationToolName)) return;
    selectTool(requested);
  });

  useEffect(() => {
    const handleSelection = () => {
      const text = typeof window !== 'undefined' ? window.getSelection()?.toString() ?? '' : '';
      bus.emit('action-text-selected', { text });
    };
    document.addEventListener('selectionchange', handleSelection);
    return () => document.removeEventListener('selectionchange', handleSelection);
  }, [bus]);

  const initialScrollDoneRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const zoomFocusRef = useRef<{vx: number | null, vy: number | null}>({ vx: null, vy: null });
  const prevScaleRef = useRef(scale);
  const isProgrammaticScaleRef = useRef(false);
  const initialFitDoneRef = useRef(false);

  type ActiveFitMode = { type: 'fit-width'; ratio: number } | { type: 'fit-page' } | null;

  const initialWidthRatioValue = typeof initialWidthRatio === 'number' && Number.isFinite(initialWidthRatio) && initialWidthRatio > 0
    ? initialWidthRatio
    : (typeof initialScale === 'object' && initialScale !== null && initialScale.type === 'fit-width' && typeof initialScale.ratio === 'number' && initialScale.ratio > 0
      ? initialScale.ratio
      : undefined);

  const activeFitModeRef = useRef<ActiveFitMode>(
    typeof initialWidthRatioValue === 'number'
      ? { type: 'fit-width', ratio: initialWidthRatioValue }
      : (initialScale === 'fit-width' || initialScale === undefined)
      ? { type: 'fit-width', ratio: 1.0 }
      : initialScale === 'fit-page'
      ? { type: 'fit-page' }
      : null
  );

  useEffect(() => {
    initialFitDoneRef.current = false;
    if (typeof initialWidthRatioValue === 'number') {
      activeFitModeRef.current = { type: 'fit-width', ratio: initialWidthRatioValue };
    } else if (initialScale === 'fit-width' || initialScale === undefined) {
      activeFitModeRef.current = { type: 'fit-width', ratio: 1.0 };
    } else if (initialScale === 'fit-page') {
      activeFitModeRef.current = { type: 'fit-page' };
    } else {
      activeFitModeRef.current = null;
    }
  }, [pdfDoc, initialScale, initialWidthRatioValue]);

  // Unified scroll offset maintenance for user-driven scale changes (wheel or toolbar)
  useEffect(() => {
    if (prevScaleRef.current !== scale) {
      const s = prevScaleRef.current;
      const newScale = scale;
      prevScaleRef.current = scale;
      
      const container = containerRef.current;
      if (!container) return;

      const isProgrammatic = isProgrammaticScaleRef.current || !initialFitDoneRef.current || initialScrollDoneRef.current !== pdfDoc;
      if (!isProgrammatic) {
        // User manually altered zoom (toolbar buttons, wheel, shortcuts) -> clear auto-fit
        activeFitModeRef.current = null;
      }
      initialFitDoneRef.current = true;
      isProgrammaticScaleRef.current = false;

      const newPos = calculateScrollCompensation({
        prevScale: s,
        newScale,
        containerWidth: container.clientWidth,
        containerHeight: container.clientHeight,
        currentScrollLeft: container.scrollLeft,
        currentScrollTop: container.scrollTop,
        basePageWidth: dimsFor(pageNum).width,
        focusPoint: zoomFocusRef.current,
        isProgrammatic,
      });

      zoomFocusRef.current = { vx: null, vy: null };

      if (isProgrammatic && pageNum > 1 && pageTransition === 'continuous') {
        const rIdx = rowIndexOfPage(pageNum);
        if (rIdx >= 0) {
          container.scrollTop = rowLayout.tops[rIdx] ?? 0;
        }
        container.scrollLeft = 0;
      } else {
        container.scrollLeft = newPos.scrollLeft;
        container.scrollTop = newPos.scrollTop;
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scale]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const handleWheel = (e: WheelEvent) => {
      if (e.metaKey || e.ctrlKey) {
        e.preventDefault();
        
        const rect = container.getBoundingClientRect();
        const clientX = e.clientX;
        const clientY = e.clientY;
        
        const multiplier = Math.exp(-e.deltaY * 0.002);
        
        setScale(s => {
          const roundedScale = clampScale(s * multiplier);
          if (roundedScale !== s) {
            zoomFocusRef.current = { 
              vx: clientX - rect.left, 
              vy: clientY - rect.top 
            };
          }
          return roundedScale;
        });
      }
    };

    container.addEventListener('wheel', handleWheel, { passive: false });
    return () => container.removeEventListener('wheel', handleWheel);
  }, [setScale]);

  // Commit a new list to the manager (diffed into add/modify/delete, permission-checked, undoable).
  const commitAnnotations = useCallback((newAnns: Annotation[]) => {
    annotationManager.commit(newAnns);
  }, [annotationManager]);

  useBusEvent<{ tempAnn: Annotation }>('action-commit-digital-signature-local', (d) => {
    if (d?.tempAnn) commitAnnotations([...annotations, d.tempAnn]);
  });

  const handleUndo = useCallback(() => { annotationManager.undo(); }, [annotationManager]);
  const handleRedo = useCallback(() => { annotationManager.redo(); }, [annotationManager]);

  // Live resizing & moving state for annotations
  const [liveResizingAnn, setLiveResizingAnn] = useState<Annotation | null>(null);
  const [liveMovingAnn, setLiveMovingAnn] = useState<Annotation | null>(null);
  const resizingRef = useRef<{
    annId: string;
    handle: string;
    startX: number;
    startY: number;
    initialAnn: Annotation;
    pageIndex: number;
  } | null>(null);
  const movingRef = useRef<{
    annId: string;
    startX: number;
    startY: number;
    initialAnn: Annotation;
    pageIndex: number;
  } | null>(null);

  const latestResizingAnnRef = useRef<Annotation | null>(null);
  const latestMovingAnnRef = useRef<Annotation | null>(null);
  useEffect(() => {
    latestResizingAnnRef.current = liveResizingAnn;
    latestMovingAnnRef.current = liveMovingAnn;
  });

  const handleStartResize = useCallback((id: string, handle: string, e: React.MouseEvent, pageNum: number) => {
    const ann = annotations.find(a => a.id === id);
    if (!ann || permissions?.canEditAnnotations === false || !annotationManager.canEdit(ann)) return;
    const initialAnn = {
      ...ann,
      width: ann.width && ann.width > 0 ? ann.width : 180,
      height: ann.height && ann.height > 0 ? ann.height : 40
    };
    resizingRef.current = {
      annId: id,
      handle,
      startX: e.clientX,
      startY: e.clientY,
      initialAnn,
      pageIndex: pageNum
    };
    setLiveResizingAnn(initialAnn);
  }, [annotations, annotationManager, permissions]);

  const handleStartMove = useCallback((id: string, e: React.MouseEvent, pageNum: number) => {
    const ann = annotations.find(a => a.id === id);
    if (!ann || permissions?.canEditAnnotations === false || !annotationManager.canEdit(ann)) return;
    movingRef.current = {
      annId: id,
      startX: e.clientX,
      startY: e.clientY,
      initialAnn: { ...ann },
      pageIndex: pageNum
    };
    setLiveMovingAnn({ ...ann });
  }, [annotations, annotationManager, permissions]);

  const handleAnnotationDoubleClick = useCallback((id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const ann = annotations.find(a => a.id === id);
    if (ann && (ann.type === 'text' || ann.type === 'note' || ann.type === 'callout')) {
      if (permissions?.canEditAnnotations === false || !annotationManager.canEdit(ann)) {
        setSelectedAnnotationId(id);
        return;
      }
      setActiveTextEditor({
        x: ann.x,
        y: ann.y,
        type: ann.type as any,
        annId: ann.id,
        points: ann.points,
        pageIndex: ann.pageIndex
      });
      setCurrentText(ann.text || '');
      if (ann.color) setCurrentColor(ann.color);
      setSelectedAnnotationId(id);
    }
  }, [annotations, annotationManager, permissions?.canEditAnnotations]);

  useEffect(() => {
    const handleWindowMouseMove = (e: MouseEvent) => {
      if (resizingRef.current) {
        const { handle, startX, startY, initialAnn } = resizingRef.current;
        let dx = (e.clientX - startX) / scale;
        let dy = (e.clientY - startY) / scale;
        if (rotation === 90) {
          const tmp = dx; dx = dy; dy = -tmp;
        } else if (rotation === 180) {
          dx = -dx; dy = -dy;
        } else if (rotation === 270) {
          const tmp = dx; dx = -dy; dy = tmp;
        }

        let newW = initialAnn.width;
        let newH = initialAnn.height;
        let newX = initialAnn.x;
        let newY = initialAnn.y;

        if (handle.includes('e')) {
          newW = Math.max(30, initialAnn.width + dx);
        }
        if (handle.includes('s')) {
          newH = Math.max(16, initialAnn.height + dy);
        }
        if (handle.includes('w')) {
          newW = Math.max(30, initialAnn.width - dx);
          newX = initialAnn.x + (initialAnn.width - newW);
        }
        if (handle.includes('n')) {
          newH = Math.max(16, initialAnn.height - dy);
          newY = initialAnn.y + (initialAnn.height - newH);
        }

        setLiveResizingAnn({
          ...initialAnn,
          x: newX,
          y: newY,
          width: newW,
          height: newH
        });
      } else if (movingRef.current) {
        const { startX, startY, initialAnn } = movingRef.current;
        let dx = (e.clientX - startX) / scale;
        let dy = (e.clientY - startY) / scale;
        if (rotation === 90) {
          const tmp = dx; dx = dy; dy = -tmp;
        } else if (rotation === 180) {
          dx = -dx; dy = -dy;
        } else if (rotation === 270) {
          const tmp = dx; dx = -dy; dy = tmp;
        }

        setLiveMovingAnn({
          ...initialAnn,
          x: Math.max(0, initialAnn.x + dx),
          y: Math.max(0, initialAnn.y + dy)
        });
      }
    };

    const handleWindowMouseUp = () => {
      if (resizingRef.current) {
        if (latestResizingAnnRef.current) {
          const finalAnn = latestResizingAnnRef.current;
          commitAnnotations(annotations.map(a => a.id === finalAnn.id ? finalAnn : a));
        }
        resizingRef.current = null;
        setLiveResizingAnn(null);
      }
      if (movingRef.current) {
        if (latestMovingAnnRef.current) {
          const finalAnn = latestMovingAnnRef.current;
          commitAnnotations(annotations.map(a => a.id === finalAnn.id ? finalAnn : a));
        }
        movingRef.current = null;
        setLiveMovingAnn(null);
      }
    };

    window.addEventListener('mousemove', handleWindowMouseMove);
    window.addEventListener('mouseup', handleWindowMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleWindowMouseMove);
      window.removeEventListener('mouseup', handleWindowMouseUp);
    };
  }, [scale, rotation, annotations, commitAnnotations]);

  const handleAnnotateSelection = useCallback((type: 'highlight' | 'underline' | 'strikeout' | 'squiggly') => {
    if (permissions?.canAddAnnotations === false) return;
    if (typeof window === 'undefined') return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return;
    const range = sel.getRangeAt(0);
    const clientRects = Array.from(range.getClientRects());
    if (clientRects.length === 0) return;

    let node: Node | null = range.commonAncestorContainer;
    while (node && !(node instanceof HTMLElement && node.classList.contains('pdf-page-container'))) {
      node = node.parentNode;
    }
    if (!node || !(node instanceof HTMLElement)) return;

    const pageNumAttr = node.getAttribute('data-page-number') || node.id.replace('pdf-page-', '');
    const targetPage = parseInt(pageNumAttr, 10);
    if (!targetPage) return;

    const pageRect = node.getBoundingClientRect();
    const dims = dimsFor(targetPage);
    const unW = rotation % 180 === 0 ? dims.width : dims.height;
    const unH = rotation % 180 === 0 ? dims.height : dims.width;

    const rects = clientRects.map(r => {
      const rawX = (r.left - pageRect.left) / scale;
      const rawY = (r.top - pageRect.top) / scale;
      const rawW = r.width / scale;
      const rawH = r.height / scale;
      const p1 = convertToUnrotated(rawX, rawY, rotation, unW, unH);
      const p2 = convertToUnrotated(rawX + rawW, rawY + rawH, rotation, unW, unH);
      return {
        x: Math.min(p1.x, p2.x),
        y: Math.min(p1.y, p2.y),
        width: Math.abs(p2.x - p1.x),
        height: Math.abs(p2.y - p1.y)
      };
    }).filter(r => r.width > 2 && r.height > 2);

    if (rects.length === 0) return;

    const minX = Math.min(...rects.map(r => r.x));
    const minY = Math.min(...rects.map(r => r.y));
    const maxX = Math.max(...rects.map(r => r.x + r.width));
    const maxY = Math.max(...rects.map(r => r.y + r.height));

    const color = type === 'highlight' ? '#fbc02d' : type === 'squiggly' ? '#388e3c' : currentColor || '#d32f2f';
    const opacity = type === 'highlight' ? 0.5 : 1;
    const strokeWidth = type === 'squiggly' ? 1.5 : 2;

    const annId = newAnnotationId();
    commitAnnotations([...annotations, {
      id: annId,
      type,
      pageIndex: targetPage,
      x: minX,
      y: minY,
      width: maxX - minX,
      height: maxY - minY,
      rects: rects.length > 1 ? rects : undefined,
      color,
      strokeWidth,
      opacity
    }]);

    sel.removeAllRanges();
  }, [annotations, commitAnnotations, currentColor, dimsFor, permissions, rotation, scale]);

  // Keyboard shortcuts are delivered by <TeamSyncViewer> from its root element, so they only apply
  // to the viewer instance that currently has focus (several viewers can share a page).
  useBusEvent<KeyboardEvent>('viewer-keydown', (e) => {
    const isInput = document.activeElement?.tagName === 'TEXTAREA' || document.activeElement?.tagName === 'INPUT';

    if (matchShortcut(e, getCommand('ROTATE_CW'))) {
      e.preventDefault();
      setRotation(r => (r + 90) % 360);
      return;
    }
    if (matchShortcut(e, getCommand('ROTATE_CCW'))) {
      e.preventDefault();
      setRotation(r => (r - 90) % 360);
      return;
    }
    if (matchShortcut(e, getCommand('UNDO'))) {
      e.preventDefault();
      handleUndo();
      return;
    }
    if (matchShortcut(e, getCommand('REDO'))) {
      e.preventDefault();
      handleRedo();
      return;
    }
    if (matchShortcut(e, getCommand('SEARCH'))) {
      e.preventDefault();
      bus.emit('action-open-search');
      return;
    }
    if (matchShortcut(e, getCommand('FILE_PICKER'))) {
      e.preventDefault();
      bus.emit('action-open-file-picker');
      return;
    }

    // Annotation clipboard & manipulation (only when not typing in text fields)
    if (!isInput && !activeTextEditor) {
      if (matchShortcut(e, getCommand('COPY'))) {
        const selectedText = typeof window !== 'undefined' ? window.getSelection()?.toString() : '';
        if (selectedText && selectedText.length > 0) {
          bus.emit('action-text-copied', { text: selectedText });
          return;
        }
        if (selectedAnnotationId) {
          const annToCopy = annotations.find(a => a.id === selectedAnnotationId);
          if (annToCopy) {
            e.preventDefault();
            clipboardAnnotationRef.current = annToCopy;
          }
          return;
        }
      }
      if (matchShortcut(e, getCommand('PASTE')) && clipboardAnnotationRef.current) {
        e.preventDefault();
        const base = clipboardAnnotationRef.current;
        const newAnn: Annotation = {
          ...base,
          id: newAnnotationId(),
          pageIndex: pageNum,
          x: base.x + 20,
          y: base.y + 20,
          author: undefined,
          authorId: undefined,
          createdAt: undefined,
          modifiedAt: undefined,
          readOnly: undefined,
          xfdfExtras: undefined
        };
        commitAnnotations([...annotations, newAnn]);
        setSelectedAnnotationId(newAnn.id);
        return;
      }
      if (matchShortcut(e, getCommand('DELETE')) && selectedAnnotationId) {
        e.preventDefault();
        commitAnnotations(annotations.filter(a => a.id !== selectedAnnotationId));
        setSelectedAnnotationId(null);
        return;
      }
      if (e.key === 'Enter' && selectedAnnotationId && !activeTextEditor) {
        const ann = annotations.find(a => a.id === selectedAnnotationId);
        if (ann && (ann.type === 'text' || ann.type === 'note' || ann.type === 'callout')) {
          e.preventDefault();
          setActiveTextEditor({
            x: ann.x,
            y: ann.y,
            type: ann.type as any,
            annId: ann.id,
            points: ann.points,
            pageIndex: ann.pageIndex
          });
          setCurrentText(ann.text || '');
          if (ann.color) setCurrentColor(ann.color);
          return;
        }
      }
    }
  });

  useEffect(() => {
    if (activeTextEditor && textareaRef.current) {
      setTimeout(() => {
        textareaRef.current?.focus();
      }, 10);
    }
  }, [activeTextEditor]);

  useEffect(() => {
    if (onAnnotationsChange) {
      onAnnotationsChange(annotations);
    }
  }, [annotations, onAnnotationsChange]);

  // --- Dynamic Regex Redactions ---
  const [autoRedactions, setAutoRedactions] = useState<Redaction[]>([]);
  
  useEffect(() => {
    if (pdfDoc && regexRedactions && regexRedactions.length > 0) {
      let cancelled = false;
      findRegexRedactions(pdfDoc, regexRedactions).then(results => {
        if (!cancelled) setAutoRedactions(results);
      });
      return () => { cancelled = true; };
    }
    const t = setTimeout(() => setAutoRedactions([]), 0);
    return () => clearTimeout(t);
  }, [pdfDoc, regexRedactions]);

  const [isCommitModalOpen, setIsCommitModalOpen] = useState(false);

  const combinedRedactions = useMemo(() => {
    return [...(redactions || []), ...autoRedactions, ...manualRedactions];
  }, [redactions, autoRedactions, manualRedactions]);

  // Share the live redaction list with the instance (export needs it) instead of window globals.
  useEffect(() => {
    callbacksRef.current.onRedactionsChange?.(combinedRedactions);
  }, [combinedRedactions]);

  const pendingRedactionsCount = useMemo(() => {
    return combinedRedactions.filter(r => r.status === 'pending').length;
  }, [combinedRedactions]);

  const handleDiscardAllRedactions = useCallback(() => {
    setManualRedactions(prev => prev.filter(r => r.status === 'applied'));
    setAutoRedactions(prev => prev.filter(r => r.status === 'applied'));
  }, []);

  const handleDiscardRedaction = useCallback((red: Redaction) => {
    setManualRedactions(prev => prev.filter(r => r !== red && r.id !== red.id));
    setAutoRedactions(prev => prev.filter(r => r !== red && r.id !== red.id));
  }, []);

  const { search, searchResults, isSearching, searchProgress } = usePdfSearch(pdfDoc, combinedRedactions);

  useEffect(() => {
    if (searchResults.length === 0) {
      const t = setTimeout(() => setActiveSearchResult(null), 0);
      return () => clearTimeout(t);
    }
  }, [searchResults]);

  // Load the document. Re-runs when the URL or the reload nonce changes; the previous loading task
  // (and its worker transport) is destroyed on cleanup so documents never leak across loads.
  const firstPageRenderedRef = useRef(false);
  const loadTelemetryRef = useRef<LoadProgressInfo>({ bytesLoaded: 0, totalBytes: 0, rangeRequests: 0 });
  const triggerLazyScanRef = useRef<(() => void) | null>(null);
  const activeScanRef = useRef<{ cancel: () => void } | null>(null);
  const [prevLoadDocKey, setPrevLoadDocKey] = useState({ initialDoc, loadNonce });
  if (prevLoadDocKey.initialDoc !== initialDoc || prevLoadDocKey.loadNonce !== loadNonce) {
    setPrevLoadDocKey({ initialDoc, loadNonce });
    setPdfDoc(null);
    setLoadError(null);
    setPageNum(1);
    setPageDims([]);
    setVisibleRow(0);
  }

  useEffect(() => {
    firstPageRenderedRef.current = false;
    loadTelemetryRef.current = { bytesLoaded: 0, totalBytes: 0, rangeRequests: 0 };
    if (!initialDoc) return;

    const url = initialDoc;
    let cancelled = false;
    let loadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;
    let activeTransport: FetchRangeTransport | null = null;
    let hasNotifiedLoadError = false;
    const probeController = new AbortController();

    const notifyLoadError = (error: any, info: { url: string; passwordRequired: boolean }) => {
      if (cancelled || hasNotifiedLoadError) return;
      hasNotifiedLoadError = true;
      try { activeTransport?.abort(); } catch {}
      if (loadingTask) {
        try {
          (loadingTask as any)._capability?.reject(error);
        } catch {}
        loadingTask.destroy().catch(() => {});
      }
      const err = error instanceof Error ? error : new Error(String(error?.message ?? error));
      if (error?.status && !(err as any).status) {
        (err as any).status = error.status;
      }
      console.error('[teamsync-pdf-viewer] Error loading PDF:', err.message, err);
      setLoadError(err);
      callbacksRef.current.onLoadError?.(err, info);
    };

    const loadPdf = async () => {
      try {
        if (assetsRef.current) configurePdfAssets(assetsRef.current);
        assertWorkerConfigured();
        const networkParams = resolveNetworkParams();
        const otherParams = getDocumentParams();

        const prepared = await prepareDocumentLoading(
          url,
          { ...networkParams, ...otherParams },
          {
            withCredentials,
            signal: probeController.signal,
            onProgress: (info) => {
              loadTelemetryRef.current = info;
              callbacksRef.current.onLoadProgress?.(info);
            },
            onRangeRequest: () => {
              loadTelemetryRef.current.rangeRequests = (loadTelemetryRef.current.rangeRequests ?? 0) + 1;
            },
            onError: (rangeErr) => {
              notifyLoadError(rangeErr, { url, passwordRequired: false });
            }
          }
        );

        if (cancelled) {
          prepared.abort?.();
          return;
        }

        activeTransport = prepared.transport || null;
        if (prepared.probeTelemetry) {
          loadTelemetryRef.current = prepared.probeTelemetry;
          callbacksRef.current.onLoadProgress?.(prepared.probeTelemetry);
        }

        const docParams: any = {
          ...prepared.docParams,
          withCredentials,
        };
        const workerInstance = resolveWorker();
        if (workerInstance) docParams.worker = workerInstance;
        loadingTask = pdfjsLib.getDocument(docParams);

        if (loadingTask && typeof loadingTask === 'object') {
          loadingTask.onProgress = ({ loaded, total }: { loaded: number; total: number }) => {
            if (loaded > loadTelemetryRef.current.bytesLoaded) {
              loadTelemetryRef.current.rangeRequests = (loadTelemetryRef.current.rangeRequests ?? 0) + 1;
            }
            loadTelemetryRef.current.bytesLoaded = Math.max(loaded, loadTelemetryRef.current.bytesLoaded);
            loadTelemetryRef.current.totalBytes = total || loadTelemetryRef.current.totalBytes;
            callbacksRef.current.onLoadProgress?.({
              bytesLoaded: loadTelemetryRef.current.bytesLoaded,
              totalBytes: loadTelemetryRef.current.totalBytes,
              rangeRequests: loadTelemetryRef.current.rangeRequests,
            });
          };
        }

        const doc = await loadingTask.promise;
        // If the effect was cleaned up meanwhile, the loading task (and its worker transport)
        // has already been destroyed by the cleanup function.
        if (cancelled) return;
        try {
          const p1 = await doc.getPage(1);
          if (!cancelled) {
            const vp1 = p1.getViewport({ scale: 1, rotation: normalizeRotation(p1.rotate + rotation) });
            const p1Dim = { width: vp1.width, height: vp1.height };
            setPageDims(estimatePageDimensions(doc.numPages, p1Dim));

            // Compute initial fit BEFORE setting pdfDoc so Page 1 renders directly at the target scale without double-rendering!
            const container = containerRef.current;
            if (container && container.clientWidth > 48) {
              const availableWidth = container.clientWidth - 48;
              const availableHeight = container.clientHeight - 48;
              let computedScale: number | null = null;
              const mode = activeFitModeRef.current;
              if (mode?.type === 'fit-width') {
                computedScale = calculateFitWidthScale(availableWidth, p1Dim.width, mode.ratio || 1.0);
              } else if (mode?.type === 'fit-page' && availableHeight > 0) {
                computedScale = calculateFitPageScale(availableWidth, availableHeight, p1Dim.width, p1Dim.height);
              }
              if (computedScale !== null && Number.isFinite(computedScale) && computedScale > 0) {
                isProgrammaticScaleRef.current = true;
                initialFitDoneRef.current = true;
                setScaleRef.current(computedScale);
              }
            }
          }
        } catch {}
        if (cancelled) return;
        setPdfDoc(doc);
        callbacksRef.current.onDocumentLoaded?.(doc, url);
      } catch (error: any) {
        if (cancelled) return;
        const passwordRequired = error?.name === 'PasswordException';
        notifyLoadError(error, { url, passwordRequired });
      }
    };
    loadPdf();

    return () => {
      cancelled = true;
      try { probeController.abort(); } catch {}
      if (activeTransport) {
        try { activeTransport.abort(); } catch {}
      }
      if (loadingTask) {
        loadingTask.destroy().catch(() => {});
      }
    };
  }, [initialDoc, loadNonce, withCredentials, rotation, resolveNetworkParams, resolveWorker]);

  const startLazyScan = useCallback((doc: pdfjsLib.PDFDocumentProxy, p1Dim: { width: number; height: number }, rot: number) => {
    if (activeScanRef.current) {
      activeScanRef.current.cancel();
      activeScanRef.current = null;
    }
    if (doc.numPages <= 1) return;

    let cancelled = false;
    let idleHandle: any = null;

    const cancel = () => {
      cancelled = true;
      if (idleHandle !== null) {
        if (typeof cancelIdleCallback !== 'undefined') {
          cancelIdleCallback(idleHandle);
        } else {
          clearTimeout(idleHandle);
        }
        idleHandle = null;
      }
    };
    activeScanRef.current = { cancel };

    const allDims = estimatePageDimensions(doc.numPages, p1Dim);
    let mismatch = false;
    const sliceSize = 6;
    let nextStart = 2;

    const runSlice = async () => {
      if (cancelled) return;
      const start = nextStart;
      const end = Math.min(doc.numPages, start + sliceSize - 1);
      nextStart = end + 1;

      let sliceMismatch = false;
      for (let p = start; p <= end; p++) {
        if (cancelled) return;
        try {
          const page = await doc.getPage(p);
          if (cancelled) return;
          const vp = page.getViewport({ scale: 1, rotation: normalizeRotation(page.rotate + rot) });
          if (Math.abs(vp.width - p1Dim.width) > 0.5 || Math.abs(vp.height - p1Dim.height) > 0.5) {
            sliceMismatch = true;
            mismatch = true;
          }
          allDims[p - 1] = { width: vp.width, height: vp.height };
        } catch {
          // Keep estimated p1Dim
        }
      }

      if (cancelled) return;

      if (sliceMismatch) {
        const container = containerRef.current;
        if (container && container.scrollTop > 0 && pageTransitionRef.current === 'continuous') {
          const cRow = visibleRowRef.current;
          const newLayout = computeRowLayout(
            rowsRef.current,
            (p) => allDims[p - 1] ?? p1Dim,
            scaleRef.current,
            GAP
          );
          const oldTop = rowLayoutRef.current.tops[cRow] ?? 0;
          const newTop = newLayout.tops[cRow] ?? 0;
          const delta = newTop - oldTop;
          if (delta !== 0) {
            container.scrollTop += delta;
          }
        }
        setPageDims([...allDims]);
      }

      if (nextStart <= doc.numPages && !cancelled) {
        scheduleNextSlice();
      } else if (!cancelled) {
        if (mismatch) {
          setPageDims([...allDims]);
        }
        activeScanRef.current = null;
      }
    };

    const scheduleNextSlice = () => {
      if (typeof requestIdleCallback !== 'undefined') {
        idleHandle = requestIdleCallback(() => {
          idleHandle = null;
          runSlice();
        }, { timeout: 200 });
      } else {
        idleHandle = setTimeout(() => {
          idleHandle = null;
          runSlice();
        }, 16);
      }
    };

    scheduleNextSlice();
  }, []);

  const handlePageRendered = useCallback((renderedPage: number) => {
    callbacksRef.current.onPageRendered?.(renderedPage);
    if (firstPageRenderedRef.current) return;
    firstPageRenderedRef.current = true;
    callbacksRef.current.onFirstPageRendered?.(renderedPage, { ...loadTelemetryRef.current });
    // Trigger lazy dimension scan for remaining pages now that Page 1 has painted!
    triggerLazyScanRef.current?.();
  }, []);

  useEffect(() => {
    if (pdfDoc) callbacksRef.current.onPageChange?.(pageNum, pdfDoc.numPages);
  }, [pageNum, pdfDoc]);

  // Scroll to the target page (page ?? initialPage) as soon as row geometry is known,
  // and handle subsequent page/initialPage prop updates when citations are clicked.
  const lastTargetPageRef = useRef<number | undefined>(undefined);
  useEffect(() => {
    const target = page ?? initialPage;
    if (!pdfDoc || !target) return;
    if (initialScrollDoneRef.current === pdfDoc && lastTargetPageRef.current === target) return;
    if (pageDims.length < Math.min(target, pdfDoc.numPages)) return;

    const isInitial = initialScrollDoneRef.current !== pdfDoc;
    initialScrollDoneRef.current = pdfDoc;
    lastTargetPageRef.current = target;
    const t = setTimeout(() => scrollToPage(target, { smooth: !isInitial }), 50);
    return () => clearTimeout(t);
  }, [pdfDoc, page, initialPage, pageDims.length, scrollToPage]);

  // Pre-allocate estimated dimensions for all pages, and wire lazy background scanning after first paint.
  useEffect(() => {
    if (!pdfDoc) return;
    let cancelled = false;
    const doc = pdfDoc;

    (async () => {
      let p1: pdfjsLib.PDFPageProxy;
      try {
        p1 = await doc.getPage(1);
      } catch {
        return;
      }
      if (cancelled) return;

      const vp1 = p1.getViewport({ scale: 1, rotation: normalizeRotation(p1.rotate + rotation) });
      const p1Dim = { width: vp1.width, height: vp1.height };

      setPageDims((prev) => {
        if (
          prev.length === doc.numPages &&
          Math.abs((prev[0]?.width ?? 0) - p1Dim.width) <= 0.5 &&
          Math.abs((prev[0]?.height ?? 0) - p1Dim.height) <= 0.5
        ) {
          return prev;
        }
        return estimatePageDimensions(doc.numPages, p1Dim);
      });

      triggerLazyScanRef.current = () => {
        startLazyScan(doc, p1Dim, rotation);
      };

      // If Page 1 already rendered (e.g. rotation changed after initial paint), scan immediately in idle slices.
      if (firstPageRenderedRef.current) {
        startLazyScan(doc, p1Dim, rotation);
      }
    })();

    return () => {
      cancelled = true;
      if (activeScanRef.current) {
        activeScanRef.current.cancel();
        activeScanRef.current = null;
      }
      triggerLazyScanRef.current = null;
    };
  }, [pdfDoc, rotation, startLazyScan]);

  // Dynamic Fit to Width calculation
  const handleFitToWidth = useCallback(
    (detail?: { ratio?: number } | number) => {
      const dims = dimsFor(pageNum);
      if (!containerRef.current || !dims.width) return;
      const availableWidth = containerRef.current.clientWidth - 48;
      const rawRatio = typeof detail === 'number' ? detail : detail?.ratio;
      const effectiveRatio =
        typeof rawRatio === 'number' && Number.isFinite(rawRatio) && rawRatio > 0
          ? rawRatio
          : (typeof initialWidthRatioValue === 'number' && !detail ? initialWidthRatioValue : 1.0);

      activeFitModeRef.current = { type: 'fit-width', ratio: effectiveRatio };

      if (availableWidth > 0 && dims.width > 0) {
        const newScale = calculateFitWidthScale(availableWidth, dims.width, effectiveRatio);
        if (newScale !== scale) {
          isProgrammaticScaleRef.current = true;
          setScale(newScale);
        } else {
          isProgrammaticScaleRef.current = false;
        }
        if (containerRef.current && (pageNum === 1 || containerRef.current.scrollTop <= 1)) {
          containerRef.current.scrollTop = 0;
          containerRef.current.scrollLeft = 0;
        }
      }
    },
    [dimsFor, pageNum, scale, setScale, initialWidthRatioValue]
  );

  // Dynamic Fit to Page calculation
  const handleFitToPage = useCallback(() => {
    activeFitModeRef.current = { type: 'fit-page' };
    const dims = dimsFor(pageNum);
    if (!containerRef.current || !dims.width || !dims.height) return;
    const availableWidth = containerRef.current.clientWidth - 48;
    const availableHeight = containerRef.current.clientHeight - 48;
    if (availableWidth > 0 && availableHeight > 0 && dims.width > 0 && dims.height > 0) {
      const scaleX = availableWidth / dims.width;
      const scaleY = availableHeight / dims.height;
      const newScale = clampScale(Math.min(scaleX, scaleY));
      if (newScale !== scale) {
        isProgrammaticScaleRef.current = true;
        setScale(newScale);
      } else {
        isProgrammaticScaleRef.current = false;
      }
      if (containerRef.current && (pageNum === 1 || containerRef.current.scrollTop <= 1)) {
        containerRef.current.scrollTop = 0;
        containerRef.current.scrollLeft = 0;
      }
    }
  }, [dimsFor, pageNum, scale, setScale]);

  useBusEvent('action-fit-to-width', (detail) => handleFitToWidth(detail as { ratio?: number } | number | undefined));
  useBusEvent('action-fit-to-page', () => handleFitToPage());

  // Responsive container resize observer: automatically refits scale if in a fit or width-ratio mode
  useEffect(() => {
    if (responsive === false) return;
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;

    let rafId: number | null = null;
    let prevWidth = container.clientWidth;
    let prevHeight = container.clientHeight;

    const handleResize = () => {
      const currentWidth = container.clientWidth;
      const currentHeight = container.clientHeight;

      if (currentWidth <= 0 || currentHeight <= 0) return;
      if (Math.abs(currentWidth - prevWidth) < 1 && Math.abs(currentHeight - prevHeight) < 1) return;

      prevWidth = currentWidth;
      prevHeight = currentHeight;

      setContainerDimensions({ width: currentWidth, height: currentHeight });

      if (!activeFitModeRef.current) return;

      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        const mode = activeFitModeRef.current;
        if (mode?.type === 'fit-width') {
          handleFitToWidth({ ratio: mode.ratio });
        } else if (mode?.type === 'fit-page') {
          handleFitToPage();
        }
      });
    };

    const observer = new ResizeObserver(handleResize);
    observer.observe(container);
    window.addEventListener('resize', handleResize);

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', handleResize);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [responsive, handleFitToWidth, handleFitToPage]);

  const getUnrotatedPoint = (e: React.MouseEvent<Element>, pageNumber: number) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const rawX = (e.clientX - rect.left) / scale;
    const rawY = (e.clientY - rect.top) / scale;
    const dims = dimsFor(pageNumber);
    const unW = rotation % 180 === 0 ? dims.width : dims.height;
    const unH = rotation % 180 === 0 ? dims.height : dims.width;
    return convertToUnrotated(rawX, rawY, rotation, unW, unH);
  };

  const placeSignature = async (pending: { pageIndex: number; x: number; y: number }, dataUrl: string, signerName?: string) => {
    if (activeToolRef.current !== 'signature') return; // host disarmed the tool meanwhile
    if (permissions?.canAddAnnotations === false || !annotationManager.canAdd()) return;
    // Leave the tool before any await so a second click cannot open a second dialog.
    signaturePlacingRef.current = true;
    setActiveTool('select');
    try {
      const png = await toPngDataUrl(dataUrl);
      if (!png) { setActiveTool('signature'); return; } // undecodable image: stay armed
      const natural = await readImageSize(png);
      const size = fitSignatureSize(natural);
      // dimsFor() is the displayed page (view rotation applied); the click point is in unrotated page space.
      const dims = dimsFor(pending.pageIndex);
      const un = rotation % 180 === 0 ? dims : { width: dims.height, height: dims.width };
      const box = placeCentered(pending.x, pending.y, size, un);
      const signer = signerName?.trim() || formManager?.getCurrentUser()?.name || formManager?.getEffectiveSignerName?.() || undefined;
      const id = newAnnotationId();
      commitAnnotations([...annotationManager.getSnapshot(), {
        id, type: 'signature', pageIndex: pending.pageIndex, ...box,
        imageUrl: png, signer: signer || undefined, timestamp: Date.now(),
        color: '#000000', strokeWidth: 1, opacity: 1,
      }]);
      setSelectedAnnotationId(id);
    } finally {
      signaturePlacingRef.current = false;
    }
  };

  const handleMouseDown = (e: React.MouseEvent<Element>, targetPageNum: number) => {
    if (!activeTool) return;
    
    const { x, y } = getUnrotatedPoint(e, targetPageNum);

    if (activeTool === 'signature') {
      e.preventDefault();
      signatureDownPageRef.current = e.button === 0 ? targetPageNum : null;
      return;
    }

    if (activeTool === 'text' || activeTool === 'note') {
      e.preventDefault();
      return;
    }

    if (activeTool === 'eraser') {
      setIsDrawing(true);
      return;
    }

    setStartPos({ x, y });
    setCurrentPos({ x, y });
    if (activeTool === 'freehand') {
      setIsDrawing(true);
      setFreehandPoints([{ x, y }]);
      setActiveDrawingPageNum(targetPageNum);
    } else if (['rectangle', 'ellipse', 'line', 'arrow', 'highlight', 'underline', 'strikeout', 'squiggly', 'redaction'].includes(activeTool)) {
      setIsDrawing(true);
      setActiveDrawingPageNum(targetPageNum);
    } else if (['callout', 'link'].includes(activeTool)) {
      setIsDrawing(true);
      setActiveDrawingPageNum(targetPageNum);
    }
  };

  const commitTextAnnotation = () => {
    if (activeTextEditor && currentText.trim()) {
      if (activeTextEditor.annId) {
        commitAnnotations(annotations.map(a => 
          a.id === activeTextEditor.annId ? { ...a, text: currentText } : a
        ));
      } else {
        const annId = newAnnotationId();
        const defaultWidth = Math.max(160, Math.min(320, currentText.length * 9 + 20));
        const lineCount = currentText.split('\n').length;
        const defaultHeight = Math.max(36, lineCount * 22);
        commitAnnotations([...annotations, {
          id: annId,
          type: activeTextEditor.type,
          pageIndex: activeTextEditor.pageIndex,
          x: activeTextEditor.x,
          y: activeTextEditor.y,
          width: defaultWidth,
          height: defaultHeight,
          text: currentText,
          points: activeTextEditor.points,
          color: currentColor, strokeWidth: currentStrokeWidth, opacity: currentOpacity
        }]);
      }
    }
    setActiveTextEditor(null);
    setCurrentText('');
    if (activeTool === 'text') {
      setActiveTool(null);
    }
  };

  const handleMouseMove = (e: React.MouseEvent<Element>, targetPageNum: number) => {
    if (!isDrawing) return;
    
    const { x, y } = getUnrotatedPoint(e, targetPageNum);
    setCurrentPos({ x, y });

    if (activeTool === 'freehand') {
      setFreehandPoints(prev => [...prev, { x, y }]);
    }
  };

  const handleMouseUp = (e: React.MouseEvent<Element>, targetPageNum: number) => {
    if (activeTool === 'signature') {
      // The page overlay also routes mouseleave here; only a real mouseup is a placement click.
      if (e.type !== 'mouseup' || e.button !== 0) return;
      const downPage = signatureDownPageRef.current;
      signatureDownPageRef.current = null;
      if (downPage !== targetPageNum) return; // the press must have started on this same page
      if (permissions?.canAddAnnotations === false || !annotationManager.canAdd()) return;
      if (pendingSignature || signaturePlacingRef.current) return;
      const { x, y } = getUnrotatedPoint(e, targetPageNum);
      setPendingSignature({ pageIndex: targetPageNum, x, y });
      return;
    }
    if (activeTool === 'text' || activeTool === 'note' || activeTool === 'digital_signature' || activeTool === 'link') {
      if (activeTool === 'link') {
        const { x, y } = getUnrotatedPoint(e, targetPageNum);
        if (permissions?.canAddAnnotations === false) return;
        
        // Auto create a link box at click location
        const linkId = newAnnotationId();
        const newLinkAnn: any = {
          id: linkId,
          type: 'link',
          pageIndex: targetPageNum,
          x,
          y,
          width: 120,
          height: 35,
          text: 'Open Link',
          linkUrl: 'https://',
          color: 'transparent',
          strokeWidth: 0,
          opacity: 1,
          points: []
        };
        commitAnnotations([...annotations, newLinkAnn]);
        setSelectedAnnotationId(linkId);
        setIsLinkModalOpen(true);
        setActiveTool(null);
        return;
      } else if (activeTool === 'text' || activeTool === 'note') {
        const { x, y } = getUnrotatedPoint(e, targetPageNum);
        if (permissions?.canAddAnnotations === false) return;
        if (activeTextEditor) {
          commitTextAnnotation();
        }
        setActiveTextEditor({ x, y, type: activeTool as any, pageIndex: targetPageNum });
        setCurrentText('');
      }
      return;
    }

    if (!isDrawing) return;
    setIsDrawing(false);
    setActiveDrawingPageNum(null);
    if (!activeTool) return;
    
    if (activeTool === 'freehand') {
      if (freehandPoints.length > 2) {
        // Calculate bounding box for freehand to store x, y, width, height (simplified)
        const xs = freehandPoints.map(p => p.x);
        const ys = freehandPoints.map(p => p.y);
        const minX = Math.min(...xs);
        const maxX = Math.max(...xs);
        const minY = Math.min(...ys);
        const maxY = Math.max(...ys);
        
        commitAnnotations([...annotations, { 
          id: newAnnotationId(), type: activeTool as any, pageIndex: targetPageNum,
          x: minX, y: minY, width: maxX - minX, height: maxY - minY,
          points: [...freehandPoints],
          strokes: [[...freehandPoints]],
          color: currentColor, strokeWidth: currentStrokeWidth, opacity: currentOpacity
        }]);
      }
      setFreehandPoints([]);
    } else {
      let width = Math.abs(currentPos.x - startPos.x);
      let height = Math.abs(currentPos.y - startPos.y);
      if (width > 5 || height > 5) {
        let x = Math.min(startPos.x, currentPos.x);
        let y = Math.min(startPos.y, currentPos.y);
        const points = (activeTool === 'line' || activeTool === 'arrow' || activeTool === 'callout') ? [startPos, currentPos] : undefined;
        
        if (['highlight', 'underline', 'strikeout', 'squiggly', 'redaction'].includes(activeTool) && height < 18) {
          height = Math.max(18, height);
          y = startPos.y - 9; // Center the highlight or redaction on the mouse path
        }
        
        if (activeTool === 'callout') {
          if (permissions?.canAddAnnotations === false) return;
          setActiveTextEditor({ x: currentPos.x, y: currentPos.y, type: 'callout', points, pageIndex: targetPageNum });
          setCurrentText('');
          return;
        }

        if (activeTool === 'redaction') {
          if (permissions?.canRedact === false) return;
          setManualRedactions(prev => [...prev, {
            id: generateSecureId('manual'),
            pageIndex: targetPageNum,
            x,
            y,
            width,
            height,
            status: 'pending'
          }]);
          return;
        }

        if (permissions?.canAddAnnotations === false) return;

        commitAnnotations([...annotations, { 
          id: newAnnotationId(), type: activeTool as any, pageIndex: targetPageNum, x, y, width, height, points,
          color: currentColor, strokeWidth: currentStrokeWidth, opacity: currentOpacity
        }]);
      }
    }
  };

  const handleEraserMove = (id: string) => {
    if (activeTool === 'eraser' && isDrawing) {
      commitAnnotations(annotations.filter(a => a.id !== id));
    }
  };

  const handleLinkClick = useCallback(async (linkUrl: string, ann?: Annotation, e?: React.MouseEvent) => {
    const parsed = parseLinkTarget(linkUrl);
    let defaultPrevented = false;

    const linkEvent: LinkClickEvent = {
      url: linkUrl,
      docUrl: parsed.docUrl,
      pageNumber: parsed.pageNumber,
      isInternalPage: parsed.isInternalPage,
      annotation: ann,
      originalEvent: e,
      preventDefault: () => {
        defaultPrevented = true;
      },
      get defaultPrevented() {
        return defaultPrevented;
      }
    };

    bus.emit('linkClicked', linkEvent);
    try {
      const res = await onLinkClick?.(linkEvent);
      if (res === false) {
        defaultPrevented = true;
      }
    } catch (err) {
      console.error('[teamsync-pdf-viewer] onLinkClick error:', err);
    }

    if (defaultPrevented) return;

    // Internal page jump
    if (parsed.isInternalPage && parsed.pageNumber) {
      scrollToPage(parsed.pageNumber);
      return;
    }

    // Resolve link if custom resolver provided
    let effectiveDocUrl = parsed.docUrl;
    let effectivePage = parsed.pageNumber;

    if (resolveLinkUrl && instance) {
      try {
        const resolved = await resolveLinkUrl(linkUrl, {
          sourceViewer: instance,
          annotation: ann
        });
        if (resolved) {
          if (typeof resolved === 'string') {
            const reParsed = parseLinkTarget(resolved);
            effectiveDocUrl = reParsed.docUrl ?? resolved;
            effectivePage = reParsed.pageNumber ?? effectivePage;
          } else {
            effectiveDocUrl = resolved.url;
            effectivePage = resolved.page ?? effectivePage;
          }
        }
      } catch (err) {
        console.error('[teamsync-pdf-viewer] resolveLinkUrl error:', err);
      }
    }

    // Check targetViewer
    const target = instance?.getTargetViewer();
    if (target && effectiveDocUrl) {
      try {
        await target.loadOrNavigate(effectiveDocUrl, { page: effectivePage });
        return;
      } catch (err) {
        console.error('[teamsync-pdf-viewer] Failed to open document in targetViewer:', err);
      }
    }

    // Fallback: window.open (sanitize against javascript:/vbscript:/control-char bypasses)
    const rawHref = effectiveDocUrl || linkUrl;
    const withPage = effectivePage && !rawHref.includes('#page=') ? `${rawHref}#page=${effectivePage}` : rawHref;
    let linkHref = sanitizeLinkUrl(withPage);
    if (linkHref === '#') return;
    if (
      !/^(https?|mailto|tel):/i.test(linkHref) &&
      !linkHref.startsWith('/') &&
      !linkHref.startsWith('./') &&
      !linkHref.startsWith('../') &&
      !linkHref.startsWith('#')
    ) {
      linkHref = 'https://' + linkHref;
    }
    const win = window.open(linkHref, '_blank', 'noopener,noreferrer');
    if (win) win.opener = null;
  }, [bus, instance, onLinkClick, resolveLinkUrl, scrollToPage]);

  // Sync targetViewer with WebViewerInstance
  useEffect(() => {
    if (instance && targetViewer !== undefined) {
      instance.setTargetViewer(targetViewer);
    }
  }, [instance, targetViewer]);

  // Listen for programmatic link openings
  useEffect(() => {
    return bus.on('action-open-link', (data: any) => {
      if (data?.url) {
        handleLinkClick(data.url);
      }
    });
  }, [bus, handleLinkClick]);

  const handleEraserClick = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (activeTool === 'eraser') {
      if (permissions?.canDeleteAnnotations === false) return;
      commitAnnotations(annotations.filter(a => a.id !== id));
      if (selectedAnnotationId === id) {
        setSelectedAnnotationId(null);
        setContextMenuPos(null);
      }
    } else if (activeTool === null || activeTool === 'pan' || activeTool === 'select') {
      const ann = annotations.find(a => a.id === id);
      if (ann && ann.linkUrl && activeTab === 'View') {
        handleLinkClick(ann.linkUrl, ann, e);
        return;
      } else if (ann && (ann.type === 'note' || ann.type === 'callout')) {
        if (permissions?.canEditAnnotations === false || !annotationManager.canEdit(ann)) {
          setSelectedAnnotationId(id);
          return;
        }
        // Open edit mode for note / callout
        setActiveTextEditor({ x: ann.x, y: ann.y, type: ann.type as any, annId: ann.id, points: ann.points, pageIndex: ann.pageIndex });
        setCurrentText(ann.text || '');
        if (ann.color) setCurrentColor(ann.color);
      } else if (ann && ann.type === 'text') {
        setSelectedAnnotationId(id);
      } else if (ann && ann.type === 'link') {
        if (permissions?.canEditAnnotations === false || !annotationManager.canEdit(ann)) {
          setSelectedAnnotationId(id);
          return;
        }
        setIsLinkModalOpen(true);
      }
      setSelectedAnnotationId(id);
      
      const container = containerRef.current;
      const containerRect = container?.getBoundingClientRect();
      if (containerRect && container) {
        setContextMenuPos({
          top: e.clientY - containerRect.top + container.scrollTop,
          left: e.clientX - containerRect.left + container.scrollLeft
        });
      }
    }
  };

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    setScrollPos({
      top: e.currentTarget.scrollTop,
      left: e.currentTarget.scrollLeft
    });
    const nextRow = rowIndexAtOffset(e.currentTarget.scrollTop);
    visibleRowRef.current = nextRow;
    if (nextRow !== visibleRow) {
      setVisibleRow(nextRow);
    }
  };

  useEffect(() => {
    if (pdfDoc && containerRef.current && pageTransition === 'continuous') {
      const midPoint = scrollPos.top + containerRef.current.clientHeight / 2;
      const cRowIndex = Math.max(0, Math.min(rows.length - 1, rowIndexAtOffset(midPoint)));
      const currentPage = rows[cRowIndex] ? rows[cRowIndex][0] : 1;
      if (currentPage !== pageNum) {
        setPageNum(currentPage);
      }
    }
  }, [scrollPos.top, scale, pdfDoc, pageNum, rowIndexAtOffset, pageTransition, rows]);

  return (
    <div style={{ flex: 1, display: 'flex', minHeight: 0, backgroundColor: 'var(--bg-color)', overflow: 'hidden' }}>
      {sidebars && (
        <LeftSidebar
          isOpen={leftSidebarOpen}
          pdfDoc={pdfDoc}
          pageNum={pageNum}
          setPageNum={(p) => scrollToPage(p)}
          renderPdfFormFields={renderPdfFormFields}
        />
      )}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0, backgroundColor: 'var(--bg-color)', overflow: 'hidden' }}>
      {/* Compare Sub-toolbar */}
      {compareState.isActive && (
        <CompareToolbar
          compareState={compareState}
          is90Fit={isCompare90Fit}
          zoomMultiplier={compareZoomMultiplier}
          onZoomIn={handleCompareZoomIn}
          onZoomOut={handleCompareZoomOut}
          onFit90={handleCompareFit90}
          activeTool={activeTool}
          onSetTool={(tool) => setActiveTool(tool as any)}
          onSetMode={(mode) => setCompareState(prev => ({ ...prev, mode }))}
          onSetColors={(colorA, colorB) => setCompareState(prev => ({ ...prev, colorA, colorB }))}
          onToggleCurtain={() => setCompareState(prev => ({ ...prev, showCurtain: !prev.showCurtain }))}
          onPrevDiff={() => {
            if (compareState.diffItems.length === 0) return;
            const newIdx = (compareState.currentDiffIndex - 1 + compareState.diffItems.length) % compareState.diffItems.length;
            handleSelectDiff(newIdx);
          }}
          onNextDiff={() => {
            if (compareState.diffItems.length === 0) return;
            const newIdx = (compareState.currentDiffIndex + 1) % compareState.diffItems.length;
            handleSelectDiff(newIdx);
          }}
          onExit={() => {
            setCompareState(prev => ({ ...prev, isActive: false }));
            setPdfDocB(null);
            setTextDiffs([]);
            setIsCompare90Fit(true);
            setCompareZoomMultiplier(1.0);
          }}
        />
      )}
      {/* Sub-toolbar */}
      {activeTab === 'Annotate' && (
        <div className="tspdf-subtoolbar" style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 16px', backgroundColor: 'var(--toolbar-bg, #fff)', borderBottom: '1px solid var(--border-color)', height: '40px' }}>
          <ToolButton icon={<Undo2 size={16} />} disabled={!annotationManager.canUndo} onClick={handleUndo} label="Undo" />
          <ToolButton icon={<Redo2 size={16} />} disabled={!annotationManager.canRedo} onClick={handleRedo} label="Redo" />
          <div style={{ width: '1px', height: '24px', backgroundColor: 'var(--border-color)', margin: '0 4px' }} />

          {isAnnotToolVisible('highlight') && (
            <ToolButton icon={<Highlighter size={16} />} active={activeTool === 'highlight'} disabled={isToolDisabled('highlight')} onClick={() => { setActiveTool('highlight'); setCurrentColor('#fbc02d'); setCurrentOpacity(0.5); setCurrentStrokeWidth(16); }} label="Text Highlight" />
          )}
          {isAnnotToolVisible('underline') && (
            <ToolButton icon={<Underline size={16} />} active={activeTool === 'underline'} disabled={isToolDisabled('underline')} onClick={() => { setActiveTool('underline'); setCurrentColor('#d32f2f'); setCurrentOpacity(1); setCurrentStrokeWidth(2); }} label="Underline" />
          )}
          {isAnnotToolVisible('strikeout') && (
            <ToolButton icon={<Strikethrough size={16} />} active={activeTool === 'strikeout'} disabled={isToolDisabled('strikeout')} onClick={() => { setActiveTool('strikeout'); setCurrentColor('#d32f2f'); setCurrentOpacity(1); setCurrentStrokeWidth(2); }} label="Strikeout" />
          )}
          {isAnnotToolVisible('squiggly') && (
            <ToolButton icon={<SquigglyIcon size={16} />} active={activeTool === 'squiggly'} disabled={isToolDisabled('squiggly')} onClick={() => { setActiveTool('squiggly'); setCurrentColor('#388e3c'); setCurrentOpacity(1); setCurrentStrokeWidth(1.5); }} label="Squiggly" />
          )}
          {isAnnotToolVisible('freehand') && (
            <ToolButton icon={<Brush size={16} />} active={activeTool === 'freehand'} disabled={isToolDisabled('freehand')} onClick={() => { setActiveTool('freehand'); setCurrentColor('#000000'); setCurrentOpacity(1); setCurrentStrokeWidth(2); }} label="Marker" />
          )}
          {isAnnotToolVisible('text') && (
            <ToolButton icon={<Type size={16} />} active={activeTool === 'text'} disabled={isToolDisabled('text')} onClick={() => { setActiveTool('text'); setCurrentColor('#000000'); setCurrentOpacity(1); }} label="Text" />
          )}
          {permissions?.canRedact !== false && isAnnotToolVisible('redaction') && (
            <ToolButton icon={<EyeOff size={16} />} active={activeTool === 'redaction'} disabled={isToolDisabled('redaction')} onClick={() => { setActiveTool('redaction'); setCurrentColor('#000000'); setCurrentOpacity(1); }} label="Redact" />
          )}
          
          <div style={{ width: '1px', height: '24px', backgroundColor: 'var(--border-color)', margin: '0 8px' }} />
          

          {isAnnotToolVisible('callout') && (
            <div style={{ display: 'flex', gap: '4px', borderRight: '1px solid var(--border-color)', paddingRight: '8px' }}>
              <ToolButton icon={<MessageSquareQuote size={16} />} active={activeTool === 'callout'} disabled={isToolDisabled('callout')} onClick={() => { setActiveTool('callout'); setCurrentOpacity(1); setCurrentStrokeWidth(2); }} label="Callout" />
            </div>
          )}
          <div style={{ display: 'flex', gap: '4px' }}>
            {isAnnotToolVisible('freehand') && (
              <ToolButton icon={<Pen size={16} />} active={activeTool === 'freehand' && currentOpacity === 1} disabled={isToolDisabled('freehand')} onClick={() => { setActiveTool('freehand'); setCurrentOpacity(1); setCurrentStrokeWidth(2); }} label="Freehand" />
            )}
            {permissions?.canDeleteAnnotations !== false && isAnnotToolVisible('eraser') && (
              <ToolButton icon={<Eraser size={16} />} active={activeTool === 'eraser'} disabled={isToolDisabled('eraser')} onClick={() => setActiveTool('eraser')} label="Eraser" />
            )}
          </div>

          <div style={{ width: '1px', height: '24px', backgroundColor: 'var(--border-color)', margin: '0 8px' }} />

          <div style={{ display: 'flex', gap: '4px' }}>
            {isAnnotToolVisible('line') && (
              <ToolButton icon={<Minus size={16} />} active={activeTool === 'line'} disabled={isToolDisabled('line')} onClick={() => setActiveTool('line')} label="Line" />
            )}
            {isAnnotToolVisible('arrow') && (
              <ToolButton icon={<ArrowUpRight size={16} />} active={activeTool === 'arrow'} disabled={isToolDisabled('arrow')} onClick={() => setActiveTool('arrow')} label="Arrow" />
            )}
            {isAnnotToolVisible('rectangle') && (
              <ToolButton icon={<Square size={16} />} active={activeTool === 'rectangle'} disabled={isToolDisabled('rectangle')} onClick={() => setActiveTool('rectangle')} label="Rectangle" />
            )}
            {isAnnotToolVisible('ellipse') && (
              <ToolButton icon={<CircleIcon size={16} />} active={activeTool === 'ellipse'} disabled={isToolDisabled('ellipse')} onClick={() => setActiveTool('ellipse')} label="Ellipse" />
            )}
            {isAnnotToolVisible('link') && (
              <ToolButton icon={<LinkIcon size={16} />} active={activeTool === 'link'} disabled={isToolDisabled('link')} onClick={() => setActiveTool('link')} label="Link" />
            )}
          </div>
          
          <div style={{ flex: 1 }} />
          
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            {['line', 'arrow', 'rectangle', 'ellipse', 'freehand', 'highlight', 'underline', 'strikeout', 'squiggly'].includes(activeTool || '') && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', borderRight: '1px solid var(--border-color)', paddingRight: '12px' }}>
                <span style={{ fontSize: '12px', color: '#666', minWidth: '85px' }}>Thickness: <strong>{currentStrokeWidth}px</strong></span>
                <input 
                  type="range" 
                  min="1" 
                  max="24" 
                  value={Math.min(24, Math.max(1, currentStrokeWidth))} 
                  onMouseDown={(e) => e.stopPropagation()}
                  onChange={(e) => {
                    const val = parseInt(e.target.value, 10);
                    setCurrentStrokeWidth(val);
                    if (selectedAnnotationId && !activeTextEditor) {
                      commitAnnotations(annotations.map(a => a.id === selectedAnnotationId ? { ...a, strokeWidth: val } : a));
                    }
                  }}
                  style={{ width: '90px', cursor: 'pointer' }}
                />
              </div>
            )}
            <div style={{ display: 'flex', gap: '4px' }}>
              {['#d32f2f', '#f57c00', '#fbc02d', '#388e3c', '#1976d2', '#7b1fa2', '#000000'].map(color => (
                <button
                  key={color}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    setCurrentColor(color);
                    // If an annotation is selected but not actively being edited, update its color instantly
                    if (selectedAnnotationId && !activeTextEditor) {
                      commitAnnotations(annotations.map(a => a.id === selectedAnnotationId ? { ...a, color } : a));
                    }
                  }}
                  style={{
                    width: '18px', height: '18px', borderRadius: '50%', backgroundColor: color,
                    border: currentColor === color ? '2px solid #000' : '1px solid transparent',
                    cursor: 'pointer', outline: 'none', padding: 0
                  }}
                />
              ))}
            </div>
            {pendingRedactionsCount > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginLeft: '8px' }}>
                <button
                  onClick={() => setIsCommitModalOpen(true)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    backgroundColor: '#dc2626',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '6px',
                    padding: '5px 12px',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    boxShadow: '0 2px 6px rgba(220, 38, 38, 0.3)'
                  }}
                  title="Apply all marked redactions permanently"
                >
                  <ShieldCheck size={16} />
                  Apply Redactions ({pendingRedactionsCount})
                </button>

                <button
                  onClick={handleDiscardAllRedactions}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    backgroundColor: '#ffffff',
                    color: '#dc2626',
                    border: '1px solid #fca5a5',
                    borderRadius: '6px',
                    padding: '5px 12px',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                  title="Discard all pending unapplied redactions"
                >
                  <Trash2 size={14} color="#dc2626" />
                  Discard Redactions
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Forms Builder Sub-toolbar */}
      {activeTab === 'Forms' && formLayerManager && !readonlyForms && (
        <FormsToolbar
          activeTool={activeFormTool}
          setActiveTool={setActiveFormTool}
          formManager={formLayerManager}
          onSwitchToView={() => setActiveTab?.('View')}
          showFlowOrder={showFlowOrder}
          setShowFlowOrder={setShowFlowOrder}
          selectedRoleFilter={selectedRoleFilter}
          setSelectedRoleFilter={setSelectedRoleFilter}
          formTools={formTools}
          disabledTools={disabledTools}
        />
      )}

      {/* Forms View Filler Actions (suppressed in static & readonly formModes) */}
      {activeTab === 'View' && formLayerManager && !readonlyForms && (
        <FormFillerActions
          formManager={formLayerManager}
          onDownloadFilledPdf={onDownloadFilledPdf}
        />
      )}

      {/* Commit Redactions Confirmation Modal */}
      {isCommitModalOpen && (
        <ViewerModalPortal>
        <div className="tspdf-modal" style={{
          position: 'fixed',
          top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.5)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999
        }}>
          <div style={{
            backgroundColor: '#ffffff',
            color: '#0f172a',
            borderRadius: '12px',
            padding: '24px',
            width: '460px',
            maxWidth: '90vw',
            boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
              <div style={{ width: '40px', height: '40px', borderRadius: '50%', backgroundColor: '#fee2e2', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#dc2626' }}>
                <ShieldCheck size={24} />
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: '#111827' }}>Apply Redactions?</h3>
                <p style={{ margin: 0, fontSize: '13px', color: '#6b7280' }}>Permanent content removal</p>
              </div>
            </div>
            <p style={{ fontSize: '14px', color: '#374151', lineHeight: '1.5', marginBottom: '20px' }}>
              You are about to permanently apply <strong>{pendingRedactionsCount} redaction(s)</strong>. Marked areas will be blacked out and underlying text will be permanently removed. This action cannot be undone.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                onClick={() => setIsCommitModalOpen(false)}
                style={{
                  padding: '8px 14px',
                  borderRadius: '6px',
                  border: '1px solid #d1d5db',
                  backgroundColor: '#ffffff',
                  color: '#374151',
                  fontSize: '13px',
                  fontWeight: 500,
                  cursor: 'pointer'
                }}
              >
                {labels.cancel}
              </button>
              <button
                onClick={() => {
                  handleDiscardAllRedactions();
                  setIsCommitModalOpen(false);
                }}
                style={{
                  padding: '8px 14px',
                  borderRadius: '6px',
                  border: '1px solid #fca5a5',
                  backgroundColor: '#fef2f2',
                  color: '#dc2626',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                Discard Redactions
              </button>
              <button
                onClick={() => {
                  const nextManual: Redaction[] = manualRedactions.map(r => ({ ...r, status: 'applied' }));
                  const nextAuto: Redaction[] = autoRedactions.map(r => ({ ...r, status: 'applied' }));
                  const nextProp: Redaction[] = (redactions || []).map(r => ({ ...r, status: 'applied' }));
                  const appliedList: Redaction[] = [...nextProp, ...nextAuto, ...nextManual].filter(r => r.status === 'applied');
                  setManualRedactions(nextManual);
                  setAutoRedactions(nextAuto);
                  setIsCommitModalOpen(false);
                  callbacksRef.current.onRedactionsApplied?.(appliedList);
                }}
                style={{
                  padding: '8px 14px',
                  borderRadius: '6px',
                  border: 'none',
                  backgroundColor: '#dc2626',
                  color: '#ffffff',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                Apply Redactions
              </button>
            </div>
          </div>
        </div>
        </ViewerModalPortal>
      )}



      {/* Main Canvas / Compare Viewport Area */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'row', minWidth: 0, minHeight: 0, width: '100%', height: '100%', overflow: 'hidden', position: 'relative' }}>
        {compareState.isActive && compareState.mode === 'side-by-side' ? (
          <SideBySideViewer
            pdfDocA={pdfDoc}
            pdfDocB={pdfDocB}
            pageNum={pageNum}
            scale={scale}
            rotation={rotation}
            basePageDims={dimsFor(pageNum)}
            activeTab={activeTab}
            activeTool={activeTool}
            annotations={annotations}
            permissions={permissions}
            watermark={watermark}
            watermarkText={watermarkText}
            redactions={combinedRedactions}
            diffsA={compareState.pageDiffsA?.[pageNum] || []}
            diffsB={compareState.pageDiffsB?.[pageNum] || []}
            selectedDiffId={compareState.diffItems[compareState.currentDiffIndex]?.id}
            onSelectDiff={(id) => {
              const idx = compareState.diffItems.findIndex(d => d.id === id);
              if (idx !== -1) handleSelectDiff(idx);
            }}
            is90Fit={isCompare90Fit}
            zoomMultiplier={compareZoomMultiplier}
            onZoomIn={handleCompareZoomIn}
            onZoomOut={handleCompareZoomOut}
          />
        ) : (
          <>
            {activeTool === 'highlight' && (
              <style>{`
                .pdf-viewer-area, .pdf-viewer-area * {
                  cursor: url('data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIyNCIgaGVpZ2h0PSIyNCIgdmlld0JveD0iMCAwIDI0IDI0IiBmaWxsPSJub25lIiBzdHJva2U9ImJsYWNrIiBzdHJva2Utd2lkdGg9IjIiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCI+PHBhdGggZD0iTTkgMTFsLTYgNnYzaDlsMy0zIi8+PHBhdGggZD0iTTIyIDEybC00LjYgNC42YTIgMiAwIDAgMS0yLjggMGwtNS4yLTUuMmEyIDIgMCAwIDEgMC0yLjhMMTQgNCIvPjwvc3ZnPg==') 0 24, auto !important;
                }
              `}</style>
            )}
            <div 
              className="pdf-viewer-area"
              style={{ 
                flex: 1, 
                display: 'flex',
                flexDirection: 'column',
                minWidth: 0,
                minHeight: 0,
                overflow: 'hidden', 
                position: 'relative', 
                backgroundColor: 'var(--bg-color)', 
                cursor: isPanning ? 'grabbing' : (activeTool === 'pan' ? 'grab' : (activeTool === 'eraser' ? 'cell' : (activeTool === 'select' || activeTool === null ? 'default' : 'crosshair'))) 
              }}
          onMouseMove={(e) => {
            if (isPanning && panStartRef.current && containerRef.current) {
              const dx = e.clientX - panStartRef.current.x;
              const dy = e.clientY - panStartRef.current.y;
              containerRef.current.scrollLeft = panStartRef.current.scrollLeft - dx;
              containerRef.current.scrollTop = panStartRef.current.scrollTop - dy;
            }
          }}
          onMouseLeave={() => {
            if (isPanning) {
              setIsPanning(false);
              panStartRef.current = null;
            }
          }}
        >
          <div 
            ref={containerRef}
            onScroll={handleScroll}
            onMouseDown={(e) => {
              if (activeTool === 'pan') {
                if (e.button === 0) {
                  setIsPanning(true);
                  panStartRef.current = {
                    x: e.clientX,
                    y: e.clientY,
                    scrollLeft: e.currentTarget.scrollLeft,
                    scrollTop: e.currentTarget.scrollTop
                  };
                }
              }
            }}
            onMouseUp={(_e) => {
              if (isPanning) {
                setIsPanning(false);
                panStartRef.current = null;
              }
            }}
            onContextMenu={(e) => {
              const hasTextSelection = Boolean(typeof window !== 'undefined' && window.getSelection()?.toString().trim());
              if (hasTextSelection) {
                // Allow native browser context menu on selected text (Copy, Search, etc.)
                return;
              }
              // Prevent default browser context menu on canvas
              e.preventDefault();
              e.stopPropagation();
            }}
            style={{ 
              width: '100%', 
              height: '100%', 
              overflow: 'auto',
              position: 'relative'
            }}
          >
            {(() => {
              const renderRow = (row: number[], rIndex: number, isContinuous: boolean) => {
                const rTop = isContinuous ? (rowLayout.tops[rIndex] ?? 0) : 0;
                
                // Virtualization filtering (only for continuous)
                if (isContinuous && scrollPos.top >= 0) {
                  // Scale-aware virtualization buffer: at high zoom levels each page is enormous,
                  // so a smaller row buffer prevents mounting excessive gigantic canvas elements in DOM.
                  const bufferBefore = scale >= 4 ? 1 : scale >= 2 ? 2 : 4;
                  const bufferAfter = scale >= 4 ? 1 : scale >= 2 ? 2 : 5;
                  if (rIndex < visibleRow - bufferBefore || rIndex > visibleRow + bufferAfter) {
                    return null;
                  }
                }

                // Synthesize live drawing annotation if applicable
                const liveAnn = (isDrawing && activeDrawingPageNum && activeTool && activeTool !== 'eraser') ? (() => {
                  if (activeTool === 'freehand') {
                    return {
                      id: 'temp-live-drawing', type: 'freehand' as const, pageIndex: activeDrawingPageNum,
                      x: 0, y: 0, width: 0, height: 0, points: freehandPoints,
                      color: currentColor, strokeWidth: currentStrokeWidth, opacity: currentOpacity
                    };
                  } else if (['highlight', 'underline', 'strikeout', 'squiggly'].includes(activeTool)) {
                    let width = Math.abs(currentPos.x - startPos.x);
                    let height = Math.abs(currentPos.y - startPos.y);
                    let x = Math.min(startPos.x, currentPos.x);
                    let y = Math.min(startPos.y, currentPos.y);
                    if (height < 18) {
                      height = Math.max(18, height);
                      y = startPos.y - 9;
                    }
                    return {
                      id: 'temp-live-drawing', type: activeTool as any, pageIndex: activeDrawingPageNum,
                      x, y, width, height,
                      color: currentColor, strokeWidth: currentStrokeWidth, opacity: activeTool === 'highlight' ? currentOpacity : 1
                    };
                  } else if (activeTool === 'redaction') {
                    let width = Math.abs(currentPos.x - startPos.x);
                    let height = Math.abs(currentPos.y - startPos.y);
                    let x = Math.min(startPos.x, currentPos.x);
                    let y = Math.min(startPos.y, currentPos.y);
                    if (height < 18) {
                      height = Math.max(18, height);
                      y = startPos.y - 9;
                    }
                    return {
                      id: 'temp-live-drawing', type: 'rectangle' as const, pageIndex: activeDrawingPageNum,
                      x, y, width, height,
                      color: '#000000', strokeWidth: 1, opacity: 0.7
                    };
                  } else if (['line', 'arrow', 'callout', 'rectangle', 'ellipse', 'link'].includes(activeTool as string)) {
                    const width = Math.abs(currentPos.x - startPos.x);
                    const height = Math.abs(currentPos.y - startPos.y);
                    const x = Math.min(startPos.x, currentPos.x);
                    const y = Math.min(startPos.y, currentPos.y);
                    const points = (activeTool === 'line' || activeTool === 'arrow' || activeTool === 'callout') ? [startPos, currentPos] : undefined;
                    return {
                      id: 'temp-live-drawing', type: activeTool as any, pageIndex: activeDrawingPageNum,
                      x, y, width, height, points,
                      color: currentColor, strokeWidth: currentStrokeWidth, opacity: currentOpacity
                    };
                  }
                })() : null;

                return row.map((p, pIdx) => {
                  let pLeft: number | undefined = undefined;
                  const cW = containerDimensions.width || 0;
                  const cH = containerDimensions.height || 0;
                  const pageDim = dimsFor(p);
                  const firstWidth = dimsFor(row[0]).width * scale;
                  const thisWidth = pageDim.width * scale;
                  if (row.length === 2) {
                    if (pIdx === 0) pLeft = Math.max(0, cW / 2 - firstWidth);
                    if (pIdx === 1) pLeft = Math.max(firstWidth, cW / 2);
                  } else {
                    pLeft = Math.max(0, cW / 2 - thisWidth / 2);
                  }
                  
                  const displayAnns = annotations.map(a => (liveResizingAnn && a.id === liveResizingAnn.id ? liveResizingAnn : (liveMovingAnn && a.id === liveMovingAnn.id ? liveMovingAnn : a)));
                  const pageAnnotations = (liveAnn && liveAnn.pageIndex === p) ? [...displayAnns, liveAnn] : displayAnns;

                  return (
                    <React.Fragment key={p}>
                      <PageRenderer 
                        pageNum={p}
                        pdfDoc={pdfDoc!}
                        scale={scale}
                        rotation={rotation}
                        containerWidth={cW}
                        containerHeight={cH}
                        scrollTop={scrollPos.top}
                        scrollLeft={scrollPos.left}
                        pageTop={rTop}
                        pageLeft={pLeft}
                        basePageWidth={pageDim.width}
                        basePageHeight={pageDim.height}
                        activeTab={activeTab}
                        activeTool={activeTool}
                        annotations={pageAnnotations}
                        transientHighlights={transientHighlights?.filter(h => h.pageIndex === p) || []}
                        selectedAnnotationId={selectedAnnotationId}
                        activeSearchResult={activeSearchResult}
                        onMouseDown={handleMouseDown}
                        onMouseMove={handleMouseMove}
                        onMouseUp={handleMouseUp}
                        onAnnotationClick={handleEraserClick}
                        onAnnotationDoubleClick={handleAnnotationDoubleClick}
                        onStartResize={handleStartResize}
                        onStartMove={handleStartMove}
                        onAnnotationMouseEnter={handleEraserMove}
                        onClearSelection={() => {
                          if (justCreatedLinkRef.current || isLinkModalOpen) {
                            justCreatedLinkRef.current = false;
                            return;
                          }
                          setSelectedAnnotationId(null);
                          setContextMenuPos(null);
                        }}
                        watermark={watermark}
                        watermarkText={watermarkText}
                        redactions={combinedRedactions}
                        onDiscardRedaction={handleDiscardRedaction}
                        onRendered={handlePageRendered}
                        hideAnnotationsUntilPageRendered={hideAnnotationsUntilPageRendered}
                        onLinkClick={handleLinkClick}
                        formManager={formLayerManager}
                        activeFormTool={activeFormTool}
                        setActiveFormTool={setActiveFormTool}
                        canFillForms={permissions?.canFillForms !== false}
                        readonlyForms={readonlyForms}
                        renderPdfFormFields={renderPdfFormFields}
                        showFlowOrder={showFlowOrder}
                        selectedRoleFilter={selectedRoleFilter}
                        highlightedRoleId={highlightedRoleId}
                      />
                      {compareState.isActive && compareState.mode === 'overlay' && pdfDocB && (
                        <div style={{
                          position: 'absolute',
                          top: `${rTop}px`,
                          left: pLeft !== undefined ? `${pLeft}px` : '0px',
                          width: `${pageDim.width * scale}px`,
                          height: `${pageDim.height * scale}px`,
                          pointerEvents: 'none',
                          mixBlendMode: compareState.blendMode as any,
                          opacity: compareState.opacityB,
                          zIndex: 12,
                          filter: 'contrast(1.2) brightness(0.95)'
                        }}>
                          <PageRenderer 
                            pageNum={p}
                            pdfDoc={pdfDocB}
                            scale={scale}
                            rotation={rotation}
                            containerWidth={cW}
                            containerHeight={cH}
                            scrollTop={scrollPos.top}
                            scrollLeft={scrollPos.left}
                            pageTop={0}
                            pageLeft={0}
                            basePageWidth={pageDim.width}
                            basePageHeight={pageDim.height}
                            activeTab={activeTab}
                            activeTool={null}
                            annotations={[]}
                            selectedAnnotationId={null}
                            activeSearchResult={null}
                            onMouseDown={() => {}}
                            onMouseMove={() => {}}
                            onMouseUp={() => {}}
                            onAnnotationClick={() => {}}
                            onAnnotationMouseEnter={() => {}}
                            onClearSelection={() => {}}
                          />
                        </div>
                      )}
                      {compareState.isActive && (
                        <div style={{
                          position: 'absolute',
                          top: `${rTop}px`,
                          left: pLeft !== undefined ? `${pLeft}px` : '0px',
                          width: `${pageDim.width * scale}px`,
                          height: `${pageDim.height * scale}px`,
                          pointerEvents: 'none',
                          zIndex: 16
                        }}>
                          <DiffHighlightOverlay
                            boxes={[
                              ...(compareState.pageDiffsA?.[p] || []),
                              ...(compareState.pageDiffsB?.[p] || [])
                            ]}
                            scale={scale}
                            selectedDiffId={compareState.diffItems[compareState.currentDiffIndex]?.id}
                            onSelectDiff={(id) => {
                              const idx = compareState.diffItems.findIndex(d => d.id === id);
                              if (idx !== -1) handleSelectDiff(idx);
                            }}
                          />
                        </div>
                      )}
                      {activeTextEditor && activeTextEditor.pageIndex === p && (() => {
                        const unW = rotation % 180 === 0 ? pageDim.width : pageDim.height;
                        const unH = rotation % 180 === 0 ? pageDim.height : pageDim.width;
                        const rotEditorPos = convertToRotated(activeTextEditor.x, activeTextEditor.y, rotation, unW, unH);
                        return (
                          <div style={{
                            position: 'absolute',
                            left: `${(pLeft || 0) + rotEditorPos.x * scale}px`,
                            top: `${rTop + rotEditorPos.y * scale}px`,
                            zIndex: 50,
                            backgroundColor: '#fff',
                            boxShadow: '0 2px 8px rgba(0,0,0,0.2)',
                            borderRadius: '4px',
                            display: 'flex',
                            flexDirection: 'column'
                          }}>
                          <textarea
                            ref={textareaRef}
                            value={currentText}
                            onChange={e => setCurrentText(e.target.value)}
                            onBlur={(e) => {
                              // Only commit on blur if we are not clicking inside the editor container
                              if (!e.currentTarget.parentElement?.contains(e.relatedTarget as Node)) {
                                commitTextAnnotation();
                              }
                            }}
                            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commitTextAnnotation(); } }}
                            style={{
                              backgroundColor: 'transparent',
                              border: 'none',
                              color: currentColor,
                              fontSize: '16px',
                              fontFamily: 'sans-serif',
                              minWidth: '150px',
                              minHeight: '40px',
                              outline: 'none',
                              resize: 'both',
                              padding: '8px'
                            }}
                            placeholder={activeTextEditor.type === 'note' ? "Note text..." : "Type text..."}
                            autoFocus
                          />
                          <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '4px 8px', borderTop: '1px solid #eee' }}>
                            <button 
                              onMouseDown={(e) => { e.preventDefault(); commitTextAnnotation(); }}
                              style={{ padding: '4px 12px', background: 'var(--primary)', color: '#fff', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '12px' }}
                            >
                              Save
                            </button>
                          </div>
                        </div>
                      );
                    })()}
                    </React.Fragment>
                  );
                });
              };

              if (pageTransition === 'continuous') {
                return (
                  <div style={{ 
                    position: 'relative', width: '100%', height: `${rowLayout.total}px`
                  }}>
                    {rows.map((row, rIndex) => renderRow(row, rIndex, true))}
                  </div>
                );
              } else {
                const currentRowIndex = Math.max(0, rows.findIndex(row => row.includes(pageNum)));
                const currentRow = rows[currentRowIndex] || [];
                return (
                  <div style={{ 
                    position: 'relative', width: '100%', minHeight: `${rowLayout.heights[currentRowIndex] ?? 0}px`
                  }}>
                    {renderRow(currentRow, currentRowIndex, false)}
                  </div>
                );
              }
            })()}
          </div>
          
          {/* Pagination Controls for Page-By-Page */}
          {pageTransition === 'page-by-page' && pdfDoc && (
            <div style={{
              position: 'absolute',
              bottom: '16px',
              left: '50%',
              transform: 'translateX(-50%)',
              display: 'flex',
              alignItems: 'center',
              gap: '16px',
              backgroundColor: 'rgba(30, 30, 30, 0.8)',
              padding: '8px 16px',
              borderRadius: '24px',
              color: '#fff',
              zIndex: 100,
              boxShadow: '0 4px 12px rgba(0,0,0,0.15)'
            }}>
              <button 
                onClick={() => setPageNum(Math.max(1, pageNum - 1))}
                disabled={pageNum <= 1}
                style={{ background: 'none', border: 'none', color: pageNum <= 1 ? '#888' : '#fff', cursor: pageNum <= 1 ? 'default' : 'pointer', display: 'flex', alignItems: 'center' }}
              >
                <ChevronLeft size={20} />
              </button>
              <span style={{ fontSize: '13px', fontWeight: 500 }}>
                Page {pageNum} of {pdfDoc.numPages}
              </span>
              <button 
                onClick={() => setPageNum(Math.min(pdfDoc.numPages, pageNum + 1))}
                disabled={pageNum >= pdfDoc.numPages}
                style={{ background: 'none', border: 'none', color: pageNum >= pdfDoc.numPages ? '#888' : '#fff', cursor: pageNum >= pdfDoc.numPages ? 'default' : 'pointer', display: 'flex', alignItems: 'center' }}
              >
                <ChevronRight size={20} />
              </button>
            </div>
          )}
          
          {/* Modals and Overlays */}  
            {!pdfDoc && (
              <div style={{
                position: 'absolute',
                top: 0, left: 0, right: 0, bottom: 0,
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--text-muted)',
                padding: '24px',
                textAlign: 'center'
              }}>
                {loadError ? (
                  <>
                    <div style={{ fontWeight: 600, color: 'var(--text-color)' }}>
                      {loadError.name === 'PasswordException' ? 'This document is password protected.' : 'The document could not be loaded.'}
                    </div>
                    <div style={{ fontSize: '12px', maxWidth: '480px', wordBreak: 'break-word' }}>{loadError.message}</div>
                  </>
                ) : initialDoc ? 'Loading document…' : 'No document loaded.'}
              </div>
            )}

            {/* Pagination Floating Overlay (positioned within the viewer, not the window) */}
            {pdfDoc && (
              components?.PageBar ? (
                <components.PageBar
                  pageNum={pageNum}
                  numPages={pdfDoc.numPages}
                  onPrevPage={() => scrollToPage(Math.max(1, pageNum - 1))}
                  onNextPage={() => scrollToPage(Math.min(pdfDoc.numPages, pageNum + 1))}
                  onGoToPage={(targetPage) => scrollToPage(targetPage)}
                />
              ) : (
                <div className="tspdf-page-bar" style={{
                  position: 'absolute',
                  bottom: '24px',
                  left: '50%',
                  transform: 'translateX(-50%)',
                  backgroundColor: 'rgba(0, 0, 0, 0.75)',
                  color: 'white',
                  padding: '8px 16px',
                  borderRadius: '24px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '16px',
                  zIndex: 100,
                  boxShadow: '0 4px 12px rgba(0,0,0,0.2)',
                  backdropFilter: 'blur(4px)'
                }}>
                  <button 
                    onClick={() => scrollToPage(Math.max(1, pageNum - 1))}
                    disabled={pageNum <= 1}
                    style={{ background: 'none', border: 'none', color: pageNum <= 1 ? 'rgba(255,255,255,0.3)' : 'white', cursor: pageNum <= 1 ? 'default' : 'pointer', display: 'flex', padding: 0 }}
                  >
                    <ChevronLeft size={20} />
                  </button>
                  <span style={{ fontSize: '13px', fontWeight: 500, minWidth: '80px', textAlign: 'center' }}>
                    {labels.pageLabel} {pageNum} / {pdfDoc.numPages}
                  </span>
                  <button 
                    onClick={() => scrollToPage(Math.min(pdfDoc.numPages, pageNum + 1))}
                    disabled={pageNum >= pdfDoc.numPages}
                    style={{ background: 'none', border: 'none', color: pageNum >= pdfDoc.numPages ? 'rgba(255,255,255,0.3)' : 'white', cursor: pageNum >= pdfDoc.numPages ? 'default' : 'pointer', display: 'flex', padding: 0 }}
                  >
                    <ChevronRight size={20} />
                  </button>
                </div>
              )
            )}
            
            {/* Annotation Context Menu */}
            {selectedAnnotationId && contextMenuPos && annotations.some(a => a.id === selectedAnnotationId) && (
              <AnnotationContextMenu
                annotation={annotations.find(a => a.id === selectedAnnotationId)!}
                position={contextMenuPos}
                onCopy={() => {
                  const annToCopy = annotations.find(a => a.id === selectedAnnotationId);
                  if (annToCopy) {
                    const newAnn = { ...annToCopy, id: newAnnotationId(), author: undefined, authorId: undefined, createdAt: undefined, modifiedAt: undefined, readOnly: undefined, xfdfExtras: undefined, x: annToCopy.x + 20, y: annToCopy.y + 20 };
                    commitAnnotations([...annotations, newAnn]);
                  }
                  setSelectedAnnotationId(null);
                  setContextMenuPos(null);
                }}
                onDelete={() => {
                  commitAnnotations(annotations.filter(a => a.id !== selectedAnnotationId));
                  setSelectedAnnotationId(null);
                  setContextMenuPos(null);
                }}
                onUpdateColor={(color: string) => {
                  commitAnnotations(annotations.map(a => a.id === selectedAnnotationId ? { ...a, color } : a));
                }}
                onOpenLinkModal={() => {
                  setIsLinkModalOpen(true);
                  setContextMenuPos(null);
                }}
                permissions={permissions}
              />
            )}
            {compareState.isActive && compareState.showCurtain && (
              <CompareCurtainSlider
                positionPercent={compareState.curtainPosition}
                onChangePosition={(pos) => setCompareState(prev => ({ ...prev, curtainPosition: pos }))}
                containerRef={containerRef}
              />
            )}
            {enableTextSelection !== false && showSelectionTooltip !== false && (
              <TextSelectionTooltip
                containerRef={containerRef}
                onCopy={(text) => bus.emit('action-text-copied', { text })}
                onAnnotateSelection={handleAnnotateSelection}
              />
            )}

            {/* Signature Sticky / Index Flags attached to the side of the viewer */}
            {formLayerManager && !readonlyForms && (
              <SignatureIndexFlags
                formManager={formLayerManager}
                activeTab={activeTab}
                onJumpToPage={(p) => scrollToPage(p, { smooth: true })}
              />
            )}
          </div>
        </>
      )}

      {compareState.isActive && (
        <DiffSummarySidebar
          isOpen={isDiffSidebarOpen}
          onClose={() => setIsDiffSidebarOpen(false)}
          diffItems={compareState.diffItems}
          textDiffs={textDiffs}
          currentDiffIndex={compareState.currentDiffIndex}
          onSelectDiff={(idx, item) => handleSelectDiff(idx, item)}
          onJumpToPage={(p) => scrollToPage(p)}
        />
      )}
      </div>
      </div>
      
      {pendingSignature && (
        <FormSignatureModal
          field={{
            id: '__signature_tool__',
            name: '__signature_tool__',
            type: 'signature',
            signatureType: 'electronic',
            label: 'Signature',
            pageIndex: pendingSignature.pageIndex,
            x: pendingSignature.x,
            y: pendingSignature.y,
            width: SIGNATURE_DEFAULT_WIDTH,
            height: SIGNATURE_DEFAULT_HEIGHT,
          } as FormField}
          electronicOnly
          currentUser={formManager?.getCurrentUser()}
          adoptedSignature={formManager?.getAdoptedSignature()}
          defaultSignerName={formManager?.getEffectiveSignerName?.() || ''}
          onSave={(val) => {
            const pending = pendingSignature;
            setPendingSignature(null);
            if (val.dataUrl) void placeSignature(pending, val.dataUrl, val.signerName);
          }}
          // Cancel: close the dialog, keep the tool armed so the signer can click again.
          onClose={() => setPendingSignature(null)}
        />
      )}

      {isLinkModalOpen && selectedAnnotationId && (
        <InsertLinkModal
          initialUrl={annotations.find(a => a.id === selectedAnnotationId)?.linkUrl || ''}
          initialText={annotations.find(a => a.id === selectedAnnotationId)?.text || ''}
          showTextInput={!annotations.find(a => a.id === selectedAnnotationId)?.width || annotations.find(a => a.id === selectedAnnotationId)?.text === '' || annotations.find(a => a.id === selectedAnnotationId)?.text !== undefined}
          onClose={() => {
            const ann = annotations.find(a => a.id === selectedAnnotationId);
            if (ann && !ann.linkUrl) {
               commitAnnotations(annotations.filter(a => a.id !== selectedAnnotationId));
            }
            setIsLinkModalOpen(false);
            setSelectedAnnotationId(null);
          }}
          onSave={(url, text) => {
            commitAnnotations(annotations.map(a => {
              if (a.id === selectedAnnotationId) {
                const newText = text !== undefined ? text : a.text;
                const newWidth = newText ? Math.max(100, newText.length * 8 + 20) : a.width;
                return { ...a, linkUrl: url, text: newText, width: newWidth };
              }
              return a;
            }));
            setIsLinkModalOpen(false);
            setSelectedAnnotationId(null);
          }}
        />
      )}
      {sidebars && (
        <Sidebar
          isOpen={rightSidebarOpen}
          activeTab={sidebarTab}
          setActiveTab={setSidebarTab}
          annotations={annotations}
          setAnnotations={commitAnnotations}
          selectedAnnotationId={selectedAnnotationId}
          setSelectedAnnotationId={setSelectedAnnotationId}
          onSearch={search}
          searchResults={searchResults}
          isSearching={isSearching}
          searchProgress={searchProgress}
          onResultClick={handleSearchResultClick}
          onLinkClick={handleLinkClick}
        />
      )}
    </div>
  );
}

function ToolButton({ icon, active, onClick, label, disabled }: { icon: React.ReactNode, active?: boolean, onClick: () => void, label: string, disabled?: boolean }) {
  return (
    <button
      onClick={disabled ? undefined : onClick}
      title={label}
      disabled={disabled}
      style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        width: '28px', height: '28px', border: 'none', borderRadius: '4px',
        backgroundColor: active ? '#e6f0fa' : 'transparent',
        color: active ? 'var(--primary)' : 'var(--text-color)',
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.38 : 1,
        pointerEvents: disabled ? 'none' : 'auto'
      }}
      onMouseEnter={e => { if (!active && !disabled) e.currentTarget.style.backgroundColor = '#f3f4f6'; }}
      onMouseLeave={e => { if (!active && !disabled) e.currentTarget.style.backgroundColor = 'transparent'; }}
    >
      {icon}
    </button>
  );
}

function SquigglyIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 8v5a4 4 0 0 0 8 0V8" />
      <path d="M4 19c1.5-1.5 2.5-1.5 4 0s2.5 1.5 4 0 2.5-1.5 4 0 2.5 1.5 4 0" />
    </svg>
  );
}


