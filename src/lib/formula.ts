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
      if (field.type === "formula") {
        if (visited.has(field.key)) {
          throw new Error(`Circular formula reference involving '${field.name}'.`);
        }
        const expr = parseFieldOptions(field.options).formula ?? "";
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
          return toStr(l) === toStr(r) && isEmptyVal(l) === isEmptyVal(r);
        case "!=":
          return !(toStr(l) === toStr(r) && isEmptyVal(l) === isEmptyVal(r));
        case "<":
          return typeof l === "string" && typeof r === "string"
            ? l < r
            : toNum(l) < toNum(r);
        case "<=":
          return typeof l === "string" && typeof r === "string"
            ? l <= r
            : toNum(l) <= toNum(r);
        case ">":
          return typeof l === "string" && typeof r === "string"
            ? l > r
            : toNum(l) > toNum(r);
        case ">=":
          return typeof l === "string" && typeof r === "string"
            ? l >= r
            : toNum(l) >= toNum(r);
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
        case "LOWER":
          return toStr(args[0] ?? "").toLowerCase();
        case "UPPER":
          return toStr(args[0] ?? "").toUpperCase();
        case "TRIM":
          return toStr(args[0] ?? "").trim();
        case "LEN":
          return Array.isArray(args[0]) ? args[0].length : toStr(args[0] ?? "").length;
        case "CONTAINS":
          return toStr(args[0] ?? "")
            .toLowerCase()
            .includes(toStr(args[1] ?? "").toLowerCase());
        case "LEFT":
          return toStr(args[0] ?? "").slice(0, Math.max(0, toNum(args[1] ?? 0)));
        case "RIGHT": {
          const s = toStr(args[0] ?? "");
          const n = Math.max(0, toNum(args[1] ?? 0));
          return n === 0 ? "" : s.slice(-n);
        }
        case "REPLACE":
          return toStr(args[0] ?? "").split(toStr(args[1] ?? "")).join(toStr(args[2] ?? ""));
        case "ROUND": {
          const factor = 10 ** Math.max(0, Math.round(toNum(args[1] ?? 0)));
          return Math.round(toNum(args[0] ?? 0) * factor) / factor;
        }
        case "FLOOR":
          return Math.floor(toNum(args[0] ?? 0));
        case "CEIL":
          return Math.ceil(toNum(args[0] ?? 0));
        case "ABS":
          return Math.abs(toNum(args[0] ?? 0));
        case "MIN":
          return args.length === 0 ? null : Math.min(...args.map(toNum));
        case "MAX":
          return args.length === 0 ? null : Math.max(...args.map(toNum));
        case "TODAY":
          return formatYMD(now);
        case "NOW":
          return now.toISOString();
        case "DAYS_BETWEEN": {
          const d1 = parseDate(args[0] ?? null);
          const d2 = parseDate(args[1] ?? null);
          if (!d1 || !d2) return null;
          const msPerDay = 86_400_000;
          return Math.round((d2.getTime() - d1.getTime()) / msPerDay);
        }
        case "DATE_ADD": {
          const d = parseDate(args[0] ?? null);
          if (!d) return null;
          const next = new Date(d.getTime());
          next.setDate(next.getDate() + Math.round(toNum(args[1] ?? 0)));
          return formatYMD(next);
        }
        default:
          throw new Error(`Unknown function '${fn}()'.`);
      }
    }
  }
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
    parseExpression(tokens);
    // Check field references exist & no self-reference
    for (const t of tokens) {
      if (t.type === "field") {
        const resolved = resolveField(fields, t.ref);
        if (!resolved) {
          return { ok: false, error: `Unknown field '{${t.ref}}'.` };
        }
        if (currentFieldKey && resolved.key === currentFieldKey) {
          return {
            ok: false,
            error: "A formula field cannot reference itself.",
          };
        }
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
  const formulaFields = fields.filter((f) => f.type === "formula");
  if (formulaFields.length === 0) return rawData;

  const out: RecordData = { ...rawData };
  for (const ff of formulaFields) {
    const expr = parseFieldOptions(ff.options).formula ?? "";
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
  "AND / OR / NOT",
  "IS_EMPTY(x)",
  "COALESCE(a, b)",
  "CONCAT(a, b)",
  "LOWER / UPPER / TRIM",
  "CONTAINS(text, sub)",
  "ROUND(n, d)",
  "MIN / MAX / ABS",
  "TODAY() / NOW()",
  "DAYS_BETWEEN(d1, d2)",
  "DATE_ADD(d, days)",
];
