import { ensure, type SchemaObject } from "../core/model.ts";
import type { Transaction } from "./ports/repository.ts";
import { queryShape } from "./native-query-support.ts";
function traceBudget() {
  let remaining = 4 * 1024 * 1024;
  return (entry: unknown) => {
    remaining -= new TextEncoder().encode(JSON.stringify(entry)).length;
    ensure(
      remaining >= 0,
      "validation",
      "Trace records and connections exceed the preview read budget.",
    );
  };
}

type Step = { type: string; direction: "incoming" | "outgoing" };
export type ProposalTrace = { first: Step; second: Step };
function validate(step: Step, schema: SchemaObject) {
  queryShape(step, ["type", "direction"], "Invalid trace step");
  ensure(
    typeof step.type === "string" && Object.hasOwn(schema.relationshipTypes, step.type),
    "validation",
    "Unknown trace connection type",
  );
  ensure(
    step.direction === "incoming" || step.direction === "outgoing",
    "validation",
    "Choose incoming or outgoing",
  );
}
async function expand(
  tx: Transaction,
  account: ReturnType<typeof traceBudget>,
  id: string,
  step: Step,
) {
  const page = await tx.impactIncident({
    id,
    direction: step.direction,
    relationshipTypes: [step.type],
    limit: 10,
  });
  const entries = [];
  for (const link of page.items) {
    const other = await tx.get("entity", step.direction === "incoming" ? link.source : link.target);
    ensure(other, "referential_integrity", "Missing trace endpoint");
    account({ link, other });
    entries.push({ link, other });
  }
  return { entries, more: Boolean(page.nextAfter) };
}
/** Preserve exact routes through a shared intermediate. Never expand a return to the root. */
export async function proposalPaths(
  tx: Transaction,
  id: string,
  schema: SchemaObject,
  trace: ProposalTrace,
) {
  queryShape(trace, ["first", "second"], "Invalid proposal trace");
  validate(trace.first, schema);
  validate(trace.second, schema);
  const account = traceBudget();
  const first = await expand(tx, account, id, trace.first);
  const branches = [];
  for (const via of first.entries) {
    const next = via.other.id === id ? null : await expand(tx, account, via.other.id, trace.second);
    branches.push({ ...via, next });
  }
  return { branches, more: first.more };
}
