import type { SchemaObject } from "../../src/core/model.ts";
import { fieldControls, linkDefaults, primaryField, type Changes } from "./authoring-fields.ts";
import { suggestedKey } from "./authoring-policy.ts";
import type { EditingContext, EditingRecord } from "./editing-context.ts";
import { escapeHtml as e } from "./html.ts";
import { MAX_VISIBLE, titleCase, typeName } from "./presentation.ts";
import { allowedEndpointTypes, connectionOperation } from "./table-link-editor.ts";
import type { Direction } from "./table-links.ts";
import { tableOperation } from "./table-model.ts";
import type { WorkspaceProposal } from "./workspace-proposal.ts";

export type GraphCreateOptions = {
  outgoing: string[];
  incoming: string[];
  outgoingLabel: string;
  incomingLabel: string;
};

export function graphCreateOptions(schema: SchemaObject, recordType: string): GraphCreateOptions {
  const outgoing: string[] = [];
  const incoming: string[] = [];
  for (const [type, def] of Object.entries(schema.relationshipTypes)) {
    if (def.reference) continue;
    if (!def.source || def.source.includes(recordType)) outgoing.push(type);
    if (!def.target || def.target.includes(recordType)) incoming.push(type);
  }
  const prioritize = (list: string[]) =>
    list.sort((a, b) => Number(b === "decomposes_into") - Number(a === "decomposes_into"));
  prioritize(outgoing);
  prioritize(incoming);
  return {
    outgoing,
    incoming,
    outgoingLabel: outgoing.includes("decomposes_into") ? "+ Child" : "+ Outgoing",
    incomingLabel: incoming.includes("decomposes_into") ? "+ Parent" : "+ Upstream",
  };
}

type GraphAuthorContext = EditingContext & {
  proposal?: WorkspaceProposal;
  openDialog(title: string, body: string): void;
  placeConnected(anchorKey: string, nextKey: string, direction: Direction): void;
};

function countObservedTypes(
  allowed: Set<string>,
  anchorType: string,
  relType: string,
  direction: Direction,
  records: ReadonlyMap<string, EditingRecord>,
  links: readonly { source: string; target: string; type: string }[],
) {
  const counts = new Map<string, number>();
  for (const link of links) {
    if (link.type !== relType) continue;
    const anchorEnd = direction === "outgoing" ? link.source : link.target;
    const otherEnd = direction === "outgoing" ? link.target : link.source;
    if (records.get(anchorEnd)?.type !== anchorType) continue;
    const otherType = records.get(otherEnd)?.type;
    if (otherType && allowed.has(otherType))
      counts.set(otherType, (counts.get(otherType) ?? 0) + 1);
  }
  return counts;
}

function preferredEndpointType(
  allowed: string[],
  anchorType: string,
  relType: string,
  direction: Direction,
  records: ReadonlyMap<string, EditingRecord>,
  links: readonly { source: string; target: string; type: string }[],
) {
  const counts = countObservedTypes(
    new Set(allowed),
    anchorType,
    relType,
    direction,
    records,
    links,
  );
  let best = allowed[0];
  let bestCount = 0;
  for (const type of allowed) {
    const count = counts.get(type) ?? 0;
    if (count > bestCount) {
      best = type;
      bestCount = count;
    }
  }
  return best;
}

function routePreview(anchorKey: string, relType: string, direction: Direction, key: string) {
  const target = e(key.trim() || "…");
  return direction === "outgoing"
    ? `${e(anchorKey)} → ${e(titleCase(relType))} → ${target}`
    : `${target} → ${e(titleCase(relType))} → ${e(anchorKey)}`;
}

export function openGraphCreateConnected(
  context: GraphAuthorContext,
  anchor: EditingRecord,
  direction: Direction,
) {
  const { state, dialog, native, notify, render, commit, openDialog } = context;
  if (!native || !anchor.id || state.revision !== context.head()) return;
  const schema = context.schema();
  const options = graphCreateOptions(schema, anchor.type);
  const relations = direction === "outgoing" ? options.outgoing : options.incoming;
  if (!relations.length) return;
  const heading =
    direction === "outgoing" ? options.outgoingLabel.slice(2) : options.incomingLabel.slice(2);
  const stageButton = context.proposal
    ? '<button type="button" data-stage-graph-create>Stage in proposal</button>'
    : "";
  openDialog(
    `Create connected ${heading.toLowerCase()}`,
    `<form id="graph-create-form" class="workspace-form"><p data-route></p><label>Relationship<select name="relation">${relations.map((r) => `<option value="${e(r)}">${e(titleCase(r))}</option>`).join("")}</select></label><label>Record type<select name="endpointType"></select></label><label>Identifier<input name="key" required></label><div data-record-fields></div><div data-link-fields></div><p class="form-error" role="alert"></p><div class="connection-form-actions"><button type="submit">Create and connect</button>${stageButton}<button type="button" data-cancel-graph-create>Cancel</button></div></form>`,
  );
  const form = dialog.querySelector<HTMLFormElement>("#graph-create-form")!;
  const relationSelect = form.querySelector<HTMLSelectElement>('[name="relation"]')!;
  const typeSelect = form.querySelector<HTMLSelectElement>('[name="endpointType"]')!;
  const keyInput = form.querySelector<HTMLInputElement>('[name="key"]')!;
  const routeEl = form.querySelector<HTMLElement>("[data-route]")!;
  const recordHost = form.querySelector<HTMLElement>("[data-record-fields]")!;
  const linkHost = form.querySelector<HTMLElement>("[data-link-fields]")!;
  const error = form.querySelector<HTMLElement>(".form-error")!;
  const recordDrafts = new Map<string, { key: string; changes: Changes }>();
  const linkDrafts = new Map<string, Changes>();
  const newId = crypto.randomUUID();

  function activeDraft(targetType: string) {
    let draft = recordDrafts.get(targetType);
    if (!draft) {
      const known = context.proposal
        ? context.proposal.projectEntities(context.model().records as Map<string, never>)
        : context.model().records;
      draft = { key: suggestedKey(known, targetType), changes: Object.create(null) };
      recordDrafts.set(targetType, draft);
    }
    return draft;
  }
  function updateRoute() {
    routeEl.innerHTML = routePreview(anchor.key, relationSelect.value, direction, keyInput.value);
  }
  function renderRecordFields() {
    const targetType = typeSelect.value;
    const draft = activeDraft(targetType);
    keyInput.value = draft.key;
    updateRoute();
    const defs = schema.entityTypes[targetType]?.fields ?? {};
    recordHost.innerHTML = fieldControls(defs, draft.changes, { dialog: true });
    recordHost.oninput = (event) => {
      const input = event.target as HTMLInputElement;
      if (input.dataset.recordField !== undefined)
        draft.changes[input.dataset.recordField] = input.value;
    };
    const primary = primaryField(defs);
    const focus =
      (primary
        ? recordHost.querySelector<HTMLElement>(`[data-record-field="${CSS.escape(primary)}"]`)
        : null) ?? recordHost.querySelector<HTMLElement>("[data-record-field]");
    focus?.focus();
  }
  function renderLinkFields() {
    const rel = relationSelect.value;
    const defs = schema.relationshipTypes[rel]?.fields ?? {};
    const values = linkDrafts.get(rel) ?? Object.create(null);
    linkDrafts.set(rel, values);
    const sourceVersion = direction === "outgoing" ? anchor.version : 1;
    linkHost.innerHTML = Object.keys(defs).length
      ? `<h3>Connection properties</h3>${fieldControls(defs, values, { link: true, dialog: true, captured: linkDefaults(defs, sourceVersion) })}`
      : "";
    linkHost.oninput = (event) => {
      const input = event.target as HTMLInputElement;
      if (input.dataset.linkField !== undefined) values[input.dataset.linkField] = input.value;
    };
  }
  function syncTypes() {
    const rel = relationSelect.value;
    const types = allowedEndpointTypes(schema, rel, direction);
    const model = context.model();
    const preferred = preferredEndpointType(
      types,
      anchor.type,
      rel,
      direction,
      model.records,
      model.links,
    );
    typeSelect.innerHTML = types
      .map(
        (t) =>
          `<option value="${e(t)}" ${t === preferred ? "selected" : ""}>${e(typeName(t))}</option>`,
      )
      .join("");
    renderLinkFields();
    renderRecordFields();
  }

  keyInput.oninput = () => {
    activeDraft(typeSelect.value).key = keyInput.value;
    updateRoute();
  };
  relationSelect.onchange = syncTypes;
  typeSelect.onchange = renderRecordFields;
  form.querySelector<HTMLButtonElement>("[data-cancel-graph-create]")!.onclick = () =>
    dialog.close();
  syncTypes();

  function buildOperations() {
    const targetType = typeSelect.value;
    const rel = relationSelect.value;
    const draft = activeDraft(targetType);
    const key = draft.key.trim();
    if (state.visible.size >= MAX_VISIBLE) throw new Error("The view is limited to 50 artifacts.");
    const createOp = tableOperation(schema, {
      kind: "create",
      id: newId,
      type: targetType,
      schemaVersion: schema.version,
      key,
      changes: draft.changes,
    });
    if (createOp.op !== "entity.create") throw new Error("Expected a new record.");
    const linkOp = connectionOperation(
      { row: { ...anchor, id: anchor.id! }, schema, direction, type: rel },
      { ...createOp.input, id: newId, version: 1 },
      linkDrafts.get(rel) ?? {},
    );
    return { key, targetType, rel, createOp, linkOp };
  }

  function stagedLink(
    key: string,
    rel: string,
    linkOp: Extract<ReturnType<typeof connectionOperation>, { op: "relationship.create" }>,
  ) {
    const outgoing = direction === "outgoing";
    return {
      id: linkOp.id ?? crypto.randomUUID(),
      sourceId: linkOp.input.source,
      sourceKey: outgoing ? anchor.key : key,
      sourceVersion: outgoing ? anchor.version : 1,
      targetId: linkOp.input.target,
      targetKey: outgoing ? key : anchor.key,
      targetVersion: outgoing ? 1 : anchor.version,
      type: rel,
      fields: linkOp.input.fields,
      schemaVersion: schema.version,
    };
  }

  function stageInProposal(store: WorkspaceProposal) {
    if (state.revision !== context.head()) return;
    error.textContent = "";
    try {
      const { key, targetType, rel, createOp, linkOp } = buildOperations();
      if (context.model().records.has(key)) throw new Error(`Identifier ${key} already exists.`);
      if (linkOp.op !== "relationship.create") throw new Error("Expected a relationship.");
      store.stageCreate({
        id: newId,
        key,
        type: targetType,
        fields: createOp.input.fields,
        schemaVersion: schema.version,
      });
      store.stageLink(stagedLink(key, rel, linkOp));
      context.placeConnected(anchor.key, key, direction);
      state.visible.add(key);
      dialog.close();
      notify(`${key} staged in proposal · not saved`);
      render();
    } catch (reason) {
      error.textContent = reason instanceof Error ? reason.message : String(reason);
    }
  }

  const stageBtn = form.querySelector<HTMLButtonElement>("[data-stage-graph-create]");
  if (stageBtn && context.proposal) stageBtn.onclick = () => stageInProposal(context.proposal!);

  form.onsubmit = async (event) => {
    event.preventDefault();
    if (state.revision !== context.head()) return;
    error.textContent = "";
    try {
      const { key, createOp, linkOp } = buildOperations();
      form.inert = true;
      const result = await commit([createOp, linkOp], error, schema.version).finally(() => {
        form.inert = false;
      });
      if (!result) return;
      context.placeConnected(anchor.key, key, direction);
      state.visible.add(key);
      state.selected = key;
      dialog.close();
      notify(`${key} created and connected · r${context.head()}`);
      render();
    } catch (reason) {
      error.textContent = reason instanceof Error ? reason.message : String(reason);
    }
  };
}
