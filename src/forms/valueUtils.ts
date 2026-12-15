/**
 * © 2026 AngelBot Ai Pvt Ltd. All rights reserved.
 * Checkbox value normalization shared across FormManager, UI controls, and PDF export.
 */

const FALSY_CHECKBOX_STRINGS = new Set(['', 'off', 'no', 'false', '0']);
const TRUTHY_CHECKBOX_STRINGS = new Set(['yes', 'on', 'true', '1']);

/**
 * Normalizes booleans and common PDF / host checkbox representations
 * (`"Off"`, `"No"`, `"false"`, `"0"`, `""` -> `false`; `"Yes"`, `"On"`, `"true"`, `"1"` or matching export value -> `true`).
 */
export function normalizeCheckboxValue(value: unknown, exportValue?: string): boolean {
  if (typeof value === 'boolean') return value;
  if (value === null || value === undefined) return false;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    const lower = trimmed.toLowerCase();
    if (FALSY_CHECKBOX_STRINGS.has(lower)) return false;
    if (TRUTHY_CHECKBOX_STRINGS.has(lower)) return true;
    if (exportValue && trimmed === exportValue) return true;
    return false;
  }
  return Boolean(value);
}
