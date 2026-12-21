import { canonical, type CapturedInput } from "./evidence.ts";
import type { Fields } from "./model.ts";

function same(a: Fields, b: Fields, name: string) {
  if (!Object.hasOwn(a, name)) return !Object.hasOwn(b, name);
  return Object.hasOwn(b, name) && canonical(a[name]) === canonical(b[name]);
}
/** Compare one proposed property, not the validity of a receipt or a hypothetical record version. */
export function compareProposalInput(
  input: CapturedInput,
  current: Fields,
  field: string,
  proposal: Fields,
) {
  if (input.observation || input.facet === "content") return { kind: "content" } as const;
  if (input.fields && !input.fields.includes(field))
    return { kind: "excluded", fields: input.fields } as const;
  const captured = input.entity.fields;
  const names = input.fields ?? [...new Set([...Object.keys(captured), ...Object.keys(current)])];
  const otherDifferences = names.filter((name) => name !== field && !same(captured, current, name));
  return {
    kind: "property",
    currentMatches: same(captured, current, field),
    proposalMatches: same(captured, proposal, field),
    otherDifferences,
  } as const;
}
