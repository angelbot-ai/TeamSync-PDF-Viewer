import React from 'react';
import { createPortal } from 'react-dom';
import { useViewerCustomization } from '../core/customization';

export interface ViewerModalPortalProps {
  children: React.ReactNode;
}

/**
 * Portals viewer dialogs into `document.body` wrapped in a `.tspdf-root.tspdf-portal-host`
 * container so `overflow: hidden` / z-index stacking in host sidebars never clips modals
 * while preserving scoped viewer CSS variables and color-scheme rules.
 */
export const ViewerModalPortal: React.FC<ViewerModalPortalProps> = ({ children }) => {
  const { colorScheme, themeVars, portalModals } = useViewerCustomization();
  if (!portalModals || typeof document === 'undefined' || !document.body) {
    return <>{children}</>;
  }
  const content = (
    <div
      className="tspdf-root tspdf-portal-host"
      data-color-scheme={colorScheme}
      style={themeVars}
    >
      {children}
    </div>
  );
  return createPortal(content, document.body);
};

export default ViewerModalPortal;
