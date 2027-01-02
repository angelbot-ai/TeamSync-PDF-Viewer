/**
 * © 2026 AngelBot Ai Pvt Ltd. All rights reserved.
 * FormFieldLayer — renders form builder controls (Builder mode) or interactive HTML inputs (Filler mode).
 */

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Settings, Trash2, Copy, Lock, PenTool, ShieldCheck, Check, User } from 'lucide-react';
import type { FormField, FormToolType, FormDataRecord, FormRole, FormSignatureValue, FormFeatureOptions, LockedFieldClickedEvent } from '../forms/types';
import type { FormManager } from '../forms/FormManager';
import { FormFieldEditorModal } from './FormFieldEditorModal';
import { FormSignatureModal } from './FormSignatureModal';
import { convertToRotatedRect, convertToUnrotated } from '../utils/rotationUtils';
import { generateSecureId } from '../annotations/ids';
import { normalizeCheckboxValue } from '../forms/valueUtils';
import { normalizeDateTimeValue, formatDateTimeDisplay } from '../forms/dateUtils';
import { useViewerCustomization } from '../core/customization';
import { sanitizeImageUrl } from '../utils/linkUtils';

interface FormFieldLayerProps {
  pageNum: number;
  scale: number;
  rotation: number;
  basePageWidth: number;
  basePageHeight: number;
  activeTab: string;
  activeTool: FormToolType;
  setActiveTool: (tool: FormToolType) => void;
  formManager: FormManager;
  canFillForms?: boolean;
  readonlyForms?: boolean;
  showFlowOrder?: boolean;
  selectedRoleFilter?: string | null;
  highlightedRoleId?: string | null;
}

const newId = (): string => generateSecureId('field');

export const FormFieldLayer: React.FC<FormFieldLayerProps> = ({
  pageNum,
  scale,
  rotation,
  basePageWidth,
  basePageHeight,
  activeTab,
  activeTool,
  setActiveTool,
  formManager,
  canFillForms = true,
  readonlyForms = false,
  showFlowOrder = true,
  selectedRoleFilter = null,
  highlightedRoleId = null,
}) => {
  const { components, labels } = useViewerCustomization();
  const [fields, setFields] = useState<FormField[]>(() => formManager.getFieldsForPage(pageNum));
  const [values, setValues] = useState<FormDataRecord>(() => formManager.getValues());
  const [roles, setRoles] = useState<FormRole[]>(() => formManager.getRoles());
  const [currentRoleId, setCurrentRoleId] = useState<string | null>(() => formManager.getCurrentRole());
  const [activeFieldId, setActiveFieldId] = useState<string | null>(() => formManager.getActiveFieldId());
  const [options, setOptions] = useState<FormFeatureOptions>(() => formManager.getOptions());
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null);
  const [hoveredFieldId, setHoveredFieldId] = useState<string | null>(null);
  const [focusedDateFieldId, setFocusedDateFieldId] = useState<string | null>(null);
  const [editingField, setEditingField] = useState<FormField | null>(null);
  const [signingField, setSigningField] = useState<FormField | null>(null);
  const shiftHeldRef = useRef(false);

  // Drag creation state
  const [creationRect, setCreationRect] = useState<{ startX: number; startY: number; curX: number; curY: number } | null>(null);

  // Resize / Move drag state
  const dragRef = useRef<{
    type: 'move' | 'resize';
    handle?: string;
    fieldId: string;
    startX: number;
    startY: number;
    initialField: FormField;
  } | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);

  const unW = rotation % 180 === 0 ? basePageWidth : basePageHeight;
  const unH = rotation % 180 === 0 ? basePageHeight : basePageWidth;

  // Sync fields, values, roles and flow state from FormManager
  useEffect(() => {
    const unsubFields = formManager.onFieldsChange(() => {
      setFields(formManager.getFieldsForPage(pageNum));
    });
    const unsubData = formManager.onDataChange((newValues) => {
      // PERF: Only trigger re-render on this page if a field on this page actually changed value
      setValues((prevValues) => {
        const pageFields = formManager.getFieldsForPage(pageNum);
        const hasRelevantChange = pageFields.some((f) => prevValues[f.name] !== newValues[f.name]);
        return hasRelevantChange ? newValues : prevValues;
      });
    });
    const unsubRoles = formManager.onRolesChange((newRoles) => {
      setRoles(newRoles);
    });
    const unsubCurrent = formManager.onCurrentRoleChange((curr) => {
      setCurrentRoleId(curr);
    });
    const unsubActive = formManager.onActiveFieldChange((actId) => {
      setActiveFieldId(actId);
    });
    const unsubOptions = formManager.onOptionsChange((opts) => {
      setOptions(opts);
    });
    return () => {
      unsubFields();
      unsubData();
      unsubRoles();
      unsubCurrent();
      unsubActive();
      unsubOptions();
    };
  }, [formManager, pageNum]);

  // Auto-focus active field when navigated in Filler mode
  useEffect(() => {
    if (activeFieldId && activeTab === 'View') {
      const el = document.getElementById(`tspdf-field-${activeFieldId}`);
      if (el && document.activeElement !== el) {
        el.focus();
      }
    }
  }, [activeFieldId, activeTab]);

  // Keyboard deletion of selected field, Escape tool reset, and Shift-hold sticky creation in builder
  useEffect(() => {
    if (activeTab !== 'Forms') {
      shiftHeldRef.current = false;
      return;
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Shift') shiftHeldRef.current = true;
      if (editingField) return;
      const targetTag = (e.target as HTMLElement)?.tagName;
      if (e.key === 'Escape') {
        setCreationRect(null);
        setSelectedFieldId(null);
        if (activeTool !== 'select') setActiveTool('select');
        return;
      }
      if (selectedFieldId && (e.key === 'Delete' || e.key === 'Backspace') && !['INPUT', 'TEXTAREA', 'SELECT'].includes(targetTag)) {
        e.preventDefault();
        formManager.deleteField(selectedFieldId);
        setSelectedFieldId(null);
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Shift') shiftHeldRef.current = false;
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [activeTab, activeTool, setActiveTool, selectedFieldId, formManager, editingField]);

  // Convert mouse event coordinates to unrotated PDF points
  const getPdfCoordinates = useCallback((e: React.MouseEvent | MouseEvent) => {
    if (!containerRef.current) return { x: 0, y: 0 };
    const rect = containerRef.current.getBoundingClientRect();
    const rawX = (e.clientX - rect.left) / scale;
    const rawY = (e.clientY - rect.top) / scale;
    return convertToUnrotated(rawX, rawY, rotation, unW, unH);
  }, [scale, rotation, unW, unH]);

  // ---- Drag to Create Field ----------------------------------------------------------------
  const isCreating = activeTab === 'Forms' && activeTool && activeTool !== 'select';

  const handleMouseDown = (e: React.MouseEvent) => {
    if (!isCreating) {
      if (activeTab === 'Forms' && e.target === containerRef.current) {
        setSelectedFieldId(null);
      }
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    const pt = getPdfCoordinates(e);
    setCreationRect({ startX: pt.x, startY: pt.y, curX: pt.x, curY: pt.y });
  };

  const handleMouseMove = useCallback((e: MouseEvent) => {
    if (dragRef.current) {
      e.preventDefault();
      const pt = getPdfCoordinates(e);
      const { type, handle, fieldId, startX, startY, initialField } = dragRef.current;
      const dx = pt.x - startX;
      const dy = pt.y - startY;

      if (type === 'move') {
        const newX = Math.max(0, Math.min(basePageWidth - initialField.width, initialField.x + dx));
        const newY = Math.max(0, Math.min(basePageHeight - initialField.height, initialField.y + dy));
        formManager.updateField(fieldId, { x: Math.round(newX), y: Math.round(newY) }, false);
      } else if (type === 'resize' && handle) {
        const minW = options.minFieldSize?.width ?? 12;
        const minH = options.minFieldSize?.height ?? 8;
        let { x, y, width, height } = initialField;
        if (handle.includes('e')) width = Math.max(minW, initialField.width + dx);
        if (handle.includes('s')) height = Math.max(minH, initialField.height + dy);
        if (handle.includes('w')) {
          const proposedW = initialField.width - dx;
          if (proposedW >= minW) {
            width = proposedW;
            x = initialField.x + dx;
          }
        }
        if (handle.includes('n')) {
          const proposedH = initialField.height - dy;
          if (proposedH >= minH) {
            height = proposedH;
            y = initialField.y + dy;
          }
        }
        formManager.updateField(fieldId, {
          x: Math.round(x),
          y: Math.round(y),
          width: Math.round(width),
          height: Math.round(height),
        }, false);
      }
      return;
    }

    if (creationRect) {
      const pt = getPdfCoordinates(e);
      setCreationRect(prev => prev ? { ...prev, curX: pt.x, curY: pt.y } : null);
    }
  }, [creationRect, getPdfCoordinates, basePageWidth, basePageHeight, formManager, options.minFieldSize]);

  const handleMouseUp = useCallback((e?: MouseEvent) => {
    if (dragRef.current) {
      dragRef.current = null;
    }

    if (creationRect) {
      const minX = Math.min(creationRect.startX, creationRect.curX);
      const minY = Math.min(creationRect.startY, creationRect.curY);
      const rawW = Math.abs(creationRect.curX - creationRect.startX);
      const rawH = Math.abs(creationRect.curY - creationRect.startY);
      const minW = options.minFieldSize?.width ?? 12;
      const minH = options.minFieldSize?.height ?? 8;

      // Ignore accidental micro-clicks (< 4pt in both dimensions); otherwise clamp small drags to shared minFieldSize (#19).
      if (activeTool && activeTool !== 'select' && (rawW >= 4 || rawH >= 4)) {
        const w = Math.max(minW, rawW);
        const h = Math.max(minH, rawH);
        const defaultLabels: Record<string, string> = {
          textbox: 'Text Field',
          textarea: 'Text Area',
          datetime: 'Date/Time',
          checklist: 'Checklist',
          dropdown: 'Dropdown',
          radio: 'Radio Group',
          signature: 'E-Signature',
          digital_signature: 'Digital Signature',
        };

        const existingCount = formManager.getFields().length;
        const targetRoleId = selectedRoleFilter || undefined;
        const isSig = activeTool === 'signature';
        const isDigitalSig = activeTool === 'digital_signature';
        const baseName = activeTool === 'textbox' ? 'textbox' : activeTool;

        const newField: FormField = {
          id: newId(),
          name: formManager.getNextUniqueFieldName(baseName),
          label: defaultLabels[activeTool] || 'Field',
          type: activeTool === 'textbox' ? 'text' : (activeTool as any),
          pageIndex: pageNum,
          x: Math.round(minX),
          y: Math.round(minY),
          width: Math.round(w),
          height: Math.round(h),
          required: false,
          roleId: targetRoleId,
          flowOrder: existingCount + 1,
          fontSize: options.defaultFontSize ?? 13,
          textColor: '#0f172a',
          backgroundColor: '#ffffff',
          borderRadius: 3,
          borderWidth: options.fieldBorderWidth ?? 1,
          options: ['checklist', 'dropdown', 'radio'].includes(activeTool)
            ? ['Option 1', 'Option 2', 'Option 3']
            : undefined,
          dateFormat: activeTool === 'datetime' ? 'datetime' : undefined,
          signatureType: isDigitalSig ? 'digital' : isSig ? 'electronic' : undefined,
          signTagText: isDigitalSig ? 'DIGITAL SIGN' : isSig ? 'SIGN HERE' : undefined,
        };

        formManager.addField(newField);
        setSelectedFieldId(newField.id);
        const keepTool = Boolean(options.stickyFieldTools || shiftHeldRef.current || e?.shiftKey);
        if (!keepTool) {
          setActiveTool('select');
        }
      }

      setCreationRect(null);
    }
  }, [creationRect, activeTool, pageNum, formManager, setActiveTool, selectedRoleFilter, options]);

  useEffect(() => {
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [handleMouseMove, handleMouseUp]);

  const handleStartMove = (field: FormField, e: React.MouseEvent) => {
    if (activeTab !== 'Forms') return;
    e.stopPropagation();
    setSelectedFieldId(field.id);
    const pt = getPdfCoordinates(e);
    dragRef.current = {
      type: 'move',
      fieldId: field.id,
      startX: pt.x,
      startY: pt.y,
      initialField: { ...field },
    };
  };

  const handleStartResize = (field: FormField, handle: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const pt = getPdfCoordinates(e);
    dragRef.current = {
      type: 'resize',
      handle,
      fieldId: field.id,
      startX: pt.x,
      startY: pt.y,
      initialField: { ...field },
    };
  };

  const handleDuplicateField = (field: FormField, e: React.MouseEvent) => {
    e.stopPropagation();
    const dup: FormField = {
      ...field,
      id: newId(),
      name: formManager.getNextUniqueFieldName(`${field.name}_copy`),
      x: Math.min(basePageWidth - field.width, field.x + 20),
      y: Math.min(basePageHeight - field.height, field.y + 20),
      flowOrder: field.flowOrder !== undefined ? field.flowOrder + 1 : undefined,
    };
    formManager.addField(dup);
    setSelectedFieldId(dup.id);
  };

  const handleDeleteField = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    formManager.deleteField(id);
    if (selectedFieldId === id) setSelectedFieldId(null);
  };

  // Keyboard navigation helper for filler inputs
  const handleInputKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      if (e.shiftKey) {
        formManager.goToPreviousField();
      } else {
        formManager.goToNextField();
      }
    }
  };

  // Render Creation Preview Box
  let creationBox = null;
  if (creationRect) {
    const minX = Math.min(creationRect.startX, creationRect.curX);
    const minY = Math.min(creationRect.startY, creationRect.curY);
    const w = Math.abs(creationRect.curX - creationRect.startX);
    const h = Math.abs(creationRect.curY - creationRect.startY);
    const rot = convertToRotatedRect(minX, minY, w, h, rotation, unW, unH);

    creationBox = (
      <div
        style={{
          position: 'absolute',
          left: `${rot.x * scale}px`,
          top: `${rot.y * scale}px`,
          width: `${rot.width * scale}px`,
          height: `${rot.height * scale}px`,
          border: '1.5px dashed #0284c7',
          backgroundColor: 'rgba(2, 132, 199, 0.15)',
          pointerEvents: 'none',
          zIndex: 30,
        }}
      />
    );
  }

  return (
    <div
      ref={containerRef}
      className="tspdf-form-field-layer"
      onMouseDown={handleMouseDown}
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        width: '100%',
        height: '100%',
        pointerEvents: activeTab === 'Forms' ? 'auto' : 'none',
        cursor: isCreating ? 'crosshair' : 'default',
        zIndex: 15,
      }}
    >
      {creationBox}

      {/* Render All Form Fields for this page */}
      {(() => {
        const visibleRotatedFields = fields.map((f) => ({
          id: f.id,
          rot: convertToRotatedRect(f.x, f.y, f.width, f.height, rotation, unW, unH),
        }));
        return fields.map((field) => {
        const rot = convertToRotatedRect(field.x, field.y, field.width, field.height, rotation, unW, unH);
        const isSelected = activeTab === 'Forms' && selectedFieldId === field.id;
        const fieldValue = values[field.name] !== undefined ? values[field.name] : (field.defaultValue ?? '');

        const role = roles.find((r) => r.id === field.roleId);
        const fieldColor = role?.color || '#64748b';
        const isFilteredOut = Boolean(selectedRoleFilter && field.roleId !== selectedRoleFilter);

        // --------------------------------------------------------------------------------------
        // BUILDER MODE PRESENTATION
        // --------------------------------------------------------------------------------------
        if (activeTab === 'Forms') {
          const labelTokens = options.fieldLabels ?? ['flowOrder', 'name', 'party', 'type'];
          const showFlowBadge = labelTokens.includes('flowOrder') && showFlowOrder && field.flowOrder !== undefined;
          const showNameBadge = labelTokens.includes('name');
          const showRoleBadge = labelTokens.includes('party');
          const showTypeBadge = labelTokens.includes('type');

          return (
            <div
              key={field.id}
              className="tspdf-form-field-builder"
              onClick={(e) => {
                e.stopPropagation();
                setSelectedFieldId(field.id);
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                setEditingField(field);
              }}
              onMouseDown={(e) => handleStartMove(field, e)}
              style={{
                position: 'absolute',
                left: `${rot.x * scale}px`,
                top: `${rot.y * scale}px`,
                width: `${rot.width * scale}px`,
                height: `${rot.height * scale}px`,
                backgroundColor: isSelected ? `${fieldColor}26` : `${fieldColor}12`,
                border: isSelected ? `2px solid ${fieldColor}` : `1.5px dashed ${fieldColor}`,
                borderRadius: `${field.borderRadius ?? 4}px`,
                cursor: 'move',
                zIndex: isSelected ? 25 : 20,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                padding: '4px 6px',
                boxSizing: 'border-box',
                boxShadow: isSelected ? `0 0 0 2px ${fieldColor}4d` : 'none',
                opacity: isFilteredOut ? 0.35 : 1,
                transition: 'opacity 0.15s ease',
              }}
            >
              {/* Field Label, Flow Order & Role Badge */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '4px', overflow: 'hidden', minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flex: '1 1 28px', minWidth: showNameBadge ? '28px' : 0, overflow: 'hidden' }}>
                  {showFlowBadge && (
                    <span
                      style={{
                        fontSize: `${Math.min(11, Math.max(9, 10 * scale))}px`,
                        fontWeight: 700,
                        backgroundColor: fieldColor,
                        color: '#ffffff',
                        padding: '1px 5px',
                        borderRadius: '10px',
                        flexShrink: 0,
                        lineHeight: 1.2,
                      }}
                      title={`Flow step ${field.flowOrder}`}
                    >
                      #{field.flowOrder}
                    </span>
                  )}
                  {showNameBadge && (
                    <span
                      style={{
                        fontSize: `${Math.min(12, Math.max(10, 11 * scale))}px`,
                        fontWeight: 600,
                        color: fieldColor,
                        whiteSpace: 'nowrap',
                        textOverflow: 'ellipsis',
                        overflow: 'hidden',
                        flex: '1 1 28px',
                        minWidth: '28px',
                      }}
                      title={field.label || field.name}
                    >
                      {field.label || field.name}
                      {field.required && <span style={{ color: '#ef4444' }}> *</span>}
                    </span>
                  )}
                </div>

                {(showRoleBadge || showTypeBadge) && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 1, minWidth: 0, overflow: 'hidden' }}>
                  {showRoleBadge && (role ? (
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '3px',
                        fontSize: `${Math.min(10, Math.max(8, 9 * scale))}px`,
                        backgroundColor: `${fieldColor}22`,
                        color: fieldColor,
                        border: `1px solid ${fieldColor}44`,
                        padding: '1px 5px',
                        borderRadius: '10px',
                        fontWeight: 600,
                        whiteSpace: 'nowrap',
                        maxWidth: `${Math.min(110, 90 * scale)}px`,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        flexShrink: 1,
                        minWidth: 0,
                      }}
                      title={`Role: ${role.name}`}
                    >
                      <span style={{ width: '5px', height: '5px', borderRadius: '50%', backgroundColor: fieldColor, flexShrink: 0 }} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{role.name}</span>
                    </span>
                  ) : (
                    <span
                      style={{
                        fontSize: `${Math.min(10, Math.max(8, 9 * scale))}px`,
                        backgroundColor: '#f1f5f9',
                        color: '#64748b',
                        padding: '1px 5px',
                        borderRadius: '3px',
                        fontWeight: 500,
                        flexShrink: 1,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                      title="Open for anyone to fill"
                    >
                      Anyone
                    </span>
                  ))}

                  {showTypeBadge && (
                    <span
                      style={{
                        fontSize: `${Math.min(10, Math.max(8, 9 * scale))}px`,
                        backgroundColor: '#e0f2fe',
                        color: '#0284c7',
                        padding: '1px 4px',
                        borderRadius: '3px',
                        textTransform: 'uppercase',
                        fontWeight: 700,
                        flexShrink: 0,
                      }}
                    >
                      {field.type}
                    </span>
                  )}
                </div>
                )}
              </div>

              {/* 'Sign Here' Arrow Flag Tag on Signature Placeholders (Builder Mode — unified compact height & single line) */}
              {(field.type === 'signature' || field.type === 'digital_signature') && options.fieldTags !== 'none' && (() => {
                const designerTagBottom = rot.y * scale < 22 ? { top: 'calc(100% + 2px)' } : { bottom: 'calc(100% + 2px)' };
                const designerTagFontPx = Math.min(11, Math.max(8, 9 * scale));
                return (
                <div
                  className="tspdf-field-tag"
                  style={{
                    position: 'absolute',
                    ...designerTagBottom,
                    left: '0px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    zIndex: 32,
                    userSelect: 'none',
                    pointerEvents: 'none',
                    filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.15))',
                  }}
                >
                  <div
                    style={{
                      backgroundColor: fieldColor,
                      color: '#ffffff',
                      fontSize: `${designerTagFontPx}px`,
                      fontWeight: 700,
                      padding: '2px 7px',
                      borderRadius: '3px 0 0 0',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                      letterSpacing: '0.3px',
                      lineHeight: 1.2,
                      maxWidth: `${Math.max(120, Math.min(280, rot.width * scale * 1.5))}px`,
                    }}
                  >
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      ✍️ {field.signTagText || (field.type === 'digital_signature' ? labels.digitalSign : labels.signHere)}
                      {role ? ` (${role.name})` : ''}
                    </span>
                  </div>
                  {/* Arrow pointing into the signature box */}
                  <div
                    style={{
                      width: 0,
                      height: 0,
                      borderTop: '9px solid transparent',
                      borderBottom: '9px solid transparent',
                      borderLeft: `7px solid ${fieldColor}`,
                    }}
                  />
                </div>
                );
              })()}

              {/* Signature Baseline inside Builder Box (sized proportionally to box height) */}
              {(field.type === 'signature' || field.type === 'digital_signature') && (() => {
                const designerBoxH = rot.height * scale;
                const designerBoxW = rot.width * scale;
                const designerSigFont = Math.max(7, Math.min(11.5 * scale, designerBoxH * 0.42));
                return (
                <div
                  style={{
                    flex: 1,
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'center',
                    padding: '1px 4px',
                    minHeight: 0,
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                      borderBottom: `1.5px dashed ${fieldColor}88`,
                      paddingBottom: '1px',
                      minWidth: 0,
                    }}
                  >
                    <span style={{ fontSize: `${designerSigFont}px`, fontWeight: 'bold', color: fieldColor, lineHeight: 1, flexShrink: 0 }}>✕</span>
                    <span
                      style={{
                        fontSize: `${designerSigFont}px`,
                        lineHeight: 1.1,
                        color: '#64748b',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {designerBoxW < 140
                        ? labels.clickToSign
                        : field.type === 'digital_signature'
                        ? 'Digital Signature Placeholder'
                        : 'E-Signature Placeholder'}
                    </span>
                  </div>
                </div>
                );
              })()}

              {/* Quick floating action bar when selected */}
              {isSelected && (
                <div
                  style={{
                    position: 'absolute',
                    top: '-32px',
                    right: 0,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    backgroundColor: '#ffffff',
                    padding: '2px 4px',
                    borderRadius: '4px',
                    boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06)',
                    border: '1px solid #e5e7eb',
                    zIndex: 35,
                  }}
                  onMouseDown={(e) => e.stopPropagation()}
                >
                  {/* Quick Role Assignment Dropdown */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '3px',
                      paddingRight: '6px',
                      borderRight: '1px solid #e5e7eb',
                    }}
                  >
                    <User size={13} color={fieldColor} />
                    <select
                      value={field.roleId || ''}
                      onChange={(e) => {
                        e.stopPropagation();
                        const nextId = e.target.value || undefined;
                        const nextRole = roles.find((r) => r.id === nextId);
                        formManager.updateField(field.id, {
                          roleId: nextId,
                          ...(options.borderColorFromRole !== false
                            ? { borderColor: nextRole ? nextRole.color : undefined }
                            : {}),
                        });
                      }}
                      style={{
                        fontSize: '11px',
                        fontWeight: 600,
                        padding: '1px 4px',
                        borderRadius: '3px',
                        border: `1px solid ${fieldColor}66`,
                        backgroundColor: '#f8fafc',
                        color: fieldColor,
                        cursor: 'pointer',
                        outline: 'none',
                        height: '22px',
                      }}
                      title="Assign this field to a role"
                    >
                      <option value="">{labels.anyone}</option>
                      {roles.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <button
                    type="button"
                    title="Edit Field Properties"
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditingField(field);
                    }}
                    style={{
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      padding: '4px',
                      color: fieldColor,
                    }}
                  >
                    <Settings size={14} />
                  </button>
                  <button
                    type="button"
                    title="Duplicate Field"
                    onClick={(e) => handleDuplicateField(field, e)}
                    style={{
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      padding: '4px',
                      color: '#4b5563',
                    }}
                  >
                    <Copy size={14} />
                  </button>
                  <button
                    type="button"
                    title="Delete Field (Del / Backspace)"
                    onClick={(e) => handleDeleteField(field.id, e)}
                    style={{
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      padding: '4px',
                      color: '#ef4444',
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              )}

              {/* 8 Resize Handles */}
              {isSelected && (
                <>
                  {['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map((handle) => {
                    const handleStyle: React.CSSProperties = {
                      position: 'absolute',
                      width: '7px',
                      height: '7px',
                      backgroundColor: '#ffffff',
                      border: `1.5px solid ${fieldColor}`,
                      borderRadius: '1px',
                      zIndex: 30,
                    };
                    if (handle.includes('n')) handleStyle.top = '-4px';
                    if (handle.includes('s')) handleStyle.bottom = '-4px';
                    if (handle.includes('w')) handleStyle.left = '-4px';
                    if (handle.includes('e')) handleStyle.right = '-4px';
                    if (handle === 'n' || handle === 's') handleStyle.left = 'calc(50% - 3.5px)';
                    if (handle === 'w' || handle === 'e') handleStyle.top = 'calc(50% - 3.5px)';

                    const cursors: Record<string, string> = {
                      nw: 'nwse-resize',
                      n: 'ns-resize',
                      ne: 'nesw-resize',
                      e: 'ew-resize',
                      se: 'nwse-resize',
                      s: 'ns-resize',
                      sw: 'nesw-resize',
                      w: 'ew-resize',
                    };
                    handleStyle.cursor = cursors[handle];

                    return (
                      <div
                        key={handle}
                        style={handleStyle}
                        onMouseDown={(e) => handleStartResize(field, handle, e)}
                      />
                    );
                  })}
                </>
              )}
            </div>
          );
        }

        // --------------------------------------------------------------------------------------
        // FILLER MODE PRESENTATION (View Tab)
        // --------------------------------------------------------------------------------------
        const isAssignedToOther = currentRoleId !== null && !!field.roleId && field.roleId !== currentRoleId;
        // If otherRoleFieldsMode is 'hidden', do not render other roles' fields
        if (isAssignedToOther && options.otherRoleFieldsMode === 'hidden') {
          return null;
        }

        const effectiveCanFill = canFillForms && options.canFillForms !== false;
        const isReadOnly = !effectiveCanFill || field.readOnly || isAssignedToOther;
        const lockReason: LockedFieldClickedEvent['reason'] = !effectiveCanFill
          ? 'permissions'
          : field.readOnly
          ? 'readOnly'
          : 'role';
        const isActive = activeFieldId === field.id;
        const isHovered = hoveredFieldId === field.id;

        // Custom styled dimensions and appearance (#24: support defaultFontSize & 'auto' shrink-to-fit)
        const rawFontSize = field.fontSize ?? options.defaultFontSize ?? 13;
        let baseFontPt: number;
        if (rawFontSize === 'auto') {
          const baseFit = field.type === 'textarea' ? 11 : Math.max(7, Math.min(14, rot.height * 0.58));
          const textStr = typeof fieldValue === 'string' ? fieldValue : '';
          if (field.type !== 'textarea' && textStr.length > 0 && rot.width > 0) {
            const estRatio = rot.width / Math.max(1, textStr.length * baseFit * 0.52);
            baseFontPt = estRatio < 1 ? Math.max(7, baseFit * estRatio) : baseFit;
          } else {
            baseFontPt = baseFit;
          }
        } else {
          baseFontPt = rawFontSize;
        }
        const effectiveFontSizePx = Math.max(7, baseFontPt * scale);
        const effectiveFontFamily = field.fontFamily || 'inherit';
        const effectiveFontWeight = field.fontWeight || 'normal';
        const effectiveFontStyle = field.fontStyle || 'normal';
        const effectiveTextAlign = field.textAlign || 'left';

        const effectiveTextColor = isAssignedToOther
          ? '#94a3b8'
          : field.textColor || '#0f172a';

        const effectiveBgColor = isAssignedToOther
          ? 'rgba(241, 245, 249, 0.8)'
          : field.backgroundColor === 'transparent'
          ? 'transparent'
          : field.backgroundColor || '#ffffff';

        const resolvedPartyColor = options.borderColorFromRole !== false ? role?.color : undefined;
        const effectiveBorderColor = isAssignedToOther
          ? '#cbd5e1'
          : options.borderColorFromRole === true
          ? (role?.color || field.borderColor || '#94a3b8')
          : (field.borderColor || resolvedPartyColor || '#94a3b8');

        const effectiveBorderWidth = field.borderWidth ?? options.fieldBorderWidth ?? 1.5;
        const effectiveBorderRadius = field.borderRadius ?? 3;
        const isHighlighted = Boolean(highlightedRoleId && field.roleId === highlightedRoleId);
        const lockedTitle =
          field.lockedReason ||
          (lockReason === 'role'
            ? `Locked: Belongs to ${role?.name || 'another role'}`
            : lockReason === 'readOnly'
            ? 'Read-only field'
            : 'Signing / editing locked');
        const resolvedTitle = isReadOnly
          ? lockedTitle
          : role
          ? `Role: ${role.name}`
          : undefined;

        const isSignature = field.type === 'signature' || field.type === 'digital_signature';
        const sigVal: FormSignatureValue | null =
          typeof fieldValue === 'object' && fieldValue !== null
            ? fieldValue
            : typeof fieldValue === 'string' && fieldValue.startsWith('data:')
            ? {
                type: field.type === 'digital_signature' ? 'digital' : 'electronic',
                dataUrl: fieldValue,
              }
            : null;
        const isSigned = Boolean(
          sigVal && (sigVal.dataUrl || (sigVal as any).imageUrl || (sigVal.type === 'digital' && sigVal.signerName))
        );

        const baseInputStyle: React.CSSProperties = {
          width: '100%',
          height: '100%',
          fontSize: `${effectiveFontSizePx}px`,
          fontFamily: effectiveFontFamily,
          fontWeight: effectiveFontWeight,
          fontStyle: effectiveFontStyle,
          textAlign: effectiveTextAlign,
          color: effectiveTextColor,
          backgroundColor: effectiveBgColor,
          border: `${effectiveBorderWidth}px solid ${effectiveBorderColor}`,
          borderRadius: `${effectiveBorderRadius}px`,
          boxSizing: 'border-box',
          outline: 'none',
          boxShadow: isHighlighted
            ? '0 0 0 3.5px rgba(2, 132, 199, 0.55)'
            : isActive
            ? `0 0 0 2.5px ${fieldColor}80`
            : isAssignedToOther
            ? 'none'
            : '0 1px 2px rgba(0, 0, 0, 0.05)',
          cursor: isReadOnly ? 'not-allowed' : 'text',
          transition: 'box-shadow 0.15s ease, border-color 0.15s ease',
        };

        const handleFocus = () => {
          formManager.setActiveFieldId(field.id);
        };

        const tagMode = readonlyForms ? 'none' : (options.fieldTags ?? 'full');
        const shouldShowTag =
          tagMode === 'full' ||
          tagMode === 'compact' ||
          (tagMode === 'hover' && (isHovered || isActive));
        const hasFieldAboveCollision = visibleRotatedFields.some(
          (other) =>
            other.id !== field.id &&
            Math.min(rot.x + rot.width, other.rot.x + other.rot.width) > Math.max(rot.x, other.rot.x) &&
            other.rot.y + other.rot.height <= rot.y + 4 &&
            (rot.y - (other.rot.y + other.rot.height)) * scale < 22
        );
        const placeTagBelow = rot.y * scale < 22 || hasFieldAboveCollision;
        const tagPositionStyle: React.CSSProperties = placeTagBelow
          ? { top: 'calc(100% + 2px)' }
          : { bottom: 'calc(100% + 2px)' };
        const cappedTagFontPx = Math.min(11, Math.max(8, 9 * scale));

        return (
          <div
            key={field.id}
            onMouseEnter={() => setHoveredFieldId(field.id)}
            onMouseLeave={() => setHoveredFieldId((prev) => (prev === field.id ? null : prev))}
            style={{
              position: 'absolute',
              left: `${rot.x * scale}px`,
              top: `${rot.y * scale}px`,
              width: `${rot.width * scale}px`,
              height: `${rot.height * scale}px`,
              zIndex: isActive ? 28 : isHovered ? 24 : 16,
              boxSizing: 'border-box',
              pointerEvents: 'auto',
            }}
          >
            {/* Field Header Badge for View (Filler) Mode */}
            {shouldShowTag && (!isSignature ? (
              components?.FieldTag ? (
                <div
                  className="tspdf-field-tag"
                  style={{
                    position: 'absolute',
                    ...tagPositionStyle,
                    left: '0px',
                    pointerEvents: 'none',
                    zIndex: 25,
                  }}
                >
                  <components.FieldTag
                    field={field}
                    role={role}
                    isSigned={isSigned}
                    isLocked={isReadOnly}
                    isHovered={isHovered}
                    isActive={isActive}
                    options={options}
                  />
                </div>
              ) : (
              <div
                className="tspdf-field-tag"
                style={{
                  position: 'absolute',
                  ...tagPositionStyle,
                  left: '0px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  backgroundColor: '#ffffff',
                  color: isAssignedToOther ? '#64748b' : fieldColor,
                  border: `1px solid ${isAssignedToOther ? '#cbd5e1' : `${fieldColor}99`}`,
                  fontSize: `${cappedTagFontPx}px`,
                  padding: tagMode === 'compact' ? '0px 4px' : '1px 6px',
                  borderRadius: '3px',
                  pointerEvents: 'none',
                  zIndex: 25,
                  boxShadow: '0 1px 2px rgba(0,0,0,0.08)',
                  lineHeight: 1.25,
                  whiteSpace: 'nowrap',
                  maxWidth: `${Math.max(140, Math.min(280, rot.width * scale * 1.5))}px`,
                }}
              >
                {isAssignedToOther && options.otherRoleFieldsMode !== 'view-only' && (
                  <Lock size={10} style={{ flexShrink: 0, color: '#64748b' }} />
                )}

                {tagMode !== 'compact' && showFlowOrder && field.flowOrder !== undefined && (
                  <span
                    style={{
                      backgroundColor: isAssignedToOther ? '#94a3b8' : fieldColor,
                      color: '#ffffff',
                      fontSize: `${Math.min(10, Math.max(7.5, 8.5 * scale))}px`,
                      fontWeight: 700,
                      padding: '0 4px',
                      borderRadius: '8px',
                      lineHeight: 1.2,
                      flexShrink: 0,
                    }}
                    title={`Step #${field.flowOrder}`}
                  >
                    #{field.flowOrder}
                  </span>
                )}

                {/* Field Label / Name */}
                <span
                  style={{
                    fontWeight: 700,
                    color: isAssignedToOther ? '#64748b' : '#0f172a',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                  title={field.label || field.name}
                >
                  {field.label || field.name}
                  {field.required && <span style={{ color: '#ef4444' }}> *</span>}
                </span>

                {/* Role Badge */}
                {tagMode !== 'compact' && (role ? (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '3px',
                      backgroundColor: `${fieldColor}18`,
                      color: fieldColor,
                      fontSize: `${Math.min(9.5, Math.max(7.5, 8.5 * scale))}px`,
                      fontWeight: 600,
                      padding: '0 4px',
                      borderRadius: '10px',
                      flexShrink: 0,
                      marginLeft: '2px',
                    }}
                    title={`Role: ${role.name}`}
                  >
                    <span style={{ width: '4px', height: '4px', borderRadius: '50%', backgroundColor: fieldColor }} />
                    {role.name}
                  </span>
                ) : (
                  <span
                    style={{
                      backgroundColor: '#f1f5f9',
                      color: '#64748b',
                      fontSize: `${Math.min(9.5, Math.max(7.5, 8.5 * scale))}px`,
                      fontWeight: 500,
                      padding: '0 3px',
                      borderRadius: '3px',
                      flexShrink: 0,
                      marginLeft: '2px',
                    }}
                    title="Anyone can fill this field"
                  >
                    {labels.anyone}
                  </span>
                ))}
              </div>
              )
            ) : (
              /* Signature Flag Tag with arrow pointing directly into signature box */
              components?.FieldTag ? (
                <div
                  className="tspdf-field-tag"
                  style={{
                    position: 'absolute',
                    ...tagPositionStyle,
                    left: '0px',
                    pointerEvents: 'none',
                    zIndex: 26,
                  }}
                >
                  <components.FieldTag
                    field={field}
                    role={role}
                    isSigned={isSigned}
                    isLocked={isReadOnly}
                    isHovered={isHovered}
                    isActive={isActive}
                    options={options}
                  />
                </div>
              ) : (
              <div
                className="tspdf-field-tag"
                style={{
                  position: 'absolute',
                  ...tagPositionStyle,
                  left: '0px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  zIndex: 26,
                  userSelect: 'none',
                  pointerEvents: 'none',
                  filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.15))',
                }}
              >
                <div
                  style={{
                    backgroundColor: isSigned ? '#16a34a' : isAssignedToOther ? '#64748b' : fieldColor,
                    color: '#ffffff',
                    fontSize: `${cappedTagFontPx}px`,
                    fontWeight: 700,
                    padding: tagMode === 'compact' ? '1px 5px' : '2px 7px',
                    borderRadius: '3px 0 0 0',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    letterSpacing: '0.3px',
                    lineHeight: 1.2,
                    maxWidth: `${Math.max(140, Math.min(280, rot.width * scale * 1.5))}px`,
                  }}
                >
                  {isAssignedToOther && options.otherRoleFieldsMode !== 'view-only' && <Lock size={10} style={{ flexShrink: 0 }} />}
                  {tagMode !== 'compact' && showFlowOrder && field.flowOrder !== undefined && (
                    <span
                      style={{
                        backgroundColor: 'rgba(255, 255, 255, 0.25)',
                        color: '#ffffff',
                        fontSize: `${Math.min(10, Math.max(7.5, 8.5 * scale))}px`,
                        fontWeight: 800,
                        padding: '0 4px',
                        borderRadius: '6px',
                        lineHeight: 1.2,
                        marginRight: '2px',
                        flexShrink: 0,
                      }}
                      title={`Step #${field.flowOrder}`}
                    >
                      #{field.flowOrder}
                    </span>
                  )}
                  {isSigned ? (
                    <>
                      <Check size={11} strokeWidth={3} style={{ flexShrink: 0 }} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {labels.signed}{field.label ? `: ${field.label}` : ''}
                      </span>
                    </>
                  ) : (
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      ✍️ {field.signTagText || (field.type === 'digital_signature' ? labels.digitalSign : labels.signHere)}
                      {tagMode !== 'compact' && field.label && field.label !== field.signTagText ? ` · ${field.label}` : ''}
                      {tagMode !== 'compact' && role ? ` (${role.name})` : ''}
                      {field.required && <span style={{ color: '#fca5a5' }}> *</span>}
                    </span>
                  )}
                </div>
                {/* Arrow pointing into the signature box */}
                <div
                  style={{
                    width: 0,
                    height: 0,
                    borderTop: '9px solid transparent',
                    borderBottom: '9px solid transparent',
                    borderLeft: `7px solid ${isSigned ? '#16a34a' : isAssignedToOther ? '#64748b' : fieldColor}`,
                  }}
                />
              </div>
              )
            ))}

            {/* Page Margin Sticky / Index Flag for Signature — only for current role's fields */}
            {!readonlyForms && isSignature && activeTab === 'View' && options.showSignatureFlags !== false && (!currentRoleId || !field.roleId || field.roleId === currentRoleId) && (
              <div
                className="tspdf-page-sticky-flag"
                onClick={(e) => {
                  e.stopPropagation();
                  if (!isReadOnly) {
                    setSigningField(field);
                  }
                }}
                style={{
                  position: 'absolute',
                  right: '-8px',
                  top: '50%',
                  transform: 'translateY(-50%) translateX(100%)',
                  zIndex: 26,
                  cursor: isReadOnly ? 'default' : 'pointer',
                  userSelect: 'none',
                }}
                title={
                  isSigned
                    ? `Signed: ${field.label || 'Signature'}`
                    : `Click to sign: ${field.label || 'Signature'}`
                }
              >
                <div
                  style={{
                    backgroundColor: isSigned ? '#16a34a' : fieldColor,
                    color: '#ffffff',
                    padding: '4px 10px',
                    borderRadius: '14px',
                    fontSize: `${Math.max(9, 10 * scale)}px`,
                    fontWeight: 600,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    whiteSpace: 'nowrap',
                    boxShadow: '0 1px 4px rgba(0,0,0,0.15)',
                  }}
                >
                  {isSigned ? (
                    <>
                      <Check size={11} strokeWidth={3} />
                      <span>Signed</span>
                    </>
                  ) : (
                    <>
                      <PenTool size={10} />
                      <span>Sign</span>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* Textbox Input */}
            {(field.type === 'text' || (field.type as string) === 'textbox') && (
              <input
                id={`tspdf-field-${field.id}`}
                type="text"
                disabled={isReadOnly}
                value={fieldValue}
                placeholder={field.placeholder || field.label || ''}
                title={resolvedTitle}
                onChange={(e) => formManager.setValue(field.name, e.target.value, { source: 'user' })}
                onFocus={handleFocus}
                onKeyDown={handleInputKeyDown}
                style={{
                  ...baseInputStyle,
                  padding: `${2 * scale}px ${6 * scale}px`,
                }}
              />
            )}

            {/* Text Area Input */}
            {field.type === 'textarea' && (
              <textarea
                id={`tspdf-field-${field.id}`}
                disabled={isReadOnly}
                value={fieldValue}
                placeholder={field.placeholder || field.label || ''}
                title={resolvedTitle}
                onChange={(e) => formManager.setValue(field.name, e.target.value, { source: 'user' })}
                onFocus={handleFocus}
                onKeyDown={handleInputKeyDown}
                style={{
                  ...baseInputStyle,
                  resize: 'none',
                  padding: `${4 * scale}px ${6 * scale}px`,
                }}
              />
            )}

            {/* Date and Time Picker (normalizes ISO strings & supports display formatting when blurred) */}
            {field.type === 'datetime' && (() => {
              const normalizedDateVal = normalizeDateTimeValue(fieldValue, field.dateFormat);
              const dateDisplayFmt = options.dateDisplayFormat;
              const formattedDateDisplay = dateDisplayFmt
                ? formatDateTimeDisplay(fieldValue, field.dateFormat, dateDisplayFmt)
                : '';
              const showFormattedOverlay = Boolean(
                formattedDateDisplay && (isReadOnly || focusedDateFieldId !== field.id)
              );

              if (showFormattedOverlay) {
                return (
                  <input
                    id={`tspdf-field-${field.id}`}
                    type="text"
                    readOnly
                    disabled={isReadOnly}
                    value={formattedDateDisplay}
                    placeholder={field.placeholder || field.label || ''}
                    title={resolvedTitle}
                    onFocus={() => {
                      handleFocus();
                      if (!isReadOnly) setFocusedDateFieldId(field.id);
                    }}
                    onClick={() => {
                      if (!isReadOnly) setFocusedDateFieldId(field.id);
                    }}
                    onKeyDown={handleInputKeyDown}
                    style={{
                      ...baseInputStyle,
                      padding: `${2 * scale}px ${6 * scale}px`,
                    }}
                  />
                );
              }

              return (
                <input
                  id={`tspdf-field-${field.id}`}
                  type={field.dateFormat === 'date' ? 'date' : field.dateFormat === 'time' ? 'time' : 'datetime-local'}
                  disabled={isReadOnly}
                  autoFocus={focusedDateFieldId === field.id}
                  value={normalizedDateVal ?? ''}
                  title={resolvedTitle}
                  onChange={(e) => formManager.setValue(field.name, e.target.value, { source: 'user' })}
                  onFocus={() => {
                    handleFocus();
                    setFocusedDateFieldId(field.id);
                  }}
                  onBlur={() => setFocusedDateFieldId((prev) => (prev === field.id ? null : prev))}
                  onKeyDown={handleInputKeyDown}
                  style={{
                    ...baseInputStyle,
                    padding: `${2 * scale}px ${6 * scale}px`,
                  }}
                />
              );
            })()}

            {/* Check List (Multi-item list with checkboxes) */}
            {field.type === 'checklist' && (
              <div
                id={`tspdf-field-${field.id}`}
                tabIndex={isReadOnly ? -1 : 0}
                onFocus={handleFocus}
                onKeyDown={handleInputKeyDown}
                title={resolvedTitle}
                style={{
                  ...baseInputStyle,
                  padding: `${4 * scale}px ${6 * scale}px`,
                  overflowY: 'auto',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: `${2 * scale}px`,
                  cursor: isReadOnly ? 'not-allowed' : 'default',
                }}
              >
                {(field.options && field.options.length > 0 ? field.options : ['Check item']).map((opt, oIdx) => {
                  const currentCheckedList: string[] = Array.isArray(fieldValue) ? fieldValue : [];
                  const isChecked = currentCheckedList.includes(opt);

                  return (
                    <label
                      key={oIdx}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: `${4 * scale}px`,
                        fontSize: `${effectiveFontSizePx}px`,
                        fontFamily: effectiveFontFamily,
                        color: effectiveTextColor,
                        cursor: isReadOnly ? 'not-allowed' : 'pointer',
                        userSelect: 'none',
                      }}
                    >
                      <input
                        type="checkbox"
                        disabled={isReadOnly}
                        checked={isChecked}
                        onChange={(e) => {
                          if (e.target.checked) {
                            formManager.setValue(field.name, [...currentCheckedList, opt], { source: 'user' });
                          } else {
                            formManager.setValue(field.name, currentCheckedList.filter((item) => item !== opt), { source: 'user' });
                          }
                        }}
                        style={{
                          cursor: isReadOnly ? 'not-allowed' : 'pointer',
                          accentColor: fieldColor,
                        }}
                      />
                      <span>{opt}</span>
                    </label>
                  );
                })}
              </div>
            )}

            {/* Single Checkbox (normalized boolean: "Off" / "false" / "0" -> false) */}
            {field.type === 'checkbox' && (() => {
              const isChecked = normalizeCheckboxValue(fieldValue);
              return (
                <div
                  id={`tspdf-field-${field.id}`}
                  tabIndex={isReadOnly ? -1 : 0}
                  onFocus={handleFocus}
                  onKeyDown={handleInputKeyDown}
                  title={resolvedTitle}
                  style={{
                    ...baseInputStyle,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: isReadOnly ? 'not-allowed' : 'pointer',
                  }}
                  onClick={() => {
                    if (!isReadOnly) {
                      formManager.setValue(field.name, !isChecked, { source: 'user' });
                    }
                  }}
                >
                  <input
                    type="checkbox"
                    disabled={isReadOnly}
                    checked={isChecked}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => formManager.setValue(field.name, e.target.checked, { source: 'user' })}
                    style={{
                      width: '75%',
                      height: '75%',
                      cursor: isReadOnly ? 'not-allowed' : 'pointer',
                      accentColor: fieldColor,
                    }}
                  />
                </div>
              );
            })()}

            {/* Dropdown Select */}
            {field.type === 'dropdown' && (
              <select
                id={`tspdf-field-${field.id}`}
                disabled={isReadOnly}
                value={fieldValue}
                title={resolvedTitle}
                onChange={(e) => formManager.setValue(field.name, e.target.value, { source: 'user' })}
                onFocus={handleFocus}
                onKeyDown={handleInputKeyDown}
                style={{
                  ...baseInputStyle,
                  padding: `${2 * scale}px ${4 * scale}px`,
                  cursor: isReadOnly ? 'not-allowed' : 'pointer',
                }}
              >
                <option value="">{field.placeholder || (field.label ? `-- Select ${field.label} --` : '-- Select --')}</option>
                {(field.options || []).map((opt, oIdx) => (
                  <option key={oIdx} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            )}

            {/* Radio Group */}
            {field.type === 'radio' && (
              <div
                id={`tspdf-field-${field.id}`}
                tabIndex={isReadOnly ? -1 : 0}
                onFocus={handleFocus}
                onKeyDown={handleInputKeyDown}
                title={resolvedTitle}
                style={{
                  ...baseInputStyle,
                  padding: `${4 * scale}px ${6 * scale}px`,
                  overflowY: 'auto',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: `${2 * scale}px`,
                  cursor: isReadOnly ? 'not-allowed' : 'default',
                }}
              >
                {(field.options || []).map((opt, oIdx) => (
                  <label
                    key={oIdx}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: `${4 * scale}px`,
                      fontSize: `${effectiveFontSizePx}px`,
                      fontFamily: effectiveFontFamily,
                      color: effectiveTextColor,
                      cursor: isReadOnly ? 'not-allowed' : 'pointer',
                      userSelect: 'none',
                    }}
                  >
                    <input
                      type="radio"
                      name={`radio-${field.name}`}
                      disabled={isReadOnly}
                      checked={fieldValue === opt}
                      onChange={() => formManager.setValue(field.name, opt, { source: 'user' })}
                      style={{
                        cursor: isReadOnly ? 'not-allowed' : 'pointer',
                        accentColor: fieldColor,
                      }}
                    />
                    <span>{opt}</span>
                  </label>
                ))}
              </div>
            )}

            {/* Signature & Digital Signature Interactive Field */}
            {isSignature && (
              <div
                id={`tspdf-field-${field.id}`}
                tabIndex={isReadOnly ? -1 : 0}
                onFocus={handleFocus}
                onKeyDown={(e) => {
                  handleInputKeyDown(e);
                  if (!isReadOnly && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    setSigningField(field);
                  }
                }}
                onClick={() => {
                  if (!isReadOnly) {
                    setSigningField(field);
                  }
                }}
                style={{
                  ...baseInputStyle,
                  cursor: isReadOnly ? 'not-allowed' : 'pointer',
                  border: isSigned
                    ? `1.5px solid ${isActive ? fieldColor : '#cbd5e1'}`
                    : `1.5px dashed ${isActive ? fieldColor : fieldColor}`,
                  backgroundColor: isSigned
                    ? (effectiveBgColor || '#ffffff')
                    : isAssignedToOther
                    ? 'rgba(241, 245, 249, 0.8)'
                    : 'rgba(240, 249, 255, 0.5)',
                  padding: `${2 * scale}px ${4 * scale}px`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  position: 'relative',
                  overflow: 'hidden',
                  userSelect: 'none',
                }}
                title={isReadOnly ? lockedTitle : isSigned ? 'Click to view or change signature' : 'Click to sign'}
              >
                {isSigned && sigVal ? (
                  /* SIGNED STATE (sized proportionally to box height) */
                  sigVal.type === 'digital' || field.type === 'digital_signature' ? (() => {
                    const boxPxH = rot.height * scale;
                    const sealSize = Math.max(12, Math.min(26 * scale, boxPxH * 0.68));
                    const titlePx = Math.max(7, Math.min(11 * scale, boxPxH * 0.34));
                    const subPx = Math.max(6.5, Math.min(9 * scale, boxPxH * 0.24));
                    return (
                    /* Digital Certificate Seal */
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: `${Math.max(3, 6 * scale)}px`,
                        width: '100%',
                        height: '100%',
                        padding: '1px 2px',
                        boxSizing: 'border-box',
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          width: `${sealSize}px`,
                          height: `${sealSize}px`,
                          borderRadius: '50%',
                          backgroundColor: '#0284c7',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: '#ffffff',
                          flexShrink: 0,
                        }}
                      >
                        <ShieldCheck size={Math.max(8, Math.round(sealSize * 0.58))} />
                      </div>
                      <div style={{ flex: 1, minWidth: 0, overflow: 'hidden', lineHeight: 1.15 }}>
                        <div
                          style={{
                            fontSize: `${titlePx}px`,
                            fontWeight: 700,
                            color: '#0f172a',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {field.label ? `${field.label}: ` : ''}Digitally signed by {sigVal.signerName || 'Authorized Signer'}
                        </div>
                        {boxPxH >= 24 && (
                          <div
                            style={{
                              fontSize: `${subPx}px`,
                              color: '#475569',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {sigVal.timestamp ? new Date(sigVal.timestamp).toLocaleString('en-GB') : 'Verified'}{' '}
                            {sigVal.reason ? `· ${sigVal.reason}` : ''}
                          </div>
                        )}
                        {sigVal.certificateHash && boxPxH >= 38 && (
                          <div
                            style={{
                              fontSize: `${Math.max(6.5, Math.min(8 * scale, subPx * 0.9))}px`,
                              color: '#0369a1',
                              fontFamily: 'monospace',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            SHA-256: {sigVal.certificateHash.slice(0, 16)}...
                          </div>
                        )}
                      </div>
                    </div>
                    );
                  })() : (() => {
                    const boxPxH = rot.height * scale;
                    const showCaption = Boolean(
                      sigVal.signerName &&
                        (options.signatureCaption === 'show' ||
                          (options.signatureCaption !== 'hide' && boxPxH >= 42))
                    );
                    const safeSigSrc = sanitizeImageUrl(sigVal.dataUrl || (sigVal as any).imageUrl);
                    return (
                    /* Electronic Signature Image */
                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: '100%',
                        height: '100%',
                        overflow: 'hidden',
                      }}
                    >
                      {safeSigSrc ? (
                        <img
                          src={safeSigSrc}
                          alt="Signature"
                          style={{
                            maxHeight: showCaption ? '80%' : '92%',
                            maxWidth: '94%',
                            objectFit: 'contain',
                            display: 'block',
                          }}
                        />
                      ) : (
                        <span
                          style={{
                            fontSize: `${Math.max(9, Math.min(18 * scale, boxPxH * 0.55))}px`,
                            fontFamily: 'cursive',
                            color: effectiveTextColor,
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            maxWidth: '100%',
                          }}
                        >
                          {sigVal.signerName || labels.signed}
                        </span>
                      )}
                      {showCaption && sigVal.signerName && (
                        <span
                          style={{
                            fontSize: `${Math.max(7, Math.min(8.5, boxPxH * 0.16))}px`,
                            color: '#64748b',
                            lineHeight: 1.05,
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            maxWidth: '100%',
                            marginTop: '1px',
                          }}
                        >
                          Signed electronically by {sigVal.signerName}{field.label ? ` · ${field.label}` : ''}
                        </span>
                      )}
                    </div>
                    );
                  })()
                ) : (() => {
                  const boxPxH = rot.height * scale;
                  const boxPxW = rot.width * scale;
                  const promptFontPx = Math.max(7, Math.min(11.5 * scale, boxPxH * 0.42));
                  const iconPx = Math.max(8, Math.min(13 * scale, boxPxH * 0.5));
                  const isDefaultClickPrompt = labels.clickToSign === 'Click to sign';
                  const fullActionText = isDefaultClickPrompt
                    ? `${labels.clickToSign} ${field.type === 'digital_signature' ? 'digitally' : 'electronically'}`
                    : labels.clickToSign;
                  const fullText = isAssignedToOther
                    ? `Assigned to ${role ? role.name : 'other role'}`
                    : `${fullActionText}${field.label && boxPxW >= 180 ? ` (${field.label})` : ''}`;
                  const promptText = !isAssignedToOther && boxPxW < 140 ? labels.clickToSign : fullText;
                  return (
                  /* UNSIGNED PLACEHOLDER STATE */
                  <div
                    style={{
                      width: '100%',
                      height: '100%',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'center',
                      alignItems: 'center',
                      position: 'relative',
                      overflow: 'hidden',
                    }}
                  >
                    {/* Baseline indicator */}
                    <div
                      style={{
                        position: 'absolute',
                        left: '4px',
                        right: '4px',
                        bottom: `${Math.max(1, Math.min(5 * scale, boxPxH * 0.12))}px`,
                        borderBottom: `1.5px dashed ${fieldColor}66`,
                        display: 'flex',
                        alignItems: 'center',
                      }}
                    >
                      <span style={{ fontSize: `${promptFontPx}px`, lineHeight: 1, color: fieldColor, fontWeight: 'bold' }}>✕</span>
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: `${Math.max(3, 5 * scale)}px`,
                        color: isAssignedToOther ? '#94a3b8' : fieldColor,
                        fontSize: `${promptFontPx}px`,
                        lineHeight: 1.1,
                        fontWeight: 600,
                        zIndex: 2,
                        maxWidth: '94%',
                        overflow: 'hidden',
                      }}
                    >
                      {field.type === 'digital_signature' ? (
                        <ShieldCheck size={iconPx} style={{ flexShrink: 0 }} />
                      ) : (
                        <PenTool size={iconPx} style={{ flexShrink: 0 }} />
                      )}
                      <span
                        style={{
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {promptText}
                      </span>
                    </div>
                  </div>
                  );
                })()}
              </div>
            )}

            {/* Locked-field click overlay so disabled HTML inputs still emit lockedFieldClicked (#14) */}
            {isReadOnly && (
              <div
                data-tspdf-locked-overlay=""
                title={lockedTitle}
                onClick={(e) => {
                  e.stopPropagation();
                  formManager.emitLockedFieldClicked({
                    fieldId: field.id,
                    fieldName: field.name,
                    type: field.type,
                    reason: lockReason,
                    lockedReason: field.lockedReason,
                  });
                }}
                style={{
                  position: 'absolute',
                  inset: 0,
                  cursor: 'not-allowed',
                  backgroundColor: 'transparent',
                  zIndex: 20,
                }}
              />
            )}
          </div>
        );
      });
      })()}

      {/* Field Properties Configuration Modal */}
      {editingField && (
        <FormFieldEditorModal
          field={editingField}
          roles={roles}
          existingFields={formManager.getFields()}
          allowRoleCreation={options.allowRoleCreation !== false}
          borderColorFromRole={options.borderColorFromRole}
          onAddRole={(newRole) => formManager.addRole(newRole)}
          onSave={(updates) => {
            formManager.updateField(editingField.id, updates);
            setEditingField(null);
          }}
          onClose={() => setEditingField(null)}
        />
      )}

      {/* Signature Capture Modal */}
      {signingField && (
        components?.SignatureDialog ? (
          <components.SignatureDialog
            field={signingField}
            role={roles.find((r) => r.id === signingField.roleId)}
            currentValue={values[signingField.name]}
            defaultSignerName={formManager.getEffectiveSignerName() || ''}
            onSave={(val) => {
              formManager.setValue(signingField.name, val, { source: 'user' });
              setSigningField(null);
            }}
            onClear={() => {
              formManager.setValue(signingField.name, null, { source: 'user' });
              setSigningField(null);
            }}
            onClose={() => setSigningField(null)}
          />
        ) : (
          <FormSignatureModal
            field={signingField}
            role={roles.find((r) => r.id === signingField.roleId)}
            currentUser={formManager.getCurrentUser()}
            currentValue={values[signingField.name]}
            adoptedSignature={formManager.getAdoptedSignature()}
            defaultSignerName={formManager.getEffectiveSignerName() || ''}
            onSave={(val) => {
              formManager.setValue(signingField.name, val, { source: 'user' });
              setSigningField(null);
            }}
            onClear={() => {
              formManager.setValue(signingField.name, null, { source: 'user' });
              setSigningField(null);
            }}
            onClose={() => setSigningField(null)}
          />
        )
      )}
    </div>
  );
};
