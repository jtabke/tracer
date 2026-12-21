import type { Operation } from "../../src/application/commands.ts";
import { changedProperties } from "./property-update.ts";
import { createMatrixInput } from "./matrix-input.ts";
import { locate, focusCell } from "./matrix-selection.ts";
import { matrixProposal } from "./matrix-proposal.ts";
import { primaryField } from "./authoring-fields.ts";
import { suggestedKey } from "./authoring-policy.ts";
import { allowedTypes } from "./relationship-policy.ts";
import { MAX_VISIBLE } from "./presentation.ts";
import type { MatrixActions, MatrixDraft, MatrixEditorContext } from "./matrix-types.ts";

function beginRoot(get: () => MatrixEditorContext) {
  const { state, data, head, native, model } = get();
  if (!native || state.revision !== head || state.matrixDraft) return;
  state.matrixDraft = {
    kind: "root",
    origin: document.activeElement?.matches("[data-grid-create-root]") ? "row" : "toolbar",
    type: state.matrixRootType,
    key: suggestedKey(model.records, state.matrixRootType),
    changes: {},
    schemaVersion: data.schema.version,
    id: crypto.randomUUID(),
  };
  get().render();
  get()
    .app.querySelector<HTMLInputElement>("#matrix-cell-popover [data-record-field]")
    ?.focus({ preventScroll: true });
}
function beginEdit(
  get: () => MatrixEditorContext,
  row: number,
  column: number,
  mode: "replace" | "add" | "artifact" = "replace",
  seed: string | null = null,
) {
  row = Number(locate(get(), row, column)?.dataset.gridRow ?? row);
  const { state, projection, model, data, head, native } = get();
  if (!native || state.revision !== head || state.matrixDraft) return;
  const line = projection.rows[row];
  if (!line) return;
  const link =
    model.links.find(
      (link) =>
        link.id === state.edge &&
        link.source === line.keys[column - 1] &&
        link.type === state.matrixSteps[column - 1]?.type,
    ) ?? model.links.find((link) => link.id === line.links[column - 1]);
  const key =
    column === state.matrixSteps.length &&
    line.terminals?.some((item) => item.key === state.selected)
      ? state.selected
      : line.keys[column];
  const record = model.records.get(key ?? "");
  function captureArtifactDraft() {
    if (!record || !get().properties.available(record.id)) return;
    state.matrixDraft = {
      kind: "artifact",
      row,
      column,
      key: record.key,
      type: record.type,
      changes: {},
      id: record.id,
      version: record.version,
      fields: { ...record.fields },
      schemaVersion: data.schema.version,
      quickTitle: seed !== null,
    };
    const definitions = data.schema.entityTypes[record.type]?.fields ?? {};
    const primary = primaryField(definitions);
    if (seed !== null && primary && definitions[primary].type === "string")
      state.matrixDraft.changes = { [primary]: seed };

    return true;
  }
  function captureRelationshipDraft() {
    const source = model.records.get(line.keys[column - 1] ?? ""),
      step = state.matrixSteps[column - 1];
    if (
      !source ||
      !step ||
      !allowedTypes(data.schema, source, { type: step.targetType }).includes(step.type)
    )
      return;
    const existing = mode === "add" ? null : link;
    const target = existing ? model.records.get(existing.target) : undefined;
    state.matrixDraft = {
      kind: "relationship",
      row,
      column,
      ...(existing
        ? { mode: "replace" as const, version: existing.version }
        : { mode: "add" as const, version: undefined }),
      sourceKey: source.key,
      sourceId: source.id,
      sourceVersion: source.version,
      type: step.type,
      targetType: step.targetType,
      targetKey: existing?.target ?? "",
      targetId: target?.id,
      targetVersion: target?.version,
      changes: {},
      linkChanges: {},
      query: seed ?? "",
      id: existing?.id ?? crypto.randomUUID(),
      fields: { ...(existing?.fields ?? {}) },
      schemaVersion: data.schema.version,
    };

    return true;
  }
  if (column === 0 || mode === "artifact") {
    if (!captureArtifactDraft()) return;
  } else if (!captureRelationshipDraft()) return;
  get().render();
  focusEditor(get().app, seed);
}

function focusEditor(app: HTMLElement, seed: string | null) {
  const input = app.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
    "#matrix-cell-form input, #matrix-cell-form textarea, #matrix-cell-form select",
  );
  input?.focus();
  if (
    seed !== null &&
    (input instanceof HTMLTextAreaElement ||
      (input instanceof HTMLInputElement && input.type === "text"))
  )
    input.setSelectionRange(seed.length, seed.length);
}

function expandRequiredDetails(
  context: MatrixEditorContext,
  draft: MatrixDraft,
  get: () => MatrixEditorContext,
) {
  if (
    draft.kind === "artifact" ||
    draft.expanded ||
    (draft.kind === "relationship" && !draft.create)
  )
    return false;
  const type = draft.kind === "root" ? draft.type : draft.targetType;
  const definitions = context.data.schema.entityTypes[type]?.fields ?? {};
  const primary = primaryField(definitions);
  const more = Object.entries(definitions).some(
    ([name, field]) => field.required && name !== primary,
  );
  if (!more) return false;
  draft.expanded = true;
  context.render();
  get().app.querySelector<HTMLElement>("#matrix-cell-popover :invalid:not(form)")?.focus();
  return true;
}
function reviewArtifact(
  get: () => MatrixEditorContext,
  draft: Extract<MatrixDraft, { kind: "artifact" }>,
  op: Operation,
  preview: boolean,
) {
  if (op.op !== "entity.update") return false;
  if (!changedProperties(draft.fields, op.input.fields).length && !preview) {
    cancelGridEdit(get);
    return true;
  }
  if (!preview) return false;
  try {
    get().properties.preview(draft, draft.schemaVersion, op.input.fields, (saved) => {
      if (saved) finishSave(get, draft, draft.key);
      else cancelGridEdit(get);
    });
  } catch (error) {
    draft.error = error instanceof Error ? error.message : String(error);
    get().render();
  }
  return true;
}
async function saveDraft(get: () => MatrixEditorContext, form: HTMLFormElement, preview = false) {
  const context = get(),
    { state } = context,
    draft = state.matrixDraft;
  if (!draft) return;
  if (expandRequiredDetails(context, draft, get)) return;
  const proposal = matrixProposal(context, draft);
  if (proposal.status !== "ready") {
    if (proposal.error) {
      draft.error = proposal.error;
      form.querySelector<HTMLElement>(".form-error")!.textContent = proposal.error;
    }
    return;
  }
  const { operations, selected } = proposal;
  if (draft.kind === "artifact" && reviewArtifact(get, draft, operations[0], preview)) return;
  const controls = [
    ...form.querySelectorAll<
      HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | HTMLButtonElement
    >("input,textarea,select,button"),
  ];
  controls.forEach((control) => (control.disabled = true));
  const result = await context.commit(
    operations,
    form.querySelector<HTMLElement>(".form-error"),
    draft.schemaVersion,
  );
  if (!result) {
    const locked = state.readBlocked || context.native?.mutations.snapshot().status === "unknown";
    controls.forEach((control) => (control.disabled = locked));
    draft.error = form.querySelector<HTMLElement>(".form-error")?.textContent ?? undefined;
    return;
  }
  finishSave(get, draft, selected);
}
function finishSave(get: () => MatrixEditorContext, draft: MatrixDraft, selected: string) {
  const context = get(),
    { state } = context;
  state.matrixDraft = null;
  state.selected = selected;
  state.historySubject = null;
  state.edge = draft.kind === "relationship" ? draft.id : null;
  if (draft.kind === "root") {
    state.matrixSubject = selected;
    state.matrixRootType = draft.type;
    state.matrixCell = null;
    state.matrixAnchor = null;
  }
  if (state.visible.size < MAX_VISIBLE) state.visible.add(selected);
  if (draft.kind === "relationship")
    state.recentConnection = { id: draft.id, source: draft.sourceKey, target: selected };
  context.notify(
    draft.kind === "relationship"
      ? `Connected to ${selected} · r${get().head}`
      : `Saved · r${get().head}`,
  );
  context.render();
  if (draft.kind !== "root") focusCell(get(), draft.row, draft.column);
}
function cancelGridEdit(get: () => MatrixEditorContext) {
  const context = get(),
    { state, native } = context;
  if (state.saving || native?.mutations.snapshot().status === "unknown") return;
  const draft = state.matrixDraft;
  if (!draft) return;
  state.matrixDraft = null;
  context.render();
  if (draft.kind !== "root") focusCell(get(), draft.row, draft.column);
  else
    get()
      .app.querySelector<HTMLElement>(
        draft.origin === "row" ? "[data-grid-create-root]" : '[data-action="create-artifact"]',
      )
      ?.focus({ preventScroll: true });
}

// One binding lifetime per workspace; drafts remain owned by workspace state.
export function createGridEditor(get: () => MatrixEditorContext) {
  let binding: ReturnType<typeof createMatrixInput>;
  const actions: MatrixActions = {
    beginRoot: () => {
      binding.cancelSelection();
      beginRoot(get);
    },
    beginEdit: (...args) => {
      binding.cancelSelection();
      beginEdit(get, ...args);
    },
    save: (form, preview) => saveDraft(get, form, preview),
    cancel: () => cancelGridEdit(get),
  };
  binding = createMatrixInput(get, actions);
  return {
    bind: binding.bind,
    dispose: binding.dispose,
    beginRoot: actions.beginRoot,
    cancel: actions.cancel,
  };
}
