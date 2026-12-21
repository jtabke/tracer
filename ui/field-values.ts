import type { Field, Fields, Json, SchemaObject } from "../src/core/model.ts";
import { draftValue } from "./draft-values.ts";
const raw = (value: Json | undefined, field: Field) =>
  value === undefined ? "" : field.type === "string" ? String(value) : JSON.stringify(value);
function parse(value: string, field: Field): Json | undefined {
  if (field.type === "string") return value;
  if (!value.trim()) return undefined;
  if (field.type === "boolean") return value === "true";
  if (field.type === "number") {
    const number = Number(value);
    if (!Number.isFinite(number)) throw new Error("Enter a finite number");
    return number;
  }
  return JSON.parse(value) as Json;
}
function setField(fields: Fields, name: string, value: Json | undefined) {
  const result = { ...fields };
  if (value === undefined) delete result[name];
  else
    Object.defineProperty(result, name, {
      value,
      enumerable: true,
      configurable: true,
      writable: true,
    });
  return result;
}
export function draftFields(fields: Fields, definitions: Record<string, Field>) {
  return Object.fromEntries(
    Object.entries(definitions).map(([name, field]) => [
      name,
      raw(Object.hasOwn(fields, name) ? fields[name] : undefined, field),
    ]),
  );
}
export function applyDraft(
  fields: Fields,
  definitions: Record<string, Field>,
  values: Record<string, string>,
  dirty: string[],
) {
  return dirty.reduce(
    (next, name) => {
      try {
        return setField(next, name, parse(draftValue(values, name), definitions[name]));
      } catch (error) {
        if (error instanceof SyntaxError) throw new Error(`Enter valid JSON for ${name}.`);
        throw error;
      }
    },
    { ...fields },
  );
}
export function fieldsFrom(
  values: Record<string, string>,
  definitions: SchemaObject["entityTypes"][string]["fields"],
  options: { keepEmptyRequiredStrings?: boolean } = {},
) {
  let fields: Fields = {};
  for (const [name, field] of Object.entries(definitions)) {
    const value = draftValue(values, name);
    const requiredString = field.required && field.type === "string";
    if (value !== "" || (options.keepEmptyRequiredStrings && requiredString))
      fields = setField(fields, name, parse(value, field));
  }
  return fields;
}
