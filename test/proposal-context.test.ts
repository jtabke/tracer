import test from "node:test";
import assert from "node:assert/strict";
import { Tracer } from "../src/application/service.ts";
import { SQLiteRepository } from "../src/persistence/sqlite.ts";

const actor = { actor: "proposal test" };
async function fixture() {
  const db = new SQLiteRepository(":memory:");
  const tracer = new Tracer(db);
  await tracer.setSchema(
    {
      entityTypes: { note: { fields: { text: { type: "string" }, rank: { type: "number" } } } },
      relationshipTypes: { refines: { fields: {} } },
    },
    0,
    actor,
  );
  const create = (key: string) =>
    tracer.createEntity({ type: "note", key, fields: { text: key, rank: 0 } }, 1, actor);
  const root = await create("N-1"),
    other = await create("N-2"),
    output = await create("OUT");
  const connect = (source: string, target: string) =>
    tracer.createRelationship({ source, target, type: "refines", fields: {} }, 1, actor);
  const capture = (fields?: string[]) =>
    tracer.evidence.recordReceipt(
      {
        outputId: output.id,
        expectedOutputVersion: 1,
        outcome: "Historical result",
        inputs: [{ entityId: root.id, expectedVersion: 1, ...(fields ? { fields } : {}) }],
      },
      actor,
    );
  const query = async () => ({
    id: root.id,
    field: "text",
    expectedVersion: 1,
    expectedSchemaVersion: 1,
    expectedProjectRevision: await tracer.workspaceClock(),
  });
  return { db, tracer, root, other, output, connect, capture, query };
}
test("proposal context distinguishes exact direct edges from declared input uses without writing", async (t) => {
  const { db, tracer, root, other, connect, capture, query } = await fixture();
  t.after(() => db.close());
  const edges = [
    await connect(root.id, other.id),
    await connect(root.id, other.id),
    await connect(other.id, root.id),
  ];
  const receipt = await capture(["rank"]);
  const input = await query();
  const before = await tracer.exportProject();
  const context = await tracer.getProposalContext(input);
  assert.deepEqual(
    context.paths.map((row) => row.link.id).sort(),
    edges.map((edge) => edge.id).sort(),
  );
  assert.ok(context.paths.every((row) => row.other.id === other.id));
  assert.equal(context.uses.length, 1);
  assert.equal(context.uses[0].comparison.receiptId, receipt.id);
  assert.deepEqual(context.uses[0].comparison.inputs[0].recorded.fields, ["rank"]);
  assert.equal(context.morePaths, false);
  assert.equal(context.moreUses, false);
  await assert.rejects(
    tracer.getProposalContext({ ...input, field: "missing" }),
    /Unknown property/,
  );
  await assert.rejects(
    tracer.getProposalContext({ ...input, expectedVersion: 2 }),
    /Expected version/,
  );
  await assert.rejects(
    tracer.getProposalContext({ ...input, expectedSchemaVersion: 2 }),
    /schema version/,
  );
  assert.deepEqual(await tracer.exportProject(), before);
  for (let i = 0; i < 23; i++) await connect(root.id, other.id);
  for (let i = 0; i < 5; i++) await capture();
  await assert.rejects(tracer.getProposalContext(input), /Project changed/);
  const limited = await tracer.getProposalContext(await query());
  assert.equal(limited.paths.length, 25);
  assert.equal(limited.morePaths, true);
  assert.equal(limited.uses.length, 5);
  assert.equal(limited.moreUses, true);
});
test("proposal trace preserves parallel routes, stored orientation, bounds and revision without writing", async (t) => {
  const { db, tracer, root, other, output, connect, query } = await fixture();
  t.after(() => db.close());
  const first = await connect(root.id, other.id),
    parallel = await connect(root.id, other.id),
    second = await connect(output.id, other.id);
  const trace = {
    first: { type: "refines", direction: "outgoing" },
    second: { type: "refines", direction: "incoming" },
  } as const;
  const input = { ...(await query()), trace };
  const before = await tracer.exportProject();
  const result = (await tracer.getProposalContext(input)).trace!;
  assert.equal(result.more, false);
  assert.deepEqual(result.branches.map((b) => b.link.id).sort(), [first.id, parallel.id].sort());
  for (const branch of result.branches) {
    assert.equal(branch.other.id, other.id);
    assert.equal(branch.next!.more, false);
    assert.equal(branch.next!.entries.length, 3);
    assert.deepEqual(branch.next!.entries.find((row) => row.other.id === output.id)?.link, second);
  }
  const empty = await tracer.getProposalContext({
    ...input,
    trace: { ...trace, second: trace.first },
  });
  assert.deepEqual(empty.trace!.branches[0].next, { entries: [], more: false });
  await assert.rejects(
    tracer.getProposalContext({
      ...input,
      trace: { ...trace, second: { ...trace.second, type: "unknown" } },
    }),
    /Unknown trace/,
  );
  assert.deepEqual(await tracer.exportProject(), before);
  for (let i = 0; i < 9; i++) await connect(root.id, other.id);
  await assert.rejects(tracer.getProposalContext(input), /Project changed/);
  const limited = (await tracer.getProposalContext({ ...(await query()), trace })).trace!;
  assert.equal(limited.more, true);
  assert.equal(limited.branches.length, 10);
  assert.ok(limited.branches.every((b) => b.next?.more && b.next.entries.length === 10));
});
test("reviewed changesets guard both clocks and include the evidence guard in durable command identity", async (t) => {
  const { db, tracer, root, other, capture, connect, query } = await fixture();
  t.after(() => db.close());
  const input = await query();
  const initial = await tracer.getProposalContext(input);
  const proposal = {
    commandId: "review-1",
    expectedSchemaVersion: 1,
    expectedProjectRevision: initial.projectRevision,
    expectedEvidenceRevision: initial.evidenceRevision,
    operations: [
      {
        op: "entity.update" as const,
        id: root.id,
        expectedVersion: 1,
        input: { fields: { ...root.fields, text: "Revised" } },
      },
    ],
  };
  await capture();
  await assert.rejects(tracer.applyChangeset(proposal, actor), /Evidence changed/);
  const context = await tracer.getProposalContext(input);
  assert.equal(context.projectRevision, initial.projectRevision);
  await connect(root.id, other.id);
  await assert.rejects(
    tracer.applyChangeset(
      { ...proposal, expectedEvidenceRevision: context.evidenceRevision },
      actor,
    ),
    /Project changed/,
  );
  assert.deepEqual(await tracer.getEntity(root.id), root);
  const reviewed = {
    ...proposal,
    expectedProjectRevision: await tracer.workspaceClock(),
    expectedEvidenceRevision: context.evidenceRevision,
  };
  const result = await tracer.applyChangeset(reviewed, actor);
  assert.deepEqual(await tracer.applyChangeset(reviewed, actor), result);
  await assert.rejects(
    tracer.applyChangeset({ ...reviewed, expectedEvidenceRevision: 0 }, actor),
    /different changeset command/,
  );
  assert.equal((await tracer.getEntity(root.id)).version, 2);
});
