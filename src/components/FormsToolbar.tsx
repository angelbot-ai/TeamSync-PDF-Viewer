/**
 * © 2026 AngelBot Ai Pvt Ltd. All rights reserved.
 * FormsToolbar — sub-toolbar rendered when the 'Forms' builder tab is active.
 */

import React, { useRef, useState, useEffect } from 'react';
import {
  Undo2,
  Redo2,
  MousePointer,
  Type,
  AlignLeft,
  Calendar,
  ListChecks,
  ChevronDownSquare,
  CircleDot,
  Trash2,
  Download,
  Upload,
  Eye,
  ListOrdered,
  Users,
  UserPlus,
  PenLine,
  ShieldCheck,
} from 'lucide-react';
import type { FormToolType, FormRole } from '../forms/types';
import type { FormManager } from '../forms/FormManager';
import { FormUsersModal } from './FormUsersModal';
import { useViewerCustomization } from '../core/customization';

interface FormsToolbarProps {
  activeTool: FormToolType;
  setActiveTool: (tool: FormToolType) => void;
  formManager: FormManager;
  onSwitchToView?: () => void;
  showFlowOrder?: boolean;
  setShowFlowOrder?: (show: boolean) => void;
  selectedRoleFilter?: string | null;
  setSelectedRoleFilter?: (id: string | null) => void;
  formTools?: FormToolType[];
  disabledTools?: Set<string>;
}

export const FormsToolbar: React.FC<FormsToolbarProps> = ({
  activeTool,
  setActiveTool,
  formManager,
  onSwitchToView,
  showFlowOrder = true,
  setShowFlowOrder,
  selectedRoleFilter = null,
  setSelectedRoleFilter,
  formTools,
  disabledTools,
}) => {
  const { labels } = useViewerCustomization();
  const isToolVisible = (tool: NonNullable<FormToolType>) => !formTools || formTools.includes(tool);
  const isToolDisabled = (tool: string) => Boolean(disabledTools?.has(tool));
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isUsersModalOpen, setIsUsersModalOpen] = useState(false);
  const [roles, setRoles] = useState<FormRole[]>(() => formManager.getRoles());

  useEffect(() => {
    const unsub = formManager.onRolesChange((updated) => setRoles(updated));
    return unsub;
  }, [formManager]);

  const handleExportSchema = () => {
    const json = formManager.exportFieldsJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'form-schema.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleImportSchema = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      if (content) {
        formManager.importFieldsJson(content);
      }
    };
    reader.readAsText(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleClearAll = () => {
    if (formManager.getFields().length === 0) return;
    if (window.confirm('Are you sure you want to remove all form fields from this document?')) {
      formManager.clearFields();
    }
  };

  return (
    <div
      className="tspdf-subtoolbar"
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0 12px',
        backgroundColor: 'var(--toolbar-bg, #ffffff)',
        borderBottom: '1px solid var(--border-color, #e5e7eb)',
        height: '42px',
        userSelect: 'none',
        fontSize: '13px',
      }}
    >
      {/* Left section: History and Tools */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
        {/* Undo / Redo */}
        <ToolButton
          icon={<Undo2 size={16} />}
          label="Undo"
          disabled={!formManager.canUndo}
          onClick={() => formManager.undo()}
        />
        <ToolButton
          icon={<Redo2 size={16} />}
          label="Redo"
          disabled={!formManager.canRedo}
          onClick={() => formManager.redo()}
        />

        <div style={{ width: '1px', height: '20px', backgroundColor: '#e5e7eb', margin: '0 6px' }} />

        {/* Selection tool */}
        {isToolVisible('select') && (
          <ToolButton
            icon={<MousePointer size={16} />}
            label={labels.selectAndMove}
            active={activeTool === 'select' || activeTool === null}
            disabled={isToolDisabled('select')}
            onClick={() => setActiveTool('select')}
          />
        )}

        <div style={{ width: '1px', height: '20px', backgroundColor: '#e5e7eb', margin: '0 6px' }} />

        {/* Form Field Creation Tools */}
        {isToolVisible('textbox') && (
          <ToolButton
            icon={<Type size={16} />}
            label="Textbox"
            active={activeTool === 'textbox'}
            disabled={isToolDisabled('textbox')}
            onClick={() => setActiveTool('textbox')}
          />
        )}
        {isToolVisible('textarea') && (
          <ToolButton
            icon={<AlignLeft size={16} />}
            label="Text Area"
            active={activeTool === 'textarea'}
            disabled={isToolDisabled('textarea')}
            onClick={() => setActiveTool('textarea')}
          />
        )}
        {isToolVisible('datetime') && (
          <ToolButton
            icon={<Calendar size={16} />}
            label="Date & Time Picker"
            active={activeTool === 'datetime'}
            disabled={isToolDisabled('datetime')}
            onClick={() => setActiveTool('datetime')}
          />
        )}
        {isToolVisible('checklist') && (
          <ToolButton
            icon={<ListChecks size={16} />}
            label="Check List"
            active={activeTool === 'checklist'}
            disabled={isToolDisabled('checklist')}
            onClick={() => setActiveTool('checklist')}
          />
        )}
        {isToolVisible('dropdown') && (
          <ToolButton
            icon={<ChevronDownSquare size={16} />}
            label="Dropdown"
            active={activeTool === 'dropdown'}
            disabled={isToolDisabled('dropdown')}
            onClick={() => setActiveTool('dropdown')}
          />
        )}
        {isToolVisible('radio') && (
          <ToolButton
            icon={<CircleDot size={16} />}
            label="Radio Group"
            active={activeTool === 'radio'}
            disabled={isToolDisabled('radio')}
            onClick={() => setActiveTool('radio')}
          />
        )}
        {isToolVisible('signature') && (
          <ToolButton
            icon={<PenLine size={16} />}
            label="E-Signature"
            active={activeTool === 'signature'}
            disabled={isToolDisabled('signature')}
            onClick={() => setActiveTool('signature')}
          />
        )}
        {isToolVisible('digital_signature') && (
          <ToolButton
            icon={<ShieldCheck size={16} />}
            label={labels.digitalSign}
            active={activeTool === 'digital_signature'}
            disabled={isToolDisabled('digital_signature')}
            onClick={() => setActiveTool('digital_signature')}
          />
        )}

        <div style={{ width: '1px', height: '20px', backgroundColor: '#e5e7eb', margin: '0 6px' }} />

        {/* Show Flow Order Numbers Toggle */}
        {setShowFlowOrder && (
          <ToolButton
            icon={<ListOrdered size={16} />}
            label="Show Flow Order"
            active={showFlowOrder}
            onClick={() => setShowFlowOrder(!showFlowOrder)}
          />
        )}

        {/* Manage / Add Form Users Button */}
        <button
          type="button"
          onClick={() => setIsUsersModalOpen(true)}
          title="Add or manage form users and roles"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '5px',
            padding: '3px 8px',
            backgroundColor: isUsersModalOpen ? '#e0f2fe' : '#f8fafc',
            border: isUsersModalOpen ? '1px solid #7dd3fc' : '1px solid #cbd5e1',
            borderRadius: '4px',
            color: '#1e293b',
            cursor: 'pointer',
            fontSize: '12px',
            fontWeight: 500,
            transition: 'all 0.15s ease',
          }}
        >
          <UserPlus size={14} color="#0284c7" />
          <span>{labels.roles ?? 'Roles'} ({roles.length})</span>
        </button>

        {/* Role View Filter */}
        {setSelectedRoleFilter && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginLeft: '2px' }}>
            <Users size={14} color="#64748b" />
            <select
              value={selectedRoleFilter || ''}
              onChange={(e) => setSelectedRoleFilter(e.target.value || null)}
              style={{
                fontSize: '12px',
                padding: '2px 6px',
                border: '1px solid #d1d5db',
                borderRadius: '4px',
                backgroundColor: '#ffffff',
                color: '#334155',
                cursor: 'pointer',
              }}
              title="Filter visible fields by role assignment"
            >
              <option value="">Filter: All Fields</option>
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  Filter: {r.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Right section: Builder Utilities & Test Form */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json"
          style={{ display: 'none' }}
          onChange={handleImportSchema}
        />

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          title="Import Form Schema (JSON)"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            padding: '4px 8px',
            backgroundColor: 'transparent',
            border: '1px solid #d1d5db',
            borderRadius: '4px',
            color: '#374151',
            cursor: 'pointer',
            fontSize: '12px',
          }}
        >
          <Upload size={14} /> Import
        </button>

        <button
          type="button"
          onClick={handleExportSchema}
          title="Export Form Schema (JSON)"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            padding: '4px 8px',
            backgroundColor: 'transparent',
            border: '1px solid #d1d5db',
            borderRadius: '4px',
            color: '#374151',
            cursor: 'pointer',
            fontSize: '12px',
          }}
        >
          <Download size={14} /> Export
        </button>

        <button
          type="button"
          onClick={handleClearAll}
          title="Clear all fields"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            padding: '4px 8px',
            backgroundColor: 'transparent',
            border: '1px solid #fca5a5',
            borderRadius: '4px',
            color: '#dc2626',
            cursor: 'pointer',
            fontSize: '12px',
          }}
        >
          <Trash2 size={14} /> Clear All
        </button>

        {onSwitchToView && (
          <button
            type="button"
            onClick={onSwitchToView}
            title="Preview and fill this form in View mode"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '5px 12px',
              backgroundColor: '#e0f2fe',
              border: '1px solid #7dd3fc',
              borderRadius: '4px',
              color: '#0369a1',
              cursor: 'pointer',
              fontSize: '12px',
              fontWeight: 500,
            }}
          >
            <Eye size={14} /> Test Form
          </button>
        )}
      </div>

      {/* Form Users & Roles Management Modal */}
      {isUsersModalOpen && (
        <FormUsersModal
          formManager={formManager}
          onClose={() => setIsUsersModalOpen(false)}
        />
      )}
    </div>
  );
};

interface ToolButtonProps {
  icon: React.ReactNode;
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick?: () => void;
}

const ToolButton: React.FC<ToolButtonProps> = ({ icon, label, active = false, disabled = false, onClick }) => {
  return (
    <button
      type="button"
      title={label}
      disabled={disabled}
      onClick={disabled ? undefined : onClick}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '6px',
        padding: '5px 10px',
        backgroundColor: active ? '#e0f2fe' : 'transparent',
        border: active ? '1px solid var(--primary, #0284c7)' : '1px solid transparent',
        borderRadius: '4px',
        color: active ? 'var(--primary, #0284c7)' : disabled ? '#9ca3af' : '#374151',
        cursor: disabled ? 'not-allowed' : 'pointer',
        fontWeight: active ? 600 : 400,
        fontSize: '12px',
        transition: 'all 0.15s ease',
      }}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
};
