import { collectionDialog, collectionSummary, collectionShortcuts } from "./table-collections.ts";
import type { SavedView } from "../../src/core/presentation.ts";
import {
  validateCollection,
  validateCollectionScope,
  type CollectionView,
  type CollectionScope,
} from "../../src/core/collection.ts";
import type { WorkspaceEntity } from "./workspace-snapshot.ts";
import type { WorkspaceData } from "./workspace-session.ts";
import type { EditingContext } from "./editing-context.ts";
import type { ViewRequest } from "./native-client.ts";
import { tableCaret } from "./table-caret.ts";
import { openDraft } from "./proposal-review.ts";
import type { PropertyEditor } from "./property-edits.ts";
import { canonical } from "../../src/core/evidence.ts";
import { createRangeEditor } from "./table-range.ts";
import { suggestedKey, saveShortcut } from "./authoring-policy.ts";
import { primaryField } from "./authoring-fields.ts";
import { startsCellEdit } from "./matrix-selection.ts";
import { bindColumnResize } from "./table-columns.ts";
import { openInlineLinkLookup } from "./table-link-lookup.ts";
import {
  collectionRows,
  TABLE_ROWS,
  tableDestination,
  tableOperation,
  type TableDraft,
} from "./table-model.ts";
import { renderRecordTable, type TableView } from "./table-renderer.ts";
import { createRowSelection } from "./table-selection.ts";
import { changedProperties } from "./property-update.ts";
import type { WorkspaceProposal } from "./workspace-proposal.ts";

import { createLinkLookup, linkColumn, type Direction, type Connection } from "./table-links.ts";
import { addConnection, inspectConnection } from "./table-link-editor.ts";
type Options = Pick<EditingContext, "dialog" | "app" | "render" | "commit" | "notify"> & {
  native: typeof import("./native-client.ts") | null;
  properties: PropertyEditor;
  proposal?: WorkspaceProposal;
  data(): WorkspaceData;
  records(): Map<string, WorkspaceEntity>;
  selected(): string;
  select(key: string): void;
  inspect(title: string, body: string): void;
  historical(): boolean;
  locked(): boolean;
  pending(): boolean;
};

function focusIncoming(target: HTMLElement) {
  const first = target.closest("tr")?.querySelector<HTMLElement>(".record-incoming button");
  first?.focus();
  return Boolean(first);
}
export function createRecordTable(options: Options) {
  const { app, render } = options;
  const range = createRangeEditor(options);
  const selection = createRowSelection(options);
  const caret = tableCaret();
  let type = "",
    query = "",
    column = 0,
    offset = 0,
    focusFilter = false,
    wrap = false,
    choosing = false;
  let cursors: string[] = [];
  let previousBatch = false;
  let draft: TableDraft | undefined, view: TableView;
  let focusId: string | undefined,
    returnToCell = false;
  let bindSignal: AbortSignal | undefined;
  const choices = new Map<string, string>();
  const widthsByType = new Map<string, Map<string, number>>();
  const directions: Direction[] = ["incoming", "outgoing"];
  const lookups = { incoming: createLinkLookup(activate), outgoing: createLinkLookup(activate) };
  function activate(
    id: string,
    direction: Direction,
    linkType: string,
    entry?: Connection,
    quick?: { cell: HTMLElement; opener: HTMLElement },
  ) {
    const row = view.records.find((item) => item.id === id);
    if (!row || options.historical()) return;
    const subject = { row, direction, type: linkType, schema: view.schema };
    const editable = !draft && !range.active() && !options.locked();
    if (entry) inspectConnection(options, subject, entry, editable);
    else if (editable && quick && bindSignal)
      openInlineLinkLookup(options, subject, quick.opener, bindSignal);
    else if (editable) addConnection(options, subject);
  }
  const hiddenByType = new Map<string, Set<string>>();
  const orderByType = new Map<string, string[]>();
  let scope: CollectionScope | undefined, activeCollection: SavedView | undefined;
  function install(next: CollectionView, saved?: SavedView) {
    const schema = options.data().schema;
    if (!("id" in schema)) throw new Error("Collection model unavailable.");
    validateCollection(schema, next);
    changeType(next.type);
    activeCollection = saved;
    query = next.search ?? "";
    if (next.filter || next.sort)
      scope = {
        ...(next.filter ? { filter: next.filter } : {}),
        ...(next.sort ? { sort: next.sort } : {}),
      };
    const names = Object.keys(schema.entityTypes[type].fields);
    hiddenByType.set(type, new Set(names.filter((name) => !next.columns.includes(name))));
    orderByType.set(type, next.columns);
    for (const direction of directions) choices.set(direction + ":" + type, next[direction] ?? "");
    returnToCell = false;
    focusId = undefined;
    app.querySelector(".records-scroll")?.scrollTo(0, 0);
  }
  function restoreCollection(id: string) {
    const saved = options.native?.savedViews.find((item) => item.id === id);
    if (saved?.definition.kind !== "collection") {
      options.notify("Saved collection unavailable.");
      return;
    }
    try {
      install(saved.definition, saved);
      return true;
    } catch {
      options.notify("Saved collection no longer matches the model. Choose another collection.");
    }
  }
  function shortcuts(inTable: boolean) {
    if (options.historical()) return "";
    return collectionShortcuts(
      options.native?.savedViews ?? [],
      inTable ? Object.keys(options.data().schema.entityTypes) : [],
      inTable ? activeCollection?.id : undefined,
      type,
      Boolean(draft || range.active() || options.locked()),
    );
  }
  function openShortcut(value: string) {
    if (options.historical() || draft || range.active() || options.locked()) return false;
    if (value.startsWith("saved:")) {
      focusFilter = Boolean(restoreCollection(value.slice(6)));
      if (!focusFilter) render();
      return focusFilter;
    }
    const next = value.slice(5);
    if (!Object.hasOwn(options.data().schema.entityTypes, next)) return false;
    changeType(next);
    focusFilter = true;
    focusId = undefined;
    returnToCell = false;
    app.querySelector(".records-scroll")?.scrollTo(0, 0);
    return true;
  }
  function orderedFields(fields: string[]) {
    const order = orderByType.get(type) ?? [];
    return [...new Set([...order.filter((name) => fields.includes(name)), ...fields])];
  }
  function reorder(button: HTMLElement) {
    const index = Number(button.dataset.moveColumn);
    const order = [...view.order];
    [order[index - 1], order[index]] = [order[index], order[index - 1]];
    orderByType.set(type, order);
    render();
    app.querySelector<HTMLElement>(`[data-column="${CSS.escape(order[index - 1])}"]`)?.focus();
  }
  let scroll = { left: 0, top: 0 };
  function changeType(next: string) {
    type = next;
    activeCollection = undefined;
    scope = undefined;
    column = offset = 0;
    query = "";
    choosing = false;
    cursors = [];
    selection.clear();
    scroll = { left: 0, top: 0 };
  }
  function enter(record?: WorkspaceEntity) {
    if (range.active()) return;
    if (draft) {
      if (draft.kind === "edit") focusId = draft.id;
      returnToCell = true;
      return;
    }
    focusId = record?.id;
    if (record && record.type !== type) changeType(record.type);
    returnToCell = Boolean(record);
  }
  function request(intent: ViewRequest): ViewRequest {
    const data = options.data();
    const types = data.schema.entityTypes;
    if (!Object.hasOwn(types, type)) {
      const selected = data.entities.find((item) => item.key === options.selected());
      changeType(
        selected && Object.hasOwn(types, selected.type)
          ? selected.type
          : (Object.keys(types)[0] ?? ""),
      );
    }
    if (draft && !options.historical() && Object.hasOwn(types, draft.type) && type !== draft.type)
      changeType(draft.type);
    return collectionRequest(intent);
  }
  function checkScope(data: WorkspaceData) {
    if (options.historical() || data.modelRevision !== data.snapshotReference.revision) return;
    try {
      if (scope) validateCollectionScope(data.schema, type, scope);
      if (activeCollection?.definition.kind === "collection")
        validateCollection(data.schema, activeCollection.definition);
    } catch {
      changeType(type);
      options.notify(
        "The model changed. Collection filters were reset; review the available columns.",
      );
    }
  }
  function collectionRequest(intent: ViewRequest): ViewRequest {
    checkScope(options.data());
    const collection = options.historical() ? undefined : (scope ?? {});
    if (!type || (!collection && intent.scope !== "opening")) return intent;
    return {
      ...intent,
      scope: intent.scope === "opening" ? "table" : intent.scope,
      collection,
      entityTypes: [type],
      after: cursors.at(-1),
      focusId: focusId ?? intent.focusId,
    };
  }
  function pageRows(
    matches: WorkspaceEntity[],
    selected: string | undefined,
    byId: Map<string, WorkspaceEntity>,
    editing: boolean,
  ) {
    if (returnToCell) {
      const index = matches.findIndex((item) => item.id === selected);
      if (index >= 0) offset = Math.floor(index / TABLE_ROWS) * TABLE_ROWS;
    }
    if (previousBatch)
      offset = Math.max(0, Math.floor((matches.length - 1) / TABLE_ROWS) * TABLE_ROWS);
    previousBatch = false;
    if (offset >= matches.length) offset = 0;
    const rows = matches.slice(offset, offset + TABLE_ROWS);
    const pinned =
      selected && (editing || returnToCell) && !rows.some((item) => item.id === selected)
        ? byId.get(selected)
        : undefined;
    if (pinned) rows.unshift(pinned);
    const active = rows.find((row) => row.id === selected)?.id ?? "";

    return { rows, pinned, active };
  }
  function collectProposedEdits(rows: WorkspaceEntity[], historical: boolean) {
    const edits = new Map<string, Map<string, string>>();
    if (!options.proposal || historical) return edits;
    for (const row of rows) {
      const staged = options.proposal.stagedUpdateFor(row.id);
      if (!staged) continue;
      const map = new Map<string, string>();
      for (const field of staged.changedFields)
        map.set(field, Object.hasOwn(staged.after, field) ? String(staged.after[field]) : "");
      edits.set(row.id, map);
    }
    return edits;
  }
  function markup() {
    const { schema, tablePage } = options.data();
    if (!("id" in schema))
      return '<p class="records-tools">Define a record type in Model to start a table.</p>';
    const historical = options.historical();
    const current = historical ? undefined : draft;
    const hidden = hiddenByType.get(type) ?? new Set<string>();
    hiddenByType.set(type, hidden);
    const order = orderedFields(Object.keys(schema.entityTypes[type]?.fields ?? {}));
    const columns = order.filter((name) => !hidden.has(name));
    const records = options.records();
    const { matches, byId } = collectionRows(records, type, tablePage?.ids, query);
    const selected = current?.id ?? records.get(options.selected())?.id;
    const { rows, pinned, active } = pageRows(matches, selected, byId, Boolean(current));
    selection.prune(rows);
    const widths = widthsByType.get(type) ?? new Map<string, number>();
    widthsByType.set(type, widths);
    column = Math.min(column, columns.length);
    const canStage = Boolean(options.native && options.proposal && !historical);
    view = {
      schema,
      type,
      columns,
      order,
      summary: "",
      wrap,
      hidden,
      selected: selection.ids,
      widths,
      canStage,
      proposedCreates: canStage ? options.proposal!.createsOfType(type) : [],
      proposedEdits: collectProposedEdits(rows, historical),
      links: directions.map((direction) =>
        linkColumn(schema, type, direction, choices.get(direction + ":" + type), historical),
      ),
      choosing: choosing && !current,
      query,
      records: rows,
      active,
      column,
      pinned,
      total: matches.length,
      offset,
      batch: tablePage ? cursors.length : 0,
      more: Boolean(tablePage?.nextAfter),
      draft: current,
      locked: options.locked(),
      saving: options.pending(),
      historical,
    };
    if (!historical) view.summary = collectionSummary(view, activeCollection, scope);
    view.pending = range.pending(view);
    return renderRecordTable(view);
  }
  function selectCell(row: WorkspaceEntity, index: number) {
    column = index;
    options.select(row.key);
    returnToCell = true;
    render();
  }
  function startEdit(row: WorkspaceEntity, index: number, seed?: string) {
    if (options.locked() || options.historical() || draft) return;
    if (!options.properties.available(row.id)) return;
    const field = view.columns[index - 1];
    const definition = view.schema.entityTypes[type].fields[field];
    if (!definition) return;
    choosing = false;
    selection.clear();
    draft = {
      kind: "edit",
      id: row.id,
      type,
      key: row.key,
      version: row.version,
      fields: row.fields,
      field,
      schemaVersion: view.schema.version,
      changes: seed !== undefined && definition.type === "string" ? { [field]: seed } : {},
    };
    selectCell(row, index);
  }
  function add() {
    if (options.locked() || options.historical() || draft) return;
    choosing = false;
    selection.clear();
    const known = options.proposal
      ? options.proposal.projectEntities(options.records())
      : options.records();
    draft = {
      kind: "create",
      type,
      id: crypto.randomUUID(),
      schemaVersion: view.schema.version,
      key: suggestedKey(known, type),
      changes: {},
    };
    returnToCell = true;
    render();
  }
  function cancel() {
    if (!draft || options.pending()) return;
    draft = undefined;
    returnToCell = true;
    render();
  }
  function preview() {
    const proposal = draft;
    if (proposal?.kind !== "edit" || options.locked() || options.historical()) return;
    try {
      const op = tableOperation(view.schema, proposal);
      if (op.op !== "entity.update") return;
      options.properties.preview(proposal, proposal.schemaVersion, op.input.fields, (saved) => {
        if (saved) finishSave(proposal, false);
        else cancel();
      });
    } catch (error) {
      proposal.error = error instanceof Error ? error.message : String(error);
      render();
    }
  }
  function below(proposal: TableDraft) {
    if (proposal.kind !== "edit") return;
    const row = view.records.findIndex((record) => record.id === proposal.id);
    return row < 0 ? undefined : view.records[row + 1];
  }
  function advance(next: WorkspaceEntity) {
    const fresh = [...options.records().values()].find((record) => record.id === next.id);
    if (!fresh || fresh.version !== next.version) return false;
    draft = undefined;
    focusId = fresh.id;
    startEdit(fresh, column);
    return true;
  }
  function editable(proposal: TableDraft) {
    return proposal.kind === "create" || view.records.some((row) => row.id === proposal.id);
  }
  function unchanged(proposal: TableDraft, op: ReturnType<typeof tableOperation>) {
    return (
      proposal.kind === "edit" &&
      op.op === "entity.update" &&
      canonical(proposal.fields) === canonical(op.input.fields)
    );
  }
  function moveAfterUnchanged(next?: WorkspaceEntity) {
    if (next && advance(next)) return;
    cancel();
  }
  function stageDraft(proposal: TableDraft, op: ReturnType<typeof tableOperation>) {
    const store = options.proposal;
    if (!store) return;
    if (proposal.kind === "create" && op.op === "entity.create") {
      const key = op.input.key ?? proposal.key.trim();
      if (options.records().has(key)) throw new Error(`Identifier ${key} already exists.`);
      store.stageCreate({
        id: op.id ?? proposal.id,
        key,
        type: op.input.type,
        fields: op.input.fields,
        schemaVersion: proposal.schemaVersion,
      });
      draft = undefined;
      returnToCell = true;
      options.notify(`${key} staged in proposal · not saved`);
      render();
      return;
    }
    if (proposal.kind === "edit" && op.op === "entity.update") {
      const changedFields = changedProperties(proposal.fields, op.input.fields);
      if (!changedFields.length) throw new Error("Change a value before staging.");
      store.stageUpdate({
        id: proposal.id,
        key: proposal.key,
        type: proposal.type,
        version: proposal.version,
        before: proposal.fields,
        after: op.input.fields,
        changedFields,
        schemaVersion: proposal.schemaVersion,
      });
      draft = undefined;
      returnToCell = true;
      options.notify(`${proposal.key} edit staged in proposal · not saved`);
      render();
    }
  }
  async function save(form: HTMLFormElement, action?: string | null) {
    if (!draft || options.locked() || options.historical() || draft.type !== type) return;
    const proposal = draft;
    if (!editable(proposal)) return;
    try {
      const op = tableOperation(view.schema, proposal);
      if (action === "stage" && options.proposal) return stageDraft(proposal, op);
      const next = action === "down" ? below(proposal) : undefined;
      if (unchanged(proposal, op)) return moveAfterUnchanged(next);
      const error = form.querySelector<HTMLElement>(".form-error")!;
      form.inert = true;
      const result = await options
        .commit([op], error, proposal.schemaVersion, undefined, next?.id)
        .finally(() => {
          form.inert = false;
        });
      if (!result) {
        proposal.error = error.firstChild?.textContent || "Save unavailable. Review the proposal.";
        render();
        return;
      }
      if (next && advance(next)) return;
      finishSave(proposal, action === "again");
    } catch (error) {
      proposal.error = error instanceof Error ? error.message : String(error);
      render();
    }
  }
  function finishSave(proposal: TableDraft, again: boolean) {
    draft = undefined;
    const record = [...options.records().values()].find((row) => row.id === proposal.id);
    if (record) options.select(record.key);
    focusId = proposal.id;
    returnToCell = true;
    options.notify(
      `${record?.key ?? proposal.key} saved · r${options.data().snapshotReference.revision}`,
    );
    if (again && proposal.kind === "create") add();
    else render();
  }
  function movePage(next: boolean) {
    returnToCell = false;
    app.querySelector(".records-scroll")?.scrollTo({ top: 0 });
    if (next && offset + TABLE_ROWS < view.total) offset += TABLE_ROWS;
    else if (!next && offset) offset -= TABLE_ROWS;
    else {
      const after = options.data().tablePage?.nextAfter;
      if (next && after) cursors.push(after);
      if (!next) {
        cursors.pop();
        previousBatch = true;
      }
      offset = 0;
      focusId = options.records().get(options.selected())?.id;
    }
    render();
  }
  function cellAction(button: HTMLElement, event: KeyboardEvent | MouseEvent) {
    if (options.pending()) return;
    if (draft && !view.historical) {
      if (event.type === "click") {
        options.notify("Save or cancel the current Table edit first.");
        render();
      }
      return;
    }
    const tr = button.closest("tr")!;
    const row = view.records[tr.sectionRowIndex];
    const index = Number(button.dataset.col);
    if (event instanceof KeyboardEvent) return cellKey(tr.sectionRowIndex, index, event);
    if (index && !view.historical) return startEdit(row, index);
    selectCell(row, index);
  }
  function quickConnectRow(row: WorkspaceEntity) {
    const linkCol = view.links.find((col) => col.selected);
    if (!linkCol?.selected || !bindSignal) return false;
    const tr = app.querySelector<HTMLElement>(`tr[data-record-id="${CSS.escape(row.id)}"]`);
    const anchor =
      tr?.querySelector<HTMLElement>(`[data-quick-connect="${linkCol.direction}"]`) ??
      tr?.querySelector<HTMLElement>(`[data-${linkCol.direction}]`);
    if (!anchor) return false;
    activate(row.id, linkCol.direction, linkCol.selected, undefined, {
      cell: anchor,
      opener: anchor,
    });
    return true;
  }
  function cellKey(position: number, index: number, event: KeyboardEvent) {
    const row = view.records[position];
    const dest = tableDestination(
      position,
      index,
      event.key,
      event.shiftKey,
      view.columns.length + 1,
      view.records.length,
    );
    if (dest) {
      event.preventDefault();
      selectCell(view.records[dest.row], dest.col);
      return;
    }
    if (
      !index &&
      !view.historical &&
      !options.locked() &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      if (event.key === "n" || event.key === "N") {
        event.preventDefault();
        add();
        return;
      }
      if (event.key === "@" && quickConnectRow(row)) {
        event.preventDefault();
        return;
      }
    }
    const seed = startsCellEdit(event);
    if (!seed && !["Enter", "F2"].includes(event.key)) return;
    event.preventDefault();
    if (index && !view.historical) return startEdit(row, index, seed ? event.key : undefined);
    selectCell(row, index);
  }
  function updateInput(input: HTMLInputElement) {
    if (input.id === "records-filter") {
      query = input.value;
      offset = 0;
      const pos = input.selectionStart;
      render();
      const filter = app.querySelector<HTMLInputElement>("#records-filter");
      filter?.focus();
      filter?.setSelectionRange(pos, pos);
      return;
    }
    if (!draft || options.historical()) return;
    if (input.name === "key") draft.key = input.value;
    const name = input.dataset.recordField;
    if (name !== undefined) draft.changes = { ...draft.changes, [name]: input.value };
  }
  function change(input: HTMLInputElement) {
    if (input.hasAttribute("data-select-all")) {
      selection.toggleAll(view.records, input.checked);
      render();
      return;
    }
    if (input.id === "records-type") {
      app.querySelector(".records-scroll")?.scrollTo(0, 0);
      changeType(input.value);
      render();
      app.querySelector<HTMLElement>("#records-type")?.focus();
      return;
    }
    const direction = directions.find((value) => input.id === "records-" + value);
    if (direction) {
      choices.set(direction + ":" + type, input.value);
      render();
      app.querySelector<HTMLElement>("#" + input.id)?.focus();
      return;
    }
    const name = input.dataset.column;
    if (name === undefined) return;
    if (input.checked) view.hidden.delete(name);
    else view.hidden.add(name);
    render();
    app.querySelector<HTMLElement>(`[data-column="${CSS.escape(name)}"]`)?.focus();
  }
  function onKey(event: KeyboardEvent) {
    const target = event.target as HTMLElement;
    if (event.isComposing) return;
    if (event.key === "Enter" && event.altKey && focusIncoming(target)) {
      event.preventDefault();
      return;
    }
    if (event.key === "Escape" && !draft && selection.size()) {
      event.preventDefault();
      event.stopPropagation();
      selection.clear();
      render();
      return;
    }
    if (event.key === "Escape" && draft && !view.historical) {
      event.preventDefault();
      event.stopPropagation();
      cancel();
      return;
    }
    if (target.dataset.col !== undefined) {
      cellAction(target, event);
      return;
    }
    if (!draft || event.key !== "Enter" || target instanceof HTMLButtonElement) return;
    if (target instanceof HTMLTextAreaElement && !saveShortcut(event)) return;
    event.preventDefault();
    submitEdit(target, event);
  }
  function submitEdit(target: HTMLElement, event: KeyboardEvent) {
    const form = target.closest("form");
    const down = event.shiftKey && saveShortcut(event);
    const button = down
      ? form?.querySelector<HTMLButtonElement>('[name="down"],[name="again"]')
      : undefined;
    form?.requestSubmit(button ?? undefined);
  }
  function restore(form: HTMLFormElement) {
    const pane = form.querySelector<HTMLElement>(".records-scroll")!;
    pane.scrollTo(scroll);
    if (focusFilter) {
      focusFilter = false;
      form.querySelector<HTMLElement>("#records-filter")?.focus();
    }
    if (!returnToCell) return;
    returnToCell = false;
    const primary =
      view.draft?.kind === "create"
        ? primaryField(view.schema.entityTypes[type]?.fields ?? {})
        : undefined;
    const target =
      caret.resume(form, view.draft) ??
      (primary
        ? form.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
            `[data-record-field="${CSS.escape(primary)}"]`,
          )
        : null) ??
      form.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
        "[data-record-field]",
      ) ??
      form.querySelector<HTMLInputElement>('[name="key"]') ??
      form.querySelector<HTMLButtonElement>('[data-col][tabindex="0"]');
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  function startRange(text?: string, cell?: HTMLElement) {
    selection.clear();
    const row =
      cell?.closest("tr")?.sectionRowIndex ??
      view.records.findIndex((record) => record.id === view.active);
    const col = cell ? Number(cell.dataset.col) : view.column;
    range.start(view, { row: Math.max(row, 0), column: Math.max(0, col - 1) }, text);
  }
  function bind(signal: AbortSignal) {
    bindSignal = signal;
    const form = app.querySelector<HTMLFormElement>(".record-collection");
    if (!form) return;
    if (view.draft) caret.remember(form, view.draft, signal);
    bindColumnResize(form, view.widths, signal, () => render());
    bindLinks(form, signal);
    if (range.bind(form, view, signal)) return;
    form.addEventListener(
      "paste",
      (event) => {
        const cell = event.target as HTMLElement;
        if (!Number(cell.dataset.col)) return;
        event.preventDefault();
        startRange(event.clipboardData?.getData("text/plain") ?? "", cell);
      },
      { signal },
    );
    const actions: Record<string, () => void> = {
      "records-collections": () =>
        collectionDialog(options, view, scope ?? {}, activeCollection, install),
      "records-open": () => form.querySelector<HTMLInputElement>("#records-file")?.click(),
      "records-select": () => startRange(),
      "records-add": add,
      "records-wrap": () => {
        wrap = !wrap;
        render();
        app.querySelector<HTMLElement>("#records-wrap")?.focus();
      },
      "records-cancel": cancel,
      "records-preview": preview,
      "records-columns": () => {
        choosing = !choosing;
        render();
        app.querySelector<HTMLElement>("#records-columns")?.focus();
      },
      "records-reset-widths": () => {
        view.widths.clear();
        render();
        app.querySelector<HTMLElement>("#records-columns")?.focus();
      },
      "records-prev": () => movePage(false),
      "records-next": () => movePage(true),
    };
    form.addEventListener(
      "click",
      (event) => {
        const rowCheck = (event.target as HTMLElement).closest<HTMLInputElement>(
          "[data-select-row]",
        );
        if (rowCheck) {
          selection.toggle(rowCheck.dataset.selectRow!, view.records, event.shiftKey);
          render();
          return;
        }
        const button = (event.target as HTMLElement).closest("button");
        if (!button) return;
        if (button.dataset.bulk) selection.runAction(button.dataset.bulk, view);
        else if (button.dataset.col !== undefined) cellAction(button, event);
        else if (button.dataset.moveColumn) reorder(button);
        else actions[button.id]?.();
      },
      { signal },
    );
    form.addEventListener("input", (event) => updateInput(event.target as HTMLInputElement), {
      signal,
    });
    form.addEventListener("change", (event) => change(event.target as HTMLInputElement), {
      signal,
    });
    form.querySelector<HTMLInputElement>("#records-file")?.addEventListener(
      "change",
      (event) => {
        const picker = event.target as HTMLInputElement;
        const file = picker.files?.[0];
        picker.value = "";
        if (file) void openDraft(options, file);
      },
      { signal },
    );
    form.addEventListener("keydown", onKey, { signal });
    form.addEventListener(
      "submit",
      (event) => {
        event.preventDefault();
        void save(form, event.submitter?.getAttribute("name"));
      },
      { signal },
    );
    restore(form);
  }
  function bindLinks(form: HTMLFormElement, signal: AbortSignal) {
    for (const { direction, selected } of view.links) {
      if (!selected) continue;
      void lookups[direction](
        form,
        {
          revision: options.data().snapshotReference.revision,
          type: selected,
          direction,
          ids: view.records.map((row) => row.id),
        },
        signal,
        !view.locked &&
          !draft &&
          !range.active() &&
          !view.schema.relationshipTypes[selected].reference,
      );
    }
  }
  function capture() {
    const pane = app.querySelector<HTMLElement>(".records-scroll");
    if (pane) scroll = { top: pane.scrollTop, left: pane.scrollLeft };
  }
  return {
    shortcuts,
    openShortcut,
    collectionId: () => activeCollection?.id,
    restoreCollection,
    request,
    markup,
    bind,
    enter,
    capture,
    owns: (id: string) => draft?.id === id || range.owns(id),
    hasDraft: () => Boolean(draft) || range.dirty(),
  };
}
