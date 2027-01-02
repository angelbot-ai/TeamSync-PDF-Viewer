/**
 * © 2026 AngelBot Ai Pvt Ltd. All rights reserved.
 * <TeamSyncViewer> — the embeddable viewer component.
 *
 * Owns every piece of UI state the demo application shell used to own (tabs, panels, zoom, layout,
 * rotation), sizes itself to its container, scopes keyboard shortcuts and the action bus to this
 * instance (several viewers can share a page) and exposes a WebViewerInstance via `ref` / `onReady`.
 */
import React, { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import type * as pdfjsLib from 'pdfjs-dist';
// Library styles are extracted to dist/style.css by the lib build (consumers import
// 'teamsync-pdf-viewer/style.css'); bundlers keep this import because of `sideEffects` metadata.
import '../index.css';
import Header from './Header';
import DocumentViewer, { type DocumentLoadErrorInfo } from './DocumentViewer';
import SettingsModal from './SettingsModal';
import AboutModal from './AboutModal';
import { ViewerBus } from '../core/eventBus';
import { ViewerBusContext } from '../core/busContext';
import { WebViewerInstance, type LoadDocumentOptions } from '../core/ViewerInstance';
import { AnnotationManager } from '../annotations/AnnotationManager';
import { generateSecureId } from '../annotations/ids';
import { FormManager } from '../forms/FormManager';
import type { FormField, FormDataRecord, FormFieldValueChangedEvent, FormSignatureAppliedEvent, FormSignatureClearedEvent, LockedFieldClickedEvent } from '../forms/types';
import { extractAcroFormFields } from '../forms/acroFormIngestion';
import { printPdfBytes } from '../core/print';
import { useShortcuts, matchShortcut } from '../hooks/useShortcuts';
import type { WebViewerOptions, SDKPermissions, Redaction, TransientHighlight, LinkClickEvent, LoadProgressInfo, ViewerTabName, ViewerColorScheme } from '../core/types';
import { ViewerCustomizationContext, buildThemeStyleVars, resolveEffectiveColorScheme, resolveLabels } from '../core/customization';
import type { Annotation } from '../annotations/types';
import { calculateNextZoomIn, calculateNextZoomOut, clampScale } from '../utils/zoomUtils';
import {
  getOfficeDocumentInfo,
  convertOfficeDocument,
  OfficeLoadingOverlay,
  type OfficeConverterConfig,
  type OfficeFileType,
} from '../office';

export interface TeamSyncViewerProps extends Omit<WebViewerOptions, 'path'> {
  /** URL of the PDF to display. Alias of `initialDoc`; `fileUrl` wins when both are set. */
  fileUrl?: string;
  /** Fires once, after mount, with the instance handle. */
  onReady?: (instance: WebViewerInstance) => void;
  onDocumentLoaded?: (info: { url: string; numPages: number }) => void;
  /**
   * Fires when the document could not be loaded. `retry(newUrl?)` reloads — pass a fresh URL when
   * the previous one was a presigned link that expired.
   */
  onDocumentLoadError?: (error: Error, retry: (newUrl?: string) => void, info: DocumentLoadErrorInfo) => void;
  /** Fires once per document, after the first page canvas has been painted. Includes load telemetry. */
  onFirstPageRendered?: (info: {
    url: string;
    pageNumber: number;
    bytesLoaded?: number;
    totalBytes?: number;
    rangeRequests?: number;
  }) => void;
  /** Telemetry callback reporting download progress and range requests. */
  onLoadProgress?: (info: LoadProgressInfo) => void;
  /** Fires whenever any page canvas has finished rendering. */
  onPageRendered?: (info: { url: string; pageNumber: number }) => void;
  /** Fires (in addition to onDocumentLoadError) when the document is password protected. */
  onPasswordRequired?: (info: { url: string }) => void;
  onPageChange?: (pageNumber: number, numPages: number) => void;
  onAnnotationsChange?: (annotations: Annotation[]) => void;
  /** Fires whenever pending or applied redactions change in the viewer. */
  onRedactionsChange?: (redactions: Redaction[]) => void;
  /** Fires once per user click of Apply in the confirmation modal with all applied redactions. */
  onRedactionsApplied?: (redactions: Redaction[]) => void;
  /** Fires whenever transient highlights change. */
  onTransientHighlightsChange?: (highlights: TransientHighlight[]) => void;
  /** Fires whenever the user selects text within the document. */
  onTextSelected?: (info: { text: string }) => void;
  /** Fires whenever text is copied from the document. */
  onTextCopied?: (info: { text: string }) => void;
  /** Unique ID for this viewer instance, enabling other viewers to target it by name. */
  id?: string;
  /**
   * Target viewer instance, ref, getter, or instance ID to open cross-document links in.
   * When a link annotation pointing to another PDF is clicked, the document will automatically
   * be loaded and navigated in this target viewer instance.
   */
  targetViewer?:
    | WebViewerInstance
    | React.RefObject<WebViewerInstance | null>
    | (() => WebViewerInstance | null)
    | string;
  /**
   * Optional custom resolver for cross-document links.
   * Allows transforming relative filenames, document IDs, or URNs into full fetchable document URLs or target pages.
   */
  resolveLinkUrl?: (
    linkUrl: string,
    context: { sourceViewer: WebViewerInstance; annotation?: Annotation }
  ) => string | { url: string; page?: number } | Promise<string | { url: string; page?: number } | null> | null;
  /**
   * Fires when a link annotation or embedded PDF link is clicked.
   * Call `event.preventDefault()` to suppress default behavior.
   */
  onLinkClick?: (event: LinkClickEvent) => boolean | void | Promise<void>;
  /**
   * Configuration for viewing Microsoft Office documents (.docx, .doc, .pptx, .ppt, .xlsx, .xls).
   */
  officeConverter?: OfficeConverterConfig;
  /** Fires when an Office document starts converting to PDF. */
  onOfficeConverting?: (info: { fileType: OfficeFileType; url?: string; fileName?: string }) => void;
  /** Fires when an Office document has successfully converted to PDF. */
  onOfficeConverted?: (info: { fileType: OfficeFileType; url?: string; fromCache: boolean }) => void;
  /** Fires when an Office document conversion encounters an error. */
  onOfficeConversionError?: (info: { fileType: OfficeFileType; error: Error; url?: string }) => void;
  /** Initial active UI mode tab: 'View' | 'Annotate' | 'Forms' (default 'View') (F15). */
  initialTab?: string;
  /** Optional controlled active tab ('View' | 'Annotate' | 'Forms'). */
  activeTab?: string;
  /** Initial form fields definition (F19). */
  initialFormFields?: FormField[];
  /** Initial form data values (F19). */
  initialFormData?: FormDataRecord;
  /** Fires when active UI tab changes (F15). */
  onTabChanged?: (info: { tab: string }) => void;
  /** Fires once per document after form field ingestion/resolution and initial values settle (even when count is 0). */
  onFormFieldsReady?: (info: { source: 'pdf' | 'host'; count: number }) => void;
  /** Fires whenever a form field value changes (`source` is `'user'` or `'code'`). */
  onFieldValueChanged?: (event: FormFieldValueChangedEvent) => void;
  /** Fires when a user clicks or focuses a locked/read-only form field. */
  onLockedFieldClick?: (event: LockedFieldClickedEvent) => void;
  /** Fires when a signature is applied to a form field. */
  onSignatureApplied?: (event: FormSignatureAppliedEvent) => void;
  /** Fires when a signature is cleared from a form field. */
  onSignatureCleared?: (event: FormSignatureClearedEvent) => void;
  className?: string;
  style?: React.CSSProperties;
}

const newId = (): string => generateSecureId('inst');

export const TeamSyncViewer = React.forwardRef<WebViewerInstance, TeamSyncViewerProps>(function TeamSyncViewer(props, ref) {
  const {
    fileUrl, initialDoc, initialScale, initialWidthRatio, widthRatio, responsive = true, initialPage, page, transientHighlights: propTransientHighlights,
    plugins, redactions, regexRedactions,
    enableAnnotations, enableSign = false, watermark, permissions, enableRedactions,
    canAddAnnotations, canEditAnnotations, canDeleteAnnotations, readOnly = false,
    assets, worker, onLoadProgress: _onLoadProgress, withCredentials = false, httpHeaders, customHeaders, rangeChunkSize, disableStream, disableAutoFetch, disableRange, toolbar = true, sidebars = true, leftPanelOpen = true,
    className, style, hideAnnotationsUntilPageRendered = true,
    enableTextSelection = true, defaultTool = 'select', showSelectionTooltip = true,
    id, targetViewer, resolveLinkUrl, onLinkClick,
    officeConverter, onOfficeConverting: _onOfficeConverting, onOfficeConverted: _onOfficeConverted, onOfficeConversionError: _onOfficeConversionError,
    currentUser,
    formManager: propFormManager,
    formOptions,
    currentRole,
    formRoles,
    formFields,
    formData,
    initialTab,
    activeTab: controlledActiveTab,
    initialFormFields,
    initialFormData,
    onTabChanged: _onTabChanged,
    formMode,
    ingestPdfFields = 'auto',
    renderPdfFormFields,
    tabs: propTabs,
    annotationTools: propAnnotationTools,
    formTools: propFormTools,
    headerButtons,
    theme,
    colorScheme: propColorScheme,
    locale,
    labels: propLabels,
    components: componentSlots,
    exportFonts: _exportFonts,
  } = props;
  // 'static': the page as the PDF draws it, no form layer; 'readonly': renders host fields & values read-only without filler bar.
  const staticForms = formMode === 'static';
  const readonlyForms = formMode === 'readonly';

  const [colorSchemeOverride, setColorSchemeOverride] = useState<{
    base: ViewerColorScheme | undefined;
    value: ViewerColorScheme | undefined;
  }>({ base: propColorScheme, value: propColorScheme });
  const runtimeColorScheme =
    colorSchemeOverride.base === propColorScheme ? colorSchemeOverride.value : propColorScheme;

  const effectiveColorScheme = resolveEffectiveColorScheme(runtimeColorScheme ?? propColorScheme);
  const customizationValue = useMemo(
    () => ({
      theme,
      colorScheme: effectiveColorScheme,
      themeVars: buildThemeStyleVars(theme, runtimeColorScheme ?? propColorScheme),
      labels: resolveLabels(locale, propLabels),
      locale,
      components: componentSlots,
      portalModals: true,
    }),
    [theme, effectiveColorScheme, runtimeColorScheme, propColorScheme, locale, propLabels, componentSlots]
  );

  const [visibleTabsOverride, setVisibleTabsOverride] = useState<{
    base: ViewerTabName[] | undefined;
    value: ViewerTabName[] | undefined;
  }>({ base: propTabs, value: propTabs });
  const runtimeVisibleTabs =
    visibleTabsOverride.base === propTabs ? visibleTabsOverride.value : propTabs;

  const [disabledToolsSet, setDisabledToolsSet] = useState<Set<string>>(() => new Set());

  // Latest props for callbacks/bindings that must not re-subscribe on every render.
  const latest = useRef(props);

  const rootRef = useRef<HTMLDivElement>(null);
  const bus = useMemo(() => new ViewerBus(), []);
  const annotationManager = useMemo(() => new AnnotationManager(), []);

  // Initialize FormManager once per viewer lifecycle; subsequent updates are synced via useEffect hooks
  const [internalFormManager] = useState(
    () => new FormManager(formFields || initialFormFields, formData || initialFormData, formRoles, formOptions, currentUser)
  );
  const formManager = propFormManager || internalFormManager;
  const [instance] = useState(
    () => new WebViewerInstance(bus, annotationManager, id, formManager)
  );
  useImperativeHandle(ref, () => instance, [instance]);

  // Reset document-scoped state when switching documents or explicitly calling loadDocument().
  const requestedUrl = fileUrl ?? initialDoc;
  const [docOverride, setDocOverride] = useState<{
    base: string | undefined;
    url: string | undefined;
    options: LoadDocumentOptions | undefined;
    nonce: number;
  }>({ base: requestedUrl, url: requestedUrl, options: undefined, nonce: 0 });
  const docUrl = docOverride.base === requestedUrl ? docOverride.url : requestedUrl;
  const dynamicDocOptions = docOverride.base === requestedUrl ? docOverride.options : undefined;
  const loadNonce = docOverride.base === requestedUrl ? docOverride.nonce : 0;
  // The URL last asked for (docUrl catches up one render later; the formMode effect needs to know at once).
  const requestedDocUrlRef = useRef(requestedUrl);
  useEffect(() => {
    requestedDocUrlRef.current = requestedUrl;
  }, [requestedUrl]);
  const loadDocument = useCallback((url: string, options?: LoadDocumentOptions) => {
    requestedDocUrlRef.current = url;
    const baseUrl = latest.current.fileUrl ?? latest.current.initialDoc;
    setDocOverride((prev) => ({ base: baseUrl, url, options, nonce: prev.nonce + 1 }));
  }, []);

  // Connect annotation manager and form manager for XFDF form field ingestion (F13)
  useEffect(() => {
    annotationManager.setFormManager(formManager);
  }, [annotationManager, formManager]);

  // Reset document-scoped fields on URL switch while immediately re-applying host-supplied formFields/formData (#7 + #32).
  const prevFieldsJsonRef = useRef<string>('');
  const prevDataJsonRef = useRef<string>('');
  const prevDocIdentityRef = useRef<{ url?: string; nonce: number }>({ url: docUrl, nonce: loadNonce });
  useEffect(() => {
    const prev = prevDocIdentityRef.current;
    if (prev.url === docUrl && prev.nonce === loadNonce) return;
    prevDocIdentityRef.current = { url: docUrl, nonce: loadNonce };
    formManager._beginFieldLoad();
    formManager.clearForDocumentSwitch([], {});
    prevFieldsJsonRef.current = '';
    prevDataJsonRef.current = '';
    const hostFields = latest.current.formFields;
    if (hostFields) {
      prevFieldsJsonRef.current = JSON.stringify(hostFields);
      formManager.setFields(hostFields, false);
    }
    const hostData = latest.current.formData;
    if (hostData) {
      prevDataJsonRef.current = JSON.stringify(hostData);
      formManager.setValues(hostData, { force: true });
    }
  }, [formManager, docUrl, loadNonce]);

  // Sync formFields when passed as prop (F19: deep equality check & no undo history for prop sync)
  useEffect(() => {
    if (formFields) {
      const json = JSON.stringify(formFields);
      if (json !== prevFieldsJsonRef.current) {
        prevFieldsJsonRef.current = json;
        formManager.setFields(formFields, false);
      }
    }
  }, [formManager, formFields]);

  // Sync formData when passed as prop (F19: deep equality check)
  useEffect(() => {
    if (formData) {
      const json = JSON.stringify(formData);
      if (json !== prevDataJsonRef.current) {
        prevDataJsonRef.current = json;
        formManager.setValues(formData, { force: true });
      }
    }
  }, [formManager, formData]);

  // Relay granular form events to the viewer event bus (F18)
  useEffect(() => {
    const u1 = formManager.onFieldValueChanged((e) => {
      bus.emit('fieldValueChanged', e);
      latest.current.onFieldValueChanged?.(e);
    });
    const u2 = formManager.onSignatureApplied((e) => {
      bus.emit('signatureApplied', e);
      latest.current.onSignatureApplied?.(e);
    });
    const u3 = formManager.onSignatureCleared((e) => {
      bus.emit('signatureCleared', e);
      latest.current.onSignatureCleared?.(e);
    });
    const u4 = formManager.onFieldAdded((e) => bus.emit('fieldAdded', e));
    const u5 = formManager.onFieldRemoved((e) => bus.emit('fieldRemoved', e));
    const u6 = formManager.onFieldUpdated((e) => bus.emit('fieldUpdated', e));
    const u7 = formManager.onDataChange((data) => bus.emit('formDataChanged', { data }));
    const u8 = formManager.onFieldsChange((evt) => bus.emit('formFieldsChanged', { fields: evt.fields }));
    const u9 = formManager.onLockedFieldClicked((e) => {
      bus.emit('lockedFieldClicked', e);
      latest.current.onLockedFieldClick?.(e);
    });
    return () => {
      u1(); u2(); u3(); u4(); u5(); u6(); u7(); u8(); u9();
    };
  }, [formManager, bus]);

  // Sync formRoles when passed as prop
  useEffect(() => {
    if (formRoles) {
      formManager.setRoles(formRoles);
    }
  }, [formManager, formRoles]);

  // Sync formOptions when passed as prop
  useEffect(() => {
    if (formOptions) {
      formManager.setOptions(formOptions);
    }
  }, [formManager, formOptions]);

  // Sync currentUser when passed as prop
  useEffect(() => {
    if (currentUser !== undefined) {
      formManager.setCurrentUser(currentUser ?? null);
    }
  }, [formManager, currentUser]);

  // Sync currentRole when passed as prop
  useEffect(() => {
    if (currentRole !== undefined) {
      formManager.setCurrentRole(currentRole);
    }
  }, [formManager, currentRole]);

  // Sync SDK permissions for forms (canCreateForms, canFillForms)
  useEffect(() => {
    const updates: { canCreateForms?: boolean; canFillForms?: boolean } = {};
    if (permissions?.canCreateForms !== undefined) updates.canCreateForms = permissions.canCreateForms;
    if (permissions?.canFillForms !== undefined) updates.canFillForms = permissions.canFillForms;
    if (Object.keys(updates).length > 0) {
      formManager.setOptions(updates);
    }
  }, [formManager, permissions?.canCreateForms, permissions?.canFillForms]);

  useEffect(() => {
    if (id) {
      WebViewerInstance.registerInstance(id, instance);
      return () => {
        WebViewerInstance.unregisterInstance(id);
      };
    }
  }, [instance, id]);

  useEffect(() => {
    if (targetViewer !== undefined) {
      instance.setTargetViewer(targetViewer);
    }
  }, [instance, targetViewer]);

  // ---- Office document conversion handling ---------------------------------------------------
  const officeInfo = useMemo(() => getOfficeDocumentInfo(docUrl), [docUrl]);
  const officeRequestKey = officeInfo && docUrl ? `${docUrl}#${loadNonce}` : null;
  const [officeState, setOfficeState] = useState<{
    key: string | null;
    url: string | undefined;
    status: 'idle' | 'converting' | 'converted' | 'error';
    error: Error | null;
  }>({ key: null, url: undefined, status: 'idle', error: null });

  const resolvedPdfUrl = officeInfo
    ? officeState.key === officeRequestKey
      ? officeState.url
      : undefined
    : docUrl;
  const officeConversionState: 'idle' | 'converting' | 'converted' | 'error' = !officeRequestKey
    ? 'idle'
    : officeState.key === officeRequestKey
      ? officeState.status
      : officeConverter
        ? 'converting'
        : 'error';
  const officeConversionError =
    officeRequestKey && officeState.key === officeRequestKey ? officeState.error : null;

  useEffect(() => {
    if (!docUrl || !officeInfo || !officeRequestKey) return;

    let cancelled = false;
    let convertedObjectUrl: string | null = null;

    // Office document detected
    if (!officeConverter) {
      const err = new Error(
        `Document "${officeInfo.fileName || 'document'}" is a Microsoft ${officeInfo.category} document (${officeInfo.fileType.toUpperCase()}). To view Office files, configure the 'officeConverter' prop on <TeamSyncViewer> or in WebViewer options.`
      );
      queueMicrotask(() => {
        if (cancelled) return;
        setOfficeState({ key: officeRequestKey, url: undefined, status: 'error', error: err });
        bus.emit('officeConversionError', { fileType: officeInfo.fileType, error: err, url: docUrl });
        latest.current.onOfficeConversionError?.({ fileType: officeInfo.fileType, error: err, url: docUrl });
      });
      return () => {
        cancelled = true;
      };
    }

    bus.emit('officeConverting', {
      fileType: officeInfo.fileType,
      url: docUrl,
      fileName: officeInfo.fileName,
    });
    latest.current.onOfficeConverting?.({
      fileType: officeInfo.fileType,
      url: docUrl,
      fileName: officeInfo.fileName,
    });

    convertOfficeDocument(docUrl, officeConverter, officeInfo.fileName)
      .then((res) => {
        if (cancelled) {
          URL.revokeObjectURL(res.objectUrl);
          return;
        }
        convertedObjectUrl = res.objectUrl;
        setOfficeState({ key: officeRequestKey, url: res.objectUrl, status: 'converted', error: null });
        bus.emit('officeConverted', {
          fileType: officeInfo.fileType,
          url: docUrl,
          fromCache: res.fromCache,
        });
        latest.current.onOfficeConverted?.({
          fileType: officeInfo.fileType,
          url: docUrl,
          fromCache: res.fromCache,
        });
      })
      .catch((err) => {
        if (cancelled) return;
        const error = err instanceof Error ? err : new Error(String(err));
        setOfficeState({ key: officeRequestKey, url: undefined, status: 'error', error });
        bus.emit('officeConversionError', {
          fileType: officeInfo.fileType,
          error,
          url: docUrl,
        });
        latest.current.onOfficeConversionError?.({
          fileType: officeInfo.fileType,
          error,
          url: docUrl,
        });
      });

    return () => {
      cancelled = true;
      if (convertedObjectUrl) {
        URL.revokeObjectURL(convertedObjectUrl);
      }
    };
  }, [docUrl, officeRequestKey, officeInfo, officeConverter, bus]);

  // ---- UI state (formerly the demo App shell) --------------------------------------------------
  const [internalActiveTab, setInternalActiveTab] = useState(controlledActiveTab || initialTab || 'View');
  const activeTab = controlledActiveTab ?? internalActiveTab;
  const [highlightedRoleId, setHighlightedRoleId] = useState<string | null>(null);
  const [leftSidebarOpen, setLeftSidebarOpen] = useState(sidebars && leftPanelOpen);
  const [rightSidebarOpen, setRightSidebarOpen] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<'Comments' | 'Search'>('Comments');
  const [scale, setScale] = useState(typeof initialScale === 'number' ? initialScale : 1.0);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isAboutModalOpen, setIsAboutModalOpen] = useState(false);
  const [pageTransition, setPageTransition] = useState<'continuous' | 'page-by-page'>('continuous');
  const [pageLayout, setPageLayout] = useState<'single' | 'double' | 'cover-facing'>('single');
  const [rotation, setRotation] = useState(0);
  // Empty by default: hosts opt into watermarks via the `watermark` prop.
  const [watermarkText, setWatermarkText] = useState('');
  const appliedInitialTabRef = useRef<string | undefined>(undefined);

  const handleSetActiveTab = useCallback(
    (tab: string, options?: { fromUser?: boolean }) => {
      if (options?.fromUser && latest.current.initialTab) {
        appliedInitialTabRef.current = latest.current.initialTab;
      }
      setInternalActiveTab((prev) => {
        const current = latest.current.activeTab ?? prev;
        if (current === tab) return prev;
        bus.emit('tabChanged', { tab });
        latest.current.onTabChanged?.({ tab });
        return latest.current.activeTab !== undefined ? prev : tab;
      });
    },
    [bus]
  );

  const effectivePermissions = useMemo<SDKPermissions>(() => {
    if (readOnly) {
      return {
        canAddAnnotations: false,
        canEditAnnotations: false,
        canDeleteAnnotations: false,
        canRedact: false,
        canCreateForms: false,
        canFillForms: false,
      };
    }
    return {
      canAddAnnotations: permissions?.canAddAnnotations ?? canAddAnnotations ?? enableAnnotations !== false,
      canEditAnnotations: permissions?.canEditAnnotations ?? canEditAnnotations ?? enableAnnotations !== false,
      canDeleteAnnotations: permissions?.canDeleteAnnotations ?? canDeleteAnnotations ?? enableAnnotations !== false,
      canRedact: permissions?.canRedact ?? enableRedactions ?? true,
      // Static & readonly forms: no Forms designer tab and no interactive filling.
      canCreateForms: staticForms || readonlyForms ? false : permissions?.canCreateForms ?? true,
      canFillForms: staticForms || readonlyForms ? false : permissions?.canFillForms ?? true,
    };
  }, [readOnly, permissions, canAddAnnotations, canEditAnnotations, canDeleteAnnotations, enableAnnotations, enableRedactions, staticForms, readonlyForms]);

  // Apply initialTab once (and again only when the `initialTab` prop itself changes),
  // never fighting explicit user tab switches (#27).
  useEffect(() => {
    if (controlledActiveTab !== undefined) return;
    if (!initialTab) {
      appliedInitialTabRef.current = undefined;
      return;
    }
    if (appliedInitialTabRef.current === initialTab) return;
    if (initialTab === 'Forms' && effectivePermissions.canCreateForms === false) return;
    if (initialTab === 'Annotate' && effectivePermissions.canAddAnnotations === false) return;
    appliedInitialTabRef.current = initialTab;
    handleSetActiveTab(initialTab);
  }, [initialTab, controlledActiveTab, effectivePermissions.canCreateForms, effectivePermissions.canAddAnnotations, handleSetActiveTab]);
  const annotationsEnabled = !readOnly && enableAnnotations !== false;

  useEffect(() => {
    formManager.setReadOnly(effectivePermissions.canFillForms === false);
  }, [formManager, effectivePermissions.canFillForms]);

  // Keep the manager's user / permission state in sync with props.
  const currentUserId = props.currentUser?.id;
  const currentUserName = props.currentUser?.name;
  useEffect(() => {
    annotationManager.setCurrentUserInfo(currentUserId || currentUserName ? { id: currentUserId, name: currentUserName } : undefined);
  }, [annotationManager, currentUserId, currentUserName]);
  useEffect(() => {
    annotationManager.setReadOnly(readOnly);
  }, [annotationManager, readOnly]);
  useEffect(() => {
    annotationManager.setCanEditOthers(Boolean(permissions?.canEditOthers));
  }, [annotationManager, permissions?.canEditOthers]);

  // Annotations belong to a document: drop them when a different document is requested.
  useEffect(() => {
    annotationManager.clear();
    annotationManager.setDocument(null);
  }, [annotationManager, docUrl]);

  // Relay granular manager events to the instance bus (`instance.on('annotationChanged', ...)`).
  useEffect(() => annotationManager.addEventListener('annotationChanged', (e) => bus.emit('annotationChanged', e)), [annotationManager, bus]);

  useEffect(() => {
    if (effectivePermissions.canAddAnnotations === false && activeTab === 'Annotate') handleSetActiveTab('View');
    if (effectivePermissions.canCreateForms === false && activeTab === 'Forms') handleSetActiveTab('View');
  }, [effectivePermissions.canAddAnnotations, effectivePermissions.canCreateForms, activeTab, handleSetActiveTab]);

  // ---- live state exposed to the instance ------------------------------------------------------
  const redactionsRef = useRef<Redaction[]>([]);
  const pdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const activeIngestionRef = useRef<{ cancel: () => void } | null>(null);
  const pageRef = useRef({ current: 1, count: 0 });
  const activeTabRef = useRef(activeTab);
  const runtimeVisibleTabsRef = useRef(runtimeVisibleTabs);
  const docUrlRef = useRef(docUrl);
  // The docUrl pdfDocRef was loaded for: pdfDocRef keeps the previous document until the next one loads.
  const pdfDocUrlRef = useRef<string | undefined>(undefined);
  const signedBytesRef = useRef<Uint8Array | null>(null);
  const initialFitAppliedRef = useRef(false);

  // Transient highlights (citations, search matches)
  const [internalTransientHighlights, setInternalTransientHighlights] = useState<TransientHighlight[]>([]);
  const transientHighlights = useMemo(() => {
    return propTransientHighlights ?? internalTransientHighlights;
  }, [propTransientHighlights, internalTransientHighlights]);
  const transientHighlightsRef = useRef(transientHighlights);

  const setTransientHighlights = useCallback((highlights: TransientHighlight[]) => {
    setInternalTransientHighlights(highlights);
    latest.current.onTransientHighlightsChange?.(highlights);
  }, []);

  useEffect(() => {
    latest.current = props;
    transientHighlightsRef.current = transientHighlights;
    activeTabRef.current = activeTab;
    runtimeVisibleTabsRef.current = runtimeVisibleTabs;
    docUrlRef.current = docUrl;
  });

  useEffect(() => {
    instance._bind(
      {
        getAnnotations: () => annotationManager.getAnnotationsList(),
        getRedactions: () => redactionsRef.current,
        getWatermark: () => latest.current.watermark,
        getPdfDocument: () => pdfDocRef.current,
        getDocumentUrl: () => docUrlRef.current,
        getFileName: () => latest.current.fileName,
        getCurrentUserName: () => latest.current.currentUser?.name,
        getCurrentPage: () => pageRef.current.current,
        getPageCount: () => pageRef.current.count,
        loadDocument,
        goToPage: (pageNum: number, options?: { smooth?: boolean }) => {
          bus.emit('action-go-to-page', { page: pageNum, smooth: options?.smooth });
        },
        getTransientHighlights: () => transientHighlightsRef.current,
        setTransientHighlights,
        getActiveTab: () => activeTabRef.current,
        getFormMode: () => latest.current.formMode,
        getExportFonts: () => latest.current.exportFonts,
        getDefaultFontSize: () => latest.current.formOptions?.defaultFontSize,
        getDateDisplayFormat: () => latest.current.formOptions?.dateDisplayFormat,
      },
      rootRef.current
    );
    return () => instance._unbind();
  }, [instance, annotationManager, loadDocument, bus, setTransientHighlights]);

  // Fire onReady once per active mount (supports React 18/19 StrictMode remounts).
  useEffect(() => {
    if (latest.current.autoFocus) rootRef.current?.focus({ preventScroll: true });
    latest.current.onReady?.(instance);
  }, [instance]);

  // ---- bus wiring (formerly window listeners) --------------------------------------------------
  useEffect(() => {
    const openPanel = (tab: 'Comments' | 'Search') => {
      setRightSidebarOpen(true);
      setSidebarTab(tab);
    };

    const offs = [
      bus.on<{ elements?: string[] }>('action-open-elements', (d) => {
        const elements = d?.elements ?? [];
        if (elements.includes('leftPanel')) setLeftSidebarOpen(true);
        if (elements.includes('notesPanel')) openPanel('Comments');
        if (elements.includes('searchPanel')) openPanel('Search');
      }),
      bus.on<{ elements?: string[] }>('action-close-elements', (d) => {
        const elements = d?.elements ?? [];
        if (elements.includes('leftPanel')) setLeftSidebarOpen(false);
        if (elements.includes('notesPanel') || elements.includes('searchPanel')) setRightSidebarOpen(false);
      }),
      bus.on<{ panel?: string }>('action-set-active-left-panel', (d) => {
        const panel = d?.panel;
        if (panel === 'notesPanel') openPanel('Comments');
        else if (panel === 'searchPanel') openPanel('Search');
        else setLeftSidebarOpen(true);
      }),
      bus.on<{ tool: string | null }>('action-tool-changed', (d) => bus.emit('toolChanged', { tool: d?.tool ?? null })),
      bus.on('action-print', async () => {
        // Withheld by the host: no route (menu, instance.print(), a custom button) may print.
        if (latest.current.allowPrint === false) return;
        try {
          const data = await instance.getFileData();
          await printPdfBytes(data, { title: latest.current.fileName });
        } catch (err) {
          console.error('[teamsync-pdf-viewer] print failed', err);
          bus.emit('action-print-error', { error: err });
        }
      }),
      bus.on('action-download', async () => {
        // Withheld by the host: no route (menu, Save As, a filled form's export) may save the file.
        if (latest.current.allowDownload === false) return;
        try {
          let data = signedBytesRef.current;
          if (data) signedBytesRef.current = null; // consume the freshly signed bytes
          else data = await instance.getFileData();
          if (!data) return;
          const blob = new Blob([data as BlobPart], { type: 'application/pdf' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = latest.current.fileName || 'annotated_document.pdf';
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch (err) {
          console.error('[teamsync-pdf-viewer] download failed', err);
          bus.emit('action-download-error', { error: err });
        }
      }),
      bus.on<{ pageIndex: number; x: number; y: number; width: number; height: number }>(
        'action-process-digital-signature',
        async (d) => {
          try {
            const { pageIndex, x, y, width, height } = d;
            const tempAnn: Annotation = {
              id: newId(),
              type: 'digital_signature_placeholder',
              pageIndex, x, y, width, height,
              color: '#0f172a', strokeWidth: 1, opacity: 1,
              signer: latest.current.currentUser?.name ?? 'Unknown signer',
              timestamp: Date.now(),
            };
            const explicitAnnotations = [...instance.getAnnotations(), tempAnn];
            bus.emit('action-waiting-for-pin-start');
            const data = await instance.getFileData({ explicitAnnotations });
            bus.emit('action-waiting-for-pin-end');
            if (!data) return;
            signedBytesRef.current = data;
            bus.emit('action-commit-digital-signature', { tempAnn });
          } catch (err: any) {
            bus.emit('action-waiting-for-pin-error', { error: err?.message ?? String(err) });
            console.error('[teamsync-pdf-viewer] process signature failed', err);
          }
        }
      ),
      bus.on<{ highlights: TransientHighlight[] }>('action-set-transient-highlights', (d) => {
        setTransientHighlights(d?.highlights ?? []);
      }),
      bus.on('action-clear-transient-highlights', () => {
        setTransientHighlights([]);
      }),
      // No external signing plugin in the loop: commit the placeholder to the page directly.
      bus.on<{ tempAnn: Annotation }>('action-commit-digital-signature', (d) =>
        bus.emit('action-commit-digital-signature-local', d)
      ),
      bus.on<{ text: string }>('action-text-selected', (d) => {
        bus.emit('textSelected', { text: d.text });
        latest.current.onTextSelected?.({ text: d.text });
      }),
      bus.on<{ text: string }>('action-text-copied', (d) => {
        bus.emit('textCopied', { text: d.text });
        latest.current.onTextCopied?.({ text: d.text });
      }),
      bus.on<{ tab: string }>('action-set-active-tab', (d) => {
        if (d?.tab) {
          if (effectivePermissions.canAddAnnotations === false && d.tab === 'Annotate') return;
          if (effectivePermissions.canCreateForms === false && d.tab === 'Forms') return;
          const visible = runtimeVisibleTabsRef.current;
          if (visible && !visible.includes(d.tab as ViewerTabName)) return;
          handleSetActiveTab(d.tab);
        }
      }),
      bus.on<{ roleId?: string | null }>('action-highlight-role-fields', (d) => {
        setHighlightedRoleId(d?.roleId ?? null);
      }),
      bus.on<{ tabs?: ViewerTabName[] }>('action-set-visible-tabs', (d) => {
        setVisibleTabsOverride({ base: latest.current.tabs, value: d?.tabs });
      }),
      bus.on<{ tools?: string[] }>('action-disable-tools', (d) => {
        if (!Array.isArray(d?.tools)) return;
        setDisabledToolsSet((prev) => {
          const next = new Set(prev);
          for (const t of d.tools!) next.add(t);
          return next;
        });
      }),
      bus.on<{ tools?: string[] }>('action-enable-tools', (d) => {
        if (!Array.isArray(d?.tools)) return;
        setDisabledToolsSet((prev) => {
          const next = new Set(prev);
          for (const t of d.tools!) next.delete(t);
          return next;
        });
      }),
      bus.on<{ colorScheme?: ViewerColorScheme }>('action-set-color-scheme', (d) => {
        if (d?.colorScheme) {
          setColorSchemeOverride({ base: latest.current.colorScheme, value: d.colorScheme });
        }
      }),
    ];
    return () => offs.forEach((off) => off());
  }, [bus, instance, setTransientHighlights, handleSetActiveTab, effectivePermissions]);

  const emitFormFieldsReady = useCallback(
    (source: 'pdf' | 'host', count: number) => {
      const payload = { source, count };
      formManager._markFieldsReady();
      bus.emit('formFieldsReady', payload);
      latest.current.onFormFieldsReady?.(payload);
    },
    [formManager, bus]
  );

  useEffect(() => {
    return () => {
      if (activeIngestionRef.current) {
        activeIngestionRef.current.cancel();
        activeIngestionRef.current = null;
      }
    };
  }, []);

  // Reads the PDF's AcroForm fields into the FormManager in the background, respecting ingestPdfFields (#5/#6/#7).
  const ingestAcroForm = useCallback(
    (doc: pdfjsLib.PDFDocumentProxy) => {
      const policy = latest.current.ingestPdfFields ?? 'auto';
      const existingHostCount = formManager.getFields().length;
      if (policy === 'never' || (policy === 'auto' && existingHostCount > 0)) {
        emitFormFieldsReady(existingHostCount > 0 ? 'host' : 'pdf', existingHostCount);
        return;
      }

      formManager._beginFieldLoad();
      let cancelled = false;
      const cancelFn = () => {
        cancelled = true;
      };
      activeIngestionRef.current = { cancel: cancelFn };

      (async () => {
        let readyEmitted = false;
        try {
          const ingested = await extractAcroFormFields(doc, undefined, {
            viewportPage: pageRef.current.current,
            isCancelled: () => cancelled || pdfDocRef.current !== doc,
          });
          if (cancelled || pdfDocRef.current !== doc) return;

          const currentCount = formManager.getFields().length;
          if ((latest.current.ingestPdfFields ?? 'auto') === 'auto' && currentCount > 0) {
            emitFormFieldsReady('host', currentCount);
            readyEmitted = true;
            return;
          }

          if (ingested.fields.length > 0) {
            if (currentCount > 0) {
              formManager.mergeFields(ingested.fields, false);
              const unsetPdfValues: FormDataRecord = {};
              for (const [k, v] of Object.entries(ingested.values)) {
                if (formManager.getValue(k) === undefined) {
                  unsetPdfValues[k] = v;
                }
              }
              if (Object.keys(unsetPdfValues).length > 0) {
                formManager.setValues(unsetPdfValues, { force: true });
              }
              if (latest.current.formData) {
                formManager.setValues(latest.current.formData, { force: true });
              }
              emitFormFieldsReady('host', formManager.getFields().length);
            } else {
              formManager.setFields(ingested.fields, false);
              if (Object.keys(ingested.values).length > 0) {
                formManager.setValues(ingested.values, { force: true });
              }
              // Re-apply host formData on top of PDF values so host overrides never get clobbered
              if (latest.current.formData) {
                formManager.setValues(latest.current.formData, { force: true });
              }
              emitFormFieldsReady('pdf', formManager.getFields().length);
            }
          } else {
            emitFormFieldsReady(currentCount > 0 ? 'host' : 'pdf', currentCount);
          }
          readyEmitted = true;
        } catch (e) {
          console.warn('[teamsync-pdf-viewer] Failed to ingest AcroForm fields in background:', e);
          if (!cancelled && pdfDocRef.current === doc && !readyEmitted) {
            const count = formManager.getFields().length;
            emitFormFieldsReady(count > 0 ? 'host' : 'pdf', count);
          }
        } finally {
          if (activeIngestionRef.current?.cancel === cancelFn) {
            activeIngestionRef.current = null;
          }
        }
      })();
    },
    [formManager, emitFormFieldsReady]
  );

  // formMode 'static' -> 'interactive' while a document is open: read its fields now (a load in static mode skipped it).
  // Only for the document last asked for: when the same render also asks for another document, pdfDocRef still holds
  // the old one, and the new one reads its own fields when it loads (handleDocumentLoaded).
  const prevStaticFormsRef = useRef(staticForms);
  useEffect(() => {
    const wasStatic = prevStaticFormsRef.current;
    prevStaticFormsRef.current = staticForms;
    const doc = pdfDocRef.current;
    if (!wasStatic || staticForms || !doc || activeIngestionRef.current) return;
    if (pdfDocUrlRef.current !== requestedDocUrlRef.current) return;
    ingestAcroForm(doc);
  }, [staticForms, ingestAcroForm]);

  // ---- DocumentViewer callbacks ----------------------------------------------------------------
  const handleDocumentLoaded = useCallback(
    async (doc: pdfjsLib.PDFDocumentProxy, url: string) => {
      pdfDocRef.current = doc;
      pdfDocUrlRef.current = docUrlRef.current;
      annotationManager.setDocument(doc);
      pageRef.current = { current: 1, count: doc.numPages };
      initialFitAppliedRef.current = false;

      // Cancel any ongoing background AcroForm ingestion from previous document
      if (activeIngestionRef.current) {
        activeIngestionRef.current.cancel();
        activeIngestionRef.current = null;
      }

      // (Item 8b) Emit documentLoaded / call onDocumentLoaded FIRST without waiting for AcroForm ingestion
      const reportedUrl = docUrlRef.current ?? url;
      bus.emit('documentLoaded', { url: reportedUrl, numPages: doc.numPages });
      latest.current.onDocumentLoaded?.({ url: reportedUrl, numPages: doc.numPages });

      // Ingest existing AcroForm fields in the background without blocking documentLoaded (Item 8). Not in static
      // form mode: the page shows the fields as the PDF draws them (see the formMode effect above for a later switch).
      if (latest.current.formMode !== 'static') {
        ingestAcroForm(doc);
      } else {
        const count = formManager.getFields().length;
        emitFormFieldsReady(count > 0 ? 'host' : 'pdf', count);
      }
    },
    [bus, annotationManager, ingestAcroForm, formManager, emitFormFieldsReady]
  );

  const handleLoadError = useCallback(
    (error: Error, info: DocumentLoadErrorInfo) => {
      pdfDocRef.current = null;
      annotationManager.setDocument(null);
      bus.emit('documentLoadError', { url: info.url, error, passwordRequired: info.passwordRequired });
      if (info.passwordRequired) latest.current.onPasswordRequired?.({ url: info.url });
      latest.current.onDocumentLoadError?.(error, (newUrl) => loadDocument(newUrl ?? info.url), info);
    },
    [bus, loadDocument, annotationManager]
  );

  const handleFirstPageRendered = useCallback(
    (pageNumber: number, telemetry?: LoadProgressInfo) => {
      const url = docUrlRef.current ?? '';
      if (!initialFitAppliedRef.current) {
        initialFitAppliedRef.current = true;
        const fit = latest.current.initialScale ?? 'fit-width';
        const widthRatio =
          latest.current.initialWidthRatio ??
          latest.current.widthRatio ??
          (typeof fit === 'object' && fit !== null && fit.type === 'fit-width' ? fit.ratio : undefined);
        if (typeof widthRatio === 'number' && Number.isFinite(widthRatio) && widthRatio > 0) {
          setTimeout(() => bus.emit('action-fit-to-width', { ratio: widthRatio }), 0);
        } else if (fit === 'fit-width') {
          setTimeout(() => bus.emit('action-fit-to-width'), 0);
        } else if (fit === 'fit-page') {
          setTimeout(() => bus.emit('action-fit-to-page'), 0);
        }
      }
      const eventPayload = { url, pageNumber, ...telemetry };
      bus.emit('firstPageRendered', eventPayload);
      latest.current.onFirstPageRendered?.(eventPayload);
    },
    [bus]
  );

  const handleLoadProgress = useCallback(
    (info: LoadProgressInfo) => {
      bus.emit('loadProgress', info);
      latest.current.onLoadProgress?.(info);
    },
    [bus]
  );

  const handlePageRendered = useCallback(
    (pageNumber: number) => {
      const url = docUrlRef.current ?? '';
      bus.emit('pageRendered', { url, pageNumber });
      latest.current.onPageRendered?.({ url, pageNumber });
    },
    [bus]
  );

  const handlePageChange = useCallback(
    (pageNumber: number, numPages: number) => {
      pageRef.current = { current: pageNumber, count: numPages };
      bus.emit('pageChanged', { pageNumber, numPages });
      latest.current.onPageChange?.(pageNumber, numPages);
    },
    [bus]
  );

  const handleAnnotationsChange = useCallback(
    (anns: Annotation[]) => {
      bus.emit('annotationsChanged', { annotations: anns });
      latest.current.onAnnotationsChange?.(anns);
    },
    [bus]
  );

  const handleRedactionsChange = useCallback(
    (reds: Redaction[]) => {
      redactionsRef.current = reds;
      bus.emit('redactionsChanged', { redactions: reds });
      latest.current.onRedactionsChange?.(reds);
    },
    [bus]
  );

  const handleRedactionsApplied = useCallback(
    (reds: Redaction[]) => {
      bus.emit('redactionsApplied', { redactions: reds });
      latest.current.onRedactionsApplied?.(reds);
    },
    [bus]
  );

  const { getCommand } = useShortcuts();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const openSearchSidebar = useCallback(() => {
    if (sidebars) {
      setRightSidebarOpen(true);
      setSidebarTab('Search');
      setTimeout(() => bus.emit('action-focus-search'), 50);
    }
  }, [sidebars, bus]);

  const openFilePicker = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  useEffect(() => {
    const offSearch = bus.on('action-open-search', openSearchSidebar);
    const offFilePicker = bus.on('action-open-file-picker', openFilePicker);
    return () => {
      offSearch();
      offFilePicker();
    };
  }, [bus, openSearchSidebar, openFilePicker]);

  // Focus root element on mount if document is not currently focused elsewhere
  useEffect(() => {
    if (rootRef.current && (document.activeElement === document.body || !document.activeElement)) {
      rootRef.current.focus({ preventScroll: true });
    }
  }, []);

  // Global window keydown fallback so shortcuts fire reliably
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable
      ) {
        return;
      }

      const root = rootRef.current;
      if (!root) return;

      if (
        document.activeElement === document.body ||
        document.activeElement === document.documentElement ||
        document.activeElement === null ||
        root.contains(document.activeElement)
      ) {
        if (!root.contains(document.activeElement)) {
          if (matchShortcut(e, getCommand('SEARCH'))) {
            e.preventDefault();
            openSearchSidebar();
            return;
          }
          if (matchShortcut(e, getCommand('FILE_PICKER'))) {
            e.preventDefault();
            openFilePicker();
            return;
          }
          bus.emit('viewer-keydown', e);
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown);
    };
  }, [bus, getCommand, openSearchSidebar, openFilePicker]);

  // ---- root element handlers -------------------------------------------------------------------
  const handleRootKeyDownCapture = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (matchShortcut(e.nativeEvent, getCommand('SEARCH'))) {
      e.preventDefault();
      openSearchSidebar();
      return;
    }
    if (matchShortcut(e.nativeEvent, getCommand('FILE_PICKER'))) {
      e.preventDefault();
      openFilePicker();
      return;
    }
    bus.emit('viewer-keydown', e.nativeEvent);
  };

  // Clicking anywhere inside the viewer makes it the keyboard-shortcut target.
  const handleRootMouseDownCapture = () => {
    const root = rootRef.current;
    if (root && !root.contains(document.activeElement)) root.focus({ preventScroll: true });
  };

  const toggleFullscreen = () => {
    const target = rootRef.current ?? document.documentElement;
    if (!document.fullscreenElement) {
      target.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const openSidebarTab = (tab: 'Comments' | 'Search') => {
    if (!sidebars) return;
    if (rightSidebarOpen && sidebarTab === tab) {
      setRightSidebarOpen(false);
    } else {
      setRightSidebarOpen(true);
      setSidebarTab(tab);
      if (tab === 'Search') {
        setTimeout(() => bus.emit('action-focus-search'), 50);
      }
    }
  };

  // When `renderPdfFormFields` is omitted, default to false whenever host supplies fields or sets `ingestPdfFields: 'never'`
  // (outside `'static'` mode, which always shows the page's own AcroForm widgets).
  const hostOwnsFields = ingestPdfFields === 'never' || Boolean(formFields) || Boolean(initialFormFields);
  const effectiveRenderPdfFormFields = renderPdfFormFields ?? (staticForms ? true : !hostOwnsFields);
  const rootStyle = useMemo(
    () => ({ ...customizationValue.themeVars, ...style } as React.CSSProperties),
    [customizationValue.themeVars, style]
  );

  return (
    <ViewerCustomizationContext.Provider value={customizationValue}>
      <ViewerBusContext.Provider value={bus}>
        <div
          ref={rootRef}
          className={['tspdf-root', className].filter(Boolean).join(' ')}
          style={rootStyle}
          tabIndex={-1}
          data-teamsync-pdf-viewer=""
          data-color-scheme={effectiveColorScheme}
          onKeyDownCapture={handleRootKeyDownCapture}
          onMouseDownCapture={handleRootMouseDownCapture}
        >
          {toolbar && (
            <Header
              activeTab={activeTab}
              setActiveTab={(tab) => {
                if (effectivePermissions.canAddAnnotations === false && tab === 'Annotate') return;
                if (effectivePermissions.canCreateForms === false && tab === 'Forms') return;
                handleSetActiveTab(tab, { fromUser: true });
              }}
              leftSidebarOpen={leftSidebarOpen}
              setLeftSidebarOpen={(open) => { if (sidebars) setLeftSidebarOpen(open); }}
              rightSidebarOpen={rightSidebarOpen}
              setRightSidebarOpen={setRightSidebarOpen}
              sidebarTab={sidebarTab}
              scale={scale}
              onZoomIn={() => setScale((s) => calculateNextZoomIn(s))}
              onZoomOut={() => setScale((s) => calculateNextZoomOut(s))}
              onZoomSet={(s) => setScale(clampScale(s))}
              onOpenFile={openFilePicker}
              onDownload={props.allowDownload === false ? undefined : () => bus.emit('action-download')}
              onFullScreen={toggleFullscreen}
              onSaveAs={props.allowDownload === false ? undefined : () => bus.emit('action-download')}
              onPrint={props.allowPrint === false ? undefined : () => bus.emit('action-print')}
              onOpenSettings={() => setIsSettingsOpen(true)}
              onOpenAbout={() => setIsAboutModalOpen(true)}
              onOpenSidebarTab={openSidebarTab}
              pageTransition={pageTransition}
              setPageTransition={setPageTransition}
              pageLayout={pageLayout}
              setPageLayout={setPageLayout}
              rotation={rotation}
              setRotation={setRotation}
              enableAnnotations={annotationsEnabled}
              enableSign={enableSign}
              plugins={plugins}
              permissions={effectivePermissions}
              visibleTabs={runtimeVisibleTabs}
              headerButtons={headerButtons}
            />
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,application/pdf,.docx,.doc,.pptx,.ppt,.xlsx,.xls,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
            style={{ display: 'none' }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                const url = URL.createObjectURL(file);
                loadDocument(`${url}#filename=${encodeURIComponent(file.name)}`);
              }
              e.target.value = '';
            }}
            aria-hidden="true"
          />
          <div style={{ display: 'flex', flex: 1, minHeight: 0, overflow: 'hidden', position: 'relative' }}>
            {officeInfo && officeConversionState === 'converting' && (
              <OfficeLoadingOverlay
                fileType={officeInfo.fileType}
                fileName={officeInfo.fileName}
              />
            )}
            {officeInfo && officeConversionState === 'error' && (
              <OfficeLoadingOverlay
                fileType={officeInfo.fileType}
                fileName={officeInfo.fileName}
                error={officeConversionError}
                onRetry={() =>
                  setDocOverride((prev) => ({
                    base: requestedUrl,
                    url: docUrl,
                    options: dynamicDocOptions,
                    nonce: prev.nonce + 1,
                  }))
                }
              />
            )}
            <DocumentViewer
              leftSidebarOpen={sidebars && leftSidebarOpen}
              rightSidebarOpen={sidebars && rightSidebarOpen}
              sidebarTab={sidebarTab}
              setSidebarTab={setSidebarTab}
              sidebars={sidebars}
              activeTab={activeTab}
              annotationManager={annotationManager}
              initialDoc={resolvedPdfUrl}
              loadNonce={loadNonce}
              withCredentials={dynamicDocOptions?.withCredentials ?? withCredentials}
              httpHeaders={dynamicDocOptions?.httpHeaders ?? httpHeaders}
              customHeaders={dynamicDocOptions?.customHeaders ?? customHeaders}
              rangeChunkSize={dynamicDocOptions?.rangeChunkSize ?? rangeChunkSize}
              disableStream={dynamicDocOptions?.disableStream ?? disableStream}
              disableAutoFetch={dynamicDocOptions?.disableAutoFetch ?? disableAutoFetch}
              disableRange={dynamicDocOptions?.disableRange ?? disableRange}
              worker={dynamicDocOptions?.worker ?? worker}
              password={dynamicDocOptions?.password}
              assets={assets}
              redactions={redactions}
              regexRedactions={regexRedactions}
              scale={scale}
              setScale={setScale}
              onAnnotationsChange={handleAnnotationsChange}
              onRedactionsChange={handleRedactionsChange}
              onRedactionsApplied={handleRedactionsApplied}
              onDocumentLoaded={handleDocumentLoaded}
              onLoadError={handleLoadError}
              onFirstPageRendered={handleFirstPageRendered}
              onLoadProgress={handleLoadProgress}
              onPageRendered={handlePageRendered}
              onPageChange={handlePageChange}
              pageTransition={pageTransition}
              pageLayout={pageLayout}
              rotation={rotation}
              setRotation={setRotation}
              watermark={watermark}
              watermarkText={watermarkText}
              enableAnnotations={annotationsEnabled}
              initialPage={initialPage}
              page={page}
              transientHighlights={transientHighlights}
              permissions={effectivePermissions}
              hideAnnotationsUntilPageRendered={hideAnnotationsUntilPageRendered}
              enableTextSelection={enableTextSelection}
              defaultTool={defaultTool}
              showSelectionTooltip={showSelectionTooltip}
              initialScale={initialScale}
              initialWidthRatio={initialWidthRatio ?? widthRatio}
              responsive={responsive}
              instance={instance}
              targetViewer={targetViewer}
              resolveLinkUrl={resolveLinkUrl}
              onLinkClick={onLinkClick}
              formManager={formManager}
              staticForms={staticForms}
              readonlyForms={readonlyForms}
              renderPdfFormFields={effectiveRenderPdfFormFields}
              annotationTools={propAnnotationTools}
              formTools={propFormTools}
              disabledTools={disabledToolsSet}
              setActiveTab={(tab) => handleSetActiveTab(tab, { fromUser: true })}
              onDownloadFilledPdf={props.allowDownload === false ? undefined : () => bus.emit('action-download')}
              highlightedRoleId={highlightedRoleId}
            />
          </div>
          {isSettingsOpen && (
            <SettingsModal onClose={() => setIsSettingsOpen(false)} watermarkText={watermarkText} setWatermarkText={setWatermarkText} />
          )}
          {isAboutModalOpen && <AboutModal onClose={() => setIsAboutModalOpen(false)} />}
        </div>
      </ViewerBusContext.Provider>
    </ViewerCustomizationContext.Provider>
  );
});

export default TeamSyncViewer;
