import type { InputComparison } from "../../src/core/evidence.ts";
import type { Fields } from "../../src/core/model.ts";
import { compareProposalInput } from "../../src/core/proposal-input.ts";
import type { ReadResponse } from "../../src/interfaces/api-contract.ts";
import { escapeHtml as e } from "./html.ts";
import { changedText } from "./authoring-policy.ts";
import { highlighted, show } from "./proposal-values.ts";
import { titleCase } from "./presentation.ts";

type Basis = ReadResponse<"/api/proposal-context">;
type Property = Extract<ReturnType<typeof compareProposalInput>, { kind: "property" }>;
function question(result: Property) {
  if (result.proposalMatches)
    return "This restores the captured value only. Check the other inputs and conditions before relying on the result.";
  if (result.currentMatches)
    return "This edit would change a captured value. Does the evaluation cover the proposed value?";
  return "This value already differs from capture. Does the evaluation also cover the proposed value?";
}
function compared(label: string, capture: string, value: string, matches: boolean) {
  const display = matches ? e(value) : highlighted(changedText(capture, value).after);
  return `<section><strong>${label}</strong><p>${display}</p><small>${matches ? "Matches" : "Differs from"} captured value</small></section>`;
}
function values(input: InputComparison, basis: Basis, proposal: Fields, result: Property) {
  const { field, record } = basis;
  const captured = input.recorded.entity;
  const states = [captured.fields, record.fields, proposal];
  const mixed =
    new Set(states.filter((row) => Object.hasOwn(row, field)).map((row) => typeof row[field]))
      .size > 1;
  const [before, now, after] = states.map((row) =>
    mixed && Object.hasOwn(row, field) ? JSON.stringify(row[field]) : show(row, field),
  );
  return `<div class="proposal-comparison"><section><strong>Captured · v${captured.version}</strong><blockquote>${e(before)}</blockquote></section>${compared(`Current · v${record.version}`, before, now, result.currentMatches)}${compared("Proposed · not saved", before, after, result.proposalMatches)}</div>`;
}
function otherChanges(result: Property) {
  if (!result.otherDifferences.length) return "";
  return `<p>Other declared properties that differ from capture: ${e(result.otherDifferences.join(", "))}.</p>`;
}
function declaration(input: InputComparison, basis: Basis, proposal: Fields) {
  const { recorded } = input;
  const result = compareProposalInput(recorded, basis.record.fields, basis.field, proposal);
  if (result.kind === "content")
    return "Declared content input. This property edit does not compare external content.";
  if (result.kind === "excluded")
    return `${e(titleCase(basis.field))} · Outside the declared field scope (${e(result.fields.join(", "))}).`;
  const scope = recorded.fields
    ? `Declared fields: ${e(recorded.fields.join(", "))}`
    : "Whole record declared. Matching a property does not restore a record version.";
  return `<h4>${e(titleCase(basis.field))}</h4><small>${scope}</small>${values(input, basis, proposal, result)}${otherChanges(result)}<p>${question(result)}</p>`;
}
function explain(input: InputComparison, basis: Basis, proposal: Fields, fields: string[]) {
  return `<div>${fields.map((field) => declaration(input, { ...basis, field }, proposal)).join("")}<p>Captured input vs recorded state: <strong>${e(input.state)}</strong></p><ul>${input.reasons.map((reason) => `<li>${e(reason)}</li>`).join("")}</ul></div>`;
}
export function evidence(basis: Basis, proposal: Fields, fields = [basis.field]) {
  const rows = basis.uses
    .map(
      ({ output, outcome, at, comparison, superseded }) =>
        `<details><summary>${e(output.key ?? output.id)} · captured output v${output.version}${superseded ? " · Superseded" : ""}</summary><p>Recorded outcome: ${e(outcome)}</p>${comparison.inputs.map((input) => explain(input, basis, proposal, fields)).join("")}<small>${e(at)} · Receipt ${e(comparison.receiptId)}</small></details>`,
    )
    .join("");
  return `<section class="proposal-evidence"><h3>Captured inputs to check</h3><p>Only evaluations declaring this record as an input. Highlights compare each value with capture. A captured statement does not establish actual test conditions. Input status uses recorded data only; this preview does not run an evaluation.</p>${rows || "<p>No receipt declares this record as an input. Other evidence may exist.</p>"}${basis.moreUses ? "<strong>Only the first five matching receipts are shown.</strong>" : ""}</section>`;
}
