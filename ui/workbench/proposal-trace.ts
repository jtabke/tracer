import type { ProposalTrace } from "../../src/application/proposal-paths.ts";
import type { Entity, Relationship } from "../../src/core/model.ts";
import type { ReadResponse } from "../../src/interfaces/api-contract.ts";
import { escapeHtml as e } from "./html.ts";
import { describeFields } from "./authoring-fields.ts";
import { titleCase } from "./presentation.ts";

type Context = ReadResponse<"/api/proposal-context">;
type Trace = NonNullable<Context["trace"]>;
type Branch = Trace["branches"][number];
const label = (record: Entity) => e(record.key ?? record.id);
function step(name: string, types: string[]) {
  return `<small>${name} step</small><div><select aria-label="${name} direction"><option value="outgoing">Outgoing →</option><option value="incoming">Incoming ←</option></select><select aria-label="${name} relationship">${types.map((type) => `<option value="${e(type)}">${e(titleCase(type))}</option>`).join("")}</select></div>`;
}
export function traceControls({ connectionTypes: types }: Context) {
  if (!types.length) return "";
  return `<section class="proposal-trace"><h3>Follow two steps</h3><p>Choose recorded relationships to investigate from the edited record. Arrows show the stored direction. Each step shows up to 10 connections per record.</p>${step("First", types)}${step("Second", types)}<button type="button">Trace paths</button><div role="status"></div></section>`;
}
function connection(link: Relationship) {
  return `<p>${e(titleCase(link.type))} · v${link.version} · ${e(link.id)}</p><dl>${describeFields(link.fields)}</dl>`;
}
function named(record: Entity) {
  return `<strong>${label(record)} · v${record.version}</strong><dl>${describeFields(record.fields)}</dl>`;
}
function hop(from: Entity, link: Relationship) {
  return link.source === from.id ? " → " : " ← ";
}
function endpoints(root: Entity, via: Branch) {
  return (
    via.next?.entries.filter(({ other }) => other.id !== root.id && other.id !== via.other.id) ?? []
  );
}
function boundary(repeats: number, more: boolean) {
  return (
    (repeats
      ? `<p>Stopped at ${repeats} connection(s) returning to a record on this path.</p>`
      : "") + (more ? "<strong>More second connections not shown.</strong>" : "")
  );
}
function branch(root: Entity, via: Branch, counts: Map<string, number>) {
  const start = label(root) + hop(root, via.link) + label(via.other);
  const first = `<details><summary>${start}</summary>${connection(via.link)}${named(via.other)}</details>`;
  if (!via.next) return first + "<p>Returned to the edited record. Stopped here.</p>";
  const rows = endpoints(root, via).map(({ link, other }) => {
    const count = counts.get(other.id)!;
    return `<details><summary>${start}${hop(via.other, link)}${label(other)}${count > 1 ? ` · ${count} paths shown` : ""}</summary>${connection(link)}${named(other)}</details>`;
  });
  const repeats = via.next.entries.length - rows.length;
  const empty = via.next.entries.length ? "" : "<p>No matching second connection.</p>";
  return `<article>${first}${rows.join("")}${empty}${boundary(repeats, via.next.more)}</article>`;
}
function checkedTrace(response: Context, basis: Context) {
  if (response.evidenceRevision !== basis.evidenceRevision || !response.trace)
    throw new Error("Review basis changed. Return to the edit and preview again.");
  return response.trace;
}
function occurrences(paths: Context["paths"]) {
  const counts = new Map<string, number>();
  for (const { other } of paths) counts.set(other.id, (counts.get(other.id) ?? 0) + 1);
  return counts;
}
function result(root: Entity, trace: Trace) {
  const paths = trace.branches.flatMap((via) => endpoints(root, via));
  const counts = occurrences(paths);
  if (!trace.branches.length) return "<p>No matching first connection.</p>";
  return `<p><strong>Shown: ${paths.length} two-step paths to ${counts.size} distinct records.</strong> Stopped at two steps. These are possible follow-ups, not required changes.</p>${trace.more ? "<strong>More first connections not shown.</strong>" : ""}${trace.branches.map((via) => branch(root, via, counts)).join("")}`;
}
function selected(direction: HTMLSelectElement, type: HTMLSelectElement): ProposalTrace["first"] {
  return { direction: direction.value === "incoming" ? "incoming" : "outgoing", type: type.value };
}
function unavailable(error: unknown) {
  return "Paths unavailable. " + (error instanceof Error ? error.message : String(error));
}
export function bindTrace(
  container: HTMLElement,
  basis: Context,
  load: (trace: ProposalTrace) => Promise<Context>,
) {
  const section = container.querySelector<HTMLElement>(".proposal-trace");
  if (!section) return;
  const [d1, t1, d2, t2] = section.querySelectorAll("select");
  const output = section.querySelector<HTMLElement>("[role=status]")!;
  let request = 0;
  // Scope selectors only change a read, not the proposal or a dialog draft.
  section.oninput = (event) => event.stopPropagation();
  section.onchange = () => {
    request++;
    output.replaceChildren();
  };
  section.querySelector("button")!.onclick = async () => {
    const token = ++request;
    output.textContent = "Reading recorded paths…";
    try {
      const response = await load({ first: selected(d1, t1), second: selected(d2, t2) });
      if (token !== request) return;
      output.innerHTML = result(basis.record, checkedTrace(response, basis));
    } catch (error) {
      if (token === request) output.textContent = unavailable(error);
    }
  };
}
