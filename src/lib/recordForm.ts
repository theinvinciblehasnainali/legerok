import type { Field, RecordData, RecordItem } from "@/types";
import { parseFieldOptions } from "@/lib/fields";
import { hasFormula } from "@/lib/formula";
import { parseRecordData } from "@/lib/records";
import {
  computeDuplicateViolations,
  computeViolations,
} from "@/lib/rules/formRules";
import type { AnyRule } from "@/lib/rules/types";

export interface RecordValidationResult {
  errors: { [key: string]: string };
  warnings: { [key: string]: string };
  generalErrors: string[];
  warningMessages: string[];
}

export function validateRecordForm(params: {
  fields: Field[];
  records: RecordItem[];
  rules: AnyRule[];
  formData: RecordData;
  editingRecord: RecordItem | null;
  hiddenFields: Set<string>;
  requiredFields: Set<string>;
}): RecordValidationResult {
  const {
    fields,
    records,
    rules,
    formData,
    editingRecord,
    hiddenFields,
    requiredFields,
  } = params;

  const errors: { [key: string]: string } = {};
  const warnings: { [key: string]: string } = {};
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const phoneRegex = /^[+\d\s().-]{5,}$/;

  for (const f of fields) {
    if (hiddenFields.has(f.key)) continue;

    const val = formData[f.key];
    const isEmpty =
      val === undefined ||
      val === null ||
      (typeof val === "string" && val.trim() === "") ||
      (Array.isArray(val) && val.length === 0);

    const isRequired = f.required === 1 || requiredFields.has(f.key);
    if (isRequired && isEmpty) {
      errors[f.key] = `${f.name} is required`;
      continue;
    }

    if (isEmpty || typeof val !== "string") continue;
    const trimmed = val.trim();

    if (f.type === "email" && !emailRegex.test(trimmed)) {
      errors[f.key] = "Enter a valid email address";
    } else if (f.type === "url") {
      try {
        const parsed = new URL(trimmed);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
          errors[f.key] = "URL must start with http:// or https://";
        }
      } catch {
        errors[f.key] = "Enter a valid URL (e.g. https://example.com)";
      }
    } else if (f.type === "phone" && !phoneRegex.test(trimmed)) {
      errors[f.key] = "Enter a valid phone number";
    }
  }

  const violations = [
    ...computeViolations(rules, fields, formData, editingRecord, hiddenFields),
    ...computeDuplicateViolations(
      rules,
      fields,
      formData,
      records,
      editingRecord,
      hiddenFields
    ),
  ];
  const generalErrors: string[] = [];
  const warningMessages: string[] = [];

  for (const v of violations) {
    if (v.severity === "error") {
      if (v.targetField) {
        errors[v.targetField] ??= v.message;
      } else {
        generalErrors.push(v.message);
      }
    } else {
      if (v.targetField) {
        warnings[v.targetField] ??= v.message;
      }
      warningMessages.push(v.message);
    }
  }

  return { errors, warnings, generalErrors, warningMessages };
}

export function normalizeRecordFormData(params: {
  fields: Field[];
  formData: RecordData;
  editingRecord: RecordItem | null;
}): RecordData {
  const { fields, formData, editingRecord } = params;
  const normalized: RecordData = { ...formData };
  const existingData = editingRecord ? parseRecordData(editingRecord.data) : null;

  for (const f of fields) {
    if (hasFormula(f)) {
      if (existingData && existingData[f.key] !== undefined) {
        normalized[f.key] = existingData[f.key];
      } else {
        delete normalized[f.key];
      }
    } else if (f.type === "number") {
      const raw = normalized[f.key];
      if (raw === "" || raw === null || raw === undefined) {
        normalized[f.key] = null;
      } else {
        const num = Number(raw);
        if (Number.isNaN(num)) {
          normalized[f.key] = null;
        } else {
          const decimals = parseFieldOptions(f.options).decimals;
          normalized[f.key] =
            decimals !== undefined ? Number(num.toFixed(decimals)) : num;
        }
      }
    }
  }

  return normalized;
}
