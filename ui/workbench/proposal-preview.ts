import type { Entity, Fields, SchemaObject } from "../../src/core/model.ts";
import { evidence } from "./proposal-evidence.ts";
import { show, highlighted } from "./proposal-values.ts";
import type { Operation } from "../../src/application/commands.ts";
import type { EditingContext } from "./editing-context.ts";
import { readProposal } from "./proposal-read.ts";
import { changedText } from "./authoring-policy.ts";
import { escapeHtml as e } from "./html.ts";
import { titleCase } from "./presentation.ts";
import { describeFields as properties } from "./authoring-fields.ts";
import type { ChangesetResult } from "../../src/application/commands.ts";

import { downloadDraft } from "./proposal-file.ts";
import type { WorkspaceData } from "./workspace-session.ts";
import { reviewGroup } from "./proposal-review.ts";
import { traceControls, bindTrace } from "./proposal-trace.ts";
import type { ProposalTrace } from "../../src/application/proposal-paths.ts";
type Edit = Entity & { key: string; field: string; schemaVersion: number };
type Update = Extract<Operation, { op: "entity.update" }>;
type Options = Pick<EditingContext, "dialog" | "commit"> & {
  owner?: string;
  properties: Pick<import("./property-edits.ts").PropertyEditor, "conflict">;
  data(): WorkspaceData;
  inspect(title: string, body: string): void;
  locked(): boolean;
  historical(): boolean;
};
const key = (entity: Entity) => e(entity.key ?? entity.id);
function difference(draft: Edit, operation: Update) {
  const original = show(draft.fields, draft.field);
  const proposed = show(operation.input.fields, draft.field);
  if (original === proposed) {
    const precise = (fields: Fields) =>
      Object.hasOwn(fields, draft.field) ? JSON.stringify(fields[draft.field]) : "Not set";
    return valuesMarkup(
      e(precise(draft.fields)),
      e(precise(operation.input.fields)),
      draft.version,
    );
  }
  const { before, after } = changedText(original, proposed);
  return valuesMarkup(highlighted(before), highlighted(after), draft.version);
}
function valuesMarkup(before: string, after: string, version: number) {
  return `<div class="proposal-values"><section><strong>Recorded · v${version}</strong><p>${before}</p></section><section><strong>Proposed · not saved</strong><p>${after}</p></section></div>`;
}
function load(draft: Edit, revision: number, trace?: ProposalTrace) {
  return readProposal({
    id: draft.id,
    field: draft.field,
    ...(trace ? { trace } : {}),
    expectedVersion: draft.version,
    expectedSchemaVersion: draft.schemaVersion,
    expectedProjectRevision: revision,
  });
}
type Basis = Awaited<ReturnType<typeof load>>;
function paths({ paths, morePaths, record }: Basis) {
  const rows = paths
    .map(({ link, other }) => {
      const outgoing = link.source === record.id;
      const source = outgoing ? record : other,
        target = outgoing ? other : record;
      return `<details><summary>${key(source)} → ${e(titleCase(link.type))} → ${key(target)}</summary><p>${key(other)} · ${e(titleCase(other.type))} · v${other.version}</p><dl>${properties(other.fields)}</dl><strong>Recorded connection · v${link.version}</strong><dl>${properties(link.fields)}</dl><small>${e(link.id)}</small></details>`;
    })
    .join("");
  return `<section class="proposal-paths"><h3>Connected records to check</h3><p>One step in either direction. A connection does not mean another record must change. Unlinked or more distant effects are not shown.</p>${rows || "<p>No direct connections recorded.</p>"}${morePaths ? "<strong>Only the first 25 connections are shown.</strong>" : ""}</section>`;
}
function contextMarkup(basis: Basis, proposal: Fields) {
  return `<small>Recorded basis · r${basis.projectRevision} · evidence ${basis.evidenceRevision}</small>${paths(basis)}${traceControls(basis)}${basis.paths.length ? '<button type="button" data-group>Review related changes</button>' : ""}${evidence(basis, proposal)}<p><strong>Before applying:</strong> Which connected statements or evaluations need follow-up? Only this property will change. No related records or judgments are updated.</p>`;
}
function visible(form: HTMLElement, dialog: HTMLDialogElement) {
  return form.isConnected && dialog.open;
}
export async function previewProposal(
  options: Options,
  draft: Edit,
  operation: Update,
  revision: number,
  schema: SchemaObject,
  finish: (saved: ChangesetResult | null) => void,
) {
  options.inspect(
    `Preview · ${draft.key} · ${titleCase(draft.field)}`,
    `<form id="proposal-preview" class="workspace-form">${difference(draft, operation)}<div data-context role="status">Reading recorded context…</div><p class="form-error" role="alert"></p><div class="proposal-actions"><button type="button" data-revise>Back to edit</button><button type="button" data-file disabled>Download draft</button><button type="button" data-discard>Discard proposal</button><button type="submit" disabled>Apply change</button></div></form>`,
  );
  const { dialog } = options;
  const form = dialog.querySelector<HTMLFormElement>("#proposal-preview")!;
  const context = form.querySelector<HTMLElement>("[data-context]")!;
  const error = form.querySelector<HTMLElement>(".form-error")!;
  const apply = form.querySelector<HTMLButtonElement>("[type=submit]")!;
  form.querySelector<HTMLButtonElement>("[data-revise]")!.onclick = () => dialog.requestClose();
  form.querySelector<HTMLButtonElement>("[data-discard]")!.onclick = () => {
    if (options.locked()) return;
    dialog.close();
    finish(null);
  };
  try {
    const basis = await load(draft, revision);
    if (!visible(form, dialog)) return;
    context.innerHTML = contextMarkup(basis, operation.input.fields);
    bindTrace(context, basis, (trace) => load(draft, revision, trace));
    const items = [
      { record: basis.record, proposal: operation.input.fields, fields: [draft.field] },
    ];
    const file = form.querySelector<HTMLButtonElement>("[data-file]")!;
    file.disabled = false;
    file.onclick = () => downloadDraft(options.data(), items, error);
    const group = form.querySelector<HTMLButtonElement>("[data-group]");
    if (group)
      group.onclick = () =>
        reviewGroup(options, form, { schema, revision }, items, (_, result) => finish(result));
    const unavailable = () => options.locked() || options.historical();
    apply.disabled = unavailable();
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (apply.disabled || unavailable()) return;
      const saved = await options.commit([operation], error, draft.schemaVersion, {
        expectedProjectRevision: basis.projectRevision,
        expectedEvidenceRevision: basis.evidenceRevision,
      });
      if (!saved) {
        apply.disabled = true;
        return;
      }
      dialog.close();
      finish(saved);
    };
  } catch (reason) {
    context.textContent = "Context unavailable. Return to the edit to try again.";
    error.textContent = reason instanceof Error ? reason.message : String(reason);
  }
}
