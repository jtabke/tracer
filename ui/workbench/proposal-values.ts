import { canonical } from "../../src/core/evidence.ts";
import type { Fields } from "../../src/core/model.ts";
import { escapeHtml as e } from "./html.ts";
import { changedText } from "./authoring-policy.ts";
export function show(fields: Fields, field: string) {
  if (!Object.hasOwn(fields, field)) return "Not set";
  const value = fields[field];
  if (typeof value !== "string") return canonical(value);
  return value.trim() && value !== "Not set" && !value.startsWith('"')
    ? value
    : JSON.stringify(value);
}
export function highlighted(value: ReturnType<typeof changedText>["before"]) {
  const { prefix, change, suffix } = value;
  return e(prefix) + (change ? `<mark>${e(change)}</mark>` : "") + e(suffix);
}
