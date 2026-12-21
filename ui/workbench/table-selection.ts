import type { Entity, SchemaObject } from "../../src/core/model.ts";
import { canonical } from "../../src/core/evidence.ts";
import { read } from "../api.ts";
import {
  fieldControls,
  linkDefaults,
  primaryField,
  proposedFields,
  type Changes,
} from "./authoring-fields.ts";
import type { EditingContext } from "./editing-context.ts";
import { escapeHtml as e } from "./html.ts";
import { titleCase, typeName } from "./presentation.ts";
import type { PropertyEditor } from "./property-edits.ts";
import { changedProperties } from "./property-update.ts";
import type { Item } from "./proposal-group.ts";
import { reviewGroup } from "./proposal-review.ts";
import {
  allowedEndpointTypes,
  connectionOperation,
  type LinkContext,
} from "./table-link-editor.ts";
import type { Direction } from "./table-links.ts";
import { displayValue } from "./table-model.ts";
import type { TableView } from "./table-renderer.ts";
import type { WorkspaceData } from "./workspace-session.ts";
import type { WorkspaceEntity } from "./workspace-snapshot.ts";

export type SelectionContext = LinkContext &
  Pick<EditingContext, "dialog" | "commit" | "render" | "notify"> & {
    properties: PropertyEditor;
    data(): WorkspaceData;
    historical(): boolean;
  };

type RelationOption = { type: string; direction: Direction; label: string };

export function compatibleRelations(schema: SchemaObject, recordType: string): RelationOption[] {
  const options: RelationOption[] = [];
  for (const [type, def] of Object.entries(schema.relationshipTypes)) {
    if (def.reference) continue;
    if (!def.target || def.target.includes(recordType))
      options.push({
        type,
        direction: "incoming",
        label: `← ${titleCase(type)} (incoming)`,
      });
    if (!def.source || def.source.includes(recordType))
      options.push({
        type,
        direction: "outgoing",
        label: `→ ${titleCase(type)} (outgoing)`,
      });
  }
  return options;
}

export function selectionBar(view: TableView, selectedCount: number) {
  if (!selectedCount || view.historical || view.draft) return "";
  const disabled = view.locked || view.saving ? "disabled" : "";
  const hasFields = view.order.length > 0;
  const hasRelations = compatibleRelations(view.schema, view.type).length > 0;
  return `<div class="records-selection-bar" role="region" aria-label="Selected records actions"><strong>${selectedCount} selected</strong>${hasFields ? `<button type="button" data-bulk="field" ${disabled}>Set field…</button>` : ""}${hasRelations ? `<button type="button" data-bulk="connect" ${disabled}>Connect…</button>` : ""}${selectedCount >= 2 ? `<button type="button" data-bulk="compare">Compare</button>` : ""}<button type="button" data-bulk="clear">Clear</button></div>`;
}

function defaultBulkField(fields: string[]) {
  return (
    fields.find((name) => name === "owner" || name === "status") ??
    fields.find((name) => name !== "title" && name !== "statement") ??
    fields[0]
  );
}

function buildBulkItems(
  context: SelectionContext,
  view: TableView,
  rows: WorkspaceEntity[],
  field: string,
  raw: string,
): Item[] {
  const definition = view.schema.entityTypes[view.type].fields[field];
  const items: Item[] = [];
  for (const record of rows) {
    const reason = context.properties.conflict(record.id, false);
    if (reason) throw new Error(reason);
    const proposal = proposedFields({ [field]: definition }, { [field]: raw }, record.fields);
    const fields = changedProperties(record.fields, proposal);
    if (fields.length) items.push({ record, proposal, fields });
  }
  return items;
}

function pluralRecords(count: number) {
  return `${count} ${count === 1 ? "record" : "records"}`;
}

function selectedKeysSummary(rows: WorkspaceEntity[]) {
  return `<p>Records: ${rows.map((r) => e(r.key)).join(", ")}</p>`;
}

function openBulkField(
  context: SelectionContext,
  view: TableView,
  rows: WorkspaceEntity[],
  clear: () => void,
) {
  const definitions = view.schema.entityTypes[view.type].fields;
  const fields = view.order.filter((name) => Object.hasOwn(definitions, name));
  if (!fields.length) return;
  const initialField = defaultBulkField(fields);
  const options = fields
    .map(
      (name) =>
        `<option value="${e(name)}" ${name === initialField ? "selected" : ""}>${e(titleCase(name).replace(/^./, (c) => c.toUpperCase()))}</option>`,
    )
    .join("");
  context.inspect(
    `Set field for ${pluralRecords(rows.length)}`,
    `<form id="bulk-field-form" class="workspace-form">${selectedKeysSummary(rows)}<label for="bulk-field-select">Field</label><select id="bulk-field-select" name="field">${options}</select><div data-bulk-input></div><p class="form-error" role="alert"></p><div class="proposal-actions"><button type="submit">Review changes</button></div></form>`,
  );
  const form = context.dialog.querySelector<HTMLFormElement>("#bulk-field-form")!;
  const fieldSelect = form.querySelector<HTMLSelectElement>('[name="field"]')!;
  const host = form.querySelector<HTMLElement>("[data-bulk-input]")!;
  const error = form.querySelector<HTMLElement>("[role=alert]")!;
  let raw = "";

  function renderInput() {
    raw = "";
    error.textContent = "";
    const name = fieldSelect.value;
    host.innerHTML = fieldControls({ [name]: definitions[name] }, { [name]: "" }, { dialog: true });
    const control = host.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
      "[data-record-field]",
    );
    control?.focus();
  }
  host.oninput = (event) => {
    raw = (event.target as HTMLInputElement).value;
  };
  host.onchange = (event) => {
    raw = (event.target as HTMLInputElement).value;
  };
  fieldSelect.onchange = renderInput;
  renderInput();

  form.onsubmit = (event) => {
    event.preventDefault();
    error.textContent = "";
    try {
      const items = buildBulkItems(context, view, rows, fieldSelect.value, raw);
      if (!items.length) {
        error.textContent = "No selected records would change.";
        return;
      }
      const reviewForm = document.createElement("form");
      reviewForm.className = "workspace-form";
      form.replaceWith(reviewForm);
      reviewGroup(
        context,
        reviewForm,
        { schema: view.schema, revision: context.data().snapshotReference.revision },
        items,
        (count) => {
          clear();
          context.notify(`${count} records saved in one changeset.`);
          context.render();
        },
      );
    } catch (reason) {
      error.textContent = reason instanceof Error ? reason.message : String(reason);
    }
  };
}

function openBulkConnect(
  context: SelectionContext,
  view: TableView,
  rows: WorkspaceEntity[],
  clear: () => void,
) {
  const relations = compatibleRelations(view.schema, view.type);
  if (!relations.length) return;
  const relOptions = relations
    .map((rel, i) => `<option value="${i}">${e(rel.label)}</option>`)
    .join("");
  context.inspect(
    `Connect ${pluralRecords(rows.length)}`,
    `<form id="bulk-connect-form" class="workspace-form">${selectedKeysSummary(rows)}<label>Relationship<select data-bulk-relation>${relOptions}</select></label><label>Target type<select data-endpoint-type></select></label><label>Search records<input type="search" maxlength="200" data-search></label><div class="connection-candidates" data-results aria-live="polite"></div><p data-chosen></p><div data-properties></div><p class="form-error" role="alert"></p><button type="submit">Connect ${pluralRecords(rows.length)}</button></form>`,
  );
  const form = context.dialog.querySelector<HTMLFormElement>("#bulk-connect-form")!;
  const relationSelect = form.querySelector<HTMLSelectElement>("[data-bulk-relation]")!;
  const endpointSelect = form.querySelector<HTMLSelectElement>("[data-endpoint-type]")!;
  const search = form.querySelector<HTMLInputElement>("[data-search]")!;
  const results = form.querySelector<HTMLElement>("[data-results]")!;
  const chosenLabel = form.querySelector<HTMLElement>("[data-chosen]")!;
  const properties = form.querySelector<HTMLElement>("[data-properties]")!;
  const error = form.querySelector<HTMLElement>("[role=alert]")!;
  const values: Changes = Object.create(null);
  let chosen: Entity | undefined;
  let generation = 0;

  properties.addEventListener("input", (event) => {
    const input = event.target as HTMLInputElement;
    if (input.dataset.linkField !== undefined) values[input.dataset.linkField] = input.value;
  });

  function currentRelation() {
    return relations[Number(relationSelect.value)] ?? relations[0];
  }
  function choose(item?: Entity) {
    chosen = item;
    const rel = currentRelation();
    chosenLabel.textContent = item
      ? `Selected: ${item.key ?? item.id} (${typeName(item.type)})`
      : "No record selected yet.";
    const definitions = view.schema.relationshipTypes[rel.type].fields;
    const version = rel.direction === "incoming" ? (item?.version ?? 1) : rows[0].version;
    properties.innerHTML = Object.keys(definitions).length
      ? `<h3>Connection properties</h3>${fieldControls(definitions, values, { link: true, dialog: true, captured: linkDefaults(definitions, version) })}`
      : "";
  }
  async function load() {
    const request = ++generation;
    const targetType = endpointSelect.value;
    results.textContent = "Searching…";
    try {
      const page = await read("/api/entities", {
        type: targetType,
        search: search.value.trim() || undefined,
        limit: 8,
      });
      if (request !== generation || !form.isConnected) return;
      results.replaceChildren();
      const primary = primaryField(view.schema.entityTypes[targetType].fields);
      const selectedIds = new Set(rows.map((r) => r.id));
      const candidates = page.items.filter((item) => !selectedIds.has(item.id));
      if (!candidates.length) {
        results.textContent = "No matching records";
        return;
      }
      for (const item of candidates) {
        const button = document.createElement("button");
        button.type = "button";
        const snippet = primary ? displayValue(item.fields[primary]).slice(0, 80) : "";
        button.textContent = `${item.key ?? item.id} · ${snippet}`;
        button.onclick = () => {
          choose(item);
          results.replaceChildren();
        };
        results.append(button);
      }
    } catch {
      if (request === generation) results.textContent = "Search unavailable.";
    }
  }
  function refreshEndpoints() {
    const rel = currentRelation();
    const types = allowedEndpointTypes(view.schema, rel.type, rel.direction);
    endpointSelect.innerHTML = types
      .map((t) => `<option value="${e(t)}">${e(typeName(t))}</option>`)
      .join("");
    choose();
    void load();
  }
  relationSelect.onchange = refreshEndpoints;
  endpointSelect.onchange = () => {
    choose();
    void load();
  };
  search.oninput = () => {
    choose();
    void load();
  };
  refreshEndpoints();

  form.onsubmit = async (event) => {
    event.preventDefault();
    if (context.locked()) return;
    error.textContent = "";
    try {
      if (!chosen) throw new Error("Choose a matching record.");
      const rel = currentRelation();
      const operations = rows.map((row) =>
        connectionOperation(
          { row, schema: view.schema, direction: rel.direction, type: rel.type },
          chosen!,
          values,
        ),
      );
      form.inert = true;
      const saved = await context
        .commit(operations, error, view.schema.version)
        .finally(() => (form.inert = false));
      if (!saved) return;
      context.dialog.close();
      clear();
      context.notify(`Connected ${rows.length} records to ${chosen.key ?? chosen.id}.`);
      context.render();
    } catch (reason) {
      error.textContent = reason instanceof Error ? reason.message : String(reason);
    }
  };
}

function openCompare(context: SelectionContext, view: TableView, rows: WorkspaceEntity[]) {
  const headers = rows
    .map((r) => `<th scope="col">${e(r.key)} <small>v${r.version}</small></th>`)
    .join("");
  const body = view.order
    .map((field) => {
      const cells = rows.map((r) =>
        Object.hasOwn(r.fields, field) ? displayValue(r.fields[field]) : "",
      );
      const distinct = new Set(rows.map((r) => canonical(r.fields[field]))).size > 1;
      const label = titleCase(field).replace(/^./, (c) => c.toUpperCase());
      return `<tr ${distinct ? 'class="compare-diff"' : ""}><th scope="row">${e(label)}</th>${cells.map((v) => `<td>${e(v) || '<span class="records-empty">—</span>'}</td>`).join("")}</tr>`;
    })
    .join("");
  context.inspect(
    `Compare ${rows.length} records`,
    `<div class="records-compare"><p>${rows.length} ${e(typeName(view.type))} records · Highlighted rows differ across the selection.</p><div class="range-diffs"><table><thead><tr><th scope="col">Field</th>${headers}</tr></thead><tbody>${body}</tbody></table></div></div>`,
  );
}

function applyRange(
  ids: Set<string>,
  records: WorkspaceEntity[],
  from: number,
  to: number,
  next: boolean,
) {
  const [start, end] = from < to ? [from, to] : [to, from];
  for (let i = start; i <= end; i++) {
    if (next) ids.add(records[i].id);
    else ids.delete(records[i].id);
  }
}

export function createRowSelection(context: SelectionContext) {
  const ids = new Set<string>();
  let anchorId: string | undefined;

  function prune(records: WorkspaceEntity[]) {
    const present = new Set(records.map((r) => r.id));
    for (const id of ids) if (!present.has(id)) ids.delete(id);
    if (anchorId && !present.has(anchorId)) anchorId = undefined;
  }
  function clear() {
    ids.clear();
    anchorId = undefined;
  }
  function toggle(id: string, records: WorkspaceEntity[], shift: boolean) {
    const next = !ids.has(id);
    const from = shift && anchorId ? records.findIndex((r) => r.id === anchorId) : -1;
    const to = from >= 0 ? records.findIndex((r) => r.id === id) : -1;
    if (from >= 0 && to >= 0) applyRange(ids, records, from, to, next);
    else if (next) ids.add(id);
    else ids.delete(id);
    anchorId = id;
  }
  function toggleAll(records: WorkspaceEntity[], checked: boolean) {
    ids.clear();
    if (checked) for (const r of records) ids.add(r.id);
    anchorId = undefined;
  }
  function selectedRows(view: TableView) {
    return view.records.filter((r) => ids.has(r.id));
  }
  function runAction(action: string, view: TableView) {
    if (action === "clear") {
      clear();
      context.render();
      return;
    }
    const rows = selectedRows(view);
    if (!rows.length) return;
    if (action === "compare" && rows.length >= 2) openCompare(context, view, rows);
    else if (action === "field" && !context.locked() && !context.historical())
      openBulkField(context, view, rows, clear);
    else if (action === "connect" && !context.locked() && !context.historical())
      openBulkConnect(context, view, rows, clear);
  }

  return {
    ids,
    prune,
    clear,
    toggle,
    toggleAll,
    runAction,
    size: () => ids.size,
  };
}
