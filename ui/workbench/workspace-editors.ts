import { createRecordTable } from "./record-table.ts";
import { propertyEditor, type Owner } from "./property-edits.ts";
import { textDraftChanged } from "./artifact-draft.ts";
import type { EditingContext } from "./editing-context.ts";
import type { MatrixDraft } from "./matrix-types.ts";
import type { WorkspaceProposal } from "./workspace-proposal.ts";

type Options = Omit<Parameters<typeof createRecordTable>[0], "properties" | "inspect"> & {
  state: EditingContext["state"] & { matrixDraft: MatrixDraft | null };
  proposal?: WorkspaceProposal;
  open(title: string, body: string): void;
};
// A closed, untouched form must not turn into an apparent edit after a different surface saves.
export function releaseCleanEditors({ state, model }: Pick<EditingContext, "state" | "model">) {
  const inspected = state.pinnedInspector ?? state.selected;
  for (const [key, draft] of state.drafts) {
    if (inspected === key && (state.inlineField || state.editing)) continue;
    if (!textDraftChanged(model().records.get(key), draft)) state.drafts.delete(key);
  }
}
function inspectorOwns({ state, records }: Options, id: string) {
  const inspected = state.pinnedInspector ?? state.selected;
  for (const [key, draft] of state.drafts) {
    if (draft.expectedId !== id) continue;
    if (inspected === key && (state.inlineField || state.editing)) return true;
    if (textDraftChanged(records().get(key), draft)) return true;
  }
  return false;
}
function inspect(options: Options, title: string, body: string) {
  const { app, dialog } = options;
  const revision = options.data().snapshotReference.revision;
  const origin = document.activeElement?.closest(
    ".inline-edit,.editor-fields,#matrix-cell-form,.record-collection",
  );
  const editor =
    origin?.querySelector<HTMLElement>("#inline-value,[data-record-field],#draft-title") ??
    app.querySelector<HTMLElement>(".record-collection [data-record-field]");
  options.open(title, body);
  dialog.addEventListener(
    "close",
    () => {
      if (
        options.data().snapshotReference.revision !== revision &&
        dialog.querySelector("[data-acknowledge-outcome]")
      )
        options.render();
      if (editor?.isConnected) editor.focus({ preventScroll: true });
    },
    { once: true },
  );
}
export function createWorkspaceEditors(options: Options) {
  function owners(id: string) {
    const held: Owner[] = [];
    const matrix = options.state.matrixDraft;
    if (table.owns(id)) held.push("Table");
    if (matrix?.kind === "artifact" && matrix.id === id) held.push("Matrix");
    if (inspectorOwns(options, id)) held.push("Inspector");
    return held;
  }
  const context = {
    ...options,
    owners,
    inspect: (title: string, body: string) => inspect(options, title, body),
  };
  const properties = propertyEditor(context, "Table");
  const table = createRecordTable({ ...context, properties, commit: properties.commit });
  function resumeOwner(id?: string) {
    if (!id) return;
    const owner = owners(id)[0];
    if (
      owner === "Inspector" &&
      options.state.inspector &&
      (options.state.inlineField || options.state.editing)
    )
      return;
    return owner;
  }
  return {
    resumeOwner,
    table,
    inspectorProperties: propertyEditor(context, "Inspector"),
    matrixProperties: propertyEditor(context, "Matrix"),
  };
}
