/**
 * © 2026 AngelBot Ai Pvt Ltd. All rights reserved.
 * TeamSync PDF Viewer SDK — public entry point.
 *
 * This module is side-effect free: importing it never touches `window`/`document`, so it is safe
 * to import under SSR. Mount with `createWebViewer()` or render `<TeamSyncViewer>` on the client.
 */
export { createWebViewer, WebViewer } from './core/createWebViewer';
export { WebViewerInstance } from './core/ViewerInstance';
export type { LoadDocumentOptions } from './core/ViewerInstance';
export { TeamSyncViewer } from './components/TeamSyncViewer';
export type { TeamSyncViewerProps } from './components/TeamSyncViewer';
export * from './types/compare';
export * from './utils/pdfDiffEngine';
export {
  configurePdfAssets,
  getPdfAssetPaths,
  isWorkerConfigured,
  pdfjsVersion,
  createPdfWorker,
  getSharedPdfWorker,
  destroySharedPdfWorker,
} from './core/pdfAssets';
export type { PdfAssetPaths, PDFWorker } from './core/pdfAssets';
export { FetchRangeTransport, prepareDocumentLoading } from './core/fetchRangeTransport';
export type { RangeTransportFetchOptions, PreparedDocSource } from './core/fetchRangeTransport';
export { ViewerBus } from './core/eventBus';
export type { BusListener } from './core/eventBus';
export { buildPdfBytes, buildPdfBytesWithReport, MAX_EXPORT_BYTES } from './core/export';
export type { ExportInput, ExportOptions, ExportWarning, ExportReport, FieldRename } from './core/export';
export type { ExportFontConfig, ExportFontsOption } from './core/exportFonts';
export type {
  WebViewerOptions,
  Redaction,
  WatermarkOptions,
  SDKPermissions,
  FormMode,
  ViewerUser,
  InitialScale,
  ViewerEventMap,
  ViewerEventType,
  ToolMode,
  LinkClickEvent,
} from './core/types';
export {
  ViewerCustomizationContext,
  useViewerCustomization,
  DEFAULT_LABELS_EN,
  DEFAULT_LABELS_HI,
  type ViewerTheme,
  type ViewerColorScheme,
  type ViewerLabels,
  type ViewerTabName,
  type AnnotationToolName,
  type HeaderButtonKey,
  type SignatureDialogSlotProps,
  type FieldTagSlotProps,
  type PageBarSlotProps,
  type ViewerComponentSlots,
} from './core/customization';
export { parseLinkTarget, isDocumentUrl, sanitizeLinkUrl, sanitizeImageUrl } from './utils/linkUtils';
export type { ParsedLinkTarget } from './utils/linkUtils';
export { copyTextToClipboard } from './utils/clipboardUtils';
export { TextSelectionTooltip } from './components/TextSelectionTooltip';
export type { Annotation, AnnotationType, AnnotationPoint, AnnotationInput } from './annotations/types';
export { AnnotationManager } from './annotations/AnnotationManager';
export type { AnnotationAction, AnnotationChangedEvent, CommitOptions, ViewerUserInfo } from './annotations/AnnotationManager';
export { newAnnotationId } from './annotations/ids';
export {
  createPageGeometry,
  geometryFromPage,
  createGeometryResolver,
  toPdfPoint,
  fromPdfPoint,
  rectToPdf,
  rectFromPdf,
  rectToQuadPoints,
  quadPointsToRects,
} from './annotations/geometry';
export type { PageGeometry, GeometryResolver, PdfRect, Rect, Point } from './annotations/geometry';
export { annotationsToXfdf, annotationToXfdfFragment, parseXfdf, toPdfDate, fromPdfDate, XFDF_NS } from './annotations/xfdf';
export type { XfdfExportOptions } from './annotations/xfdf';
export { printPdfBytes } from './core/print';
export type { PrintOptions } from './core/print';
export { usePdfSearch, searchPdfText } from './hooks/usePdfSearch';
export type { SearchResult, SearchBounds } from './hooks/usePdfSearch';
export type { TransientHighlight } from './core/types';
export { MIN_SCALE, MAX_SCALE, clampScale, calculateNextZoomIn, calculateNextZoomOut, calculateFitWidthScale, calculateScrollCompensation } from './utils/zoomUtils';
export type { ScrollCompensationParams, ScrollPosition } from './utils/zoomUtils';
export { estimatePageDimensions, computeRowLayout, DEFAULT_FALLBACK_DIMS, hasDimensionMismatch } from './utils/layoutUtils';
export type { PageDimension, RowLayout } from './utils/layoutUtils';
export * from './plugins/types';
export * from './office';
export {
  officeConverter,
  convertOfficeDocument,
  convertOfficeFile,
  convertOfficeUrl,
} from './office/officeConverter';
export {
  useOfficeDocument,
  preloadOfficeDocument,
} from './office/useOfficeDocument';
export type {
  UseOfficeDocumentOptions,
  UseOfficeDocumentResult,
} from './office/useOfficeDocument';
export {
  isOfficeDocumentUrl,
  isOfficeFile,
  detectOfficeType,
  isOfficeExtension,
  SUPPORTED_OFFICE_EXTENSIONS,
} from './office/officeDetector';
export { OfficeLoadingOverlay } from './office/OfficeLoadingOverlay';
export type {
  OfficeConverterConfig,
  OfficeConversionConfig,
  OfficeConversionState,
  OfficeFileType,
  OfficeDocumentOptions,
  OfficeDocumentInfo,
} from './office/types';
export { VERSION } from './version';
export { FormManager, DEFAULT_FORM_OPTIONS, DEFAULT_ROLES } from './forms/FormManager';
export type { FormFieldsChangeEvent, FormFieldsChangeListener, FormDataChangeListener } from './forms/FormManager';
export { extractAcroFormFields, type AcroFormIngestionOptions } from './forms/acroFormIngestion';
export { parseXfdfFormFields } from './annotations/xfdf';
export { normalizeCheckboxValue } from './forms/valueUtils';
export { normalizeDateTimeValue, formatDateTimeDisplay } from './forms/dateUtils';
export type {
  FormField,
  FormFieldType,
  DateTimeFormat,
  SignatureType,
  FormSignatureValue,
  FormRole,
  FormDataRecord,
  FormValidationResult,
  FormToolType,
  FormFeatureOptions,
  LockedFieldClickedEvent,
  FormFieldValueChangedEvent,
  FormSignatureAppliedEvent,
  FormSignatureClearedEvent,
  FormFieldAddedEvent,
  FormFieldRemovedEvent,
  FormFieldUpdatedEvent,
} from './forms/types';

