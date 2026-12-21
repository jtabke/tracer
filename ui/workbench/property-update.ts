import type { Operation } from "../../src/application/commands.ts";
import type { Entity, Fields } from "../../src/core/model.ts";
import { canonical } from "../../src/core/evidence.ts";
type Update = Extract<Operation, { op: "entity.update" }>;
function stored(fields: Fields, name: string) {
  return Object.hasOwn(fields, name) ? canonical(fields[name]) : undefined;
}
export function changedProperties(before: Fields, after: Fields) {
  const names = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...names].filter((name) => stored(before, name) !== stored(after, name));
}
export function propertyUpdate(record: Pick<Entity, "id" | "version">, fields: Fields): Update {
  return { op: "entity.update", id: record.id, expectedVersion: record.version, input: { fields } };
}
