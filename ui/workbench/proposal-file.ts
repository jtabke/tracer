import {
  ensure,
  json,
  record,
  knownProperties,
  validateFields,
  type Entity,
  type Fields,
} from "../../src/core/model.ts";
import { canonical } from "../../src/core/evidence.ts";
import type { WorkspaceData } from "./workspace-session.ts";
import { checkGroup, type Item } from "./proposal-group.ts";
import { download } from "../download.ts";

const format = "tracer-property-draft-v1";
export const fileLimit = 2 * 1024 * 1024;
function identity(data: WorkspaceData) {
  const revision = data.snapshotReference.revision;
  const head = data.changesets.find((row) => row.projectRevision === revision);
  ensure(
    head && data.changesets[0],
    "validation",
    "Project identity unavailable. Refresh the project.",
  );
  return { project: data.changesets[0].id, head: head.id, revision, schema: data.schema.version };
}
function patch({ record, fields, proposal }: Item) {
  return {
    id: record.id,
    version: record.version,
    changes: fields.map((name) =>
      Object.hasOwn(proposal, name) ? { name, value: proposal[name] } : { name },
    ),
  };
}
export function serializeDraft(data: WorkspaceData, items: Item[]) {
  checkGroup(items);
  const content = JSON.stringify({ format, ...identity(data), edits: items.map(patch) });
  ensure(
    new TextEncoder().encode(content).length <= fileLimit,
    "validation",
    "Draft file exceeds 2 MiB.",
  );
  return content;
}
export function downloadDraft(data: WorkspaceData, items: Item[], error: HTMLElement) {
  try {
    if (
      !window.confirm(
        "Download a plain-text draft containing proposed values and record IDs? Store it privately. This does not save records.",
      )
    )
      return;
    download(serializeDraft(data, items), "tracer-draft.json");
  } catch (reason) {
    error.textContent = reason instanceof Error ? reason.message : String(reason);
  }
}
function change(value: unknown) {
  ensure(record(value), "validation", "Invalid property change.");
  knownProperties(value, ["name", "value"]);
  const name = value.name;
  ensure(typeof name === "string" && name.length > 0, "validation", "Missing property name.");
  return { name, value: value.value };
}
function edit(value: unknown) {
  ensure(record(value), "validation", "Invalid draft record.");
  knownProperties(value, ["id", "version", "changes"]);
  const { id, version, changes } = value;
  ensure(typeof id === "string" && id.length > 0, "validation", "Missing record identity.");
  ensure(
    typeof version === "number" && Number.isSafeInteger(version) && version > 0,
    "validation",
    "Invalid record version.",
  );
  ensure(
    Array.isArray(changes) && changes.length > 0 && changes.length <= 500,
    "validation",
    "Expected 1–500 property changes.",
  );
  const entries = changes.map(change);
  const fields = entries.map((entry) => entry.name);
  ensure(new Set(fields).size === fields.length, "validation", "Repeated draft property.");
  return { record: { id, version }, fields, entries };
}
export function parseDraft(data: WorkspaceData, text: string) {
  const file: unknown = JSON.parse(text);
  ensure(
    record(file) && file.format === format && json(file),
    "validation",
    "Choose a Tracer property draft.",
  );
  knownProperties(file, ["format", "project", "head", "revision", "schema", "edits"]);
  for (const [name, value] of Object.entries(identity(data)))
    ensure(
      file[name] === value,
      "conflict",
      "Draft belongs to a different project or revision. No changes applied.",
    );
  ensure(
    Array.isArray(file.edits) && file.edits.length > 0 && file.edits.length <= 51,
    "validation",
    "Expected 1–51 draft records.",
  );
  const edits = file.edits.map(edit);
  ensure(
    new Set(edits.map((row) => row.record.id)).size === edits.length,
    "validation",
    "Repeated draft record.",
  );
  ensure(edits.flatMap((row) => row.fields).length <= 500, "validation", "Too many differences.");
  return edits;
}
export function restoreItem(
  data: WorkspaceData,
  edit: ReturnType<typeof parseDraft>[number],
  record: Entity,
): Item {
  ensure("id" in data.schema, "validation", "Model unavailable.");
  ensure(
    edit.record.id === record.id && edit.record.version === record.version,
    "conflict",
    "Draft record changed.",
  );
  const definition = data.schema.entityTypes[record.type];
  const proposal: Fields = { ...record.fields };
  for (const { name, value } of edit.entries) {
    ensure(Object.hasOwn(definition.fields, name), "validation", "Unknown draft property.");
    const before = Object.hasOwn(record.fields, name) ? record.fields[name] : undefined;
    ensure(
      canonical(before) !== canonical(value),
      "validation",
      "Draft contains an unchanged property.",
    );
    if (value === undefined) delete proposal[name];
    else
      Object.defineProperty(proposal, name, {
        value,
        enumerable: true,
        writable: true,
        configurable: true,
      });
  }
  validateFields(definition, proposal);
  return { record, fields: edit.fields, proposal };
}
