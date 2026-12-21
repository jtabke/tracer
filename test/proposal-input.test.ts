import test from "node:test";
import assert from "node:assert/strict";
import type { CapturedInput } from "../src/core/evidence.ts";
import { compareProposalInput } from "../src/core/proposal-input.ts";

const captured: CapturedInput = {
  entityId: "note",
  entity: {
    id: "note",
    type: "finding",
    version: 1,
    fields: { score: 0, flag: false, metadata: { a: 1, b: 2 }, removed: null },
  },
  links: [],
};
test("proposal comparison preserves missing values, scalar types and structural JSON equality", () => {
  const current = { score: 0, flag: false, metadata: { b: 2, a: 1 }, added: null };
  assert.deepEqual(compareProposalInput(captured, current, "score", { score: "0" }), {
    kind: "property",
    currentMatches: true,
    proposalMatches: false,
    otherDifferences: ["removed", "added"],
  });
  assert.deepEqual(
    compareProposalInput({ ...captured, fields: ["flag", "metadata"] }, current, "flag", {}),
    { kind: "property", currentMatches: true, proposalMatches: false, otherDifferences: [] },
  );
  assert.deepEqual(compareProposalInput({ ...captured, fields: ["added"] }, current, "added", {}), {
    kind: "property",
    currentMatches: false,
    proposalMatches: true,
    otherDifferences: [],
  });
  assert.deepEqual(
    compareProposalInput({ ...captured, fields: ["metadata"] }, current, "metadata", {
      metadata: { b: 2, a: 3 },
    }),
    { kind: "property", currentMatches: true, proposalMatches: false, otherDifferences: [] },
  );
});
test("proposal comparison never projects native values onto external content or excluded properties", () => {
  const current = captured.entity.fields;
  assert.deepEqual(
    compareProposalInput({ ...captured, facet: "content" }, current, "score", { score: 1 }),
    { kind: "content" },
  );
  assert.deepEqual(
    compareProposalInput({ ...captured, fields: ["flag"] }, current, "score", { score: 1 }),
    { kind: "excluded", fields: ["flag"] },
  );
});
