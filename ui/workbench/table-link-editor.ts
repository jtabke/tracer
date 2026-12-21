import type { Entity, SchemaObject } from "../../src/core/model.ts";
import type { Operation } from "../../src/application/commands.ts";
import type { EditingContext } from "./editing-context.ts";
import type { Connection, Direction } from "./table-links.ts";
import type { WorkspaceEntity } from "./workspace-snapshot.ts";
import { escapeHtml as e } from "./html.ts";
import {
  describeFields as describe,
  fieldControls,
  linkDefaults,
  proposedFields,
  primaryField,
  type Changes,
} from "./authoring-fields.ts";
import { titleCase, typeName } from "./presentation.ts";
import { displayValue, tableOperation } from "./table-model.ts";
import { suggestedKey } from "./authoring-policy.ts";
import { read } from "../api.ts";

export type LinkContext = Pick<EditingContext, "dialog" | "commit" | "render" | "notify"> & {
  records(): Map<string, WorkspaceEntity>;
  inspect(title: string, body: string): void;
  locked(): boolean;
};
export type LinkSubject = {
  row: WorkspaceEntity;
  schema: SchemaObject;
  direction: Direction;
  type: string;
};
export type AddConnectionInitial = {
  mode?: "existing" | "create";
  selected?: Entity;
  query?: string;
};
export function allowedEndpointTypes(schema: SchemaObject, type: string, direction: Direction) {
  const incoming = direction === "incoming";
  return (
    schema.relationshipTypes[type][incoming ? "source" : "target"] ??
    Object.keys(schema.entityTypes)
  );
}
export function hasRequiredLinkFields(schema: SchemaObject, type: string) {
  return Object.values(schema.relationshipTypes[type].fields).some((field) => field.required);
}
function ends({ direction, row }: LinkSubject, other: Entity) {
  return direction === "incoming" ? { source: other, target: row } : { source: row, target: other };
}
export function routeLabel(subject: LinkSubject, other?: Entity) {
  if (!other) {
    const incoming = subject.direction === "incoming";
    const anchor = e(subject.row.key);
    return `${incoming ? "…" : anchor} → ${e(titleCase(subject.type))} → ${incoming ? anchor : "…"}`;
  }
  const { source, target } = ends(subject, other);
  return `${e(source.key ?? source.id)} → ${e(titleCase(subject.type))} → ${e(target.key ?? target.id)}`;
}
function saveHandler(context: LinkContext, subject: LinkSubject, build: () => Operation[]) {
  const form = context.dialog.querySelector<HTMLFormElement>("#connection-form")!;
  const error = form.querySelector<HTMLElement>(".form-error")!;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (context.locked()) return;
    try {
      const operations = build();
      const saved = await context.commit(operations, error, subject.schema.version);
      if (!saved) return;
      context.dialog.close();
      context.notify(`Connection saved · ${subject.row.key}`);
      context.render();
    } catch (reason) {
      error.textContent = String(reason);
    }
  };
}
function changes(host: HTMLElement) {
  const values: Changes = Object.create(null);
  host.addEventListener("input", (event) => {
    const input = event.target as HTMLInputElement;
    const name = input.dataset.linkField ?? input.dataset.recordField;
    if (name !== undefined) values[name] = input.value;
  });
  return values;
}
export function inspectConnection(
  context: LinkContext,
  subject: LinkSubject,
  { other, link }: Connection,
  editable: boolean,
) {
  const definitions = subject.schema.relationshipTypes[link.type].fields;
  const edit = editable && !link.reference && Object.keys(definitions).length > 0;
  const body = `<section class="record-source"><p>${routeLabel(subject, other)}</p><dl>${describe(other.fields)}</dl><small>Record v${other.version} · Connection ${e(link.id)} · v${link.version}</small><h3>Connection properties</h3><dl>${describe(link.fields) || "No values"}</dl></section>`;
  context.inspect(
    `${other.key ?? other.id} · ${typeName(other.type)}`,
    body +
      (edit
        ? `<button type="button" id="edit-link-fields">Edit connection properties</button><form id="connection-form" class="workspace-form" hidden>${fieldControls(definitions, {}, { captured: link.fields, link: true, dialog: true })}<p class="form-error" role="alert"></p><button type="submit">Save connection</button></form>`
        : ""),
  );
  if (!edit) return;
  const form = context.dialog.querySelector<HTMLFormElement>("#connection-form")!;
  const button = context.dialog.querySelector<HTMLButtonElement>("#edit-link-fields")!;
  button.onclick = () => {
    button.remove();
    form.hidden = false;
    form.querySelector<HTMLElement>("[data-link-field]")?.focus();
  };
  const values = changes(form);
  saveHandler(context, subject, () => {
    if (!Object.keys(values).length) throw new Error("Change a property before saving.");
    const fields = proposedFields(definitions, values, link.fields);
    return [
      {
        op: "relationship.update",
        id: link.id,
        expectedVersion: link.version,
        input: { type: link.type, source: link.source, target: link.target, fields },
      },
    ];
  });
}
function candidatePicker(
  form: HTMLFormElement,
  schema: SchemaObject,
  choose: (item?: Entity) => void,
) {
  const search = form.querySelector<HTMLInputElement>("[data-search]")!;
  const results = form.querySelector<HTMLElement>("[data-results]")!;
  let generation = 0;
  async function load(type: string, after?: string) {
    const request = ++generation;
    results.textContent = "Searching…";
    try {
      const page = await read("/api/entities", {
        type,
        search: search.value.trim() || undefined,
        limit: 10,
        after,
      });
      if (request !== generation || !form.isConnected) return;
      results.textContent = page.items.length ? "" : "No matches";
      const primary = primaryField(schema.entityTypes[type].fields);
      for (const item of page.items) {
        const button = document.createElement("button");
        button.type = "button";
        const value = primary ? displayValue(item.fields[primary]) : "";
        button.textContent = `${item.key ?? item.id} · ${value.slice(0, 100)}`;
        button.onclick = () => {
          choose(item);
          results.replaceChildren();
        };
        results.append(button);
      }
      if (page.nextAfter) {
        const more = document.createElement("button");
        more.type = "button";
        more.textContent = "Next matches";
        more.onclick = () => load(type, page.nextAfter);
        results.append(more);
      }
    } catch {
      if (request === generation)
        results.textContent = "Search unavailable. Change the search to retry.";
    }
  }
  return (type: string, active: boolean) => {
    generation++;
    results.replaceChildren();
    search.disabled = !active;
    search.oninput = () => {
      choose();
      void load(type);
    };
    if (active) void load(type);
  };
}
export function connectionOperation(
  subject: LinkSubject,
  other: Entity,
  values: Changes,
): Operation {
  const { source, target } = ends(subject, other);
  const definitions = subject.schema.relationshipTypes[subject.type].fields;
  const fields = proposedFields(definitions, values, linkDefaults(definitions, source.version));
  return {
    op: "relationship.create",
    id: crypto.randomUUID(),
    rejectExisting: true,
    expectedEndpoints: { sourceVersion: source.version, targetVersion: target.version },
    input: { source: source.id, target: target.id, type: subject.type, fields },
  };
}
function creationForm(subject: LinkSubject) {
  const { schema, type, direction } = subject;
  const incoming = direction === "incoming";
  const types = allowedEndpointTypes(schema, type, direction);
  return `<form class="workspace-form" id="connection-form"><p data-route>${routeLabel(subject)}</p><label>${incoming ? "Source" : "Target"} type<select data-endpoint-type>${types.map((t) => `<option value="${e(t)}">${e(typeName(t))}</option>`).join("")}</select></label><label>Record<select data-mode><option value="existing">Find existing</option><option value="create">Create new</option></select></label><div data-find><label>Search records<input type="search" maxlength="200" data-search></label><div class="connection-candidates" data-results aria-live="polite"></div></div><div data-new></div><div data-properties></div><p role="alert" class="form-error"></p><button type="submit">Connect</button></form>`;
}
export function addConnection(
  context: LinkContext,
  subject: LinkSubject,
  initial?: AddConnectionInitial,
) {
  const { schema, type } = subject;
  context.inspect("Add connection", creationForm(subject));
  const form = context.dialog.querySelector<HTMLFormElement>("#connection-form")!;
  const mode = form.querySelector<HTMLSelectElement>("[data-mode]")!;
  const endpoint = form.querySelector<HTMLSelectElement>("[data-endpoint-type]")!;
  const properties = form.querySelector<HTMLElement>("[data-properties]")!;
  const values = changes(properties);
  const definitions = schema.relationshipTypes[type].fields;
  const drafts = new Map<string, { key: string; changes: Changes }>();
  const id = crypto.randomUUID();
  const host = form.querySelector<HTMLElement>("[data-new]")!;
  let selected: Entity | undefined;
  const routeEl = form.querySelector<HTMLElement>("[data-route]")!;
  const placeholder = routeEl.innerHTML;
  function choose(item?: Entity) {
    selected = item;
    routeEl.innerHTML = item ? routeLabel(subject, item) : placeholder;
    const version = subject.direction === "incoming" ? (item?.version ?? 1) : subject.row.version;
    properties.innerHTML = Object.keys(definitions).length
      ? `<h3>Connection properties</h3>${fieldControls(definitions, values, { link: true, dialog: true, captured: linkDefaults(definitions, version) })}`
      : "";
  }
  const search = candidatePicker(form, schema, choose);
  function seedDraft(target: string) {
    const existing = drafts.get(target);
    if (existing) return existing;
    const next: Changes = Object.create(null);
    const primary = primaryField(schema.entityTypes[target].fields);
    if (initial?.query && primary && schema.entityTypes[target].fields[primary]?.type === "string")
      next[primary] = initial.query;
    const draft = { key: suggestedKey(context.records(), target), changes: next };
    drafts.set(target, draft);
    return draft;
  }
  function refresh() {
    const creating = mode.value === "create";
    const target = endpoint.value;
    choose();
    search(target, !creating);
    form.querySelector<HTMLElement>("[data-find]")!.hidden = creating;
    form.querySelector("button[type=submit]")!.textContent = creating
      ? "Create and connect"
      : "Connect";
    host.replaceChildren();
    if (!creating) return;
    const draft = seedDraft(target);
    host.innerHTML = `<label>Identifier<input required data-key-input value="${e(draft.key)}"></label>${fieldControls(schema.entityTypes[target].fields, draft.changes, { dialog: true })}`;
    host.oninput = (event) => {
      const input = event.target as HTMLInputElement;
      const field = input.dataset.recordField;
      if (field === undefined) draft.key = input.value;
      else draft.changes[field] = input.value;
    };
  }
  mode.onchange = endpoint.onchange = refresh;
  if (
    initial?.selected &&
    allowedEndpointTypes(schema, type, subject.direction).includes(initial.selected.type)
  )
    endpoint.value = initial.selected.type;
  if (initial?.mode) mode.value = initial.mode;
  refresh();
  if (initial?.selected) choose(initial.selected);
  saveHandler(context, subject, () => {
    if (mode.value === "existing") {
      if (!selected) throw new Error("Choose a matching record.");
      return [connectionOperation(subject, selected, values)];
    }
    const draft = drafts.get(endpoint.value)!;
    const op = tableOperation(schema, {
      kind: "create",
      id,
      type: endpoint.value,
      schemaVersion: schema.version,
      ...draft,
    });
    if (op.op !== "entity.create") throw new Error("Expected a new record.");
    return [op, connectionOperation(subject, { ...op.input, id, version: 1 }, values)];
  });
}
