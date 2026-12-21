import type { ChangesetResult } from "../../src/application/commands.ts";
import { changedProperties } from "./property-update.ts";
import { validateFields, type Entity } from "../../src/core/model.ts";
import { fieldControls, proposedFields, type Changes } from "./authoring-fields.ts";
import type { EditingContext } from "./editing-context.ts";
import { escapeHtml as e } from "./html.ts";
import {
  bindEvidence,
  checkGroup,
  differences,
  groupContext,
  groupMarkup,
  operations,
  type Item,
  type Scope,
} from "./proposal-group.ts";

import type { WorkspaceData } from "./workspace-session.ts";
import { downloadDraft, parseDraft, restoreItem, fileLimit } from "./proposal-file.ts";
type Options = Pick<EditingContext, "dialog" | "commit"> & {
  owner?: string;
  properties: Pick<import("./property-edits.ts").PropertyEditor, "conflict">;
  data(): WorkspaceData;
  locked(): boolean;
  historical(): boolean;
};
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
function relatedEditor(
  form: HTMLFormElement,
  scope: Scope,
  record: Entity,
  stage: (item?: Item) => void,
  previous?: Item,
) {
  const definitions = scope.schema.entityTypes[record.type].fields;
  const captured = previous?.proposal ?? record.fields;
  const changes: Changes = Object.create(null);
  form.innerHTML = `<h3>Edit ${e(record.key ?? record.id)} · v${record.version}</h3><p>Only changed properties will be included. Nothing is saved until you apply the whole proposal.</p>${fieldControls(definitions, changes, { captured })}<p class="form-error" role="alert"></p><div class="proposal-actions"><button type="button">Cancel edit</button><button type="submit">Include in proposal</button></div>`;
  form.querySelector("button")!.onclick = () => stage();
  form.oninput = (event) => {
    const control = event.target as HTMLInputElement;
    if (control.dataset.recordField) changes[control.dataset.recordField] = control.value;
    event.stopPropagation();
  };
  form.onsubmit = (event) => {
    event.preventDefault();
    try {
      const proposal = proposedFields(definitions, changes, captured);
      validateFields(scope.schema.entityTypes[record.type], proposal);
      const fields = changedProperties(record.fields, proposal);
      if (!fields.length) throw new Error("Change at least one property.");
      stage({ record, proposal, fields });
    } catch (error) {
      form.querySelector("[role=alert]")!.textContent = message(error);
    }
  };
  form.querySelector<HTMLElement>("[data-record-field]")?.focus();
}
function markup(items: Item[], extra: boolean, owner: string) {
  return `${differences(items)}${extra ? '<button type="button" data-undo>Undo last related edit</button>' : ""}<div data-review>Reading connections and captured inputs…</div><p class="form-error" role="alert"></p><div class="proposal-actions"><button type="button" data-file disabled>Download draft</button><button type="button" data-back>Back to ${e(owner)}</button><button type="submit" disabled>Apply changes</button></div>`;
}
export function reviewGroup(
  options: Options,
  form: HTMLFormElement,
  scope: Scope,
  initial: Item[],
  done: (count: number, result: ChangesetResult) => void,
  restored?: Awaited<ReturnType<typeof groupContext>>,
) {
  const { dialog } = options;
  const items = [...initial];
  const owner = options.owner ?? "Table";
  const original = dialog.oncancel;
  let editing = false;
  const fromFile = Boolean(restored);
  const changed = () => editing || items.some((item, i) => initial[i] !== item);
  const warning = fromFile
    ? "Discard edits made since opening the draft file?"
    : `Discard related edits? The original ${owner} draft will remain.`;
  const unload = (event: BeforeUnloadEvent) => {
    if (changed()) {
      event.preventDefault();
      event.returnValue = true;
    }
  };
  window.addEventListener("beforeunload", unload);
  dialog.addEventListener("close", () => window.removeEventListener("beforeunload", unload), {
    once: true,
  });
  dialog.oncancel = (event) => {
    if (changed() && !window.confirm(warning)) event.preventDefault();
    else original?.call(dialog, event);
  };
  form.id = "range-review";
  dialog.querySelector("#dialog-title")!.textContent = `Review ${owner} changes`;
  const blocked = () => options.locked() || options.historical();
  function edit(record: Entity, index = items.length) {
    const reason = options.properties.conflict(record.id, false);
    if (reason) {
      form.querySelector("[role=alert]")!.textContent = reason;
      return;
    }
    editing = true;
    relatedEditor(
      form,
      scope,
      record,
      (item) => {
        if (item) {
          const candidate = [...items];
          candidate[index] = item;
          checkGroup(candidate);
          items[index] = item;
        }
        editing = false;
        void render();
      },
      items[index],
    );
  }
  function bindAdd(panel: HTMLElement, others: Entity[]) {
    const add = panel.querySelector<HTMLButtonElement>("[data-add]");
    if (add) add.onclick = () => edit(others[panel.querySelector("select")!.selectedIndex]);
  }
  function revise() {
    if (!fromFile) return;
    const diffs = form.querySelector(".range-diffs")!;
    diffs.insertAdjacentHTML(
      "beforebegin",
      "<p>Opened from a file. Verify every change before applying. Evidence reflects the current project. Download again to keep revisions to this draft.</p>",
    );
    diffs.insertAdjacentHTML(
      "afterend",
      `<label>Draft record<select data-revise-record>${items.map(({ record }, i) => `<option value="${i}">${e(record.key ?? record.id)}</option>`).join("")}</select></label><button type="button" data-update>Revise draft record</button>`,
    );
    form.querySelector<HTMLButtonElement>("[data-update]")!.onclick = () => {
      const index = form.querySelector<HTMLSelectElement>("[data-revise-record]")!.selectedIndex;
      edit(items[index].record, index);
    };
  }
  function navigation() {
    form.querySelector<HTMLButtonElement>("[data-back]")!.onclick = () => dialog.requestClose();
    const undo = form.querySelector<HTMLButtonElement>("[data-undo]");
    if (undo)
      undo.onclick = () => {
        items.pop();
        void render();
      };
  }
  async function render() {
    form.oninput = (event) => event.stopPropagation();
    form.onsubmit = (event) => event.preventDefault();
    form.innerHTML = markup(items, items.length > initial.length, owner);
    navigation();
    const panel = form.querySelector<HTMLElement>("[data-review]")!;
    const active = () => panel.isConnected && dialog.open;
    const error = form.querySelector<HTMLElement>("[role=alert]")!;
    try {
      checkGroup(items);
      const contexts = restored ?? (await groupContext(items, scope, active));
      restored = undefined;
      if (!contexts || !active()) return;
      const { html, others } = groupMarkup(contexts);
      panel.innerHTML = html;
      bindEvidence(panel, items, contexts);
      bindAdd(panel, others);
      enableApply(contexts[0].evidenceRevision, error);
    } catch (reason) {
      panel.innerHTML = '<button type="button">Retry review</button>';
      panel.querySelector("button")!.onclick = () => void render();
      error.textContent = "Context unavailable. " + message(reason);
    }
  }
  function failed(error: HTMLElement) {
    if (blocked()) {
      form
        .querySelectorAll<HTMLButtonElement>("[data-add],[data-undo],[data-update],[data-file]")
        .forEach((control) => (control.disabled = true));
      return;
    }
    const retry = document.createElement("button");
    retry.type = "button";
    retry.textContent = "Refresh review";
    retry.onclick = () => void render();
    error.after(retry);
  }
  function enableApply(evidenceRevision: number, error: HTMLElement) {
    revise();
    const file = form.querySelector<HTMLButtonElement>("[data-file]")!;
    file.disabled = false;
    file.onclick = () => downloadDraft(options.data(), items, error);
    const apply = form.querySelector<HTMLButtonElement>("[type=submit]")!;
    apply.disabled = blocked();
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (apply.disabled || blocked()) return;
      const saved = await options.commit(operations(items), error, scope.schema.version, {
        expectedProjectRevision: scope.revision,
        expectedEvidenceRevision: evidenceRevision,
      });
      apply.disabled = true;
      if (!saved) return failed(error);
      dialog.close();
      done(items.length, saved);
    };
  }
  void render();
}
type OpenOptions = Options &
  Pick<EditingContext, "render" | "notify"> & { inspect(title: string, body: string): void };
async function readDraftFile(data: WorkspaceData, file: File) {
  if (file.size > fileLimit) throw new Error("Draft file exceeds 2 MiB.");
  return parseDraft(data, await file.text());
}
function checkAvailability(options: OpenOptions, edits: ReturnType<typeof parseDraft>) {
  for (const { record } of edits) {
    const reason = options.properties.conflict(record.id, false);
    if (reason) throw new Error(reason);
  }
}
export async function openDraft(options: OpenOptions, file: File) {
  const data = options.data();
  if (options.historical() || options.locked() || !("id" in data.schema)) return;
  options.inspect(
    "Open proposal",
    '<form class="workspace-form" id="range-review"><p role="status">Checking draft against recorded versions…</p></form>',
  );
  const form = options.dialog.querySelector<HTMLFormElement>("#range-review")!;
  const active = () => form.isConnected && options.dialog.open;
  try {
    const edits = await readDraftFile(data, file);
    checkAvailability(options, edits);
    const scope = { schema: data.schema, revision: data.snapshotReference.revision };
    const contexts = await groupContext(edits, scope, active);
    if (!contexts || !active()) return;
    const items = edits.map((edit, i) => restoreItem(data, edit, contexts[i].record));
    checkGroup(items);
    reviewGroup(
      options,
      form,
      scope,
      items,
      (count) => {
        options.notify(`${count} records saved in one changeset.`);
        options.render();
      },
      contexts,
    );
  } catch (reason) {
    form.querySelector("[role=status]")!.textContent = "Draft not opened. " + message(reason);
  }
}
