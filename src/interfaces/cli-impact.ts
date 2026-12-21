import type { ChangeImpactQuery } from "../core/impact.ts";
import { requiredInput, type CliCommand } from "./cli-input.ts";

export const impactCommands: Record<string, CliCommand> = {
  "proposal context": ({ tracer, args }) =>
    tracer.getProposalContext(
      requiredInput<import("../application/proposal-context.ts").ProposalQuery>(args),
    ),
  "impact get": ({ tracer, args }) =>
    tracer.getChangeImpact(requiredInput<ChangeImpactQuery>(args)),
};
