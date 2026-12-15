/**
 * © 2026 AngelBot Ai Pvt Ltd. All rights reserved.
 * Theming, color-scheme, CSS variable mapping, i18n labels, and custom component slots.
 */
import React, { createContext, useContext } from 'react';
import type { FormField, FormRole, FormSignatureValue, FormFeatureOptions } from '../forms/types';

export type ViewerTabName = 'View' | 'Annotate' | 'Forms';

export type AnnotationToolName =
  | 'undo'
  | 'redo'
  | 'highlight'
  | 'underline'
  | 'strikeout'
  | 'squiggly'
  | 'freehand'
  | 'marker'
  | 'text'
  | 'redaction'
  | 'callout'
  | 'eraser'
  | 'line'
  | 'arrow'
  | 'rectangle'
  | 'ellipse'
  | 'link';

export type HeaderButtonKey =
  | 'menu'
  | 'leftPanel'
  | 'viewSettings'
  | 'zoom'
  | 'select'
  | 'pan'
  | 'about'
  | 'search'
  | 'comments'
  | 'openFile'
  | 'download'
  | 'saveAs'
  | 'print'
  | 'compare'
  | 'settings'
  | 'fullscreen';

export type ViewerColorScheme = 'light' | 'dark' | 'auto';

export interface ViewerTheme {
  primaryColor?: string;
  backgroundColor?: string;
  toolbarBackground?: string;
  surfaceBackground?: string;
  borderColor?: string;
  textColor?: string;
  textMutedColor?: string;
  hoverBackground?: string;
  dangerColor?: string;
  inputBackground?: string;
  inputTextColor?: string;
  fontFamily?: string;
  fontSize?: string;
  borderRadius?: string;
  density?: 'compact' | 'comfortable';
}

export interface ViewerLabels {
  tabView: string;
  tabAnnotate: string;
  tabForms: string;
  signHere: string;
  digitalSign: string;
  clickToSign: string;
  signed: string;
  fieldProperties: string;
  saveChanges: string;
  cancel: string;
  newRole: string;
  addRole: string;
  anyone: string;
  generalTab: string;
  styleTab: string;
  pageLabel: string;
  formModeBadge: string;
  fillingAs: string;
  validate: string;
  reset: string;
  exportPdf: string;
  exportJson: string;
  selectAndMove: string;
  testForm: string;
  clearAll: string;
  menuDownload: string;
  menuSaveAs: string;
  menuPrint: string;
  menuSettings: string;
  menuOpenPdf: string;
  menuFullScreen: string;
  menuCompare?: string;
  roles?: string;
  about?: string;
  search?: string;
  comments?: string;
  zoomIn?: string;
  zoomOut?: string;
  selectText?: string;
  panTool?: string;
}

export const DEFAULT_LABELS_EN: ViewerLabels = {
  tabView: 'View',
  tabAnnotate: 'Annotate',
  tabForms: 'Forms',
  signHere: 'SIGN HERE',
  digitalSign: 'DIGITAL SIGN',
  clickToSign: 'Click to sign',
  signed: 'SIGNED',
  fieldProperties: 'Field Properties',
  saveChanges: 'Save Changes',
  cancel: 'Cancel',
  newRole: '+ New Role',
  addRole: 'Add Role',
  anyone: 'Anyone',
  generalTab: 'General & Assignment',
  styleTab: 'Style & Appearance',
  pageLabel: 'Page',
  formModeBadge: 'Form Mode',
  fillingAs: 'Filling as:',
  validate: 'Validate',
  reset: 'Reset',
  exportPdf: 'Export PDF',
  exportJson: 'Export JSON',
  selectAndMove: 'Select & Move Field',
  testForm: 'Test Form',
  clearAll: 'Clear All',
  menuDownload: 'Download',
  menuSaveAs: 'Save As',
  menuPrint: 'Print',
  menuSettings: 'Settings',
  menuOpenPdf: 'Open PDF...',
  menuFullScreen: 'Enter Full Screen',
  menuCompare: 'Compare PDF (Demo)',
  roles: 'Roles',
  about: 'About / Info',
  search: 'Search',
  comments: 'Comments',
  zoomIn: 'Zoom In',
  zoomOut: 'Zoom Out',
  selectText: 'Select Text',
  panTool: 'Pan Tool',
};

export const DEFAULT_LABELS_HI: ViewerLabels = {
  tabView: 'देखें',
  tabAnnotate: 'एनोटेट',
  tabForms: 'फ़ॉर्म',
  signHere: 'यहाँ हस्ताक्षर करें',
  digitalSign: 'डिजिटल हस्ताक्षर',
  clickToSign: 'हस्ताक्षर करने के लिए क्लिक करें',
  signed: 'हस्ताक्षरित',
  fieldProperties: 'फ़ील्ड गुण',
  saveChanges: 'परिवर्तन सहेजें',
  cancel: 'रद्द करें',
  newRole: '+ नई भूमिका',
  addRole: 'भूमिका जोड़ें',
  anyone: 'कोई भी',
  generalTab: 'सामान्य एवं असाइनमेंट',
  styleTab: 'शैली एवं रूप',
  pageLabel: 'पृष्ठ',
  formModeBadge: 'फ़ॉर्म मोड',
  fillingAs: 'भरने वाले:',
  validate: 'सत्यापित करें',
  reset: 'रीसेट',
  exportPdf: 'PDF निर्यात करें',
  exportJson: 'JSON निर्यात करें',
  selectAndMove: 'चुनें और स्थानांतरित करें',
  testForm: 'फ़ॉर्म जांचें',
  clearAll: 'सभी साफ़ करें',
  menuDownload: 'डाउनलोड',
  menuSaveAs: 'इस रूप में सहेजें',
  menuPrint: 'प्रिंट',
  menuSettings: 'सेटिंग्स',
  menuOpenPdf: 'PDF खोलें...',
  menuFullScreen: 'फ़ुल स्क्रीन',
  menuCompare: 'PDF तुलना (डेमो)',
  roles: 'भूमिकाएँ',
  about: 'जानकारी',
  search: 'खोजें',
  comments: 'टिप्पणियाँ',
  zoomIn: 'ज़ूम इन',
  zoomOut: 'ज़ूम आउट',
  selectText: 'टेक्स्ट चुनें',
  panTool: 'पैन टूल',
};

export function resolveLabels(locale?: string, overrides?: Partial<ViewerLabels>): ViewerLabels {
  const base = locale && locale.toLowerCase().startsWith('hi') ? DEFAULT_LABELS_HI : DEFAULT_LABELS_EN;
  return overrides ? { ...base, ...overrides } : base;
}

export function resolveEffectiveColorScheme(scheme?: ViewerColorScheme): 'light' | 'dark' {
  if (scheme === 'dark') return 'dark';
  if (scheme === 'light' || !scheme) return 'light';
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

export function buildThemeStyleVars(theme?: ViewerTheme, colorScheme?: ViewerColorScheme): React.CSSProperties {
  const effectiveScheme = resolveEffectiveColorScheme(colorScheme);
  const isDark = effectiveScheme === 'dark';

  const vars: Record<string, string> = {
    '--primary': theme?.primaryColor || (isDark ? '#38bdf8' : '#007bff'),
    '--active-tab-border': theme?.primaryColor || (isDark ? '#38bdf8' : '#007bff'),
    '--bg-color': theme?.backgroundColor || (isDark ? '#0f172a' : '#e5e5e5'),
    '--toolbar-bg': theme?.toolbarBackground || (isDark ? '#1e293b' : '#ffffff'),
    '--tspdf-surface-bg': theme?.surfaceBackground || (isDark ? '#1e293b' : '#ffffff'),
    '--border-color': theme?.borderColor || (isDark ? '#334155' : '#e0e0e0'),
    '--text-color': theme?.textColor || (isDark ? '#f1f5f9' : '#333333'),
    '--text-muted': theme?.textMutedColor || (isDark ? '#94a3b8' : '#666666'),
    '--hover-bg': theme?.hoverBackground || (isDark ? '#334155' : '#f0f0f0'),
    '--tspdf-danger': theme?.dangerColor || '#dc2626',
    '--tspdf-input-bg': theme?.inputBackground || (isDark ? '#0f172a' : '#ffffff'),
    '--tspdf-input-color': theme?.inputTextColor || (isDark ? '#f8fafc' : '#111827'),
    '--tspdf-radius': theme?.borderRadius || '6px',
    colorScheme: effectiveScheme,
  };

  if (theme?.fontFamily) {
    vars['--tspdf-font-family'] = theme.fontFamily;
    vars.fontFamily = theme.fontFamily;
  }
  if (theme?.fontSize) {
    vars.fontSize = theme.fontSize;
  }
  return vars as React.CSSProperties;
}

export interface SignatureDialogSlotProps {
  field: FormField;
  role?: FormRole;
  currentValue?: any;
  defaultSignerName?: string;
  electronicOnly?: boolean;
  onSave: (value: FormSignatureValue) => void;
  onClear?: () => void;
  onClose: () => void;
}

export interface FieldTagSlotProps {
  field: FormField;
  role?: FormRole;
  isSigned: boolean;
  isLocked: boolean;
  isHovered: boolean;
  isActive: boolean;
  options: FormFeatureOptions;
}

export interface PageBarSlotProps {
  pageNum: number;
  numPages: number;
  onPrevPage: () => void;
  onNextPage: () => void;
  onGoToPage: (page: number) => void;
}

export interface ViewerComponentSlots {
  SignatureDialog?: React.ComponentType<SignatureDialogSlotProps>;
  FieldTag?: React.ComponentType<FieldTagSlotProps>;
  PageBar?: React.ComponentType<PageBarSlotProps>;
}

export interface ViewerCustomizationValue {
  theme?: ViewerTheme;
  colorScheme: 'light' | 'dark';
  themeVars: React.CSSProperties;
  labels: ViewerLabels;
  locale?: string;
  components?: ViewerComponentSlots;
  /** Portals dialogs into `document.body` when mounted inside `<TeamSyncViewer>`. */
  portalModals?: boolean;
}

const DEFAULT_CUSTOMIZATION: ViewerCustomizationValue = {
  colorScheme: 'light',
  themeVars: buildThemeStyleVars(undefined, 'light'),
  labels: DEFAULT_LABELS_EN,
  portalModals: false,
};

export const ViewerCustomizationContext = createContext<ViewerCustomizationValue>(DEFAULT_CUSTOMIZATION);

export function useViewerCustomization(): ViewerCustomizationValue {
  return useContext(ViewerCustomizationContext);
}
