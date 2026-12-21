import { canonical } from "../../src/core/evidence.ts";
import type { SavedView } from "../../src/core/presentation.ts";
import {
  collectionScope,
  validateCollection,
  type CollectionScope,
  type CollectionView,
} from "../../src/core/collection.ts";
import type { SchemaObject } from "../../src/core/model.ts";
import type { TableView } from "./table-renderer.ts";
import type * as Native from "./native-client.ts";
import { escapeHtml as e } from "./html.ts";
import { titleCase, typeName } from "./presentation.ts";

export function collectionShortcuts(
  views: SavedView[],
  types: string[],
  active: string | undefined,
  type: string,
  disabled: boolean,
) {
  const saved = views.filter((view) => view.definition.kind === "collection");
  if (!saved.length && !types.length) return "";
  function shortcut(value: string, name: string, selected: boolean) {
    return `<button data-action="collection:${e(value)}" title="${e(name)}" ${selected ? 'aria-current="true"' : ""} ${disabled ? "disabled" : ""}>${e(name)}</button>`;
  }
  const collections = saved.map((view) =>
    shortcut("saved:" + view.id, view.name, active === view.id),
  );
  const records = types.map((key) =>
    shortcut("type:" + key, typeName(key), !active && key === type),
  );
  return `<nav class="collection-shortcuts" aria-label="Table shortcuts">${collections.length ? "<strong>Collections</strong>" + collections.join("") : ""}${records.length ? "<strong>Record types</strong>" + records.join("") : ""}</nav>`;
}

type Context = {
  native: typeof Native | null;
  dialog: HTMLDialogElement;
  inspect(title: string, body: string): void;
  locked(): boolean;
  historical(): boolean;
  render(): void;
  notify(message: string): void;
};
function definition(view: TableView, scope: CollectionScope): CollectionView {
  const result: CollectionView = {
    kind: "collection",
    type: view.type,
    columns: view.columns,
    ...scope,
  };
  if (view.query.trim()) result.search = view.query.trim();
  for (const link of view.links) if (link.selected) result[link.direction] = link.selected;
  return result;
}
export function collectionSummary(
  view: TableView,
  active: SavedView | undefined,
  scope?: CollectionScope,
) {
  const { filter, sort } = scope ?? {};
  return [
    active?.name,
    active &&
      canonical(active.definition) !== canonical(definition(view, scope ?? {})) &&
      "Modified · not saved",
    filter && `${titleCase(filter.field)} ${filter.operator} ${JSON.stringify(filter.value)}`,
    sort && `${titleCase(sort.field)} ${sort.direction === "asc" ? "↑" : "↓"}`,
  ]
    .filter(Boolean)
    .join(" · ");
}
function option(value: string, label: string, selected?: string) {
  return `<option value="${e(value)}" ${value === selected ? "selected" : ""}>${e(label)}</option>`;
}
function controls(view: TableView, scope: CollectionScope, views: SavedView[], active?: SavedView) {
  const fields = view.schema.entityTypes[view.type].fields;
  const scalar = Object.keys(fields).filter((field) => fields[field].type !== "json");
  const choices = (selected?: string) =>
    scalar.map((name) => option(name, titleCase(name), selected)).join("");
  const saved = views.map((item) => option(item.id, item.name, active?.id)).join("");
  return `<form id="collection-form" class="workspace-form">
 ${saved ? `<div class="collection-pair"><label>Saved collection<select name="saved">${saved}</select></label><button type="button" data-open>Open</button><button type="button" data-delete>Delete</button></div>` : ""}
 <h3>${e(typeName(view.type))} · Filter and sort</h3>
 <div class="collection-pair"><label>Filter field<select name="field"><option value="">All records</option>${choices(scope.filter?.field)}</select></label><label data-comparison>Comparison<select name="operator"></select></label><label data-value>Value</label></div>
 <div class="collection-pair"><label>Sort by<select name="sort"><option value="">Identifier (ascending)</option>${choices(scope.sort?.field)}</select></label><label>Direction<select name="direction">${option("asc", "Ascending", scope.sort?.direction)}${option("desc", "Descending", scope.sort?.direction)}</select></label></div>
 <div class="collection-pair"><button type="button" data-apply>Apply to Table</button><button type="button" data-reset>Reset collection</button></div>
 <p>Filter and sort apply before paging. Save the current type, visible property order, link columns and quick filter. Quick text filtering is within each batch. No records or drafts are stored.</p>
 <label>Collection name<input name="collectionName" maxlength="80" value="${e(active?.name)}"></label>
 <div class="collection-pair">${active ? '<button type="submit" value="update">Update collection</button>' : ""}<button type="submit" value="new">Save as new</button></div><p role="alert" class="form-error"></p></form>`;
}
function scopeEditor(form: HTMLFormElement, view: TableView, scope: CollectionScope) {
  const sort = form.querySelector<HTMLSelectElement>("[name=sort]")!;
  const direction = form.querySelector<HTMLSelectElement>("[name=direction]")!;
  const updateDirection = () => {
    direction.disabled = !sort.value;
  };
  sort.onchange = updateDirection;
  updateDirection();
  const field = form.querySelector<HTMLSelectElement>("[name=field]")!;
  const operator = form.querySelector<HTMLSelectElement>("[name=operator]")!;
  const host = form.querySelector<HTMLElement>("[data-value]")!;
  const fields = view.schema.entityTypes[view.type].fields;
  function update() {
    const type = fields[field.value]?.type;
    host.hidden = operator.parentElement!.hidden = !field.value;
    const initial = scope.filter?.field === field.value ? scope.filter : undefined;
    const choices = [["equals", "Equals"]];
    if (type === "number") choices.push(["min", "At least"], ["max", "At most"]);
    if (type === "string") choices.push(["contains", "Contains"]);
    operator.innerHTML = choices
      .map(([key, label]) => option(key, label, initial?.operator))
      .join("");
    const value = String(initial?.value ?? "");
    host.innerHTML =
      "Value" +
      (type === "boolean"
        ? `<select name="value">${option("true", "True", value)}${option("false", "False", value)}</select>`
        : `<input name="value" maxlength="200" ${type === "number" ? 'type="number" step="any"' : ""} value="${e(value)}">`);
  }
  field.onchange = update;
  update();
  return () => {
    const data = new FormData(form);
    const result: Record<string, unknown> = {};
    if (field.value) {
      const raw = String(data.get("value"));
      const type = fields[field.value].type;
      if (type === "number" && !raw.trim()) throw new Error("Enter a number.");
      const value = type === "number" ? Number(raw) : type === "boolean" ? raw === "true" : raw;
      result.filter = { field: field.value, operator: operator.value, value };
    }
    if (data.get("sort"))
      result.sort = { field: data.get("sort"), direction: data.get("direction") };
    return collectionScope(result);
  };
}
function failure(native: typeof Native) {
  const state = native.mutations.snapshot();
  if (state.status === "rejected" && state.error instanceof Error) return state.error.message;
  return "Save not confirmed. Close this dialog and inspect the saved result before retrying.";
}
export function collectionDialog(
  context: Context,
  view: TableView,
  scope: CollectionScope,
  active: SavedView | undefined,
  install: (definition: CollectionView, active?: SavedView) => void,
) {
  const native = context.native;
  if (!native || context.locked() || context.historical()) return;
  const views = native.savedViews.filter((item) => item.definition.kind === "collection");
  context.inspect("Table collections", controls(view, scope, views, active));
  const form = context.dialog.querySelector<HTMLFormElement>("#collection-form")!;
  const error = form.querySelector<HTMLElement>("[role=alert]")!;
  const read = scopeEditor(form, view, scope);
  const choose = () => views.find((item) => item.id === new FormData(form).get("saved"))!;
  function finish(next: CollectionView, saved?: SavedView) {
    validateCollection(view.schema, next);
    install(next, saved);
    context.dialog.close();
    context.render();
  }
  async function run(task: () => void | Promise<void>) {
    if (context.locked() || context.historical()) return;
    form.inert = true;
    error.textContent = "";
    try {
      await task();
    } catch (reason) {
      error.textContent = reason instanceof Error ? reason.message : String(reason);
      if (native?.mutations.snapshot().status === "unknown") context.render();
    } finally {
      form.inert = false;
    }
  }
  const button = (action: string) => form.querySelector<HTMLButtonElement>(`[data-${action}]`)!;
  button("apply").onclick = () => run(() => finish(definition(view, read()), active));
  button("reset").onclick = () => finish(defaultCollection(view.schema, view.type));
  if (views.length) {
    button("open").onclick = () =>
      run(() => {
        const item = choose();
        if (item.definition.kind === "collection") finish(item.definition, item);
      });
    button("delete").onclick = () =>
      run(async () => {
        const item = choose();
        if (!window.confirm(`Delete collection “${item.name}”? Records will not change.`)) return;
        const ok = await native.mutations.run("/api/saved-views/remove", {
          id: item.id,
          expectedVersion: item.version,
        });
        if (!ok) throw new Error(failure(native));
        native.savedViews.splice(native.savedViews.indexOf(item), 1);
        finish(definition(view, scope), item.id === active?.id ? undefined : active);
      });
  }
  form.onsubmit = (event) => {
    event.preventDefault();
    void run(async () => {
      const prior = event.submitter?.getAttribute("value") === "update" ? active : undefined;
      const name = String(new FormData(form).get("collectionName")).trim();
      if (!name) throw new Error("Name the collection.");
      const next = definition(view, read());
      validateCollection(view.schema, next);
      const saved = await native.mutations.run("/api/saved-views", {
        name,
        definition: next,
        expectedSchemaVersion: view.schema.version,
        expectedVersion: prior?.version ?? 0,
        ...(prior ? { id: prior.id } : {}),
      });
      if (!saved) throw new Error(failure(native));
      const index = native.savedViews.findIndex((item) => item.id === saved.id);
      if (index < 0) native.savedViews.push(saved);
      else native.savedViews[index] = saved;
      finish(next, saved);
    });
  };
}
function defaultCollection(schema: SchemaObject, type: string): CollectionView {
  const view: CollectionView = {
    kind: "collection",
    type,
    columns: Object.keys(schema.entityTypes[type].fields),
  };
  const parents = schema.relationshipTypes.decomposes_into;
  if (parents && (!parents.target || parents.target.includes(type)))
    view.incoming = "decomposes_into";
  return view;
}
