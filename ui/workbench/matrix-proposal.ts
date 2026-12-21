import { propertyUpdate } from "./property-update.ts";
import type { Operation } from "../../src/application/commands.ts";
import type { Fields, SchemaObject } from "../../src/core/model.ts";
import { proposedFields, linkDefaults } from "./authoring-fields.ts";
import type {
  ArtifactDraft,
  MatrixDraft,
  MatrixModel,
  RelationshipDraft,
  RootDraft,
} from "./matrix-types.ts";

type Context = { model: MatrixModel; data: { schema: SchemaObject } };
type Result =
  | { status: "ready"; operations: Operation[]; selected: string }
  | { status: "invalid"; error?: string };
const invalid = (error?: string): Result => ({ status: "invalid", error });
export function duplicateTarget(model: MatrixModel, draft: RelationshipDraft, key: string) {
  return model.links.some(
    (link) =>
      link.id !== draft.id &&
      link.source === draft.sourceKey &&
      link.target === key &&
      link.type === draft.type,
  );
}
function artifactProposal(context: Context, draft: ArtifactDraft | RootDraft): Result {
  const type = draft.type;
  if (!draft.key.trim()) return invalid("Enter an identifier.");
  const fields = proposedFields(
    context.data.schema.entityTypes[type].fields,
    draft.changes,
    draft.kind === "artifact" ? draft.fields : {},
  );
  return {
    status: "ready",
    selected: draft.key.trim(),
    operations: [
      draft.kind === "root"
        ? {
            op: "entity.create",
            id: draft.id,
            input: { type: draft.type, key: draft.key.trim(), fields },
          }
        : propertyUpdate(draft, fields),
    ],
  };
}
function relationshipFields(context: Context, draft: RelationshipDraft): Fields {
  const definitions = context.data.schema.relationshipTypes[draft.type].fields;
  return proposedFields(definitions, draft.linkChanges, {
    ...(draft.mode === "add" ? linkDefaults(definitions, draft.sourceVersion) : {}),
    ...draft.fields,
  });
}
function newTargetOperation(context: Context, draft: RelationshipDraft): Operation | null {
  if (!draft.newId || !draft.key?.trim()) return null;
  const fields = proposedFields(
    context.data.schema.entityTypes[draft.targetType].fields,
    draft.changes,
  );
  return {
    op: "entity.create",
    id: draft.newId,
    input: { type: draft.targetType, key: draft.key.trim(), fields },
  };
}
function relationshipProposal(context: Context, draft: RelationshipDraft): Result {
  const target = draft.create ? null : context.model.records.get(draft.targetKey);
  if (!draft.create && !target) return invalid("Choose a target.");
  if (target && duplicateTarget(context.model, draft, target.key))
    return invalid("This artifact is already linked by this relationship type.");
  const operations: Operation[] = [];
  if (draft.create) {
    const entity = newTargetOperation(context, draft);
    if (!entity) return invalid("Enter an identifier.");
    operations.push(entity);
  }
  const targetId = draft.targetId ?? draft.newId;
  if (!targetId) return invalid("Choose a target.");
  const input = {
    source: draft.sourceId,
    target: targetId,
    type: draft.type,
    fields: relationshipFields(context, draft),
  };
  operations.push(
    draft.mode === "replace"
      ? { op: "relationship.update", id: draft.id, expectedVersion: draft.version, input }
      : {
          op: "relationship.create",
          id: draft.id,
          input,
          rejectExisting: true,
          expectedEndpoints: {
            sourceVersion: draft.sourceVersion,
            targetVersion: draft.targetVersion ?? 1,
          },
        },
  );
  return { status: "ready", operations, selected: draft.create ? draft.key!.trim() : target!.key };
}
/** Build one guarded native proposal without changing the draft, model, or DOM. */
export function matrixProposal(context: Context, draft: MatrixDraft): Result {
  if (draft.schemaVersion !== context.data.schema.version)
    return invalid("The model changed. Review your draft before reopening the editor.");
  try {
    return draft.kind === "relationship"
      ? relationshipProposal(context, draft)
      : artifactProposal(context, draft);
  } catch (error) {
    return invalid(error instanceof Error ? error.message : String(error));
  }
}
