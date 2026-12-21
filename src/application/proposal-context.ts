import { ensure, type Relationship } from "../core/model.ts";
import type { Transaction } from "./ports/repository.ts";
import { queryShape } from "./native-query-support.ts";
import { compareCapturedInputs } from "./receipt-comparison.ts";
import { expectVersion, expectProjectRevision } from "./version-guard.ts";
import { boundedEngineeringState, currentEngineeringState } from "./engineering-state.ts";

import { proposalPaths, type ProposalTrace } from "./proposal-paths.ts";
export type ProposalQuery = {
  trace?: ProposalTrace;
  id: string;
  field: string;
  expectedVersion: number;
  expectedSchemaVersion: number;
  expectedProjectRevision: number;
};

async function neighbors(tx: Transaction, id: string) {
  const page = await tx.query("relationship", { incident: id, limit: 25 });
  const paths = [];
  for (const link of page.items as Relationship[]) {
    const other = await tx.get("entity", link.source === id ? link.target : link.source);
    ensure(other, "referential_integrity", "Missing connection endpoint");
    paths.push({ link, other });
  }
  return { paths, morePaths: Boolean(page.nextAfter) };
}
async function declaredUses(tx: Transaction, id: string) {
  const page = await tx.impactReceipts({ entityIds: [id], relationshipIds: [], limit: 5 });
  const state = boundedEngineeringState(
    currentEngineeringState(tx),
    4 * 1024 * 1024,
    "Declared inputs exceed the preview read budget.",
  );
  const uses = [];
  for (const receipt of page.items) {
    // Compare only matching declarations. This is not the overall receipt status or a new judgment.
    const inputs = receipt.inputs.filter((input) => input.entityId === id);
    const projected = { ...receipt, inputs, relationshipInputs: undefined };
    const comparison = await compareCapturedInputs(tx, projected, state);
    uses.push({
      output: receipt.output,
      outcome: receipt.outcome,
      at: receipt.at,
      comparison,
      superseded: (await tx.impactSupersession(receipt.id)).count > 0,
    });
  }
  return { uses, moreUses: Boolean(page.nextAfter) };
}
/** Read the recorded basis only. Draft values never travel in a query URL or become evidence. */
export async function proposalContext(tx: Transaction, query: ProposalQuery) {
  queryShape(
    query,
    ["id", "field", "expectedVersion", "expectedSchemaVersion", "expectedProjectRevision", "trace"],
    "Invalid proposal context",
  );
  const { id, field } = query;
  ensure(
    typeof id === "string" && id && typeof field === "string" && field,
    "validation",
    "Choose a record and property",
  );
  const projectRevision = await tx.headRevision();
  expectProjectRevision(projectRevision, query.expectedProjectRevision);
  const record = await tx.get("entity", id);
  ensure(record, "not_found", "Record no longer available");
  expectVersion(record.version, query.expectedVersion);
  const schema = await tx.get("schema", "project");
  ensure(schema, "validation", "Project has no model");
  expectVersion(schema.version, query.expectedSchemaVersion, true);
  ensure(
    Object.hasOwn(schema.entityTypes, record.type) &&
      Object.hasOwn(schema.entityTypes[record.type].fields, field),
    "validation",
    "Unknown property",
  );
  return {
    projectRevision,
    evidenceRevision: await tx.impactEvidenceRevision(),
    schemaVersion: schema.version,
    record,
    field,
    connectionTypes: Object.keys(schema.relationshipTypes).sort(),
    trace: query.trace === undefined ? null : await proposalPaths(tx, id, schema, query.trace),
    ...(await neighbors(tx, id)),
    ...(await declaredUses(tx, id)),
  };
}
