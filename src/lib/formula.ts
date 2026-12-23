import type { Field, FieldValue, RecordData } from "@/types";
import { parseFieldOptions } from "./fields";

type Token =
  | { type: "number"; value: number }
  | { type: "string"; value: string }
  | { type: "boolean"; value: boolean }
  | { type: "null" }
  | { type: "field"; ref: string }
  | { type: "ident"; name: string }
  | { type: "op"; value: string }
  | { type: "paren"; value: "(" | ")" }
  | { type: "comma" };

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < input.length) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    // Field reference: {Field Name} or {field_key}
    if (ch === "{") {
      const end = input.indexOf("}", i + 1);
      if (end === -1) {
        throw new Error("Unclosed '{' in field reference.");
      }
      const ref = input.slice(i + 1, end).trim();
      if (!ref) throw new Error("Empty '{}' field reference.");
      tokens.push({ type: "field", ref });
      i = end + 1;
      continue;
    }

    // String literal: "..." or '...'
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let str = "";
      i++;
      let closed = false;
      while (i < input.length) {
        if (input[i] === "\\" && i + 1 < input.length) {
          str += input[i + 1];
          i += 2;
          continue;
        }
        if (input[i] === quote) {
          closed = true;
          i++;
          break;
        }
        str += input[i++];
      }
      if (!closed) throw new Error(`Unclosed string literal (${quote}).`);
      tokens.push({ type: "string", value: str });
      continue;
    }

    // Number literal
    if (/[0-9]/.test(ch) || (ch === "." && /[0-9]/.test(input[i + 1] ?? ""))) {
      let numStr = "";
      let dotCount = 0;
      while (i < input.length && (/[0-9]/.test(input[i]) || input[i] === ".")) {
        if (input[i] === ".") {
          dotCount++;
          if (dotCount > 1) break;
        }
        numStr += input[i++];
      }
      const val = Number(numStr);
      if (Number.isNaN(val)) throw new Error(`Invalid number: ${numStr}`);
      tokens.push({ type: "number", value: val });
      continue;
    }

    // Two-char operators
    const two = input.slice(i, i + 2);
    if (
      two === "==" ||
      two === "!=" ||
      two === "<>" ||
      two === "<=" ||
      two === ">=" ||
      two === "&&" ||
      two === "||"
    ) {
      tokens.push({ type: "op", value: two === "<>" ? "!=" : two });
      i += 2;
      continue;
    }

    // Single-char operators & punctuation
    if ("+-*/%<>=!".includes(ch)) {
      tokens.push({ type: "op", value: ch === "=" ? "==" : ch });
      i++;
      continue;
    }
    if (ch === "(" || ch === ")") {
      tokens.push({ type: "paren", value: ch });
      i++;
      continue;
    }
    if (ch === ",") {
      tokens.push({ type: "comma" });
      i++;
      continue;
    }

    // Identifiers / keywords / function names
    if (/[a-zA-Z_]/.test(ch)) {
      let ident = "";
      while (i < input.length && /[a-zA-Z0-9_]/.test(input[i])) {
        ident += input[i++];
      }
      const upper = ident.toUpperCase();
      if (upper === "TRUE") tokens.push({ type: "boolean", value: true });
      else if (upper === "FALSE") tokens.push({ type: "boolean", value: false });
      else if (upper === "NULL") tokens.push({ type: "null" });
      else if (upper === "AND") tokens.push({ type: "op", value: "&&" });
      else if (upper === "OR") tokens.push({ type: "op", value: "||" });
      else if (upper === "NOT") tokens.push({ type: "op", value: "!" });
      else tokens.push({ type: "ident", name: upper });
      continue;
    }

    throw new Error(`Unexpected character '${ch}'`);
  }

  return tokens;
}

type ExprNode =
  | { kind: "literal"; value: FieldValue }
  | { kind: "field"; ref: string }
  | { kind: "unary"; op: string; arg: ExprNode }
  | { kind: "binary"; op: string; left: ExprNode; right: ExprNode }
  | { kind: "call"; name: string; args: ExprNode[] };

function parseExpression(tokens: Token[]): ExprNode {
  let pos = 0;
  const peek = () => tokens[pos];
  const next = () => tokens[pos++];

  function parseOr(): ExprNode {
    let left = parseAnd();
    while (peek()?.type === "op" && (peek() as { value: string }).value === "||") {
      next();
      left = { kind: "binary", op: "||", left, right: parseAnd() };
    }
    return left;
  }

  function parseAnd(): ExprNode {
    let left = parseEquality();
    while (peek()?.type === "op" && (peek() as { value: string }).value === "&&") {
      next();
      left = { kind: "binary", op: "&&", left, right: parseEquality() };
    }
    return left;
  }

  function parseEquality(): ExprNode {
    let left = parseComparison();
    while (
      peek()?.type === "op" &&
      ((peek() as { value: string }).value === "==" ||
        (peek() as { value: string }).value === "!=")
    ) {
      const op = (next() as { value: string }).value;
      left = { kind: "binary", op, left, right: parseComparison() };
    }
    return left;
  }

  function parseComparison(): ExprNode {
    let left = parseAdditive();
    while (
      peek()?.type === "op" &&
      ["<", "<=", ">", ">="].includes((peek() as { value: string }).value)
    ) {
      const op = (next() as { value: string }).value;
      left = { kind: "binary", op, left, right: parseAdditive() };
    }
    return left;
  }

  function parseAdditive(): ExprNode {
    let left = parseMultiplicative();
    while (
      peek()?.type === "op" &&
      ((peek() as { value: string }).value === "+" ||
        (peek() as { value: string }).value === "-")
    ) {
      const op = (next() as { value: string }).value;
      left = { kind: "binary", op, left, right: parseMultiplicative() };
    }
    return left;
  }

  function parseMultiplicative(): ExprNode {
    let left = parseUnary();
    while (
      peek()?.type === "op" &&
      ["*", "/", "%"].includes((peek() as { value: string }).value)
    ) {
      const op = (next() as { value: string }).value;
      left = { kind: "binary", op, left, right: parseUnary() };
    }
    return left;
  }

  function parseUnary(): ExprNode {
    const t = peek();
    if (t?.type === "op" && (t.value === "-" || t.value === "+" || t.value === "!")) {
      next();
      return { kind: "unary", op: t.value, arg: parseUnary() };
    }
    return parsePrimary();
  }

  function parsePrimary(): ExprNode {
    const t = peek();
    if (!t) throw new Error("Unexpected end of formula.");

    if (t.type === "number" || t.type === "string" || t.type === "boolean") {
      next();
      return { kind: "literal", value: t.value };
    }
    if (t.type === "null") {
      next();
      return { kind: "literal", value: null };
    }
    if (t.type === "field") {
      next();
      return { kind: "field", ref: t.ref };
    }
    if (t.type === "paren" && t.value === "(") {
      next();
      const expr = parseOr();
      const close = next();
      if (!close || close.type !== "paren" || close.value !== ")") {
        throw new Error("Expected closing ')'.");
      }
      return expr;
    }
    if (t.type === "ident") {
      next();
      const open = peek();
      if (!open || open.type !== "paren" || open.value !== "(") {
        throw new Error(
          `Unknown identifier '${t.name}'. Use {${t.name}} to reference a field.`
        );
      }
      next(); // consume '('
      const args: ExprNode[] = [];
      if (!(peek()?.type === "paren" && (peek() as { value: string }).value === ")")) {
        while (true) {
          args.push(parseOr());
          if (peek()?.type === "comma") {
            next();
            continue;
          }
          break;
        }
      }
      const close = next();
      if (!close || close.type !== "paren" || close.value !== ")") {
        throw new Error(`Expected ')' after arguments to ${t.name}().`);
      }
      return { kind: "call", name: t.name, args };
    }

    throw new Error("Unexpected token in formula.");
  }

  const ast = parseOr();
  if (pos < tokens.length) {
    throw new Error("Unexpected trailing tokens in formula.");
  }
  return ast;
}

function resolveField(fields: Field[], ref: string): Field | undefined {
  const exactKey = fields.find((f) => f.key === ref);
  if (exactKey) return exactKey;
  const lower = ref.toLowerCase();
  return fields.find((f) => f.name.toLowerCase() === lower);
}

/**
 * Rewrites `{...}` field references outside quoted string literals.
 * Leaves unclosed braces or unknown refs untouched so validation can report them.
 */
function rewriteFormulaFieldRefs(
  expr: string,
  mapRef: (ref: string) => string
): string {
  let out = "";
  let i = 0;

  while (i < expr.length) {
    const ch = expr[i];

    // Preserve quoted string literals verbatim (including escaped chars).
    if (ch === '"' || ch === "'") {
      const quote = ch;
      out += expr[i++];
      while (i < expr.length) {
        if (expr[i] === "\\" && i + 1 < expr.length) {
          out += expr[i] + expr[i + 1];
          i += 2;
          continue;
        }
        out += expr[i];
        if (expr[i++] === quote) break;
      }
      continue;
    }

    // Rewrite `{ref}` token if closed.
    if (ch === "{") {
      const end = expr.indexOf("}", i + 1);
      if (end !== -1) {
        const rawRef = expr.slice(i + 1, end).trim();
        out += `{${rawRef ? mapRef(rawRef) : expr.slice(i + 1, end)}}`;
        i = end + 1;
        continue;
      }
    }

    out += expr[i++];
  }

  return out;
}

/** Convert `{Field Name}` / `{field_key}` references to canonical immutable `{field_key}` for storage. */
export function canonicalizeFormulaToKeys(expr: string, fields: Field[]): string {
  return rewriteFormulaFieldRefs(expr, (ref) => {
    const resolved = resolveField(fields, ref);
    return resolved ? resolved.key : ref;
  });
}

/** Convert `{field_key}` (or legacy `{Field Name}`) references to current display `{Field Name}` for editing. */
export function formatFormulaForDisplay(expr: string, fields: Field[]): string {
  return rewriteFormulaFieldRefs(expr, (ref) => {
    const resolved = resolveField(fields, ref);
    return resolved ? resolved.name : ref;
  });
}

function isEmptyVal(v: FieldValue): boolean {
  if (v === null || v === undefined || v === "") return true;
  if (Array.isArray(v)) return v.length === 0;
  return false;
}

function toNum(v: FieldValue): number {
  if (typeof v === "number") return Number.isNaN(v) ? 0 : v;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (v === null || v === undefined || v === "") return 0;
  const n = Number(v);
  return Number.isNaN(n) ? 0 : n;
}

function toStr(v: FieldValue): string {
  if (v === null || v === undefined) return "";
  if (Array.isArray(v)) return v.join(", ");
  return String(v);
}

function toBool(v: FieldValue): boolean {
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v !== 0 && !Number.isNaN(v);
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === "string") return v.trim().length > 0 && v.toLowerCase() !== "false";
  return false;
}

function parseDate(v: FieldValue): Date | null {
  const s = toStr(v).trim();
  if (!s) return null;
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s)
    ? new Date(`${s}T00:00:00`)
    : new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatYMD(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function isNumericValue(v: FieldValue): boolean {
  if (typeof v === "number") return !Number.isNaN(v);
  if (typeof v === "string") {
    const trimmed = v.trim();
    return trimmed !== "" && !Number.isNaN(Number(trimmed));
  }
  return false;
}

function isIsoDateString(v: FieldValue): v is string {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v.trim());
}

function valuesEqual(l: FieldValue, r: FieldValue): boolean {
  const lEmpty = isEmptyVal(l);
  const rEmpty = isEmptyVal(r);
  if (lEmpty && rEmpty) return true;
  if (lEmpty !== rEmpty) return false;
  if (typeof l === "boolean" || typeof r === "boolean") {
    return toBool(l) === toBool(r);
  }
  if (isNumericValue(l) && isNumericValue(r)) {
    return Number(l) === Number(r);
  }
  return toStr(l) === toStr(r);
}

function compareValues(l: FieldValue, r: FieldValue): number {
  if (isIsoDateString(l) && isIsoDateString(r)) {
    const d1 = parseDate(l);
    const d2 = parseDate(r);
    if (d1 && d2) {
      if (d1.getTime() < d2.getTime()) return -1;
      if (d1.getTime() > d2.getTime()) return 1;
      return 0;
    }
  }
  if (typeof l === "string" && typeof r === "string" && !(isNumericValue(l) && isNumericValue(r))) {
    return l < r ? -1 : l > r ? 1 : 0;
  }
  const n1 = toNum(l);
  const n2 = toNum(r);
  return n1 < n2 ? -1 : n1 > n2 ? 1 : 0;
}

function calcCalendarDaysDiff(d1: Date, d2: Date): number {
  const utc1 = Date.UTC(d1.getFullYear(), d1.getMonth(), d1.getDate());
  const utc2 = Date.UTC(d2.getFullYear(), d2.getMonth(), d2.getDate());
  return Math.round((utc2 - utc1) / 86_400_000);
}

function calcCalendarYearsDiff(d1: Date, d2: Date): number {
  let years = d2.getFullYear() - d1.getFullYear();
  const mDiff = d2.getMonth() - d1.getMonth();
  if (mDiff < 0 || (mDiff === 0 && d2.getDate() < d1.getDate())) {
    years--;
  }
  return years;
}

function calcCalendarMonthsDiff(d1: Date, d2: Date): number {
  let months =
    (d2.getFullYear() - d1.getFullYear()) * 12 +
    (d2.getMonth() - d1.getMonth());
  if (d2.getDate() < d1.getDate()) {
    months--;
  }
  return months;
}

function evalNode(
  node: ExprNode,
  fields: Field[],
  data: RecordData,
  now: Date,
  visited: Set<string>
): FieldValue {
  switch (node.kind) {
    case "literal":
      return node.value;

    case "field": {
      const field = resolveField(fields, node.ref);
      if (!field) {
        throw new Error(`Unknown field '{${node.ref}}'.`);
      }
      if (hasFormula(field)) {
        if (visited.has(field.key)) {
          throw new Error(`Circular formula reference involving '${field.name}'.`);
        }
        const expr = getFormulaExpression(field);
        if (!expr.trim()) return null;
        const nextVisited = new Set(visited);
        nextVisited.add(field.key);
        const res = evaluateFormula(expr, fields, data, now, nextVisited);
        if (res.error) throw new Error(res.error);
        return res.value;
      }
      return data[field.key] ?? null;
    }

    case "unary": {
      const v = evalNode(node.arg, fields, data, now, visited);
      if (node.op === "-") return -toNum(v);
      if (node.op === "+") return toNum(v);
      if (node.op === "!") return !toBool(v);
      return v;
    }

    case "binary": {
      if (node.op === "&&") {
        return (
          toBool(evalNode(node.left, fields, data, now, visited)) &&
          toBool(evalNode(node.right, fields, data, now, visited))
        );
      }
      if (node.op === "||") {
        return (
          toBool(evalNode(node.left, fields, data, now, visited)) ||
          toBool(evalNode(node.right, fields, data, now, visited))
        );
      }
      const l = evalNode(node.left, fields, data, now, visited);
      const r = evalNode(node.right, fields, data, now, visited);

      switch (node.op) {
        case "+": {
          if (typeof l === "string" || typeof r === "string") {
            return `${toStr(l)}${toStr(r)}`;
          }
          return toNum(l) + toNum(r);
        }
        case "-":
          return toNum(l) - toNum(r);
        case "*":
          return toNum(l) * toNum(r);
        case "/": {
          const denom = toNum(r);
          if (denom === 0) return null;
          return toNum(l) / denom;
        }
        case "%": {
          const denom = toNum(r);
          if (denom === 0) return null;
          return toNum(l) % denom;
        }
        case "==":
          return valuesEqual(l, r);
        case "!=":
          return !valuesEqual(l, r);
        case "<":
          return compareValues(l, r) < 0;
        case "<=":
          return compareValues(l, r) <= 0;
        case ">":
          return compareValues(l, r) > 0;
        case ">=":
          return compareValues(l, r) >= 0;
      }
      return null;
    }

    case "call": {
      const fn = node.name;
      if (fn === "IF") {
        if (node.args.length < 2 || node.args.length > 3) {
          throw new Error("IF(condition, then, [else]) expects 2 or 3 arguments.");
        }
        const cond = toBool(evalNode(node.args[0], fields, data, now, visited));
        if (cond) return evalNode(node.args[1], fields, data, now, visited);
        return node.args[2]
          ? evalNode(node.args[2], fields, data, now, visited)
          : null;
      }
      if (fn === "IFS") {
        if (node.args.length < 2) {
          throw new Error("IFS(cond1, val1, ..., [fallback]) expects at least 2 arguments.");
        }
        const pairCount = Math.floor(node.args.length / 2);
        for (let idx = 0; idx < pairCount; idx++) {
          const cond = toBool(evalNode(node.args[idx * 2], fields, data, now, visited));
          if (cond) {
            return evalNode(node.args[idx * 2 + 1], fields, data, now, visited);
          }
        }
        // Optional odd trailing argument acts as else/fallback
        if (node.args.length % 2 === 1) {
          return evalNode(node.args[node.args.length - 1], fields, data, now, visited);
        }
        return null;
      }
      if (fn === "SWITCH") {
        if (node.args.length < 3) {
          throw new Error("SWITCH(expr, case1, val1, ..., [default]) expects at least 3 arguments.");
        }
        const target = evalNode(node.args[0], fields, data, now, visited);
        const remaining = node.args.length - 1;
        const pairCount = Math.floor(remaining / 2);
        for (let idx = 0; idx < pairCount; idx++) {
          const k = evalNode(node.args[1 + idx * 2], fields, data, now, visited);
          if (valuesEqual(target, k)) {
            return evalNode(node.args[2 + idx * 2], fields, data, now, visited);
          }
        }
        if (remaining % 2 === 1) {
          return evalNode(node.args[node.args.length - 1], fields, data, now, visited);
        }
        return null;
      }

      const args = node.args.map((a) => evalNode(a, fields, data, now, visited));
      switch (fn) {
        case "AND":
          return args.every(toBool);
        case "OR":
          return args.some(toBool);
        case "NOT":
          return !toBool(args[0] ?? null);
        case "IS_EMPTY":
          return isEmptyVal(args[0] ?? null);
        case "COALESCE":
          return args.find((a) => !isEmptyVal(a)) ?? null;
        case "CONCAT":
          return args.map(toStr).join("");
        case "TEXT":
          return toStr(args[0] ?? null);
        case "LOWER":
          return toStr(args[0] ?? "").toLowerCase();
        case "UPPER":
          return toStr(args[0] ?? "").toUpperCase();
        case "TRIM":
          return toStr(args[0] ?? "").trim();
        case "LEN":
          return Array.isArray(args[0]) ? args[0].length : toStr(args[0] ?? "").length;
        case "CONTAINS":
        case "HAS": {
          const needle = toStr(args[1] ?? "").toLowerCase();
          if (Array.isArray(args[0])) {
            const trimmedNeedle = needle.trim();
            return args[0].some((item) => item.toLowerCase() === trimmedNeedle);
          }
          return toStr(args[0] ?? "").toLowerCase().includes(needle);
        }
        case "COUNT_ITEMS": {
          const val = args[0] ?? null;
          if (Array.isArray(val)) return val.length;
          return isEmptyVal(val) ? 0 : 1;
        }
        case "STARTS_WITH":
          return toStr(args[0] ?? "")
            .toLowerCase()
            .startsWith(toStr(args[1] ?? "").toLowerCase());
        case "ENDS_WITH":
          return toStr(args[0] ?? "")
            .toLowerCase()
            .endsWith(toStr(args[1] ?? "").toLowerCase());
        case "LEFT":
          return toStr(args[0] ?? "").slice(0, Math.max(0, toNum(args[1] ?? 0)));
        case "RIGHT": {
          const s = toStr(args[0] ?? "");
          const n = Math.max(0, toNum(args[1] ?? 0));
          return n === 0 ? "" : s.slice(-n);
        }
        case "SUBSTRING": {
          const s = toStr(args[0] ?? "");
          const start = Math.max(0, Math.trunc(toNum(args[1] ?? 0)));
          if (args.length >= 3) {
            const len = Math.max(0, Math.trunc(toNum(args[2] ?? 0)));
            return s.slice(start, start + len);
          }
          return s.slice(start);
        }
        case "REPLACE":
          return toStr(args[0] ?? "").split(toStr(args[1] ?? "")).join(toStr(args[2] ?? ""));
        case "SPLIT_GET": {
          const parts = toStr(args[0] ?? "").split(toStr(args[1] ?? ""));
          const idx = Math.trunc(toNum(args[2] ?? 0));
          return idx >= 0 && idx < parts.length ? parts[idx] : "";
        }
        case "ROUND": {
          if (isEmptyVal(args[0] ?? null)) return null;
          const factor = 10 ** Math.max(0, Math.round(toNum(args[1] ?? 0)));
          return Math.round(toNum(args[0] ?? 0) * factor) / factor;
        }
        case "FLOOR":
          return isEmptyVal(args[0] ?? null) ? null : Math.floor(toNum(args[0] ?? 0));
        case "CEIL":
          return isEmptyVal(args[0] ?? null) ? null : Math.ceil(toNum(args[0] ?? 0));
        case "ABS":
          return isEmptyVal(args[0] ?? null) ? null : Math.abs(toNum(args[0] ?? 0));
        case "SQRT": {
          if (isEmptyVal(args[0] ?? null)) return null;
          const n = toNum(args[0] ?? 0);
          return n < 0 ? null : Math.sqrt(n);
        }
        case "POW": {
          if (isEmptyVal(args[0] ?? null) || isEmptyVal(args[1] ?? null)) return null;
          return Math.pow(toNum(args[0] ?? 0), toNum(args[1] ?? 0));
        }
        case "CLAMP": {
          if (isEmptyVal(args[0] ?? null)) return null;
          const n = toNum(args[0] ?? 0);
          const lo = toNum(args[1] ?? 0);
          const hi = toNum(args[2] ?? 0);
          return Math.min(Math.max(n, Math.min(lo, hi)), Math.max(lo, hi));
        }
        case "MIN": {
          const nums = args.filter((a) => !isEmptyVal(a)).map(toNum);
          return nums.length === 0 ? null : Math.min(...nums);
        }
        case "MAX": {
          const nums = args.filter((a) => !isEmptyVal(a)).map(toNum);
          return nums.length === 0 ? null : Math.max(...nums);
        }
        case "TODAY":
          return formatYMD(now);
        case "NOW":
          return now.toISOString();
        case "YEAR": {
          const d = parseDate(args[0] ?? null);
          return d ? d.getFullYear() : null;
        }
        case "MONTH": {
          const d = parseDate(args[0] ?? null);
          return d ? d.getMonth() + 1 : null;
        }
        case "DAY": {
          const d = parseDate(args[0] ?? null);
          return d ? d.getDate() : null;
        }
        case "WEEKDAY": {
          const d = parseDate(args[0] ?? null);
          if (!d) return null;
          return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getDay()];
        }
        case "AGE": {
          const dob = parseDate(args[0] ?? null);
          const asOf = args.length >= 2 ? parseDate(args[1] ?? null) : now;
          if (!dob || !asOf) return null;
          return calcCalendarYearsDiff(dob, asOf);
        }
        case "DAYS_BETWEEN": {
          const d1 = parseDate(args[0] ?? null);
          const d2 = parseDate(args[1] ?? null);
          if (!d1 || !d2) return null;
          return calcCalendarDaysDiff(d1, d2);
        }
        case "DATE_DIFF": {
          const d1 = parseDate(args[0] ?? null);
          const d2 = parseDate(args[1] ?? null);
          if (!d1 || !d2) return null;
          const unit = toStr(args[2] ?? "days").trim().toLowerCase();
          if (unit === "year" || unit === "years") return calcCalendarYearsDiff(d1, d2);
          if (unit === "month" || unit === "months") return calcCalendarMonthsDiff(d1, d2);
          if (unit === "hour" || unit === "hours") {
            return Math.round(((d2.getTime() - d1.getTime()) / 3_600_000) * 100) / 100;
          }
          if (unit === "minute" || unit === "minutes") {
            return Math.round((d2.getTime() - d1.getTime()) / 60_000);
          }
          return calcCalendarDaysDiff(d1, d2);
        }
        case "DATE_ADD": {
          const d = parseDate(args[0] ?? null);
          if (!d) return null;
          const amount = Math.round(toNum(args[1] ?? 0));
          const unit = toStr(args[2] ?? "days").trim().toLowerCase();
          const next = new Date(d.getTime());
          if (unit === "year" || unit === "years") {
            next.setFullYear(next.getFullYear() + amount);
          } else if (unit === "month" || unit === "months") {
            next.setMonth(next.getMonth() + amount);
          } else {
            next.setDate(next.getDate() + amount);
          }
          return formatYMD(next);
        }
        default:
          throw new Error(`Unknown function '${fn}()'.`);
      }
    }
  }
}

export function hasFormula(field: Field): boolean {
  if (field.type === "formula") return true;
  const expr = parseFieldOptions(field.options).formula;
  return typeof expr === "string" && expr.trim().length > 0;
}

export function getFormulaExpression(field: Field): string {
  return parseFieldOptions(field.options).formula ?? "";
}

const FUNCTION_SPECS: Record<string, { min: number; max?: number }> = {
  IF: { min: 2, max: 3 },
  IFS: { min: 2 },
  SWITCH: { min: 3 },
  AND: { min: 1 },
  OR: { min: 1 },
  NOT: { min: 1, max: 1 },
  IS_EMPTY: { min: 1, max: 1 },
  COALESCE: { min: 1 },
  CONCAT: { min: 1 },
  TEXT: { min: 1, max: 1 },
  LOWER: { min: 1, max: 1 },
  UPPER: { min: 1, max: 1 },
  TRIM: { min: 1, max: 1 },
  LEN: { min: 1, max: 1 },
  CONTAINS: { min: 2, max: 2 },
  HAS: { min: 2, max: 2 },
  COUNT_ITEMS: { min: 1, max: 1 },
  STARTS_WITH: { min: 2, max: 2 },
  ENDS_WITH: { min: 2, max: 2 },
  LEFT: { min: 2, max: 2 },
  RIGHT: { min: 2, max: 2 },
  SUBSTRING: { min: 2, max: 3 },
  REPLACE: { min: 3, max: 3 },
  SPLIT_GET: { min: 3, max: 3 },
  ROUND: { min: 1, max: 2 },
  FLOOR: { min: 1, max: 1 },
  CEIL: { min: 1, max: 1 },
  ABS: { min: 1, max: 1 },
  SQRT: { min: 1, max: 1 },
  POW: { min: 2, max: 2 },
  CLAMP: { min: 3, max: 3 },
  MIN: { min: 1 },
  MAX: { min: 1 },
  TODAY: { min: 0, max: 0 },
  NOW: { min: 0, max: 0 },
  YEAR: { min: 1, max: 1 },
  MONTH: { min: 1, max: 1 },
  DAY: { min: 1, max: 1 },
  WEEKDAY: { min: 1, max: 1 },
  AGE: { min: 1, max: 2 },
  DAYS_BETWEEN: { min: 2, max: 2 },
  DATE_DIFF: { min: 2, max: 3 },
  DATE_ADD: { min: 2, max: 3 },
};

function collectAstRefsAndValidateCalls(
  node: ExprNode,
  refs: Set<string>
): void {
  switch (node.kind) {
    case "literal":
      return;
    case "field":
      refs.add(node.ref);
      return;
    case "unary":
      collectAstRefsAndValidateCalls(node.arg, refs);
      return;
    case "binary":
      collectAstRefsAndValidateCalls(node.left, refs);
      collectAstRefsAndValidateCalls(node.right, refs);
      return;
    case "call": {
      const spec = FUNCTION_SPECS[node.name];
      if (!spec) {
        throw new Error(`Unknown function '${node.name}()'.`);
      }
      if (node.args.length < spec.min) {
        throw new Error(
          `${node.name}() expects at least ${spec.min} argument${spec.min === 1 ? "" : "s"}.`
        );
      }
      if (spec.max !== undefined && node.args.length > spec.max) {
        throw new Error(
          `${node.name}() expects at most ${spec.max} argument${spec.max === 1 ? "" : "s"}.`
        );
      }
      for (const arg of node.args) {
        collectAstRefsAndValidateCalls(arg, refs);
      }
    }
  }
}

function hasCycleToTarget(
  fieldKey: string,
  targetKey: string,
  fields: Field[],
  seen: Set<string>
): boolean {
  if (fieldKey === targetKey) return true;
  if (seen.has(fieldKey)) return false;
  seen.add(fieldKey);

  const field = fields.find((f) => f.key === fieldKey);
  if (!field || !hasFormula(field)) return false;
  const expr = getFormulaExpression(field);
  if (!expr.trim()) return false;

  try {
    const ast = parseExpression(tokenize(expr));
    const refs = new Set<string>();
    collectAstRefsAndValidateCalls(ast, refs);
    for (const ref of refs) {
      const resolved = resolveField(fields, ref);
      if (resolved && hasCycleToTarget(resolved.key, targetKey, fields, seen)) {
        return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

export function validateFormula(
  expr: string,
  fields: Field[],
  currentFieldKey?: string
): { ok: true } | { ok: false; error: string } {
  if (!expr.trim()) {
    return { ok: false, error: "Formula expression cannot be empty." };
  }
  try {
    const tokens = tokenize(expr);
    const ast = parseExpression(tokens);
    const refs = new Set<string>();
    collectAstRefsAndValidateCalls(ast, refs);

    for (const ref of refs) {
      const resolved = resolveField(fields, ref);
      if (!resolved) {
        return { ok: false, error: `Unknown field '{${ref}}'.` };
      }
      if (currentFieldKey && resolved.key === currentFieldKey) {
        return {
          ok: false,
          error: "A formula field cannot reference itself.",
        };
      }
      if (
        currentFieldKey &&
        hasFormula(resolved) &&
        hasCycleToTarget(resolved.key, currentFieldKey, fields, new Set())
      ) {
        return {
          ok: false,
          error: `Circular reference: '{${resolved.name}}' already depends on this column.`,
        };
      }
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function evaluateFormula(
  expr: string,
  fields: Field[],
  data: RecordData,
  now = new Date(),
  visited = new Set<string>()
): { value: FieldValue; error?: string } {
  if (!expr.trim()) return { value: null };
  try {
    const tokens = tokenize(expr);
    const ast = parseExpression(tokens);
    const value = evalNode(ast, fields, data, now, visited);
    return { value };
  } catch (err) {
    return {
      value: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function enrichRecordDataWithFormulas(
  fields: Field[],
  rawData: RecordData,
  now = new Date()
): RecordData {
  const formulaFields = fields.filter(hasFormula);
  if (formulaFields.length === 0) return rawData;

  const out: RecordData = { ...rawData };
  for (const ff of formulaFields) {
    const expr = getFormulaExpression(ff);
    if (!expr.trim()) {
      out[ff.key] = null;
      continue;
    }
    const visited = new Set<string>([ff.key]);
    const res = evaluateFormula(expr, fields, out, now, visited);
    out[ff.key] = res.error ? `#ERR: ${res.error}` : res.value;
  }
  return out;
}

export const FORMULA_FUNCTIONS_HELP = [
  "IF(cond, a, b)",
  "IFS(c1, v1, c2, v2, else)",
  "SWITCH(x, k1, v1, ..., def)",
  "AGE(dob)",
  "DATE_DIFF(d1, d2, unit)",
  "DATE_ADD(d, n, unit)",
  "YEAR / MONTH / DAY",
  "TODAY() / NOW()",
  "ROUND(n, d)",
  "POW / SQRT / CLAMP",
  "MIN / MAX / ABS",
  "CONCAT / SPLIT_GET / TEXT",
  "HAS(list, item) / CONTAINS",
  "IS_EMPTY / COALESCE",
];
