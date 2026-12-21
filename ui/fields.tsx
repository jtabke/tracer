import type { Field } from "../src/core/model.ts";
export { label } from "./entity-label.ts";
export { applyDraft, draftFields, fieldsFrom } from "./field-values.ts";
export function FieldControl({
  field,
  value,
  onChange,
  name,
  disabled,
  multiline = false,
}: {
  field: Field;
  value: string;
  onChange(value: string): void;
  name: string;
  disabled?: boolean;
  multiline?: boolean;
}) {
  if ((field.type === "string" || field.type === "json") && multiline)
    return (
      <textarea
        aria-label={name}
        rows={3}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
      />
    );
  return field.type === "boolean" ? (
    <select
      aria-label={name}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      disabled={disabled}
    >
      <option value="">Not set</option>
      <option value="true">True</option>
      <option value="false">False</option>
    </select>
  ) : (
    <input
      aria-label={name}
      type={field.type === "number" ? "number" : "text"}
      step={field.type === "number" ? "any" : undefined}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      disabled={disabled}
    />
  );
}
