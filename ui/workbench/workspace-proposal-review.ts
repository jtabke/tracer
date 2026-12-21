import type { EditingContext } from "./editing-context.ts";
import { escapeHtml as e } from "./html.ts";
import { titleCase, typeName } from "./presentation.ts";
import type {
  StagedCreate,
  StagedLink,
  StagedUpdate,
  WorkspaceProposal,
} from "./workspace-proposal.ts";

type ReviewContext = Pick<
  EditingContext,
  "dialog" | "commit" | "render" | "notify" | "schema" | "head" | "state"
> & {
  openDialog(title: string, body: string): void;
  locked(): boolean;
};

function renderCreates(items: StagedCreate[]) {
  if (!items.length) return "";
  const rows = items
    .map(
      (item) =>
        `<tr><th>${e(item.key)}</th><td>${e(typeName(item.type))}</td><td>${e(String(item.fields.title ?? Object.values(item.fields)[0] ?? ""))}</td><td><button type="button" data-remove-create="${e(item.id)}">Remove</button></td></tr>`,
    )
    .join("");
  return `<h3>New records (${items.length})</h3><div class="range-diffs"><table><thead><tr><th>ID</th><th>Type</th><th>Summary</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function renderUpdates(items: StagedUpdate[]) {
  if (!items.length) return "";
  const rows = items.flatMap((item) =>
    item.changedFields.map(
      (field, index) =>
        `<tr><th>${e(item.key)} · v${item.version}</th><td>${e(field)}</td><td>${e(JSON.stringify(item.before[field]) ?? "Not set")}</td><td>${e(JSON.stringify(item.after[field]) ?? "Not set")}</td><td>${index === 0 ? `<button type="button" data-remove-update="${e(item.id)}">Remove</button>` : ""}</td></tr>`,
    ),
  );
  return `<h3>Property edits (${items.length})</h3><div class="range-diffs"><table><thead><tr><th>Record</th><th>Field</th><th>Recorded</th><th>Proposed</th><th></th></tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
}

function renderLinks(items: StagedLink[]) {
  if (!items.length) return "";
  const rows = items
    .map(
      (item) =>
        `<tr><td>${e(item.sourceKey)} → ${e(titleCase(item.type))} → ${e(item.targetKey)}</td><td>${e(String(item.fields.scope ?? ""))}</td><td><button type="button" data-remove-link="${e(item.id)}">Remove</button></td></tr>`,
    )
    .join("");
  return `<h3>Proposed relationships (${items.length})</h3><div class="range-diffs"><table><thead><tr><th>Path</th><th>Scope</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

const plural = (count: number, singular: string, pluralWord: string) =>
  `${count} ${count === 1 ? singular : pluralWord}`;

function summaryParts(proposal: WorkspaceProposal) {
  const { creates, updates, links } = proposal.summary();
  const parts: string[] = [];
  if (creates) parts.push(`${creates} new`);
  if (updates) parts.push(plural(updates, "edit", "edits"));
  if (links) parts.push(plural(links, "link", "links"));
  return parts.join(" · ");
}

export function renderProposalBanner(proposal: WorkspaceProposal, atHead: boolean) {
  const total = proposal.count();
  if (!total || !atHead) return "";
  return `<div class="workspace-proposal-bar" role="region" aria-label="Staged workspace proposal"><strong>Proposed changes · ${total}</strong><span>${summaryParts(proposal)} · Not saved</span><div class="proposal-bar-actions"><button type="button" data-action="review-proposal">Review proposal…</button><button type="button" data-action="discard-proposal">Discard</button></div></div>`;
}

const errorMessage = (reason: unknown) =>
  reason instanceof Error ? reason.message : String(reason);

export function openProposalReview(context: ReviewContext, proposal: WorkspaceProposal) {
  if (!proposal.count()) return;
  context.openDialog(
    "Review workspace proposal",
    '<form id="workspace-proposal-form" class="workspace-form"></form>',
  );
  const form = context.dialog.querySelector<HTMLFormElement>("#workspace-proposal-form")!;
  const writable = () => !context.locked() && context.state.revision === context.head();

  function paint() {
    const total = proposal.count();
    if (!total) {
      context.dialog.close();
      context.render();
      return;
    }
    const disabled = writable() ? "" : "disabled";
    const opsLabel = plural(total, "operation", "operations");
    form.innerHTML = `<p>Nothing has been saved yet. Applying commits all ${opsLabel} in one atomic revision. Recorded history and captured evidence remain unchanged.</p>${renderCreates(proposal.creates())}${renderUpdates(proposal.updates())}${renderLinks(proposal.links())}<p class="form-error" role="alert"></p><div class="proposal-actions"><button type="submit" ${disabled}>Apply ${opsLabel}</button><button type="button" data-discard-all>Discard proposal</button><button type="button" data-close-proposal>Keep editing</button></div>`;
  }

  function removeEntry(button: HTMLButtonElement) {
    if (button.dataset.removeCreate) proposal.removeCreate(button.dataset.removeCreate);
    else if (button.dataset.removeUpdate) proposal.removeUpdate(button.dataset.removeUpdate);
    else if (button.dataset.removeLink) proposal.removeLink(button.dataset.removeLink);
    else return false;
    paint();
    context.render();
    return true;
  }

  function handleDialogAction(button: HTMLButtonElement) {
    if (removeEntry(button)) return;
    if (button.hasAttribute("data-discard-all")) {
      proposal.clear();
      context.dialog.close();
      context.notify("Workspace proposal discarded.");
      context.render();
      return;
    }
    if (button.hasAttribute("data-close-proposal")) context.dialog.close();
  }

  form.addEventListener("click", (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button");
    if (button) handleDialogAction(button);
  });

  function finishApply(newKeys: string[], count: number) {
    proposal.clear();
    for (const key of newKeys) context.state.visible.add(key);
    if (newKeys.length) context.state.selected = newKeys.at(-1)!;
    context.dialog.close();
    context.notify(`${count} proposed operations applied · r${context.head()}`);
    context.render();
  }

  async function applyProposal(error: HTMLElement) {
    const schemaVersion = context.schema().version;
    const operations = proposal.operations(schemaVersion);
    if (!operations.length) return;
    const newKeys = proposal.creates().map((item) => item.key);
    form.inert = true;
    const result = await context
      .commit(operations, error, schemaVersion)
      .finally(() => (form.inert = false));
    if (result) finishApply(newKeys, operations.length);
  }

  form.onsubmit = async (event) => {
    event.preventDefault();
    if (!writable()) return;
    const error = form.querySelector<HTMLElement>(".form-error")!;
    error.textContent = "";
    try {
      await applyProposal(error);
    } catch (reason) {
      error.textContent = errorMessage(reason);
    }
  };

  paint();
}
