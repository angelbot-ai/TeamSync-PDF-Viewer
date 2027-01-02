/**
 * © 2026 AngelBot Ai Pvt Ltd. All rights reserved.
 */
import React, { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import { type SearchResult } from '../hooks/usePdfSearch';
import type { Redaction, WatermarkOptions, TransientHighlight } from '../core/types';
import type { Annotation } from '../annotations/types';
import { getRotationTransform, convertToRotatedRect, normalizeRotation } from '../utils/rotationUtils';
import { calculateSafeRenderScale } from '../utils/zoomUtils';
import { sanitizeImageUrl } from '../utils/linkUtils';
import { FormFieldLayer } from './FormFieldLayer';
import type { FormManager } from '../forms/FormManager';
import type { FormToolType } from '../forms/types';

export type { Annotation };

interface PageRendererProps {
  pageNum: number;
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  scale: number;
  rotation: number;
  containerWidth: number;
  containerHeight: number;
  scrollTop: number;
  scrollLeft: number;
  pageTop: number;
  pageLeft?: number;
  basePageWidth: number;
  basePageHeight: number;
  
  // App state
  activeTab: string;
  activeTool: string | null;
  annotations: Annotation[];
  selectedAnnotationId: string | null;
  activeSearchResult: SearchResult | null;
  transientHighlights?: TransientHighlight[];

  // Handlers
  onMouseDown: (e: React.MouseEvent<Element>, pageNum: number) => void;
  onMouseMove: (e: React.MouseEvent<Element>, pageNum: number) => void;
  onMouseUp: (e: React.MouseEvent<Element>, pageNum: number) => void;
  onAnnotationClick: (id: string, e: React.MouseEvent) => void;
  onAnnotationDoubleClick?: (id: string, e: React.MouseEvent) => void;
  onStartResize?: (id: string, handle: string, e: React.MouseEvent, pageNum: number) => void;
  onStartMove?: (id: string, e: React.MouseEvent, pageNum: number) => void;
  onAnnotationMouseEnter: (id: string) => void;
  onClearSelection: () => void;
  watermark?: WatermarkOptions;
  watermarkText?: string;
  redactions?: Redaction[];
  onDiscardRedaction?: (redaction: Redaction) => void;
  /** Called after the page canvas has been painted (used for first-page-rendered telemetry). */
  onRendered?: (pageNum: number) => void;
  /** Whether to hide annotations and transient highlights until the page canvas has finished rendering. Default: true. */
  hideAnnotationsUntilPageRendered?: boolean;
  onLinkClick?: (url: string, annotation?: Annotation, e?: React.MouseEvent) => void;
  formManager?: FormManager;
  activeFormTool?: FormToolType;
  setActiveFormTool?: (tool: FormToolType) => void;
  canFillForms?: boolean;
  readonlyForms?: boolean;
  renderPdfFormFields?: boolean;
  showFlowOrder?: boolean;
  selectedRoleFilter?: string | null;
  highlightedRoleId?: string | null;
  isInViewport?: boolean;
}

function PageRendererComponent({
  pageNum, pdfDoc, scale, rotation, containerWidth: _containerWidth, containerHeight: _containerHeight,
  scrollTop: _scrollTop, scrollLeft: _scrollLeft, pageTop, pageLeft = 0, basePageWidth, basePageHeight,
  activeTab, activeTool, annotations, selectedAnnotationId, activeSearchResult, transientHighlights,
  onMouseDown, onMouseMove, onMouseUp, onAnnotationClick, onAnnotationDoubleClick, onStartResize, onStartMove,
  onAnnotationMouseEnter, onClearSelection,
  watermark, watermarkText, redactions, onDiscardRedaction, onRendered,
  hideAnnotationsUntilPageRendered = true, onLinkClick,
  formManager, activeFormTool = 'select', setActiveFormTool, canFillForms = true, readonlyForms = false, renderPdfFormFields = true,
  showFlowOrder = true, selectedRoleFilter = null, highlightedRoleId = null,
  isInViewport: propIsInViewport
}: PageRendererProps) {
  const [redrawNonce, setRedrawNonce] = useState(0);
  const onRenderedRef = useRef(onRendered);
  useEffect(() => {
    onRenderedRef.current = onRendered;
  }, [onRendered]);
  const pageContainerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  const renderTaskRef = useRef<any>(null);
  const pageProxyRef = useRef<pdfjsLib.PDFPageProxy | null>(null);
  const hasRenderedOnceRef = useRef(false);
  const hasLoadedTextRef = useRef(false);
  const [isCanvasRendered, setIsCanvasRendered] = useState(false);
  const [textContent, setTextContent] = useState<any>(null);

  // Virtualization: only allocate heavy GPU canvas memory when page is in or near viewport (800px buffer)
  const [internalIsInViewport, setInternalIsInViewport] = useState<boolean>(() => {
    return typeof IntersectionObserver === 'undefined' || pageNum === 1;
  });
  const isInViewport = propIsInViewport ?? (typeof IntersectionObserver === 'undefined' ? true : internalIsInViewport);

  useEffect(() => {
    if (typeof propIsInViewport === 'boolean' || typeof IntersectionObserver === 'undefined') return;
    const el = pageContainerRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) {
          setInternalIsInViewport(entry.isIntersecting);
        }
      },
      {
        rootMargin: '800px 0px 800px 0px',
        threshold: 0,
      }
    );

    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, [pageNum, propIsInViewport]);

  // When scrolling far out of viewport, free GPU canvas backbuffer textures and text layer nodes
  useEffect(() => {
    if (!isInViewport) {
      if (renderTaskRef.current) {
        try { renderTaskRef.current.cancel(); } catch {}
        renderTaskRef.current = null;
      }
      const canvas = canvasRef.current;
      if (canvas && hasRenderedOnceRef.current) {
        canvas.width = 0;
        canvas.height = 0;
        hasRenderedOnceRef.current = false;
        setIsCanvasRendered(false);
      }
      if (textLayerRef.current) {
        textLayerRef.current.innerHTML = '';
      }
    }
  }, [isInViewport]);

  const scaledWidth = basePageWidth * scale;
  const scaledHeight = basePageHeight * scale;

  const [prevDocAndPage, setPrevDocAndPage] = useState({ pdfDoc, pageNum, rotation });
  if (prevDocAndPage.pdfDoc !== pdfDoc || prevDocAndPage.pageNum !== pageNum || prevDocAndPage.rotation !== rotation) {
    setPrevDocAndPage({ pdfDoc, pageNum, rotation });
    setIsCanvasRendered(false);
  }

  useEffect(() => {
    hasRenderedOnceRef.current = false;
  }, [pdfDoc, pageNum, rotation]);

  // Intersection logic for canvas rendering (tile rendering to save memory)
  useEffect(() => {
    let isCancelled = false;
    let timer: any = null;

    const renderCanvas = async () => {
      if (!canvasRef.current || !pdfDoc || !isInViewport) return;
      if (renderTaskRef.current) {
        try { renderTaskRef.current.cancel(); } catch {}
        renderTaskRef.current = null;
      }

      let currentPage: pdfjsLib.PDFPageProxy | null = null;
      try {
        const page = await pdfDoc.getPage(pageNum);
        if (isCancelled) {
          try { page.cleanup?.(); } catch {}
          return;
        }
        currentPage = page;
        pageProxyRef.current = page;

        const rawDpr = typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1;
        // Support up to 3x high-DPI displays (Retina/4K/OLED), with at least 1.5x supersampling on 1x displays for crisp text
        const outputScale = Math.min(Math.max(rawDpr, 1.5), 3);
        const normalizedRot = normalizeRotation(page.rotate + rotation);
        const unscaledViewport = page.getViewport({ scale: 1.0, rotation: normalizedRot });

        let renderScale = calculateSafeRenderScale(
          scale,
          outputScale,
          unscaledViewport.width,
          unscaledViewport.height
        );

        let viewport = page.getViewport({ scale: renderScale, rotation: normalizedRot });

        const tempCanvas = document.createElement('canvas');
        tempCanvas.width = Math.floor(viewport.width);
        tempCanvas.height = Math.floor(viewport.height);
        let ctx = (tempCanvas.getContext('2d', { alpha: false }) || tempCanvas.getContext('2d')) as CanvasRenderingContext2D | null;
        if (!ctx) {
          // If GPU canvas memory allocation fails, fall back to safe half scale
          renderScale = renderScale * 0.5;
          viewport = page.getViewport({ scale: renderScale, rotation: normalizedRot });
          tempCanvas.width = Math.floor(viewport.width);
          tempCanvas.height = Math.floor(viewport.height);
          ctx = (tempCanvas.getContext('2d', { alpha: false }) || tempCanvas.getContext('2d')) as CanvasRenderingContext2D | null;
        }
        if (!ctx || isCancelled) {
          tempCanvas.width = 0;
          tempCanvas.height = 0;
          return;
        }

        // Initialize with crisp white background for subpixel text rendering
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, tempCanvas.width, tempCanvas.height);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';

        const renderParams: any = {
          canvasContext: ctx,
          canvas: tempCanvas,
          viewport: viewport,
        };
        if (renderPdfFormFields === false) {
          renderParams.annotationMode = (pdfjsLib as any).AnnotationMode?.ENABLE_FORMS ?? 2;
        }
        const renderTask = page.render(renderParams);
        renderTaskRef.current = renderTask;
        await renderTask.promise;
        renderTaskRef.current = null;
        
        // --- Pixel Masking (Redactions) ---
        if (redactions && redactions.length > 0) {
          ctx.save();
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          const unW = rotation % 180 === 0 ? basePageWidth : basePageHeight;
          const unH = rotation % 180 === 0 ? basePageHeight : basePageWidth;
          
          for (const redaction of redactions) {
            if (redaction.pageIndex === pageNum) {
              const rotRect = convertToRotatedRect(redaction.x, redaction.y, redaction.width, redaction.height, rotation, unW, unH);
              const vX = rotRect.x * renderScale;
              const vY = rotRect.y * renderScale;
              const vW = rotRect.width * renderScale;
              const vH = rotRect.height * renderScale;
              
              if (redaction.status === 'applied' || redaction.status === undefined) {
                ctx.fillStyle = '#000000';
                ctx.fillRect(Math.floor(vX), Math.floor(vY), Math.ceil(vW), Math.ceil(vH));
              } else {
                ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
                ctx.fillRect(Math.floor(vX), Math.floor(vY), Math.ceil(vW), Math.ceil(vH));
                ctx.lineWidth = Math.max(1, 2 * (renderScale / (scale || 1)));
                ctx.strokeStyle = '#dc2626';
                ctx.strokeRect(Math.floor(vX), Math.floor(vY), Math.ceil(vW), Math.ceil(vH));
              }
            }
          }
          ctx.restore();
        }

        // --- Forensic Watermark Rendering ---
        const wm = watermark || (watermarkText ? { text: watermarkText, opacity: 0.15, size: 24, mode: 'tiled', color: '#000000' } : undefined);
        if (wm && wm.text) {
          ctx.save();
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          
          const opacity = wm.opacity ?? 0.15;
          const mode = wm.mode ?? 'tiled';
          const defaultSize = mode === 'single' ? 48 : 18;
          const size = (wm.size ?? defaultSize) * renderScale;
          const text = wm.text;
          
          ctx.fillStyle = wm.color ?? '#000000';
          ctx.globalAlpha = opacity;
          ctx.font = `600 ${size}px sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          
          const canvasW = tempCanvas.width;
          const canvasH = tempCanvas.height;
          
          if (mode === 'single') {
            ctx.translate(canvasW / 2, canvasH / 2);
            ctx.rotate(-Math.PI / 4);
            ctx.fillText(text, 0, 0);
          } else {
            const stepX = size * text.length * 0.8 + 100 * renderScale;
            const stepY = 180 * renderScale;
            const diag = Math.sqrt(canvasW * canvasW + canvasH * canvasH);
            
            ctx.translate(canvasW / 2, canvasH / 2);
            ctx.rotate(-Math.PI / 4);
            
            for (let y = -diag; y < diag; y += stepY) {
              const rowOffset = (Math.abs(y / stepY) % 2) * (stepX / 2);
              for (let x = -diag; x < diag; x += stepX) {
                ctx.fillText(text, x + rowOffset, y);
              }
            }
          }
          ctx.restore();
        }

        // Transfer rendered contents to displayed canvas element
        const destCanvas = canvasRef.current;
        if (destCanvas && !isCancelled) {
          destCanvas.width = tempCanvas.width;
          destCanvas.height = tempCanvas.height;
          const destCtx = (destCanvas.getContext('2d', { alpha: false }) || destCanvas.getContext('2d')) as CanvasRenderingContext2D | null;
          if (destCtx) {
            destCtx.imageSmoothingEnabled = true;
            destCtx.imageSmoothingQuality = 'high';
            destCtx.drawImage(tempCanvas, 0, 0);
            hasRenderedOnceRef.current = true;
            setIsCanvasRendered(true);
            onRenderedRef.current?.(pageNum);
          } else {
            destCanvas.width = 0;
            destCanvas.height = 0;
            setIsCanvasRendered(false);
          }
        }
        // Immediately release offscreen canvas GPU texture memory
        tempCanvas.width = 0;
        tempCanvas.height = 0;
      } catch (err: any) {
        if (err?.name !== 'RenderingCancelledException') {
          console.error(`Page ${pageNum} render failed:`, err);
        }
      } finally {
        if (currentPage) {
          try { currentPage.cleanup?.(); } catch {}
        }
        if (pageProxyRef.current === currentPage) {
          pageProxyRef.current = null;
        }
      }
    };

    // 0ms on first render, 150ms debounce on subsequent scale changes to allow
    // rapid zoom clicks to scale smoothly at 60 FPS via GPU CSS transforms
    // while PDF.js vector rendering fires once the zoom motion settles.
    const delay = hasRenderedOnceRef.current ? 150 : 0;
    timer = setTimeout(renderCanvas, delay);

    return () => {
      isCancelled = true;
      if (timer) clearTimeout(timer);
      if (renderTaskRef.current) {
        try { renderTaskRef.current.cancel(); } catch {}
        renderTaskRef.current = null;
      }
      if (pageProxyRef.current) {
        try { pageProxyRef.current.cleanup?.(); } catch {}
        pageProxyRef.current = null;
      }
    };
  }, [pageNum, pdfDoc, scale, rotation, basePageWidth, basePageHeight, watermark, watermarkText, redactions, isInViewport, renderPdfFormFields, redrawNonce]);

  // Recover cleanly if the backing 2D/GPU canvas is lost or purged while a tab sits in the background (#21).
  const wasDocumentHiddenRef = useRef(false);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const triggerRedraw = () => {
      hasRenderedOnceRef.current = false;
      setIsCanvasRendered(false);
      setRedrawNonce((n) => n + 1);
    };
    const handleContextLost = (e: Event) => {
      if (typeof (e as any).preventDefault === 'function') e.preventDefault();
      hasRenderedOnceRef.current = false;
      setIsCanvasRendered(false);
    };
    const handleContextRestored = () => {
      triggerRedraw();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        wasDocumentHiddenRef.current = true;
        return;
      }
      if (document.visibilityState === 'visible' && isInViewport) {
        const currentCanvas = canvasRef.current;
        const ctx = currentCanvas?.getContext('2d') as (CanvasRenderingContext2D & { isContextLost?: () => boolean }) | null;
        const lostOrEmpty =
          !currentCanvas ||
          currentCanvas.width === 0 ||
          currentCanvas.height === 0 ||
          Boolean(ctx?.isContextLost?.());
        if (lostOrEmpty || wasDocumentHiddenRef.current) {
          wasDocumentHiddenRef.current = false;
          triggerRedraw();
        }
      }
    };
    canvas.addEventListener('contextlost', handleContextLost);
    canvas.addEventListener('contextrestored', handleContextRestored);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      canvas.removeEventListener('contextlost', handleContextLost);
      canvas.removeEventListener('contextrestored', handleContextRestored);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isInViewport, redrawNonce, pdfDoc, pageNum, rotation]);

  const [prevTextDocAndPage, setPrevTextDocAndPage] = useState({ pdfDoc, pageNum });
  if (prevTextDocAndPage.pdfDoc !== pdfDoc || prevTextDocAndPage.pageNum !== pageNum) {
    setPrevTextDocAndPage({ pdfDoc, pageNum });
    setTextContent(null);
  }

  useEffect(() => {
    hasLoadedTextRef.current = false;
  }, [pdfDoc, pageNum]);

  // Load TextContent independently - gated on viewport and cached
  useEffect(() => {
    if (!isInViewport && !hasRenderedOnceRef.current) return;
    if (hasLoadedTextRef.current) return;
    let isCancelled = false;
    const fetchText = async () => {
      try {
        const page = await pdfDoc.getPage(pageNum);
        const text = await page.getTextContent();
        
        // --- Text Layer Sanitization (Anti-Copy/Paste) ---
        if (redactions && redactions.length > 0) {
          const pageRedactions = redactions.filter(r => r.pageIndex === pageNum);
          if (pageRedactions.length > 0) {
            // Filter out text items that intersect with redactions
            text.items = text.items.filter((item: any) => {
              if (item.str.trim() === '') return true; // Keep whitespace items for layout

              // item.transform: [scaleX, skewY, skewX, scaleY, tx, ty]
              // tx, ty are PDF coordinates (bottom-left origin)
              const itemX = item.transform[4];
              const itemY = item.transform[5];
              const itemW = item.width;
              const itemH = item.height; // Approximate height

              for (const red of pageRedactions) {
                // Check AABB intersection
                const intersectX = Math.max(itemX, red.x) < Math.min(itemX + itemW, red.x + red.width);
                const intersectY = Math.max(itemY, red.y) < Math.min(itemY + itemH, red.y + red.height);
                
                if (intersectX && intersectY) {
                  return false; // Intersects, permanently remove from DOM
                }
              }
              return true;
            });
          }
        }
        
        if (!isCancelled) {
          hasLoadedTextRef.current = true;
          setTextContent(text);
        }
      } catch {}
    };
    fetchText();
    return () => { isCancelled = true; };
  }, [pdfDoc, pageNum, redactions, isInViewport]);

  // Render TextLayer
  useEffect(() => {
    const container = textLayerRef.current;
    if (!textContent || !container || !isInViewport) return;
    let isCancelled = false;

    const renderText = async () => {
      try {
        const page = await pdfDoc.getPage(pageNum);
        if (isCancelled) return;
        const viewport = page.getViewport({ scale: 1, rotation: normalizeRotation(page.rotate + rotation) });

        let sanitizedTextContent = textContent;
        if (redactions && redactions.length > 0) {
          const pageRedactions = redactions.filter(r => r.pageIndex === pageNum);
          if (pageRedactions.length > 0) {
            const filteredItems = textContent.items.filter((item: any) => {
              if (!item.str || item.str.trim() === '') return true;
              const itemX = item.transform[4];
              const itemY = item.transform[5];
              const itemW = item.width;
              const itemH = item.height || Math.abs(item.transform[3]);
              const itemTopY = viewport.height - itemY - itemH;

              for (const red of pageRedactions) {
                const intersectX = Math.max(itemX, red.x) < Math.min(itemX + itemW, red.x + red.width);
                const intersectY = Math.max(itemTopY, red.y) < Math.min(itemTopY + itemH, red.y + red.height);
                if (intersectX && intersectY) {
                  return false;
                }
              }
              return true;
            });
            sanitizedTextContent = { ...textContent, items: filteredItems };
          }
        }

        if (isCancelled) return;
        container.innerHTML = '';
        const textLayer = new pdfjsLib.TextLayer({
          textContentSource: sanitizedTextContent,
          container: container,
          viewport: viewport
        });
        await textLayer.render();
      } catch (e) {
        if (!isCancelled) {
          console.error("TextLayer render failed:", e);
        }
      }
    };
    renderText();
    return () => {
      isCancelled = true;
    };
  }, [textContent, pdfDoc, pageNum, rotation, redactions, isInViewport]);

  // Load Native PDF Link Annotations - gated on viewport and cached
  const [nativeLinks, setNativeLinks] = useState<Array<{ id: string; rect: number[]; url: string }>>([]);
  const hasLoadedLinksRef = useRef(false);
  const [prevLinksDocAndPage, setPrevLinksDocAndPage] = useState({ pdfDoc, pageNum });
  if (prevLinksDocAndPage.pdfDoc !== pdfDoc || prevLinksDocAndPage.pageNum !== pageNum) {
    setPrevLinksDocAndPage({ pdfDoc, pageNum });
    setNativeLinks([]);
  }

  useEffect(() => {
    hasLoadedLinksRef.current = false;
  }, [pdfDoc, pageNum]);

  useEffect(() => {
    if (!isInViewport && !hasRenderedOnceRef.current) return;
    if (hasLoadedLinksRef.current) return;
    let isCancelled = false;
    const fetchNativeLinks = async () => {
      try {
        const page = await pdfDoc.getPage(pageNum);
        const annotations = await page.getAnnotations({ intent: 'display' });
        if (isCancelled) return;
        const links: Array<{ id: string; rect: number[]; url: string }> = [];
        for (let i = 0; i < annotations.length; i++) {
          const a = annotations[i];
          if (a.subtype === 'Link' && Array.isArray(a.rect) && a.rect.length === 4) {
            let targetUrl = a.url;
            if (!targetUrl && a.dest) {
              targetUrl = typeof a.dest === 'string' ? `#${a.dest}` : Array.isArray(a.dest) && typeof a.dest[0] === 'number' ? `#page=${a.dest[0] + 1}` : undefined;
            }
            if (targetUrl) {
              links.push({
                id: a.id || `native-link-${pageNum}-${i}`,
                rect: a.rect,
                url: targetUrl
              });
            }
          }
        }
        if (!isCancelled) {
          hasLoadedLinksRef.current = true;
          setNativeLinks(links);
        }
      } catch {
        // Ignore native annotation retrieval failures
      }
    };
    fetchNativeLinks();
    return () => {
      isCancelled = true;
    };
  }, [pdfDoc, pageNum, isInViewport]);

  const pageAnnotations = annotations.filter(a => a.pageIndex === pageNum);
  const isOverlayVisible = !hideAnnotationsUntilPageRendered || isCanvasRendered;

  return (
    <div 
      ref={pageContainerRef}
      id={`pdf-page-${pageNum}`}
      className="pdf-page-container"
      onClick={() => { if (activeTool === null || activeTool === 'select') onClearSelection(); }}
      style={{
        position: 'absolute',
        top: `${pageTop}px`,
        left: pageLeft !== undefined ? `${pageLeft}px` : '0px',
        width: `${scaledWidth}px`,
        height: `${scaledHeight}px`,
        backgroundColor: '#fff',
        boxShadow: '0 2px 10px rgba(0,0,0,0.1)',
        marginBottom: '16px'
      }}
    >
      <canvas 
        ref={canvasRef} 
        style={{ 
          position: 'absolute', 
          width: '100%', 
          height: '100%', 
          left: 0, 
          top: 0,
          display: 'block',
          visibility: isCanvasRendered ? 'visible' : 'hidden',
          imageRendering: 'auto'
        }} 
      />
      
      <div 
        ref={textLayerRef}
        className="textLayer"
        style={{
          position: 'absolute',
          top: 0, left: 0,
          transform: `scale(${scale})`,
          transformOrigin: 'top left',
          pointerEvents: (isOverlayVisible && activeTool !== 'pan') ? 'auto' : 'none',
          opacity: isOverlayVisible ? 1 : 0,
          visibility: isOverlayVisible ? 'visible' : 'hidden',
          width: `${basePageWidth}px`,
          height: `${basePageHeight}px`,
          zIndex: 2
        }}
      />

      {/* Transient Citation / Search Highlights Layer */}
      {((activeSearchResult && activeSearchResult.pageIndex === pageNum) || (transientHighlights && transientHighlights.length > 0)) && (() => {
        const unW = rotation % 180 === 0 ? basePageWidth : basePageHeight;
        const unH = rotation % 180 === 0 ? basePageHeight : basePageWidth;

        return (
          <div style={{
            position: 'absolute', top: 0, left: 0, width: '100%', height: '100%',
            pointerEvents: 'none', zIndex: 6,
            visibility: isOverlayVisible ? 'visible' : 'hidden',
            opacity: isOverlayVisible ? 1 : 0
          }}>
            <style>{`
              @keyframes tspdf-transient-pulse {
                0% {
                  box-shadow: 0 0 0 0 rgba(234, 179, 8, 0.75), 0 0 8px rgba(234, 179, 8, 0.4);
                }
                50% {
                  box-shadow: 0 0 0 6px rgba(234, 179, 8, 0.25), 0 0 18px rgba(234, 179, 8, 0.7);
                }
                100% {
                  box-shadow: 0 0 0 0 rgba(234, 179, 8, 0.75), 0 0 8px rgba(234, 179, 8, 0.4);
                }
              }
            `}</style>
            {/* Active search result */}
            {activeSearchResult && activeSearchResult.pageIndex === pageNum && activeSearchResult.bounds.map((b, idx) => {
              const rot = convertToRotatedRect(b.x, unH - b.y - b.height, b.width, b.height, rotation, unW, unH);
              return (
                <div key={`search-${idx}`} style={{
                  position: 'absolute',
                  left: `${rot.x * scale}px`,
                  top: `${rot.y * scale}px`,
                  width: `${rot.width * scale}px`,
                  height: `${rot.height * scale}px`,
                  backgroundColor: 'rgba(255, 255, 0, 0.4)',
                  border: '1px solid rgba(255, 255, 0, 0.8)',
                  borderRadius: '2px',
                  boxShadow: '0 0 4px rgba(255, 255, 0, 0.5)'
                }} />
              );
            })}

            {/* Transient Highlights (Citations, external highlights) */}
            {transientHighlights && transientHighlights.filter(th => th.pageIndex === pageNum).map((th, thIdx) => (
              <React.Fragment key={th.id || `th-${thIdx}`}>
                {th.bounds.map((b, bIdx) => {
                  const rot = convertToRotatedRect(b.x, unH - b.y - b.height, b.width, b.height, rotation, unW, unH);
                  const bg = th.color || 'rgba(250, 204, 21, 0.45)';
                  const border = th.borderColor || 'rgba(234, 179, 8, 0.85)';
                  return (
                    <div
                      key={`th-box-${bIdx}`}
                      style={{
                        position: 'absolute',
                        left: `${rot.x * scale}px`,
                        top: `${rot.y * scale}px`,
                        width: `${rot.width * scale}px`,
                        height: `${rot.height * scale}px`,
                        backgroundColor: bg,
                        border: `1.5px solid ${border}`,
                        borderRadius: '3px',
                        animation: th.pulse !== false ? 'tspdf-transient-pulse 2s infinite ease-in-out' : 'none',
                        boxShadow: '0 0 6px rgba(234, 179, 8, 0.4)',
                        zIndex: 7
                      }}
                    >
                      {th.tooltip && bIdx === 0 && (
                        <div style={{
                          position: 'absolute',
                          bottom: '100%',
                          left: '50%',
                          transform: 'translateX(-50%)',
                          marginBottom: '4px',
                          backgroundColor: '#0f172a',
                          color: '#ffffff',
                          fontSize: '11px',
                          fontWeight: 600,
                          padding: '3px 8px',
                          borderRadius: '4px',
                          whiteSpace: 'nowrap',
                          boxShadow: '0 2px 8px rgba(0,0,0,0.25)',
                          zIndex: 10,
                          pointerEvents: 'none'
                        }}>
                          {th.tooltip.length > 60 ? `${th.tooltip.slice(0, 60)}...` : th.tooltip}
                        </div>
                      )}
                    </div>
                  );
                })}
              </React.Fragment>
            ))}
          </div>
        );
      })()}
      
      {/* SVG Annotation Overlay */}
      {(() => {
        const unW = rotation % 180 === 0 ? basePageWidth : basePageHeight;
        const unH = rotation % 180 === 0 ? basePageHeight : basePageWidth;
        const rotTransform = getRotationTransform(rotation, unW, unH);
        return (
          <svg 
            style={{ 
              position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', 
              cursor: ['Annotate', 'Shapes'].includes(activeTab) && activeTool ? (activeTool === 'eraser' ? 'cell' : 'crosshair') : 'default', 
              pointerEvents: (activeTool === null || activeTool === 'pan' || activeTool === 'select' || !isOverlayVisible) ? 'none' : 'auto',
              zIndex: 10,
              visibility: isOverlayVisible ? 'visible' : 'hidden',
              opacity: isOverlayVisible ? 1 : 0
            }}
            viewBox={`0 0 ${basePageWidth} ${basePageHeight}`}
            onMouseDown={(e) => onMouseDown(e, pageNum)}
            onMouseMove={(e) => onMouseMove(e, pageNum)}
            onMouseUp={(e) => onMouseUp(e, pageNum)}
            onMouseLeave={(e) => onMouseUp(e, pageNum)}
          >
            <g transform={rotTransform}>
              {/* Native PDF links */}
              {nativeLinks.map((nl) => {
                const x = nl.rect[0];
                const y = basePageHeight - nl.rect[3];
                const w = Math.max(0, nl.rect[2] - nl.rect[0]);
                const h = Math.max(0, nl.rect[3] - nl.rect[1]);
                return (
                  <rect
                    key={nl.id}
                    x={x}
                    y={y}
                    width={w}
                    height={h}
                    fill="transparent"
                    style={{ pointerEvents: 'all', cursor: 'pointer' }}
                    onClick={(e) => {
                      if (activeTab === 'View') {
                        e.stopPropagation();
                        onLinkClick?.(nl.url, undefined, e);
                      }
                    }}
                  >
                    <title>{nl.url}</title>
                  </rect>
                );
              })}
              <React.Fragment>
                {pageAnnotations.map(ann => {
          const fillColor = (ann.type === 'text' || ann.type === 'callout') ? 'transparent' : `${ann.color}${Math.floor(ann.opacity * 255).toString(16).padStart(2, '0')}`;
          const strokeColor = ann.color;
          const isSelected = selectedAnnotationId === ann.id;
          const blendMode = (ann.type === 'highlight' || ann.opacity < 1) && !['text', 'note', 'callout', 'signature'].includes(ann.type) ? 'multiply' : 'normal';

          const interactionProps = {
            onMouseEnter: () => onAnnotationMouseEnter(ann.id),
            onClick: (e: React.MouseEvent) => {
              onAnnotationClick(ann.id, e);
            },
            onDoubleClick: (e: React.MouseEvent) => {
              onAnnotationDoubleClick?.(ann.id, e);
            },
            onMouseDown: (e: React.MouseEvent) => {
              if (isSelected && onStartMove) {
                e.stopPropagation();
                onStartMove(ann.id, e, pageNum);
              }
            },
            style: { 
              pointerEvents: 'all' as any,
              cursor: activeTool === 'eraser' ? 'pointer' : (isSelected ? 'move' : 'pointer')
            }
          };

          let shape = null;

          if (ann.type === 'rectangle') {
            shape = <rect x={ann.x} y={ann.y} width={ann.width} height={ann.height} fill={fillColor} stroke={strokeColor} strokeWidth={ann.strokeWidth} style={{ mixBlendMode: blendMode }} />;
          } else if (ann.type === 'text' && ann.text) {
            const boxW = ann.width && ann.width > 0 ? ann.width : 180;
            const boxH = ann.height && ann.height > 0 ? ann.height : 40;
            shape = (
              <g>
                <rect x={ann.x} y={ann.y} width={boxW} height={boxH} fill="transparent" style={{ pointerEvents: 'all' }} />
                <foreignObject x={ann.x} y={ann.y} width={boxW} height={boxH} style={{ overflow: 'visible', pointerEvents: 'none' }}>
                  <div
                    style={{
                      width: `${boxW}px`,
                      minHeight: `${boxH}px`,
                      wordBreak: 'break-word',
                      overflowWrap: 'break-word',
                      whiteSpace: 'pre-wrap',
                      color: strokeColor,
                      fontSize: '16px',
                      fontFamily: 'sans-serif',
                      lineHeight: '1.25',
                      userSelect: 'none',
                      boxSizing: 'border-box',
                      padding: '2px 4px'
                    }}
                  >
                    {ann.text}
                  </div>
                </foreignObject>
              </g>
            );
          } else if (ann.type === 'ellipse') {
            shape = <ellipse cx={ann.x + ann.width/2} cy={ann.y + ann.height/2} rx={ann.width/2} ry={ann.height/2} fill={fillColor} stroke={strokeColor} strokeWidth={ann.strokeWidth} style={{ mixBlendMode: blendMode }} />;
          } else if (ann.type === 'line' && ann.points) {
            shape = (
              <g style={{ mixBlendMode: blendMode }}>
                <line x1={ann.points[0].x} y1={ann.points[0].y} x2={ann.points[1].x} y2={ann.points[1].y} stroke="transparent" strokeWidth={Math.max(10, ann.strokeWidth * 3)} />
                <line x1={ann.points[0].x} y1={ann.points[0].y} x2={ann.points[1].x} y2={ann.points[1].y} stroke={strokeColor} strokeWidth={ann.strokeWidth} />
              </g>
            );
          } else if (ann.type === 'arrow' && ann.points) {
            const [p1, p2] = ann.points;
            const angle = Math.atan2(p2.y - p1.y, p2.x - p1.x);
            const headLen = 15 + ann.strokeWidth;
            const h1 = { x: p2.x - headLen * Math.cos(angle - Math.PI / 6), y: p2.y - headLen * Math.sin(angle - Math.PI / 6) };
            const h2 = { x: p2.x - headLen * Math.cos(angle + Math.PI / 6), y: p2.y - headLen * Math.sin(angle + Math.PI / 6) };
            shape = (
              <g style={{ mixBlendMode: blendMode }}>
                <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke="transparent" strokeWidth={Math.max(10, ann.strokeWidth * 3)} />
                <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke={strokeColor} strokeWidth={ann.strokeWidth} />
                <path d={`M ${h1.x} ${h1.y} L ${p2.x} ${p2.y} L ${h2.x} ${h2.y}`} fill="none" stroke={strokeColor} strokeWidth={ann.strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
              </g>
            );
          } else if (ann.type === 'highlight' && ann.width !== undefined && ann.height !== undefined) {
            const hlRects = ann.rects && ann.rects.length > 0 ? ann.rects : [{ x: ann.x, y: ann.y, width: ann.width, height: ann.height }];
            shape = (
              <g style={{ mixBlendMode: 'multiply' }}>
                {hlRects.map((r, i) => (
                  <rect key={i} x={r.x} y={r.y} width={r.width} height={r.height} fill={strokeColor} opacity={ann.opacity} />
                ))}
              </g>
            );
          } else if (ann.type === 'underline') {
            const ulRects = ann.rects && ann.rects.length > 0 ? ann.rects : [{ x: ann.x, y: ann.y, width: ann.width, height: ann.height }];
            const th = ann.strokeWidth || 2;
            shape = (
              <g>
                {ulRects.map((r, i) => (
                  <React.Fragment key={i}>
                    <rect x={r.x} y={r.y} width={r.width} height={r.height} fill="transparent" />
                    <line
                      x1={r.x}
                      y1={r.y + r.height - th / 2}
                      x2={r.x + r.width}
                      y2={r.y + r.height - th / 2}
                      stroke={strokeColor}
                      strokeWidth={th}
                      strokeLinecap="round"
                    />
                  </React.Fragment>
                ))}
              </g>
            );
          } else if (ann.type === 'strikeout') {
            const soRects = ann.rects && ann.rects.length > 0 ? ann.rects : [{ x: ann.x, y: ann.y, width: ann.width, height: ann.height }];
            const th = ann.strokeWidth || 2;
            shape = (
              <g>
                {soRects.map((r, i) => (
                  <React.Fragment key={i}>
                    <rect x={r.x} y={r.y} width={r.width} height={r.height} fill="transparent" />
                    <line
                      x1={r.x}
                      y1={r.y + r.height / 2}
                      x2={r.x + r.width}
                      y2={r.y + r.height / 2}
                      stroke={strokeColor}
                      strokeWidth={th}
                      strokeLinecap="round"
                    />
                  </React.Fragment>
                ))}
              </g>
            );
          } else if (ann.type === 'squiggly') {
            const sqRects = ann.rects && ann.rects.length > 0 ? ann.rects : [{ x: ann.x, y: ann.y, width: ann.width, height: ann.height }];
            const th = ann.strokeWidth || 1.5;
            const generateSquigglyD = (x: number, y: number, width: number) => {
              let d = `M ${x} ${y}`;
              const step = 4;
              let up = true;
              for (let cx = x; cx < x + width; cx += step) {
                const nextX = Math.min(cx + step, x + width);
                const midX = cx + (nextX - cx) / 2;
                const dy = up ? -2.5 : 2.5;
                d += ` Q ${midX} ${y + dy}, ${nextX} ${y}`;
                up = !up;
              }
              return d;
            };
            shape = (
              <g>
                {sqRects.map((r, i) => (
                  <React.Fragment key={i}>
                    <rect x={r.x} y={r.y} width={r.width} height={r.height} fill="transparent" />
                    <path
                      d={generateSquigglyD(r.x, r.y + r.height - 2, r.width)}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth={th}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </React.Fragment>
                ))}
              </g>
            );
          } else if (ann.type === 'opaque') {
            // Imported annotation this viewer cannot edit/render natively: outline + kind label.
            shape = (
              <g>
                <rect x={ann.x} y={ann.y} width={ann.width} height={ann.height} fill="none" stroke={strokeColor} strokeWidth="1" strokeDasharray="3,2" opacity={0.8} />
                {ann.opaqueKind && ann.width > 40 && (
                  <text x={ann.x + 2} y={ann.y - 2} fill={strokeColor} fontSize="8px" fontFamily="sans-serif" opacity={0.8}>{ann.opaqueKind}</text>
                )}
              </g>
            );
          } else if (ann.type === 'link' && ann.width !== undefined && ann.height !== undefined) {
            if (ann.text) {
              const linkColor = ann.color && ann.color !== 'transparent' ? strokeColor : '#007bff';
              shape = (
                <text x={ann.x} y={ann.y + 16} fill={linkColor} fontSize="16px" fontFamily="sans-serif" textDecoration="underline" style={{ cursor: 'pointer' }}>
                  {ann.text}
                </text>
              );
            } else {
              const borderColor = ann.color && ann.color !== 'transparent' ? strokeColor : '#007bff';
              shape = <rect x={ann.x} y={ann.y} width={ann.width} height={ann.height} fill="transparent" stroke={isSelected ? borderColor : `${borderColor}80`} strokeWidth={isSelected ? "2" : "1"} strokeDasharray={isSelected ? "none" : "4"} />;
            }
          } else if (ann.type === 'freehand' && (ann.strokes?.length || ann.points)) {
            const strokes = ann.strokes && ann.strokes.length > 0 ? ann.strokes : [ann.points ?? []];
            shape = (
              <g style={{ mixBlendMode: blendMode }}>
                {strokes.filter(st => st.length > 0).map((st, i) => {
                  const d = `M ${st.map(p => `${p.x},${p.y}`).join(' L ')}`;
                  return (
                    <React.Fragment key={i}>
                      <path d={d} fill="none" stroke="transparent" strokeWidth={Math.max(10, ann.strokeWidth * 3)} strokeLinejoin="round" strokeLinecap="round" />
                      <path d={d} fill="none" stroke={strokeColor} strokeWidth={ann.strokeWidth} strokeLinejoin="round" strokeLinecap="round" />
                    </React.Fragment>
                  );
                })}
              </g>
            );
          } else if (ann.type === 'note') {
            shape = (
              <g transform={`translate(${ann.x}, ${ann.y})`}>
                <rect width="24" height="24" rx="4" fill={fillColor} stroke={strokeColor} strokeWidth={ann.strokeWidth} />
                <path d="M6 12h12M6 8h12M6 16h8" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
              </g>
            );
          } else if (ann.type === 'callout' && ann.points) {
            shape = (
              <g>
                <line x1={ann.points[0].x} y1={ann.points[0].y} x2={ann.points[1].x} y2={ann.points[1].y} stroke={strokeColor} strokeWidth={ann.strokeWidth} strokeDasharray="4" />
                <rect x={ann.points[1].x} y={ann.points[1].y} width={ann.text ? ann.text.length * 8 + 20 : 100} height="24" fill="#fff" stroke={strokeColor} strokeWidth={ann.strokeWidth} />
                <text x={ann.points[1].x + 10} y={ann.points[1].y + 16} fill={strokeColor} fontSize="14px" fontFamily="sans-serif">{ann.text}</text>
              </g>
            );
          } else if (ann.type === 'signature' && ann.imageUrl) {
            const safeSignatureHref = sanitizeImageUrl(ann.imageUrl);
            if (!safeSignatureHref) return null;
            const dateStr = ann.timestamp ? new Date(ann.timestamp).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
            const signerText = ann.signer ? `Digitally signed by ${ann.signer} · ${dateStr}` : '';
            
            shape = (
              <g>
                <image href={safeSignatureHref} x={ann.x} y={ann.y} width={ann.width} height={ann.height} preserveAspectRatio="xMidYMid meet" />
                {signerText && (
                  <text 
                    x={(ann.x || 0) + (ann.width || 200) / 2} 
                    y={(ann.y || 0) + (ann.height || 60) + 16} 
                    fill="#666" 
                    fontSize="11px" 
                    fontFamily="sans-serif" 
                    textAnchor="middle"
                  >
                    {signerText}
                  </text>
                )}
              </g>
            );
          } else if (ann.type === 'digital_signature_placeholder') {
            const dateStr = ann.timestamp ? new Date(ann.timestamp).toLocaleString('en-GB') : '';
            const ax = ann.x || 0;
            const ay = ann.y || 0;
            const aw = ann.width || 350;
            const ah = ann.height || 70;
            const iconW = aw * 0.15;
            
            shape = (
              <g>
                <rect x={ax} y={ay} width={aw} height={ah} fill="rgba(255, 255, 255, 0.9)" stroke="#94a3b8" strokeWidth="1" />
                <line x1={ax + iconW} y1={ay} x2={ax + iconW} y2={ay + ah} stroke="#e2e8f0" strokeWidth="1" />
                
                {/* Shield Icon Approximation */}
                <g transform={`translate(${ax + iconW/2 - 12}, ${ay + ah/2 - 14})`}>
                  <path d="M22 6 L22 14 Q22 20 12 24 Q2 20 2 14 L2 6 L12 2 Z" fill="none" stroke="#0284c7" strokeWidth="2" strokeLinejoin="round" />
                  <path d="M7 13 L10 16 L17 8" fill="none" stroke="#0284c7" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </g>
                
                <text x={ax + iconW + 10} y={ay + 25} fill="#0f172a" fontSize="11.5px" fontWeight="bold" fontFamily="sans-serif">
                  Digitally signed by {ann.signer || 'sanjiv@costacloud.com'}
                </text>
                <text x={ax + iconW + 10} y={ay + 42} fill="#334155" fontSize="10px" fontFamily="sans-serif">
                  Date: {dateStr}
                </text>
                <text x={ax + iconW + 10} y={ay + 57} fill="#334155" fontSize="10px" fontFamily="sans-serif">
                  Reason: Document Approval
                </text>
              </g>
            );
          }

          return (
            <g key={ann.id} {...interactionProps}>
              {shape}
              {isSelected && (() => {
                const w = ann.width && ann.width > 0 ? ann.width : 32;
                const h = ann.height && ann.height > 0 ? ann.height : 32;
                const isResizable = ['text', 'rectangle', 'ellipse', 'highlight', 'underline', 'strikeout', 'squiggly'].includes(ann.type);
                const handleCoords: Record<string, { x: number; y: number; cursor: string }> = {
                  nw: { x: ann.x, y: ann.y, cursor: 'nwse-resize' },
                  n: { x: ann.x + w / 2, y: ann.y, cursor: 'ns-resize' },
                  ne: { x: ann.x + w, y: ann.y, cursor: 'nesw-resize' },
                  e: { x: ann.x + w, y: ann.y + h / 2, cursor: 'ew-resize' },
                  se: { x: ann.x + w, y: ann.y + h, cursor: 'nwse-resize' },
                  s: { x: ann.x + w / 2, y: ann.y + h, cursor: 'ns-resize' },
                  sw: { x: ann.x, y: ann.y + h, cursor: 'nesw-resize' },
                  w: { x: ann.x, y: ann.y + h / 2, cursor: 'ew-resize' },
                };

                return (
                  <g className="tspdf-annotation-selection">
                    <rect 
                      x={ann.x - 4} y={ann.y - 4} 
                      width={w + 8} 
                      height={h + 8} 
                      fill="none" stroke="var(--primary)" strokeWidth="1.5" strokeDasharray="4" 
                      style={{ pointerEvents: 'none' }}
                    />
                    {!ann.readOnly && isResizable && onStartResize && Object.entries(handleCoords).map(([handleKey, hInfo]) => (
                      <rect
                        key={handleKey}
                        x={hInfo.x - 4}
                        y={hInfo.y - 4}
                        width={8}
                        height={8}
                        fill="#ffffff"
                        stroke="var(--primary)"
                        strokeWidth="1.5"
                        rx={1}
                        style={{ cursor: hInfo.cursor, pointerEvents: 'all' }}
                        onMouseDown={(e) => {
                          e.stopPropagation();
                          onStartResize(ann.id, handleKey, e, pageNum);
                        }}
                      />
                    ))}
                  </g>
                );
              })()}
            </g>
          );
        })}

        {redactions && redactions.filter(r => r.pageIndex === pageNum && r.status === 'pending').map((r, idx) => (
          <g 
            key={r.id || `pending-${idx}`} 
            style={{ cursor: 'pointer' }}
            onClick={(e) => {
              e.stopPropagation();
              onDiscardRedaction?.(r);
            }}
          >
            <title>Click to discard this redaction</title>
            <rect 
              x={r.x} 
              y={r.y} 
              width={r.width} 
              height={r.height} 
              fill="rgba(0, 0, 0, 0.45)" 
              stroke="#dc2626" 
              strokeWidth={2} 
              strokeDasharray="4"
            />
            <text 
              x={r.x + 4} 
              y={r.y + Math.min(r.height - 2, 14)} 
              fill="#ef4444" 
              fontSize="10px" 
              fontWeight="bold"
              letterSpacing="0.5px"
            >
              PENDING REDACTION
            </text>
            {/* Top-right Discard X Badge */}
            {r.width > 24 && r.height > 16 && (
              <g transform={`translate(${r.x + r.width - 18}, ${r.y + 2})`}>
                <rect width="16" height="16" rx="4" fill="#dc2626" />
                <path d="M4.5 4.5 L11.5 11.5 M11.5 4.5 L4.5 11.5" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" />
              </g>
            )}
          </g>
        ))}
      </React.Fragment>
    </g>
          </svg>
        );
      })()}

      {/* Form Fields Layer (Builder & Filler Modes) */}
      {formManager && (
        <FormFieldLayer
          pageNum={pageNum}
          scale={scale}
          rotation={rotation}
          basePageWidth={basePageWidth}
          basePageHeight={basePageHeight}
          activeTab={activeTab}
          activeTool={activeFormTool || 'select'}
          setActiveTool={setActiveFormTool || (() => {})}
          formManager={formManager}
          canFillForms={canFillForms}
          readonlyForms={readonlyForms}
          showFlowOrder={showFlowOrder}
          selectedRoleFilter={selectedRoleFilter}
          highlightedRoleId={highlightedRoleId}
        />
      )}
    </div>
  );
}

const PageRenderer = React.memo(PageRendererComponent, (prevProps, nextProps) => {
  return prevProps.pageNum === nextProps.pageNum &&
         prevProps.pdfDoc === nextProps.pdfDoc &&
         prevProps.scale === nextProps.scale &&
         prevProps.rotation === nextProps.rotation &&
         prevProps.basePageWidth === nextProps.basePageWidth &&
         prevProps.basePageHeight === nextProps.basePageHeight &&
         prevProps.pageTop === nextProps.pageTop &&
         prevProps.pageLeft === nextProps.pageLeft &&
         prevProps.activeTab === nextProps.activeTab &&
         prevProps.activeTool === nextProps.activeTool &&
         prevProps.activeFormTool === nextProps.activeFormTool &&
         prevProps.showFlowOrder === nextProps.showFlowOrder &&
         prevProps.selectedRoleFilter === nextProps.selectedRoleFilter &&
         prevProps.highlightedRoleId === nextProps.highlightedRoleId &&
         prevProps.formManager === nextProps.formManager &&
         prevProps.canFillForms === nextProps.canFillForms &&
         prevProps.readonlyForms === nextProps.readonlyForms &&
         prevProps.renderPdfFormFields === nextProps.renderPdfFormFields &&
         prevProps.selectedAnnotationId === nextProps.selectedAnnotationId &&
         prevProps.activeSearchResult === nextProps.activeSearchResult &&
         prevProps.watermark === nextProps.watermark &&
         prevProps.watermarkText === nextProps.watermarkText &&
         prevProps.redactions === nextProps.redactions &&
         prevProps.annotations === nextProps.annotations &&
         prevProps.transientHighlights === nextProps.transientHighlights &&
         prevProps.hideAnnotationsUntilPageRendered === nextProps.hideAnnotationsUntilPageRendered;
});

export default PageRenderer;
