import type { Schema } from "../../src/core/model.ts";
export function saveShortcut(event: KeyboardEvent) {
  return !event.isComposing && event.key === "Enter" && (event.metaKey || event.ctrlKey);
}
export function requiredField(
  schema: Schema,
  kind: "entityTypes" | "relationshipTypes",
  type: string,
  field: string,
) {
  return Boolean(schema[kind]?.[type]?.fields?.[field]?.required);
}
function fallbackPrefix(type: string) {
  const letters = type
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map((word) => word[0])
    .join("")
    .toUpperCase();
  return `${letters || "REC"}-`;
}
type PrefixStats = { count: number; max: number; pad: number };
function collectPrefixStats(records: Map<string, { key: string; type: string }>, type: string) {
  const stats = new Map<string, PrefixStats>();
  for (const record of records.values()) {
    if (record.type !== type) continue;
    const match = /^(.*?)(\d+)$/.exec(record.key);
    if (!match) continue;
    const value = Number(match[2]);
    if (!Number.isSafeInteger(value)) continue;
    const entry = stats.get(match[1]) ?? { count: 0, max: 0, pad: 2 };
    entry.count++;
    entry.max = Math.max(entry.max, value);
    if (match[2].startsWith("0")) entry.pad = Math.max(entry.pad, match[2].length);
    stats.set(match[1], entry);
  }
  return stats;
}
function pickPrefix(records: Map<string, { key: string; type: string }>, type: string) {
  let bestPrefix = "";
  let best: PrefixStats = { count: 0, max: -1, pad: 2 };
  for (const [prefix, entry] of collectPrefixStats(records, type)) {
    if (entry.count > best.count || (entry.count === best.count && entry.max > best.max)) {
      bestPrefix = prefix;
      best = entry;
    }
  }
  return bestPrefix
    ? { prefix: bestPrefix, pad: best.pad }
    : { prefix: fallbackPrefix(type), pad: 2 };
}
export function suggestedKey(records: Map<string, { key: string; type: string }>, type: string) {
  const { prefix, pad } = pickPrefix(records, type);
  const existing = new Set<string>();
  let next = 1;
  let width = pad;
  for (const record of records.values()) {
    existing.add(record.key.toLowerCase());
    if (!record.key.startsWith(prefix)) continue;
    const suffix = record.key.slice(prefix.length);
    if (!/^\d+$/.test(suffix)) continue;
    const value = Number(suffix);
    if (Number.isSafeInteger(value) && value < Number.MAX_SAFE_INTEGER - 1)
      next = Math.max(next, value + 1);
    if (suffix.startsWith("0")) width = Math.max(width, suffix.length);
  }
  let candidate = `${prefix}${String(next).padStart(width, "0")}`;
  while (existing.has(candidate.toLowerCase()) && next < Number.MAX_SAFE_INTEGER - 1) {
    next++;
    candidate = `${prefix}${String(next).padStart(width, "0")}`;
  }
  return candidate;
}
// Highlight literal text edits; this does not infer engineering field semantics.
export function changedText(before: unknown, after: unknown) {
  const a = String(before ?? ""),
    b = String(after ?? "");
  let start = 0,
    end = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  while (
    end < a.length - start &&
    end < b.length - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  )
    end++;
  // Keep complete words/numbers around the edit, including units such as °C.
  while (start > 0 && /[\p{L}\p{N}]/u.test(a[start - 1]) && /[\p{L}\p{N}]/u.test(a[start] ?? ""))
    start--;
  while (
    end > 0 &&
    /[\p{L}\p{N}]/u.test(a[a.length - end - 1] ?? "") &&
    /[\p{L}\p{N}]/u.test(a[a.length - end] ?? "")
  )
    end--;
  return {
    before: {
      prefix: a.slice(0, start),
      change: a.slice(start, a.length - end),
      suffix: end ? a.slice(-end) : "",
    },
    after: {
      prefix: b.slice(0, start),
      change: b.slice(start, b.length - end),
      suffix: end ? b.slice(-end) : "",
    },
  };
}
