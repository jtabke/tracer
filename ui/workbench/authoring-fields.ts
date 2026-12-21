import type { Field, Fields, TypeDefinition } from "../../src/core/model.ts";
import { applyDraft, draftFields } from "../field-values.ts";
import { escapeHtml as esc } from "./html.ts";
import { titleCase } from "./presentation.ts";

export function describeFields(fields: Fields) {
  return Object.entries(fields)
    .map(
      ([name, value]) =>
        `<dt>${esc(titleCase(name))}</dt><dd>${esc(typeof value === "string" ? value : JSON.stringify(value))}</dd>`,
    )
    .join("");
}
export type Changes = Record<string, string>;
type Definitions = TypeDefinition["fields"];
export function primaryField(definitions: Definitions) {
  const entries = Object.entries(definitions);
  return (entries.find(([name, field]) => name === "title" && field.type === "string") ??
    entries.find(([, field]) => field.required && field.type === "string") ??
    entries.find(([, field]) => field.required) ??
    entries[0])?.[0];
}

// Keep the established engineering annotation pair, not similarly named fields of other types.
export function linkDefaults(definitions: Definitions, sourceVersion: number): Fields {
  return definitions.source_version?.type === "number" && definitions.review?.type === "string"
    ? { source_version: sourceVersion, review: "Not reviewed" }
    : {};
}

function normalizedValue(name: string, field: Field, raw: string) {
  return field.type === "string" && ["title", "statement", "scope"].includes(name)
    ? raw.trim()
    : raw;
}

export function proposedFields(
  definitions: Definitions,
  changes: Changes,
  captured: Fields = {},
): Fields {
  const values: Changes = Object.create(null);
  for (const [name, field] of Object.entries(definitions)) {
    if (!Object.hasOwn(changes, name)) {
      if (field.required && !Object.hasOwn(captured, name))
        throw new Error(`Required field: ${name}`);
      continue;
    }
    const raw = changes[name];
    if (field.required && !raw.trim()) throw new Error(`Required field: ${name}`);
    if (!raw && !Object.hasOwn(captured, name)) continue;
    values[name] = normalizedValue(name, field, raw);
  }
  return applyDraft(captured, definitions, values, Object.keys(values));
}

function fieldInput(field: Field, value: string, attrs: string, multiline: boolean) {
  let input: string;
  if (field.type === "boolean")
    input = `<select ${attrs}>${["", "true", "false"].map((v) => `<option value="${v}" ${value === v ? "selected" : ""}>${v ? titleCase(v) : "Not set"}</option>`).join("")}</select>`;
  else if (
    field.type === "json" ||
    (field.type === "string" && (multiline || value.includes("\n")))
  )
    input = `<textarea ${attrs}>\n${esc(value)}</textarea>`;
  else
    input = `<input ${attrs} ${field.type === "number" ? 'type="number" step="any"' : ""} value="${esc(value)}">`;
  return input;
}

export function fieldControls(
  definitions: Definitions,
  changes: Changes,
  options: {
    captured?: Fields;
    link?: boolean;
    dialog?: boolean;
    show?: (name: string, field: Field) => boolean;
  } = {},
) {
  const values = { ...draftFields(options.captured ?? {}, definitions), ...changes };
  const primary = primaryField(definitions);
  return Object.entries(definitions)
    .filter(([name, field]) => !options.show || options.show(name, field))
    .sort(([a], [b]) => Number(b === primary) - Number(a === primary))
    .map(([name, field]) => {
      const value = values[name];
      const scope = options.link && name === "scope";
      const label =
        scope && !options.dialog
          ? "Relationship scope"
          : titleCase(name).replace(/^./, (c) => c.toUpperCase());
      // Namespace model keys so fields such as 'key', 'type' and 'submit' never shadow form controls.
      const control =
        scope || (!options.link && (name === "title" || name === "statement"))
          ? name
          : `${options.link ? "link" : "field"}:${name}`;
      const attrs = `name="${esc(control)}" data-${options.link ? "link" : "record"}-field="${esc(name)}" ${field.required ? "required" : ""}`;
      const input = fieldInput(
        field,
        value,
        attrs,
        name === "statement" || Boolean(scope && options.dialog),
      );
      return `<label>${esc(label)}${field.type === "json" ? " (JSON)" : ""}${field.required ? " · Required" : ""}${input}</label>`;
    })
    .join("");
}
