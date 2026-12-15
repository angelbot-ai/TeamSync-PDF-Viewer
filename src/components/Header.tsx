/**
 * © 2026 AngelBot Ai Pvt Ltd. All rights reserved.
 */
import React, { useState, useRef, useEffect } from 'react';
import { 
  Menu, PanelLeft,
  Hand, MousePointer, Search, MessageSquare, 
  FileText, Download, Maximize, Save, Printer, Settings, Info,
  MinusCircle, PlusCircle, Maximize2, MoveHorizontal, ChevronUp, ChevronDown, ScanSearch,
  FileCode2, File, Copy, Expand, RotateCw, RotateCcw, ShieldCheck, Pen, Layers, FolderOpen
} from 'lucide-react';

import type { SDKPermissions } from '../core/types';
import type { ViewerPlugin } from '../plugins/types';
import { useViewerBus, useBusEvent } from '../hooks/useViewerBus';
import { MIN_SCALE, MAX_SCALE } from '../utils/zoomUtils';
import { useViewerCustomization, type HeaderButtonKey, type ViewerTabName } from '../core/customization';

interface HeaderProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  leftSidebarOpen: boolean;
  setLeftSidebarOpen: (open: boolean) => void;
  rightSidebarOpen: boolean;
  setRightSidebarOpen: (open: boolean) => void;
  sidebarTab: 'Comments' | 'Search';
  scale: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomSet: (scale: number) => void;
  onOpenFile?: () => void;
  /** Absent when the host does not allow saving the file: Download is shown disabled. */
  onDownload?: () => void;
  onFullScreen: () => void;
  /** Absent when the host does not allow saving the file: Save As is shown disabled. */
  onSaveAs?: () => void;
  onPrint?: () => void;
  onOpenSettings: () => void;
  onOpenAbout: () => void;
  onOpenSidebarTab: (tab: 'Comments' | 'Search') => void;
  pageTransition: 'continuous' | 'page-by-page';
  setPageTransition: (t: 'continuous' | 'page-by-page') => void;
  pageLayout: 'single' | 'double' | 'cover-facing';
  setPageLayout: (l: 'single' | 'double' | 'cover-facing') => void;
  rotation: number;
  setRotation: (r: number) => void;
  signatureCount?: number;
  enableAnnotations?: boolean;
  enableSign?: boolean;
  plugins?: ViewerPlugin[];
  permissions?: SDKPermissions;
  visibleTabs?: ViewerTabName[];
  headerButtons?: Partial<Record<HeaderButtonKey, boolean>>;
}

const TABS: ViewerTabName[] = [
  'View', 'Annotate', 'Forms'
];

export default function Header({ 
  activeTab, setActiveTab, 
  leftSidebarOpen, setLeftSidebarOpen,
  rightSidebarOpen, setRightSidebarOpen: _setRightSidebarOpen,
  sidebarTab,
  scale, onZoomIn, onZoomOut, onZoomSet,
  onOpenFile,
  onDownload, onFullScreen, onSaveAs, onPrint, onOpenSettings, onOpenAbout, onOpenSidebarTab,
  pageTransition, setPageTransition, pageLayout, setPageLayout, rotation, setRotation,
  signatureCount = 0,
  enableAnnotations,
  enableSign = false,
  plugins,
  permissions,
  visibleTabs,
  headerButtons,
}: HeaderProps) {
  const { labels } = useViewerCustomization();
  const hasSignPlugin = plugins && plugins.some(p => p.id && p.id.toLowerCase().includes('sign'));
  const isSignVisible = enableSign === true && Boolean(hasSignPlugin);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isZoomMenuOpen, setIsZoomMenuOpen] = useState(false);
  const [isViewSettingsOpen, setIsViewSettingsOpen] = useState(false);
  const [headerTool, setHeaderTool] = useState<string | null>('select');
  const menuRef = useRef<HTMLDivElement>(null);
  const zoomMenuRef = useRef<HTMLDivElement>(null);
  const viewSettingsRef = useRef<HTMLDivElement>(null);
  const bus = useViewerBus();

  useBusEvent<{ tool: string | null }>('action-tool-changed', (d) => setHeaderTool(d?.tool ?? null));

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsMenuOpen(false);
      }
      if (zoomMenuRef.current && !zoomMenuRef.current.contains(event.target as Node)) {
        setIsZoomMenuOpen(false);
      }
      if (viewSettingsRef.current && !viewSettingsRef.current.contains(event.target as Node)) {
        setIsViewSettingsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  return (
    <div
      className="tspdf-header"
      style={{
        display: 'flex',
        flexDirection: 'column',
        borderBottom: '1px solid var(--border-color)',
        backgroundColor: 'var(--toolbar-bg)',
        color: 'var(--text-color)'
      }}
    >
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        height: '48px',
        padding: '0 8px'
      }}>
        {/* Left Section */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {headerButtons?.menu !== false && (
          <div ref={menuRef} style={{ position: 'relative' }}>
            <IconButton icon={<Menu size={18} />} title="Menu" onClick={() => setIsMenuOpen(!isMenuOpen)} active={isMenuOpen} />
            {isMenuOpen && (
              <div style={{ 
                position: 'absolute', top: '100%', left: 0, marginTop: '4px',
                backgroundColor: '#fff', color: '#0f172a', borderRadius: '4px', boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
                width: '220px', zIndex: 1000, display: 'flex', flexDirection: 'column',
                border: '1px solid var(--border-color)', overflow: 'hidden'
              }}>
                {onOpenFile && headerButtons?.openFile !== false && (
                  <MenuOption icon={<FolderOpen size={16} />} label={labels.menuOpenPdf} onClick={() => { onOpenFile(); setIsMenuOpen(false); }} />
                )}
                {headerButtons?.download !== false && (
                  <MenuOption icon={<Download size={16} />} label={labels.menuDownload} disabled={!onDownload} onClick={() => { onDownload?.(); setIsMenuOpen(false); }} />
                )}
                {headerButtons?.fullscreen !== false && (
                  <MenuOption icon={<Maximize size={16} />} label={labels.menuFullScreen} onClick={() => { onFullScreen(); setIsMenuOpen(false); }} />
                )}
                {headerButtons?.saveAs !== false && (
                  <MenuOption icon={<Save size={16} />} label={labels.menuSaveAs} disabled={!onSaveAs} onClick={() => { onSaveAs?.(); setIsMenuOpen(false); }} />
                )}
                {headerButtons?.print !== false && (
                  <MenuOption icon={<Printer size={16} />} label={labels.menuPrint} disabled={!onPrint} onClick={() => { onPrint?.(); setIsMenuOpen(false); }} />
                )}
                <div style={{ height: '1px', backgroundColor: 'var(--border-color)', margin: '4px 0' }} />
                {headerButtons?.compare !== false && (
                  <MenuOption icon={<Layers size={16} color="#0284c7" />} label={labels.menuCompare ?? 'Compare PDF (Demo)'} onClick={() => { window.dispatchEvent(new CustomEvent('action-start-compare', { detail: { docA: '/sample_v1.pdf', docB: '/sample_v2.pdf', options: { mode: 'side-by-side' } } })); setIsMenuOpen(false); }} />
                )}
                {headerButtons?.settings !== false && (
                  <MenuOption icon={<Settings size={16} />} label={labels.menuSettings} onClick={() => { onOpenSettings(); setIsMenuOpen(false); }} />
                )}
              </div>
            )}
          </div>
          )}
          {headerButtons?.leftPanel !== false && (
            <IconButton 
              icon={<PanelLeft size={18} />} 
              title="Toggle Left Panel"
              active={leftSidebarOpen}
              onClick={() => setLeftSidebarOpen(!leftSidebarOpen)} 
            />
          )}
          <div style={{ width: '1px', height: '24px', backgroundColor: 'var(--border-color)', margin: '0 4px' }} />
          {headerButtons?.viewSettings !== false && (
          <div ref={viewSettingsRef} style={{ position: 'relative' }}>
            <div style={{ position: 'relative' }}>
              <IconButton 
                icon={
                  <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <FileText size={18} />
                    <div style={{ position: 'absolute', right: '-4px', bottom: '-4px', backgroundColor: '#fff', borderRadius: '50%', padding: '1px' }}>
                      <Settings size={10} color="var(--primary)" />
                    </div>
                  </div>
                } 
                title="View Settings"
                active={isViewSettingsOpen}
                onClick={() => setIsViewSettingsOpen(!isViewSettingsOpen)} 
              />
            </div>
            {isViewSettingsOpen && (
              <div style={{ 
                position: 'absolute', top: '100%', left: 0, marginTop: '4px',
                backgroundColor: '#fff', borderRadius: '4px', boxShadow: '0 4px 16px rgba(0,0,0,0.15)',
                width: '240px', zIndex: 1000, display: 'flex', flexDirection: 'column',
                border: '1px solid var(--border-color)', overflow: 'hidden'
              }}>
                <div style={{ padding: '12px 16px 8px', fontSize: '12px', fontWeight: 600, color: '#374151' }}>Page Transition</div>
                <MenuOption 
                  icon={<FileCode2 size={16} />} 
                  label="Continuous Page" 
                  selected={pageTransition === 'continuous'}
                  onClick={() => { setPageTransition('continuous'); setIsViewSettingsOpen(false); }} 
                />
                <MenuOption 
                  icon={<File size={16} />} 
                  label="Page By Page" 
                  selected={pageTransition === 'page-by-page'}
                  onClick={() => { setPageTransition('page-by-page'); setIsViewSettingsOpen(false); }} 
                />
                
                <div style={{ height: '1px', backgroundColor: 'var(--border-color)', margin: '4px 0' }} />
                
                <div style={{ padding: '12px 16px 8px', fontSize: '12px', fontWeight: 600, color: '#374151' }}>Page Orientation</div>
                <MenuOption 
                  icon={<RotateCw size={16} />} 
                  label="Rotate Clockwise" 
                  onClick={() => { setRotation((rotation + 90) % 360); setIsViewSettingsOpen(false); }} 
                />
                <MenuOption 
                  icon={<RotateCcw size={16} />} 
                  label="Rotate Counterclockwise" 
                  onClick={() => { setRotation((rotation - 90 + 360) % 360); setIsViewSettingsOpen(false); }} 
                />
                
                <div style={{ height: '1px', backgroundColor: 'var(--border-color)', margin: '4px 0' }} />

                <div style={{ padding: '12px 16px 8px', fontSize: '12px', fontWeight: 600, color: '#374151' }}>Page Layout</div>
                <MenuOption 
                  icon={<File size={16} />} 
                  label="Single Page" 
                  selected={pageLayout === 'single'}
                  onClick={() => { setPageLayout('single'); setIsViewSettingsOpen(false); }} 
                />
                <MenuOption 
                  icon={<Copy size={16} />} 
                  label="Double Page" 
                  selected={pageLayout === 'double'}
                  onClick={() => { setPageLayout('double'); setIsViewSettingsOpen(false); }} 
                />
                <MenuOption 
                  icon={<FileText size={16} />} 
                  label="Cover Facing Page" 
                  selected={pageLayout === 'cover-facing'}
                  onClick={() => { setPageLayout('cover-facing'); setIsViewSettingsOpen(false); }} 
                />

                <div style={{ height: '1px', backgroundColor: 'var(--border-color)', margin: '4px 0' }} />

                <MenuOption 
                  icon={<Expand size={16} />} 
                  label="Enter Full Screen" 
                  onClick={() => { onFullScreen(); setIsViewSettingsOpen(false); }} 
                />
              </div>
            )}
          </div>
          )}
          {headerButtons?.zoom !== false && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
            <div ref={zoomMenuRef} style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <div style={{
                display: 'flex', alignItems: 'center', backgroundColor: '#f3f4f6', 
                borderRadius: '4px', border: isZoomMenuOpen ? '1px solid var(--primary)' : '1px solid transparent',
                cursor: 'pointer', userSelect: 'none', height: '32px'
              }}>
                <div 
                  onClick={() => setIsZoomMenuOpen(!isZoomMenuOpen)}
                  style={{ 
                    padding: '0 8px 0 12px', fontSize: '13px', fontWeight: 500, 
                    display: 'flex', alignItems: 'center', height: '100%'
                  }}
                >
                  {Math.round(scale * 100)}%
                </div>
                <div 
                  onClick={() => setIsZoomMenuOpen(!isZoomMenuOpen)}
                  style={{ 
                    padding: '0 8px', display: 'flex', alignItems: 'center', height: '100%',
                    borderLeft: '1px solid #e5e7eb', color: isZoomMenuOpen ? 'var(--primary)' : 'var(--text-color)'
                  }}
                >
                  {isZoomMenuOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </div>
              </div>
              
              {isZoomMenuOpen && (
                <div style={{ 
                  position: 'absolute', top: '100%', left: 0, marginTop: '4px',
                  backgroundColor: '#fff', borderRadius: '4px', boxShadow: '0 4px 16px rgba(0,0,0,0.15)',
                  width: '180px', zIndex: 1000, display: 'flex', flexDirection: 'column',
                  border: '1px solid var(--border-color)', overflow: 'hidden', padding: '8px 0'
                }}>
                  <MenuOption icon={<MoveHorizontal size={16} />} label="Fit To Width" onClick={() => { bus.emit('action-fit-to-width'); setIsZoomMenuOpen(false); }} />
                  <MenuOption icon={<Maximize2 size={16} />} label="Fit To Page" onClick={() => { bus.emit('action-fit-to-page'); setIsZoomMenuOpen(false); }} />
                  <div style={{ height: '1px', backgroundColor: 'var(--border-color)', margin: '4px 0' }} />
                  {[0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4, 5, 8].map(zoomLevel => (
                    <div 
                      key={zoomLevel}
                      onClick={() => { if(onZoomSet) onZoomSet(zoomLevel); setIsZoomMenuOpen(false); }}
                      style={{ 
                        padding: '6px 44px', fontSize: '13px', cursor: 'pointer', 
                        backgroundColor: scale === zoomLevel ? '#f3f4f6' : '#fff'
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#f3f4f6'}
                      onMouseLeave={(e) => e.currentTarget.style.backgroundColor = scale === zoomLevel ? '#f3f4f6' : '#fff'}
                    >
                      {Math.round(zoomLevel * 100)}%
                    </div>
                  ))}
                  <div style={{ height: '1px', backgroundColor: 'var(--border-color)', margin: '4px 0' }} />
                  <MenuOption icon={<ScanSearch size={16} />} label="Marquee Zoom" onClick={() => setIsZoomMenuOpen(false)} />
                </div>
              )}
            </div>
            <IconButton 
              icon={<MinusCircle size={18} color={scale <= MIN_SCALE ? 'var(--border-color)' : 'var(--text-muted)'} />} 
              title={labels.zoomOut ?? 'Zoom Out'} 
              onClick={onZoomOut} 
              disabled={scale <= MIN_SCALE}
            />
            <IconButton 
              icon={<PlusCircle size={18} color={scale >= MAX_SCALE ? 'var(--border-color)' : 'var(--text-muted)'} />} 
              title={labels.zoomIn ?? 'Zoom In'} 
              onClick={onZoomIn} 
              disabled={scale >= MAX_SCALE}
            />
          </div>
          )}
          {(headerButtons?.select !== false || headerButtons?.pan !== false) && (
            <>
              <div style={{ width: '1px', height: '24px', backgroundColor: 'var(--border-color)', margin: '0 4px' }} />
              {headerButtons?.select !== false && (
                <IconButton icon={<MousePointer size={18} />} title={labels.selectText ?? 'Select Text'} active={headerTool === 'select'} onClick={() => bus.emit('action-set-tool', { tool: 'select' })} />
              )}
              {headerButtons?.pan !== false && (
                <IconButton icon={<Hand size={18} />} title={labels.panTool ?? 'Pan Tool'} active={headerTool === 'pan'} onClick={() => bus.emit('action-set-tool', { tool: 'pan' })} />
              )}
            </>
          )}
        </div>

        {/* Center Section: Tabs */}
        <div style={{ display: 'flex', alignItems: 'flex-end', height: '100%', gap: '16px' }}>
          {TABS.filter(tab => {
            if (visibleTabs && !visibleTabs.includes(tab)) return false;
            if (tab === 'Annotate' && (enableAnnotations === false || permissions?.canAddAnnotations === false)) return false;
            if (tab === 'Forms' && permissions?.canCreateForms === false) return false;
            return true;
          }).map(tab => (
            <div 
              key={tab}
              onClick={() => setActiveTab(tab)}
              style={{
                fontSize: '13px',
                fontWeight: activeTab === tab ? 500 : 400,
                color: activeTab === tab ? 'var(--primary)' : 'var(--text-muted)',
                cursor: 'pointer',
                height: '100%',
                display: 'flex',
                alignItems: 'center',
                borderBottom: activeTab === tab ? '2px solid var(--primary)' : '2px solid transparent',
                padding: '0 4px'
              }}
            >
              {tab === 'View' ? labels.tabView : tab === 'Annotate' ? labels.tabAnnotate : labels.tabForms}
            </div>
          ))}
        </div>

        {/* Right Section */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          
          {/* Sign Button */}
          {isSignVisible && (
            <button 
              onClick={() => bus.emit('action-sign')}
              style={{ 
                background: '#fff0f0', border: '1px solid #d32f2f', color: '#d32f2f', 
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
                height: '32px', padding: '0 12px', borderRadius: '4px', cursor: 'pointer',
                fontWeight: 600, fontSize: '13px'
              }}
            >
              <Pen size={14} color="#d32f2f" fill="#d32f2f" />
              Sign
            </button>
          )}
          
          {/* Verify Button (Only visible if signed) */}
          {signatureCount > 0 && (
            <div 
              onClick={() => bus.emit('action-verify')}
              style={{ 
                backgroundColor: '#10b981', color: '#000', 
                borderRadius: '16px', padding: '4px 12px', 
                display: 'flex', alignItems: 'center', gap: '6px', 
                cursor: 'pointer', fontWeight: 600, fontSize: '13px'
              }}
              title="Verify Signatures"
            >
              <ShieldCheck size={16} /> Signed · {signatureCount}
            </div>
          )}

          <div style={{ width: '1px', height: '24px', backgroundColor: 'var(--border-color)', margin: '0 4px' }} />

          {headerButtons?.about !== false && (
            <IconButton 
              icon={<Info size={18} />} 
              title={labels.about ?? 'About / Info'}
              onClick={onOpenAbout} 
            />
          )}

          {headerButtons?.search !== false && (
            <IconButton 
              icon={<Search size={18} />} 
              title={labels.search ?? 'Search'}
              active={rightSidebarOpen && sidebarTab === 'Search'}
              onClick={() => onOpenSidebarTab('Search')} 
            />
          )}
          {headerButtons?.comments !== false && (
            <IconButton 
              icon={<MessageSquare size={18} />} 
              title={labels.comments ?? 'Comments'}
              active={rightSidebarOpen && sidebarTab === 'Comments'}
              onClick={() => onOpenSidebarTab('Comments')} 
            />
          )}
        </div>
      </div>
    </div>
  );
}

function IconButton({ icon, onClick, active = false, disabled = false, title }: { icon: React.ReactNode, onClick?: () => void, active?: boolean, disabled?: boolean, title?: string }) {
  return (
    <button 
      title={title}
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: '32px',
        height: '32px',
        border: 'none',
        borderRadius: '4px',
        backgroundColor: active ? '#e6f0fa' : 'transparent',
        color: active ? 'var(--primary)' : 'inherit',
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.4 : 1,
        outline: 'none',
        userSelect: 'none',
        WebkitUserSelect: 'none',
      }}
      onMouseOver={(e) => {
        if (!active && !disabled) e.currentTarget.style.backgroundColor = 'var(--hover-bg)';
      }}
      onMouseOut={(e) => {
        if (!active && !disabled) e.currentTarget.style.backgroundColor = 'transparent';
      }}
    >
      {icon}
    </button>
  );
}

function MenuOption({ icon, label, onClick, disabled = false, selected = false }: { icon: React.ReactNode, label: string, onClick?: () => void, disabled?: boolean, selected?: boolean }) {
  const [hovered, setHovered] = useState(false);
  return (
    <div 
      onClick={disabled ? undefined : onClick}
      onMouseEnter={() => setHovered(!disabled)}
      onMouseLeave={() => setHovered(false)}
      style={{ 
        display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 16px', 
        cursor: disabled ? 'default' : 'pointer', color: disabled ? '#ccc' : (selected ? '#fff' : 'var(--text-color)'),
        backgroundColor: disabled ? 'transparent' : (selected ? 'var(--primary)' : (hovered ? '#f5f5f5' : 'transparent')),
        fontSize: '13px'
      }}
    >
      <div style={{ color: disabled ? '#ccc' : (selected ? '#fff' : 'var(--text-muted)') }}>{icon}</div>
      <span>{label}</span>
    </div>
  );
}
