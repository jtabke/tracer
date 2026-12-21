import type { Fields, SchemaObject } from "../../src/core/model.ts";
import { propertyUpdate } from "./property-update.ts";
import type { Operation } from "../../src/application/commands.ts";
import type { WorkspaceEntity } from "./workspace-snapshot.ts";
import { proposedFields, type Changes } from "./authoring-fields.ts";

export const TABLE_ROWS = 50;
export type TableDraft = {
  id: string;
  key: string;
  type: string;
  schemaVersion: number;
  changes: Changes;
  error?: string;
} & ({ kind: "create" } | { kind: "edit"; field: string; version: number; fields: Fields });

export function tableOperation(schema: SchemaObject, draft: TableDraft): Operation {
  if (schema.version !== draft.schemaVersion || !Object.hasOwn(schema.entityTypes, draft.type))
    throw new Error(
      "The model changed. Cancel and reopen this edit after reviewing the new model.",
    );
  const definitions = schema.entityTypes[draft.type].fields;
  if (draft.kind === "create") {
    const key = draft.key.trim();
    if (!key) throw new Error("Enter an identifier.");
    return {
      op: "entity.create",
      id: draft.id,
      input: { key, type: draft.type, fields: proposedFields(definitions, draft.changes) },
    };
  }
  return propertyUpdate(draft, proposedFields(definitions, draft.changes, draft.fields));
}

export function displayValue(value: Fields[string] | undefined) {
  return typeof value === "string" ? value : (JSON.stringify(value) ?? "");
}

// Page membership is independent of the graph window and of visible columns.
export function collectionRows(
  records: ReadonlyMap<string, WorkspaceEntity>,
  type: string,
  ids: string[] | undefined,
  query: string,
) {
  const all = [...records.values()].filter((item) => item.type === type);
  const byId = new Map(all.map((item) => [item.id, item]));
  const page = ids ? ids.flatMap((id) => byId.get(id) ?? []) : all;
  const term = query.trim().toLowerCase();
  const matches = term
    ? page.filter((item) =>
        [item.key, ...Object.values(item.fields)].some((value) =>
          displayValue(value).toLowerCase().includes(term),
        ),
      )
    : page;
  return { matches, byId };
}

export function tableDestination(
  row: number,
  col: number,
  key: string,
  shift: boolean,
  width: number,
  height: number,
) {
  if (key === "Tab") {
    const index = row * width + col + (shift ? -1 : 1);
    if (index < 0 || index >= width * height) return;
    return { row: Math.floor(index / width), col: index % width };
  }
  switch (key) {
    case "ArrowUp":
      return { row: Math.max(0, row - 1), col };
    case "ArrowDown":
      return { row: Math.min(height - 1, row + 1), col };
    case "ArrowLeft":
      return { row, col: Math.max(0, col - 1) };
    case "ArrowRight":
      return { row, col: Math.min(width - 1, col + 1) };
    case "Home":
      return { row, col: 0 };
    case "End":
      return { row, col: width - 1 };
  }
}
