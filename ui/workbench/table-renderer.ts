import type { SchemaObject } from "../../src/core/model.ts";
import { fieldControls } from "./authoring-fields.ts";
import { escapeHtml as e } from "./html.ts";
import { typeName, titleCase } from "./presentation.ts";
import { columnWidthAttr, resizeHandle } from "./table-columns.ts";
import { linkHeading, linkCell, linkOptions, type Column } from "./table-links.ts";
import { displayValue, TABLE_ROWS, type TableDraft } from "./table-model.ts";
import { selectionBar } from "./table-selection.ts";
import type { StagedCreate } from "./workspace-proposal.ts";
import type { WorkspaceEntity } from "./workspace-snapshot.ts";

export type TableView = {
  links: Column[];
  pending?: Map<string, Map<string, string>>;
  canStage?: boolean;
  proposedCreates?: StagedCreate[];
  proposedEdits?: ReadonlyMap<string, ReadonlyMap<string, string>>;
  selected: ReadonlySet<string>;
  widths: Map<string, number>;
  type: string;
  schema: SchemaObject;
  query: string;
  columns: string[];
  order: string[];
  summary: string;
  hidden: Set<string>;
  choosing: boolean;
  wrap: boolean;
  records: WorkspaceEntity[];
  total: number;
  offset: number;
  batch: number;
  more: boolean;
  pinned?: WorkspaceEntity;
  active: string;
  column: number;
  draft?: TableDraft;
  locked: boolean;
  historical: boolean;
  saving: boolean;
};

const label = (name: string) => e(titleCase(name).replace(/^./, (c) => c.toUpperCase()));

function columnChoices(view: TableView) {
  if (!view.choosing) return "";
  const choices = view.order
    .map(
      (name, index) =>
        `<span class="record-choice"><label><input type="checkbox" data-column="${e(name)}" ${view.hidden.has(name) ? "" : "checked"}>${label(name)}</label>${index ? `<button type="button" data-move-column="${index}" aria-label="Move ${label(name)} earlier">←</button>` : ""}</span>`,
    )
    .join("");
  const resetWidths = view.widths.size
    ? `<button type="button" id="records-reset-widths">Reset widths</button>`
    : "";
  return `<fieldset class="records-choices"><legend>Visible fields</legend>${view.links.map(linkOptions).join("")}${choices || "No declared fields"}${resetWidths}</fieldset>`;
}

function tools(view: TableView) {
  if (view.draft && !view.historical) return "";
  if (view.selected.size && !view.pending && !view.historical)
    return selectionBar(view, view.selected.size);
  const disabled = view.draft || view.saving ? "disabled" : "";
  const options = Object.keys(view.schema.entityTypes)
    .map(
      (type) =>
        `<option value="${e(type)}" ${view.type === type ? "selected" : ""}>${e(typeName(type))}</option>`,
    )
    .join("");
  const noSelect = view.locked || view.historical || !view.columns.length || !view.records.length;
  return `<div class="records-tools"><label class="records-type-label"><span class="sr-only">Type</span><select id="records-type" ${disabled}>${options}</select></label><input id="records-filter" aria-label="Filter records" type="search" value="${e(view.query)}" placeholder="${view.more || view.batch ? "Filter this batch" : "Filter by ID or value"}" ${disabled}><button type="button" id="records-collections" ${view.locked || view.historical ? "disabled" : disabled}>Collections…</button><button type="button" id="records-columns" aria-expanded="${view.choosing}" ${disabled}>Columns ▾</button><button type="button" id="records-wrap" aria-pressed="${view.wrap}">Wrap text</button><button type="button" id="records-select" ${noSelect ? "disabled" : disabled}>Select cells</button>${view.summary ? `<span class="collection-summary">${e(view.summary)}</span>` : ""}</div>${columnChoices(view)}`;
}

function placeholderLinkCells(view: TableView, text: string) {
  return view.links
    .filter((col) => col.selected)
    .map(
      (col) =>
        `<td class="records-new-link" data-col-key="link:${col.direction}"${columnWidthAttr(view.widths, `link:${col.direction}`)}><span class="records-empty">${text}</span></td>`,
    )
    .join("");
}

function inlineCreateFooter(view: TableView, draft: TableDraft, colCount: number) {
  const definitions = view.schema.entityTypes[view.type].fields;
  const linkCells = placeholderLinkCells(view, "—");
  const visibleCells = view.columns
    .map(
      (name) =>
        `<td class="records-edit" data-col-key="field:${e(name)}"${columnWidthAttr(view.widths, `field:${name}`)}>${fieldControls({ [name]: definitions[name] }, draft.changes)}</td>`,
    )
    .join("");
  const hiddenFields = view.order.filter((name) => !view.columns.includes(name));
  const extraRow = hiddenFields.length
    ? `<tr class="records-new-extra"><td colspan="${colCount}"><div class="records-new-hidden"><span>Hidden fields</span>${fieldControls(
        Object.fromEntries(hiddenFields.map((name) => [name, definitions[name]])),
        draft.changes,
      )}</div></td></tr>`
    : "";
  return `<tfoot class="records-new"><tr class="records-new-row"><th scope="row" class="records-new-key" data-col-key="id"${columnWidthAttr(view.widths, "id")}><label><span class="sr-only">Identifier</span><input required name="key" value="${e(draft.key)}" placeholder="Identifier"></label></th>${linkCells}${visibleCells}</tr>${extraRow}</tfoot>`;
}

function addTriggerFooter(view: TableView, colCount: number) {
  if (view.pending || (view.draft && !view.historical)) return "";
  const disabled = view.locked || view.historical || view.saving ? "disabled" : "";
  return `<tfoot><tr class="records-add-row"><td colspan="${colCount}"><button type="button" id="records-add" ${disabled}>+ Add ${e(typeName(view.type))}…</button></td></tr></tfoot>`;
}

function cell(view: TableView, record: WorkspaceEntity, name: string, index: number) {
  const colKey = `field:${name}`;
  const widthAttr = columnWidthAttr(view.widths, colKey);
  const draft = view.draft;
  if (
    draft?.kind === "edit" &&
    draft.schemaVersion === view.schema.version &&
    draft.id === record.id &&
    draft.field === name
  ) {
    const definition = view.schema.entityTypes[record.type].fields[name];
    return `<td class="records-edit" data-col-key="${e(colKey)}"${widthAttr}>${fieldControls({ [name]: definition }, draft.changes, { captured: draft.fields })}</td>`;
  }
  const raw = Object.hasOwn(record.fields, name) ? record.fields[name] : undefined;
  const pending = view.pending?.get(record.id)?.get(name);
  const staged = pending === undefined ? view.proposedEdits?.get(record.id)?.get(name) : undefined;
  const value = pending ?? staged ?? displayValue(raw);
  const short = value.length > 320 ? value.slice(0, 320) + "…" : value;
  const cls =
    pending !== undefined
      ? 'class="range-pending"'
      : staged !== undefined
        ? 'class="proposal-pending"'
        : "";
  const suffix = pending !== undefined ? " · pending" : staged !== undefined ? " · proposed" : "";
  return `<td data-col-key="${e(colKey)}"${widthAttr}><button type="button" ${cls} title="${e(short)}" data-col="${index}" tabindex="${tabIndex(view, record.id, index)}" aria-label="${e(record.key)} · ${label(name)}: ${e(short) || "empty"}${suffix}">${e(short) || '<span class="records-empty">—</span>'}</button></td>`;
}

function tabIndex(view: TableView, id: string, col: number) {
  return (view.active || view.records[0]?.id) === id && view.column === col ? 0 : -1;
}

function row(view: TableView, item: WorkspaceEntity, canCheck: boolean) {
  const checked = canCheck && view.selected.has(item.id);
  const checkbox = canCheck
    ? `<input type="checkbox" class="record-row-check" data-select-row="${e(item.id)}" aria-label="Select ${e(item.key)}" ${checked ? "checked" : ""}>`
    : "";
  return `<tr data-record-id="${e(item.id)}" aria-selected="${item.id === view.active}"${checked ? ' data-checked="true"' : ""}><th scope="row" data-col-key="id"${columnWidthAttr(view.widths, "id")}><div class="records-id-cell">${checkbox}<button type="button" data-col="0" tabindex="${tabIndex(view, item.id, 0)}">${e(item.key)}</button></div>${view.pinned === item ? "<small>Outside page</small>" : ""}</th>${view.links.map((column) => linkCell(column, item.key, view.widths)).join("")}${view.columns.map((name, i) => cell(view, item, name, i + 1)).join("")}</tr>`;
}

function draftActions(view: TableView, draft: TableDraft, inactive: boolean) {
  const disabled = inactive ? "disabled" : "";
  const save = `<button type="submit" ${disabled}>Save</button>`;
  const stage = view.canStage
    ? `<button type="submit" name="stage" ${disabled}>Stage</button>`
    : "";
  if (draft.kind === "create")
    return (
      save +
      `<button type="submit" name="again" title="Ctrl/⌘ Shift Enter" ${disabled}>Save and add another</button>` +
      stage
    );
  const next =
    view.records.at(-1)?.id !== draft.id
      ? `<button type="submit" name="down" title="Ctrl/⌘ Shift Enter" ${disabled}>Save &amp; edit below</button>`
      : "";
  return `${save}${next}<button type="button" id="records-preview" ${disabled}>Preview change</button>${stage}`;
}

function draftBar(view: TableView, draft: TableDraft) {
  const editing = draft.kind === "edit";
  const missing = editing && !view.records.some((record) => record.id === draft.id);
  const changed = draft.schemaVersion !== view.schema.version || draft.type !== view.type;
  const inactive = changed || missing || view.locked || view.historical;
  const blocked =
    missing || changed
      ? `<p role="alert">The original record or model is unavailable. Review your unsaved values before cancelling: ${e(JSON.stringify(draft.changes))}</p>`
      : "";
  return `<div class="records-draft"><strong>${editing ? e(draft.key) + " · " + label(draft.field) : "New row"}</strong><span>${view.saving ? "Saving…" : "Unsaved"}</span>${draftActions(view, draft, inactive)}<button type="button" id="records-cancel" ${view.saving ? "disabled" : ""}>Cancel</button><span role="alert" class="form-error">${e(draft.error)}</span>${blocked}</div>`;
}

function pager(view: TableView) {
  const { offset, total, batch, more } = view;
  const range = total
    ? `${offset + 1}–${Math.min(total, offset + TABLE_ROWS)} of ${total}`
    : "0 matches";
  const batchLabel =
    batch || more
      ? ` · Batch ${batch + 1}${more ? " · more available" : ""} · filter applies to this batch`
      : "";
  const resume =
    view.historical || view.draft || view.pending
      ? ""
      : `<button type="button" id="records-open" ${view.locked ? "disabled" : ""}>Open draft…</button><input type="file" id="records-file" accept=".json,application/json" hidden>`;
  return `<div class="records-pager">${resume}<span>${range}${batchLabel}</span><button type="button" id="records-prev" ${(!offset && !batch) || view.draft ? "disabled" : ""}>Previous</button><button type="button" id="records-next" ${(offset + TABLE_ROWS >= total && !more) || view.draft ? "disabled" : ""}>Next</button></div>`;
}

function shortcuts({ historical, draft, selected }: TableView) {
  if (historical) return "Read only · Return to latest to edit.";
  if (selected.size && !draft) return "Esc to clear selection";
  if (!draft) return "Arrows or Tab to move · Enter or F2 to edit · Type to replace";
  const next = draft.kind === "create" ? "Ctrl/⌘ Shift Enter to save and add another · " : "";
  return `Ctrl/⌘ Enter to save · ${next}Esc to cancel`;
}

function tableHead(view: TableView, canCheck: boolean) {
  const allSelected = canCheck && view.records.every((item) => view.selected.has(item.id));
  const selectAll = canCheck
    ? `<input type="checkbox" class="record-row-check" data-select-all aria-label="Select all visible rows" ${allSelected ? "checked" : ""}>`
    : "";
  const headings = view.columns
    .map(
      (name) =>
        `<th scope="col" data-col-key="field:${e(name)}"${columnWidthAttr(view.widths, `field:${name}`)}>${label(name)}${resizeHandle(`field:${name}`)}</th>`,
    )
    .join("");
  return `<thead><tr><th scope="col" data-col-key="id"${columnWidthAttr(view.widths, "id")}><span class="records-id-head">${selectAll}Identifier</span>${resizeHandle("id")}</th>${view.links.map((col) => linkHeading(col, view.widths)).join("")}${headings}</tr></thead>`;
}

function proposedBody(view: TableView) {
  if (view.historical || !view.proposedCreates?.length) return "";
  const linkBlanks = placeholderLinkCells(view, "Proposed");
  const rows = view.proposedCreates
    .map((item) => {
      const cells = view.columns
        .map((name) => {
          const val = Object.hasOwn(item.fields, name) ? displayValue(item.fields[name]) : "";
          return `<td data-col-key="field:${e(name)}"${columnWidthAttr(view.widths, `field:${name}`)}><span class="records-proposed-val">${e(val) || '<span class="records-empty">—</span>'}</span></td>`;
        })
        .join("");
      return `<tr data-proposed-id="${e(item.id)}"><th scope="row" data-col-key="id"${columnWidthAttr(view.widths, "id")}><span class="records-proposed-key">${e(item.key)} <em class="proposed-badge">Proposed</em></span></th>${linkBlanks}${cells}</tr>`;
    })
    .join("");
  return `<tbody class="records-proposed" aria-label="Proposed new records">${rows}</tbody>`;
}

export function renderRecordTable(view: TableView) {
  if (!Object.hasOwn(view.schema.entityTypes, view.type))
    return '<p class="records-tools">Define a record type in Model to start a table.</p>';
  const draft = view.historical ? undefined : view.draft;
  const canCheck = !view.historical && !draft && !view.pending && view.records.length > 0;
  const activeLinks = view.links.filter((column) => column.selected).length;
  const colCount = 1 + activeLinks + view.columns.length;
  const body = view.records.map((item) => row(view, item, canCheck)).join("");
  const creating = draft?.kind === "create" && draft.schemaVersion === view.schema.version;
  const footer = creating
    ? inlineCreateFooter(view, draft, colCount)
    : addTriggerFooter(view, colCount);
  const proposed = proposedBody(view);
  const empty =
    !body && !proposed && !creating ? "<p>No matching records in this selection.</p>" : "";
  return `<form class="record-collection" ${view.wrap ? "data-wrap" : ""} ${view.pending ? "data-range-active" : ""} aria-label="Record collection">${tools(view)}${draft ? draftBar(view, draft) : ""}<fieldset class="records-body" ${view.saving ? "disabled" : ""}><div class="records-scroll"><table role="grid" aria-label="Records" aria-readonly="${view.locked || view.historical}">${tableHead(view, canCheck)}<tbody>${body}</tbody>${proposed}${footer}</table>${empty}</div></fieldset>${pager(view)}<small>${activeLinks ? "Alt+Enter for links · " : ""}${shortcuts(view)}</small></form>`;
}
