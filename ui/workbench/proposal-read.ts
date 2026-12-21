import { read } from "../api.ts";
import type { ProposalQuery } from "../../src/application/proposal-context.ts";

function differentRecord(query: ProposalQuery, record: { id: string; version: number }) {
  return record.id !== query.id || record.version !== query.expectedVersion;
}
function differentProject(query: ProposalQuery, revision: number, schema: number) {
  return revision !== query.expectedProjectRevision || schema !== query.expectedSchemaVersion;
}
export async function readProposal(query: ProposalQuery) {
  const result = await read("/api/proposal-context", query);
  if (differentProject(query, result.projectRevision, result.schemaVersion))
    throw new Error("Recorded project does not match this proposal.");
  if (differentRecord(query, result.record) || result.field !== query.field)
    throw new Error("Recorded property does not match this proposal.");
  return result;
}
