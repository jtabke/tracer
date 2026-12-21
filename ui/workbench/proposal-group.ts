import type { Entity, Fields, SchemaObject } from "../../src/core/model.ts";
import { propertyUpdate } from "./property-update.ts";
import type { Operation } from "../../src/application/commands.ts";
import type { ReadResponse } from "../../src/interfaces/api-contract.ts";
import { readProposal } from "./proposal-read.ts";
import { escapeHtml as e } from "./html.ts";
import { describeFields } from "./authoring-fields.ts";
import { evidence } from "./proposal-evidence.ts";
import { titleCase } from "./presentation.ts";

type Basis = ReadResponse<"/api/proposal-context">;
export type Item = { record: Entity; proposal: Fields; fields: string[] };
export type Scope = { schema: SchemaObject; revision: number };
export function operations(items: Item[]): Operation[] {
  return items.map(({ record, proposal }) => propertyUpdate(record, proposal));
}
function exceedsLimit(items: Item[]) {
  return items.length > 51 || items.flatMap((item) => item.fields).length > 500;
}
export function checkGroup(items: Item[]) {
  if (exceedsLimit(items)) throw new Error("Review at most 51 records and 500 differences.");
  if (new Set(items.map((item) => item.record.id)).size !== items.length)
    throw new Error("Include each record only once.");
  if (new TextEncoder().encode(JSON.stringify(operations(items))).length > 980 * 1024)
    throw new Error("Too much data for one changeset.");
}
type Subject = { record: Pick<Entity, "id" | "version">; fields: string[] };
async function context(item: Subject, scope: Scope) {
  const { record, fields } = item;
  return readProposal({
    id: record.id,
    field: fields[0],
    expectedVersion: record.version,
    expectedSchemaVersion: scope.schema.version,
    expectedProjectRevision: scope.revision,
  });
}
function account(contexts: Basis[], row: Basis, remaining: number) {
  remaining -= new TextEncoder().encode(JSON.stringify(row)).length;
  if (remaining < 0) throw new Error("Review context exceeds 16 MiB. Reduce the proposal.");
  contexts.push(row);
  if (row.evidenceRevision !== contexts[0].evidenceRevision)
    throw new Error("Evidence changed during review. Read the context again.");
  return remaining;
}
/** Pin every read to one head and require the same independent evidence clock across all pages. */
export async function groupContext(items: Subject[], scope: Scope, active: () => boolean) {
  const contexts: Basis[] = [];
  let remaining = 16 * 1024 * 1024;
  for (let i = 0; i < items.length; i += 4) {
    if (!active()) return;
    const page = await Promise.all(items.slice(i, i + 4).map((item) => context(item, scope)));
    for (const row of page) remaining = account(contexts, row, remaining);
  }
  return contexts;
}
const label = (record: Entity) => e(record.key ?? record.id);
function value(fields: Fields, name: string) {
  return Object.hasOwn(fields, name) ? e(JSON.stringify(fields[name])) : "Not set";
}
export function differences(items: Item[]) {
  const rows = items.flatMap(({ record, fields, proposal }) =>
    fields.map(
      (name) =>
        `<tr><th>${label(record)} · v${record.version}</th><td>${e(name)}</td><td>${value(record.fields, name)}</td><td>${value(proposal, name)}</td></tr>`,
    ),
  );
  return `<p>${items.length} ${items.length === 1 ? "record" : "records"} · ${rows.length} ${rows.length === 1 ? "difference" : "differences"} · One changeset. Values are shown as JSON.</p><div class="range-diffs"><table><thead><tr><th>Record</th><th>Field</th><th>Before</th><th>After</th></tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
}
function connection(record: Entity, { link, other }: Basis["paths"][number], internal: boolean) {
  const [from, to] = link.source === record.id ? [record, other] : [other, record];
  return `<details><summary>${label(from)} → ${e(titleCase(link.type))} → ${label(to)} · ${internal ? "Both included" : "Outside proposal"}</summary><small>${e(link.id)} · v${link.version}</small><dl>${describeFields(link.fields)}</dl>${internal ? "" : `<strong>${label(other)} · v${other.version}</strong><dl>${describeFields(other.fields)}</dl>`}</details>`;
}
function connections(contexts: Basis[]) {
  const included = new Set(contexts.map((c) => c.record.id));
  const others = new Map<string, Entity>(),
    rows = new Map<string, string>(),
    outside = new Map<string, string>();
  for (const { record, paths } of contexts)
    for (const path of paths) {
      const internal = included.has(path.other.id);
      if (!internal) others.set(path.other.id, path.other);
      (internal ? rows : outside).set(path.link.id, connection(record, path, internal));
    }
  return {
    rows: [...rows.values()].join("") + externalLinks(outside),
    others: [...others.values()].sort((a, b) => (a.key ?? a.id).localeCompare(b.key ?? b.id)),
  };
}
function externalLinks(rows: Map<string, string>) {
  return rows.size
    ? `<details><summary>Connections outside the proposal · ${rows.size} shown</summary>${[...rows.values()].join("")}</details>`
    : "";
}
export function bindEvidence(panel: HTMLElement, items: Item[], contexts: Basis[]) {
  panel.querySelectorAll<HTMLDetailsElement>("[data-receipts]").forEach((details, i) => {
    details.ontoggle = () => {
      if (!details.open) return;
      details.ontoggle = null;
      details.insertAdjacentHTML(
        "beforeend",
        evidence(contexts[i], items[i].proposal, items[i].fields),
      );
    };
  });
}
function sharedResults(contexts: Basis[]) {
  const uses = new Map<string, { output: Entity; records: string[] }>();
  for (const { record, uses: inputs } of contexts)
    for (const { comparison, output } of inputs) {
      const entry = uses.get(comparison.receiptId) ?? { output, records: [] };
      entry.records.push(label(record));
      uses.set(comparison.receiptId, entry);
    }
  return [...uses.values()]
    .filter((use) => use.records.length > 1)
    .map(
      ({ output, records }) =>
        `<p><strong>${label(output)} · shared result</strong> declares inputs from ${records.join(", ")}.</p>`,
    )
    .join("");
}
export function groupMarkup(contexts: Basis[]) {
  const { rows, others } = connections(contexts);
  const partial = contexts.filter((c) => c.morePaths).map((c) => label(c.record));
  const receipts = contexts
    .map(
      (basis) =>
        `<details data-receipts><summary>${label(basis.record)} · ${basis.uses.length}${basis.moreUses ? "+" : ""} matching results</summary></details>`,
    )
    .join("");
  const links = `<h3>How are these records connected?</h3><p>Direct connections only. Records outside the proposal will not change.</p>${partial.length ? `<strong>Only the first 25 connections read for: ${partial.join(", ")}.</strong>` : ""}${rows || "<p>No direct connections recorded.</p>"}`;
  const add = others.length
    ? `<label>Related record<select data-related>${others.map((other, i) => `<option value="${i}">${label(other)} · ${e(titleCase(other.type))}</option>`).join("")}</select></label><button type="button" data-add>Edit related record</button>`
    : "";
  const html = `<small>Recorded basis · r${contexts[0].projectRevision} · evidence ${contexts[0].evidenceRevision}</small>${links}${add}<h3>Which results need another look?</h3><p>Grouped by input record. The same result can appear under more than one record.</p>${sharedResults(contexts)}${receipts}<p>Do the proposed statements still agree? Check any remaining gaps before applying. This saves only the listed properties, not an assessment or approval.</p>`;
  return { html, others };
}
