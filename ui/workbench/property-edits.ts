import type { ChangesetResult } from "../../src/application/commands.ts";
import type { Entity, Fields } from "../../src/core/model.ts";
import { changedProperties, propertyUpdate } from "./property-update.ts";
import type { EditingContext } from "./editing-context.ts";
import type { WorkspaceData } from "./workspace-session.ts";
import { previewProposal } from "./proposal-preview.ts";
import { reviewGroup } from "./proposal-review.ts";

export type Owner = "Table" | "Matrix" | "Inspector";

type Options = Pick<EditingContext, "dialog" | "commit" | "notify" | "render"> & {
  data(): WorkspaceData;
  locked(): boolean;
  historical(): boolean;
  inspect(title: string, body: string): void;
  owners(id: string): Owner[];
};
export type PropertyEditor = ReturnType<typeof propertyEditor>;
/** Editors keep their own transient controls. Ownership is derived from those live drafts, not a second cache. */
export function propertyEditor(options: Options, owner: Owner) {
  function conflict(id: string, own = true) {
    const held = options.owners(id).find((source) => !own || source !== owner);
    if (held) return `This record has a pending edit in ${held}. Save or cancel it there first.`;
  }
  function available(id: string) {
    const reason = conflict(id);
    if (!reason) return true;
    options.notify(reason);
    options.render();
    return false;
  }
  const commit: EditingContext["commit"] = async (operations, error, ...rest) => {
    for (const [index, op] of operations.entries()) {
      if (op.op !== "entity.update") continue;
      const reason = conflict(op.id, owner === "Table" || index === 0);
      if (!reason) continue;
      if (error) error.textContent = reason;
      else {
        options.notify(reason);
        options.render();
      }
      return null;
    }
    return options.commit(operations, error, ...rest);
  };
  function preview(
    record: Entity,
    schemaVersion: number,
    proposal: Fields,
    finish: (result: ChangesetResult | null) => void,
  ) {
    const data = options.data(),
      schema = data.schema;
    if (options.locked() || options.historical()) return;
    if (!("id" in schema) || schema.version !== schemaVersion)
      throw new Error("Model changed. Reopen the edit.");
    const fields = changedProperties(record.fields, proposal);
    if (!fields.length) throw new Error("Change a value before previewing.");
    const revision = data.snapshotReference.revision;
    const context = { ...options, commit, owner, properties: { conflict } };
    if (fields.length === 1) {
      void previewProposal(
        context,
        { ...record, key: record.key ?? record.id, field: fields[0], schemaVersion },
        propertyUpdate(record, proposal),
        revision,
        schema,
        finish,
      );
      return;
    }
    options.inspect("Review changes", '<form class="workspace-form" id="range-review"></form>');
    const form = options.dialog.querySelector<HTMLFormElement>("#range-review")!;
    reviewGroup(context, form, { schema, revision }, [{ record, proposal, fields }], (_, result) =>
      finish(result),
    );
  }
  return { available, conflict, commit, preview };
}
