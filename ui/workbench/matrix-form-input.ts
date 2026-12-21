import { suggestedKey, saveShortcut } from "./authoring-policy.ts";
import type {
  MatrixActions,
  MatrixContext,
  MatrixDraft,
  RelationshipDraft,
} from "./matrix-types.ts";

function updateField(
  draft: MatrixDraft,
  input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
) {
  const { name, value, dataset } = input;
  if (dataset.recordField !== undefined)
    draft.changes = { ...draft.changes, [dataset.recordField]: value };
  else if (dataset.linkField !== undefined && draft.kind === "relationship")
    draft.linkChanges = { ...draft.linkChanges, [dataset.linkField]: value };
  else if (name === "key") draft.key = value;
  else if (name === "query" && draft.kind === "relationship") draft.query = value;
}
function bindPicker(
  get: () => MatrixContext,
  form: HTMLFormElement,
  draft: RelationshipDraft,
  signal: AbortSignal,
) {
  function finishPick(commit: boolean) {
    const next = get().app.querySelector<HTMLFormElement>("#matrix-cell-form");
    const field = next?.querySelector<HTMLElement>("[data-link-field]");
    const missing = next?.querySelector<HTMLElement>("[data-link-field]:invalid");
    if (missing) missing.focus();
    else if (commit || !field) next?.requestSubmit();
    else field.focus();
  }
  function pick(button: HTMLButtonElement | null | undefined, commit = false) {
    if (!button || button.disabled) return;
    const chosen = get().model.records.get(button.dataset.pickerKey!);
    if (!chosen) return;
    draft.targetKey = chosen.key;
    draft.targetId = chosen.id;
    draft.targetVersion = chosen.version;
    get().render();
    finishPick(commit);
  }
  for (const button of form.querySelectorAll<HTMLButtonElement>("[data-picker-key]"))
    button.addEventListener("click", () => pick(button), { signal });
  function searchKey(event: KeyboardEvent) {
    const buttons = [
      ...form.querySelectorAll<HTMLButtonElement>("[data-picker-key]:not(:disabled)"),
    ];
    if (event.key === "ArrowDown") {
      event.preventDefault();
      buttons[0]?.focus();
    }
    if (event.key !== "Enter" || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    if (draft.targetKey) {
      finishPick(true);
      return;
    }
    pick(
      form.querySelector<HTMLButtonElement>(
        '[data-picker-key][aria-selected="true"]:not(:disabled)',
      ) ?? buttons[0],
      true,
    );
  }
  form
    .querySelector<HTMLInputElement>('[name="query"]')
    ?.addEventListener("keydown", searchKey, { signal });
  const choices = [...form.querySelectorAll<HTMLButtonElement>("[data-picker-key]:not(:disabled)")];
  choices.forEach((button, index) => {
    button.tabIndex = -1;
    button.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          pick(button, true);
        }
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          choices[
            Math.max(0, Math.min(choices.length - 1, index + (event.key === "ArrowDown" ? 1 : -1)))
          ]?.focus();
        }
      },
      { signal },
    );
  });
  form.querySelector("[data-cell-create]")?.addEventListener(
    "click",
    () => {
      Object.assign(draft, {
        create: true,
        targetId: null,
        targetVersion: null,
        newId: crypto.randomUUID(),
        key: suggestedKey(get().model.records, draft.targetType),
        expanded: false,
        fullDetails: false,
        changes: {},
      });
      get().render();
      get().app.querySelector<HTMLInputElement>("#matrix-cell-form [data-record-field]")?.focus();
    },
    { signal },
  );
}
/** Bind only this rendered form; rerenders abort the scope without discarding its draft. */
export function bindMatrixForm(
  get: () => MatrixContext,
  form: HTMLFormElement,
  actions: MatrixActions,
  signal: AbortSignal,
) {
  const draft = get().state.matrixDraft;
  if (!draft) return;
  for (const input of form.querySelectorAll<
    HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
  >("input,textarea,select"))
    input.addEventListener(
      "input",
      () => {
        updateField(draft, input);
        if (input.name !== "query" || draft.kind !== "relationship") return;
        draft.targetKey = "";
        draft.targetId = null;
        draft.targetVersion = null;
        const caret = (input as HTMLInputElement).selectionStart;
        get().render();
        const field = get().app.querySelector<HTMLInputElement>('[name="query"]');
        field?.focus();
        field?.setSelectionRange(caret, caret);
      },
      { signal },
    );
  form.querySelector("[data-cell-details]")?.addEventListener(
    "click",
    () => {
      draft.expanded = true;
      draft.fullDetails = true;
      get().render();
      get()
        .app.querySelector<HTMLElement>(
          '#matrix-cell-popover label + label [data-record-field], #matrix-cell-popover [name="key"]',
        )
        ?.focus();
    },
    { signal },
  );
  form.querySelector<HTMLSelectElement>('[name="type"]')?.addEventListener(
    "change",
    (event) => {
      if (draft.kind !== "root") return;
      const next = (event.currentTarget as HTMLSelectElement).value;
      draft.byType ??= new Map();
      draft.byType.set(draft.type, { changes: draft.changes, key: draft.key });
      const prior = draft.byType.get(next);
      draft.changes = prior?.changes ?? {};
      draft.type = next;
      draft.key = prior?.key ?? suggestedKey(get().model.records, draft.type);
      get().render();
    },
    { signal },
  );
  if (draft.kind === "relationship") bindPicker(get, form, draft, signal);
  form.querySelector("[data-cell-preview]")?.addEventListener(
    "click",
    () => {
      if (form.reportValidity()) void actions.save(form, true);
    },
    { signal },
  );
  form.querySelector("[data-cell-cancel]")?.addEventListener("click", actions.cancel, { signal });
  form.querySelector("[data-cell-edit-artifact]")?.addEventListener(
    "click",
    () => {
      if (draft.kind === "root") return;
      get().state.matrixDraft = null;
      actions.beginEdit(draft.row, draft.column, "artifact");
    },
    { signal },
  );
  form.addEventListener(
    "keydown",
    (event) => {
      if (event.isComposing) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        actions.cancel();
      }
      if (saveShortcut(event)) {
        event.preventDefault();
        form.requestSubmit();
      }
    },
    { signal },
  );
  form.addEventListener(
    "submit",
    (event) => {
      event.preventDefault();
      void actions.save(form);
    },
    { signal },
  );
}
