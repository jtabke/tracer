import assert from "node:assert/strict";
import test from "node:test";
import { parseDraft, serializeDraft, restoreItem } from "../ui/workbench/proposal-file.ts";
import { projectWorkspace } from "../ui/workbench/workspace-snapshot.ts";
import { tableBatch } from "../ui/workbench/table-batch.ts";
import {
  collectionRows,
  tableOperation,
  tableDestination,
  type TableDraft,
} from "../ui/workbench/table-model.ts";
import { suggestedKey } from "../ui/workbench/authoring-policy.ts";
import { clampColumnWidth, columnWidthAttr } from "../ui/workbench/table-columns.ts";
import { compatibleRelations } from "../ui/workbench/table-selection.ts";
import { createWorkspaceProposal } from "../ui/workbench/workspace-proposal.ts";
import { renderProposalBanner } from "../ui/workbench/workspace-proposal-review.ts";
import type { SchemaObject } from "../src/core/model.ts";

const schema: SchemaObject = {
  id: "project",
  version: 4,
  entityTypes: {
    note: {
      fields: {
        text: { type: "string", required: true },
        cost: { type: "number" },
        verified: { type: "boolean" },
        details: { type: "json" },
      },
    },
  },
  relationshipTypes: {},
};
const row = {
  id: "original",
  key: "N1",
  version: 3,
  type: "note",
  title: "N1",
  statement: "",
  fields: { text: "Original", cost: 0, verified: false, details: { before: true } },
};

const page = {
  schema,
  type: "note",
  columns: ["text", "cost", "verified", "details"],
  records: [row, { ...row, id: "second", key: "N2", version: 7 }],
};
const origin = { row: 0, column: 0 };
test("Property draft files preserve removals and typed changes but never command or unrelated data", () => {
  const projectRevision = 7;
  const data = projectWorkspace(
    { schema, projectRevision, entities: [row], relationships: [] },
    [],
    [{ id: "head", actor: "author", at: "now", projectRevision, schemaVersion: 4 }],
  );
  const proposal = { text: "Revised", verified: true, details: null };
  const source = serializeDraft(data, [
    { record: row, fields: ["cost", "verified", "details", "text"], proposal },
  ]);
  const [edit] = parseDraft(data, source);
  assert.deepEqual(restoreItem(data, edit, row).proposal, proposal);
  assert.doesNotMatch(source, /Original|author|before|commandId/);
  assert.throws(() => restoreItem(data, edit, { ...row, version: 4 }), /changed/);
  const file = JSON.parse(source);
  const parse = (patch: object) => parseDraft(data, JSON.stringify({ ...file, ...patch }));
  for (const key of ["head", "project", "revision", "schema"])
    assert.throws(() => parse({ [key]: "other" }), /different project/);
  assert.throws(() => parse({ operations: [] }), /Unknown property/);
  assert.throws(() => parse({ edits: [...file.edits, ...file.edits] }), /Repeated draft record/);
  const changes = (...list: object[]) => parse({ edits: [{ ...file.edits[0], changes: list }] })[0];
  assert.throws(() => changes({ name: "text" }, { name: "text" }), /Repeated draft property/);
  assert.throws(() => restoreItem(data, changes({ name: "text" }), row), /Required field/);
  assert.throws(
    () => restoreItem(data, changes({ name: "__proto__", value: {} }), row),
    /Unknown draft/,
  );
  assert.throws(() => restoreItem(data, changes({ name: "cost", value: 0 }), row), /unchanged/);
  assert.throws(() => restoreItem(data, changes({ name: "cost", value: "2" }), row));
});
test("A pending edit in another editor rejects the whole range before undo history changes", () => {
  const batch = tableBatch(page, origin, (id) =>
    id === "second" ? "Finish Matrix first." : undefined,
  );
  batch.paste("Prior");
  batch.undo();
  assert.throws(() => batch.paste("One\nTwo"), /Finish Matrix/);
  assert.deepEqual(batch.changes(), []);
  assert.equal(batch.canRedo(), true);
  batch.redo();
  assert.equal(batch.changes()[0].after, "Prior");
});
test("Table paste preserves quoted tabs, newlines, literal formulas and native identity", () => {
  const batch = tableBatch(page, origin);
  batch.paste('"One\t""quoted""\nline"\t-1.5e2\tTRUE\t{"n":2}\r\n=literal\t0\tFalse\tnull\r\n');
  assert.deepEqual(batch.operations(), [
    {
      op: "entity.update",
      id: "original",
      expectedVersion: 3,
      input: {
        fields: { text: 'One\t"quoted"\nline', cost: -150, verified: true, details: { n: 2 } },
      },
    },
    {
      op: "entity.update",
      id: "second",
      expectedVersion: 7,
      input: { fields: { text: "=literal", cost: 0, verified: false, details: null } },
    },
  ]);
  assert.equal(
    batch.matches({ ...page, records: [{ ...row, id: "reused" }, page.records[1]] }),
    false,
  );
  assert.equal(
    batch.matches({ ...page, records: [{ ...row, version: 4 }, page.records[1]] }),
    false,
  );
  assert.equal(batch.matches({ ...page, schema: { ...schema, version: 5 } }), false);
  assert.equal(batch.matches({ ...page, columns: ["cost"] }), false);
});
test("Bad paste never changes earlier staged work or the redo stack", () => {
  const batch = tableBatch(page, origin);
  batch.paste("New");
  batch.paste("Later");
  batch.undo();
  const before = batch.operations();
  for (const bad of [
    "N\t1\tFALSE\nM\t2\tno",
    '"unclosed',
    "a\tb\nc",
    "a\nb\nc",
    "a\tInfinity",
    "a\t1\ttrue\t{",
    "a\t1\ttrue\t1e999",
    "\t0",
    "a\tb\tc\td\te",
    "x".repeat(512 * 1024 + 1),
    Array(501).fill("x").join("\t"),
  ]) {
    assert.throws(() => batch.paste(bad));
    assert.deepEqual(batch.operations(), before);
  }
  batch.redo();
  assert.equal(batch.changes()[0].after, "Later");
  batch.undo();
  batch.paste("Replacement");
  assert.equal(batch.canRedo(), false);
  assert.deepEqual(row.fields, {
    text: "Original",
    cost: 0,
    verified: false,
    details: { before: true },
  });
});
test("Fill uses staged values and visible columns only; empty optional cells remove values", () => {
  const batch = tableBatch({ ...page, columns: ["cost", "details"] }, origin);
  batch.paste("7\t");
  batch.select({ row: 1, column: 1 }, true);
  assert.throws(() => batch.paste("1\t2"), /dimensions/);
  batch.fill();
  assert.equal(batch.operations().length, 2);
  for (const op of batch.operations()) {
    assert.equal(op.op, "entity.update");
    assert.deepEqual(op.input.fields, { text: "Original", cost: 7, verified: false });
  }
  batch.undo();
  assert.equal(batch.operations().length, 1);
  batch.undo();
  assert.deepEqual(batch.operations(), []);
  batch.select(origin, false);
  batch.paste("0");
  assert.deepEqual(batch.operations(), []);
  batch.select(origin, false);
  assert.throws(() => batch.fill(), /two rows/);
});
test("Table membership follows native page order, not window order or a reused key", () => {
  const second = { ...row, id: "other", key: "N2" };
  const records = new Map([
    [row.key, row],
    [second.key, second],
  ]);
  const ids = ["other", "original"];
  assert.deepEqual(collectionRows(records, "note", ids, "false").matches, [second, row]);
  assert.deepEqual(collectionRows(records, "note", [], "").matches, []);
  assert.deepEqual(collectionRows(records, "note", ["original"], "N2").matches, []);
  assert.deepEqual(collectionRows(records, "note", undefined, "BEFORE").matches, [row, second]);
  records.set("N1", { ...row, id: "reused" });
  assert.deepEqual(collectionRows(records, "note", ids, "").matches, [second]);
});

test("Table proposals capture the original version and preserve non-visible fields", () => {
  const draft: TableDraft = {
    kind: "edit",
    ...row,
    schemaVersion: 4,
    changes: { text: "New" },
    field: "text",
  };
  const original = structuredClone(draft);
  assert.deepEqual(tableOperation(schema, draft), {
    op: "entity.update",
    id: row.id,
    expectedVersion: 3,
    input: { fields: { ...row.fields, text: "New" } },
  });
  assert.deepEqual(draft, original);
  assert.throws(() => tableOperation({ ...schema, version: 5 }, draft), /model changed/);
  const create: TableDraft = {
    kind: "create",
    key: "  N2 ",
    type: "note",
    id: "created",
    schemaVersion: 4,
    changes: { text: "New", cost: "0", verified: "false", details: "null" },
  };
  assert.deepEqual(tableOperation(schema, create), {
    op: "entity.create",
    id: "created",
    input: {
      key: "N2",
      type: "note",
      fields: { text: "New", cost: 0, verified: false, details: null },
    },
  });
  assert.throws(() => tableOperation(schema, { ...create, key: " " }), /identifier/);
  assert.throws(() => tableOperation(schema, { ...create, changes: {} }), /Required/);
});

test("Table keyboard movement respects row bounds and allows tabbing out of the grid", () => {
  const go = (r: number, c: number, key: string, back = false) =>
    tableDestination(r, c, key, back, 3, 2);
  assert.deepEqual(go(0, 2, "Tab"), { row: 1, col: 0 });
  assert.deepEqual(go(1, 0, "Tab", true), { row: 0, col: 2 });
  assert.equal(go(1, 2, "Tab"), undefined);
  assert.equal(go(0, 0, "Tab", true), undefined);
  assert.deepEqual(go(0, 2, "Home"), { row: 0, col: 0 });
  assert.deepEqual(go(0, 0, "End"), { row: 0, col: 2 });
  assert.deepEqual(go(0, 0, "ArrowUp"), { row: 0, col: 0 });
  assert.deepEqual(go(1, 0, "ArrowDown"), { row: 1, col: 0 });
  assert.deepEqual(go(0, 0, "ArrowLeft"), { row: 0, col: 0 });
  assert.deepEqual(go(1, 1, "ArrowRight"), { row: 1, col: 2 });
  assert.equal(go(0, 0, "F2"), undefined);
});

test("Intelligent identifier suggestions pick dominant prefix, preserve padding and avoid collisions", () => {
  const mixed = new Map([
    ["OLD-1", { key: "OLD-1", type: "component_requirement" }],
    ["CMP-01", { key: "CMP-01", type: "component_requirement" }],
    ["CMP-02", { key: "CMP-02", type: "component_requirement" }],
    ["CMP-12", { key: "CMP-12", type: "component_requirement" }],
  ]);
  assert.equal(suggestedKey(mixed, "component_requirement"), "CMP-13");

  const threeDigit = new Map([
    ["REQ-001", { key: "REQ-001", type: "requirement" }],
    ["REQ-009", { key: "REQ-009", type: "requirement" }],
  ]);
  assert.equal(suggestedKey(threeDigit, "requirement"), "REQ-010");

  const rollover = new Map([["REQ-099", { key: "REQ-099", type: "requirement" }]]);
  assert.equal(suggestedKey(rollover, "requirement"), "REQ-100");

  const empty = new Map<string, { key: string; type: string }>();
  assert.equal(suggestedKey(empty, "component_requirement"), "CR-01");
  assert.equal(suggestedKey(empty, "safety-case"), "SC-01");

  const crossType = new Map([
    ["F-01", { key: "F-01", type: "other" }],
    ["f-02", { key: "f-02", type: "other" }],
  ]);
  assert.equal(suggestedKey(crossType, "finding"), "F-03");
});

test("Column width clamping and compatible relation discovery obey schema constraints", () => {
  assert.equal(clampColumnWidth(40), 96);
  assert.equal(clampColumnWidth(240.6), 241);
  assert.equal(clampColumnWidth(999), 640);
  const widths = new Map([["field:text", 260]]);
  assert.equal(columnWidthAttr(widths, "field:text"), ' data-resized style="--col-width:260px"');
  assert.equal(columnWidthAttr(widths, "field:score"), "");

  const relSchema: SchemaObject = {
    ...schema,
    entityTypes: {
      a: { fields: { title: { type: "string" } } },
      b: { fields: { title: { type: "string" } } },
    },
    relationshipTypes: {
      links: { source: ["a"], target: ["b"], fields: {} },
      ref: { source: ["a"], target: ["b"], reference: true, fields: {} },
      any: { fields: {} },
    },
  };
  assert.deepEqual(
    compatibleRelations(relSchema, "a").map((r) => `${r.direction}:${r.type}`),
    ["outgoing:links", "incoming:any", "outgoing:any"],
  );
  assert.deepEqual(
    compatibleRelations(relSchema, "b").map((r) => `${r.direction}:${r.type}`),
    ["incoming:links", "incoming:any", "outgoing:any"],
  );
});

test("Workspace proposal compiles dependency-ordered operations, cascades removals and guards schema version", () => {
  const proposal = createWorkspaceProposal();
  proposal.stageCreate({
    id: "new-1",
    key: "CMP-13",
    type: "component_requirement",
    fields: { title: "Calibration rev", statement: "Store rev." },
    schemaVersion: 4,
  });
  assert.throws(
    () =>
      proposal.stageCreate({
        id: "new-2",
        key: "cmp-13",
        type: "component_requirement",
        fields: {},
        schemaVersion: 4,
      }),
    /already staged/,
  );
  proposal.stageUpdate({
    id: row.id,
    key: row.key,
    type: row.type,
    version: row.version,
    before: row.fields,
    after: { ...row.fields, text: "Updated" },
    changedFields: ["text"],
    schemaVersion: 4,
  });
  proposal.stageUpdate({
    id: row.id,
    key: row.key,
    type: row.type,
    version: row.version,
    before: row.fields,
    after: { ...row.fields, cost: 5 },
    changedFields: ["cost"],
    schemaVersion: 4,
  });
  assert.deepEqual(proposal.stagedUpdateFor(row.id)?.changedFields, ["text", "cost"]);

  proposal.stageLink({
    id: "link-1",
    sourceId: row.id,
    sourceKey: row.key,
    sourceVersion: row.version,
    targetId: "new-1",
    targetKey: "CMP-13",
    targetVersion: 1,
    type: "decomposes_into",
    fields: { scope: "calibration" },
    schemaVersion: 4,
  });
  assert.throws(
    () =>
      proposal.stageLink({
        id: "link-dup",
        sourceId: row.id,
        sourceKey: row.key,
        sourceVersion: row.version,
        targetId: "new-1",
        targetKey: "CMP-13",
        targetVersion: 1,
        type: "decomposes_into",
        fields: {},
        schemaVersion: 4,
      }),
    /already staged/,
  );
  assert.deepEqual(proposal.summary(), { total: 3, creates: 1, updates: 1, links: 1 });
  assert.match(
    renderProposalBanner(proposal, true),
    /Proposed changes · 3.*1 new · 1 edit · 1 link/,
  );
  assert.equal(renderProposalBanner(proposal, false), "");
  const ops = proposal.operations(4);
  assert.deepEqual(
    ops.map((o) => o.op),
    ["entity.create", "entity.update", "relationship.create"],
  );
  assert.throws(() => proposal.operations(5), /model changed/);

  const baseRecords = new Map([[row.key, row]]);
  const projected = proposal.projectEntities(baseRecords);
  assert.equal(projected.has("CMP-13"), true);
  assert.equal(baseRecords.has("CMP-13"), false);

  proposal.removeCreate("new-1");
  assert.deepEqual(proposal.summary(), { total: 1, creates: 0, updates: 1, links: 0 });
  proposal.clear();
  assert.equal(proposal.count(), 0);
});
