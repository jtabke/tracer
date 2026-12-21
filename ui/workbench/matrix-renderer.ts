import { traceIndex } from "./trace-table.ts";
import { escapeHtml as esc, mono } from "./html.ts";
import { inRange } from "./matrix-selection.ts";
import { duplicateTarget } from "./matrix-proposal.ts";
import { fieldControls, primaryField, linkDefaults } from "./authoring-fields.ts";
import { allowedTypes } from "./relationship-policy.ts";
import { typeName, titleCase } from "./presentation.ts";
import { ancestorSpans } from "./matrix-spans.ts";
import type { WorkspaceEntity, WorkspaceRelationship } from "./workspace-snapshot.ts";
import type { MatrixDraft, MatrixEditorContext, RelationshipDraft } from "./matrix-types.ts";

type MatrixRenderContext = Pick<
  MatrixEditorContext,
  "state" | "projection" | "model" | "data" | "head" | "native"
> & {
  proposed?: { keys: ReadonlySet<string>; links: ReadonlySet<string> };
};
const keyName = (record: Pick<WorkspaceEntity, "key" | "title">) =>
  `${mono(record.key)}<strong>${esc(record.title)}</strong>`;

const shortTypes: Record<string, string> = {
  verification_protocol: "verification",
  design_output: "output",
  subsystem_requirement: "requirement",
};
const shortType = (type: string) => shortTypes[type] ?? typeName(type).toLowerCase();

function editorDisabled(context: MatrixRenderContext) {
  return context.state.saving ||
    context.state.readBlocked ||
    context.native?.mutations.snapshot().status === "unknown"
    ? "disabled"
    : "";
}

function editor(context: MatrixRenderContext, draft: MatrixDraft) {
  function renderEditArtifactAction() {
    return draft.kind === "relationship" && !draft.create
      ? '<button type="button" data-cell-edit-artifact>Edit artifact</button>'
      : "";
  }

  function renderRelationshipHeading() {
    return draft.kind === "relationship" && !draft.create
      ? `<p class="cell-editor-heading">${esc(draft.sourceKey)} → ${esc(draft.type.replaceAll("_", " "))}</p>`
      : "";
  }

  function renderEditorLabel() {
    return root
      ? "Create artifact"
      : artifact
        ? "Edit artifact"
        : draft.kind === "relationship" && draft.mode === "replace"
          ? "Replace relationship target"
          : "Link existing artifact";
  }

  function renderRelationshipFields() {
    if (draft.kind !== "relationship" || (!draft.targetKey && !draft.create)) return "";
    const definitions = data.schema.relationshipTypes[draft.type]?.fields ?? {};
    const defaults = draft.mode === "add" ? linkDefaults(definitions, draft.sourceVersion) : {};
    return fieldControls(definitions, draft.linkChanges, {
      link: true,
      captured: { ...defaults, ...draft.fields },
      show: (name, field) =>
        draft.fullDetails ||
        (!Object.hasOwn(defaults, name) &&
          (name !== "scope" ||
            field.required ||
            Boolean(draft.linkChanges.scope) ||
            draft.expanded ||
            draft.mode === "replace")),
    });
  }
  function renderEntityFields(draft: MatrixDraft) {
    const type = draft.kind === "relationship" ? draft.targetType : draft.type;
    const definitions = data.schema.entityTypes[type]?.fields ?? {};
    const primary = primaryField(definitions);
    const creating = draft.kind !== "artifact";
    const controls = fieldControls(definitions, draft.changes, {
      captured: draft.kind === "artifact" ? draft.fields : {},
      show: (name, field) =>
        name === primary ||
        (draft.kind === "artifact"
          ? !draft.quickTitle
          : Boolean(draft.fullDetails || (draft.expanded && field.required))),
    });
    if (!creating) return controls || "<p>No editable fields for this type.</p>";
    const heading = `<p class="cell-editor-heading">${esc(typeName(type))} · ${esc(draft.key)}</p>`;
    if (!draft.fullDetails)
      return heading + controls + '<button type="button" data-cell-details>More fields</button>';
    const types = Object.keys(data.schema.entityTypes)
      .map(
        (value) =>
          `<option value="${esc(value)}" ${value === type ? "selected" : ""}>${esc(typeName(value))}</option>`,
      )
      .join("");
    return (
      heading +
      controls +
      `<label>Identifier<input name="key" required value="${esc(draft.key)}"></label>` +
      (draft.kind === "root" ? `<label>Type<select name="type">${types}</select></label>` : "")
    );
  }
  function renderTargetPicker(draft: RelationshipDraft) {
    function renderMatchingArtifacts() {
      return (
        (chosen ? [] : matches)
          .slice(0, limit)
          .map((record) => {
            const exists = duplicateTarget(context.model, draft, record.key);
            return `<button type="button" role="option" data-picker-key="${esc(record.key)}" aria-selected="${record.key === draft.targetKey}" ${exists ? 'disabled aria-disabled="true"' : ""}>${keyName(record)}<small>${exists ? "Already linked" : esc(typeName(record.type))}</small></button>`;
          })
          .join("") || (chosen ? "" : "<span>No matching artifacts</span>")
      );
    }

    const matches = [...model.records.values()].filter(
      (record) =>
        record.type === draft.targetType &&
        `${record.key} ${record.title}`.toLowerCase().includes(draft.query.toLowerCase()),
    );
    const limit = draft.query.trim() ? 20 : 6;
    const chosen = model.records.get(draft.targetKey);
    return `<label>Find ${esc(shortType(draft.targetType))}<input name="query" autocomplete="off" role="combobox" aria-expanded="${!chosen}" aria-controls="cell-matches" value="${esc(draft.query)}" placeholder="Identifier or title"></label><div id="cell-matches" class="cell-matches" role="listbox" aria-label="Matching artifacts">${renderMatchingArtifacts()}</div>${chosen ? `<div class="chosen-target">${keyName(chosen)}</div>` : ""}${matches.length > limit && !chosen ? '<p class="cell-edit-note">Type to narrow the results.</p>' : ""}<button type="button" data-cell-create>＋ Create ${esc(shortType(draft.targetType))}</button>`;
  }
  const { state, model, data } = context;
  if (state.revision !== context.head)
    return '<p class="cell-edit-note">Draft retained. Return to Latest to edit.</p>';
  const root = draft.kind === "root",
    artifact = draft.kind === "artifact";
  if (context.native && context.native.mutations.snapshot().status === "unknown")
    return '<div class="cell-edit-note">Your cell proposal is retained. Inspect the saved result before continuing.<button data-grid-recover>Inspect saved result</button></div>';
  const newEntity = root || (draft.kind === "relationship" && draft.create);
  const disabled = editorDisabled(context);
  let body =
    draft.kind === "relationship" && !newEntity
      ? renderTargetPicker(draft)
      : renderEntityFields(draft);
  body += renderRelationshipFields();
  return `<form id="${root ? "create-form" : "matrix-cell-form"}" class="cell-editor" aria-label="${renderEditorLabel()}">${renderRelationshipHeading()}${body}${draft.error ? `<p class="form-error" role="alert">${esc(draft.error)}</p>` : '<p class="form-error" role="alert"></p>'}<div class="cell-edit-actions"><button type="submit" ${disabled}>Save</button>${draft.kind === "artifact" ? `<button type="button" data-cell-preview ${disabled}>Preview change</button>` : ""}<button type="button" data-cell-cancel ${disabled}>Cancel</button>${renderEditArtifactAction()}</div>${draft.kind === "relationship" && draft.mode === "replace" ? '<p class="cell-edit-note">Updates this recorded relationship everywhere it appears.</p>' : ""}</form>`;
}
export function renderGrid(context: MatrixRenderContext) {
  const { state, projection, model, head, native } = context;
  const linkIndex = traceIndex(model.records, model.links);
  const columns = state.matrixSteps.length + 1;
  const spans =
    state.matrixPresentation === "grouped"
      ? ancestorSpans(projection.rows, columns)
      : projection.rows.map(() => Array<number>(columns).fill(1));
  const editable = native && state.revision === head;
  const html = projection.rows
    .map(
      (row, index) =>
        `<tr data-trace-row="${index}" class="${state.matrixCell?.row === index ? "grid-row-selected" : ""}">${row.keys
          .map((key, column) => {
            if (spans[index][column] === 0) return "";
            const items =
              column > 0 && column === columns - 1 && row.terminals
                ? row.terminals
                : key
                  ? [{ key, linkId: row.links[column - 1] }]
                  : [];
            const selected =
              state.matrixCell?.column === column &&
              state.matrixCell.row >= index &&
              state.matrixCell.row < index + spans[index][column];
            const source = row.keys[column - 1],
              step = state.matrixSteps[column - 1];
            const permitted =
              source &&
              step &&
              allowedTypes(context.data.schema, model.records.get(source), {
                type: step.targetType,
              }).includes(step.type);
            const contents = renderCellContents();
            function renderCellContents() {
              return items.length
                ? items
                    .map((item) => {
                      const record = model.records.get(item.key)!,
                        link = item.linkId ? linkIndex.byId.get(item.linkId) : undefined;
                      const parentCount = link
                        ? (linkIndex.parents.get(record.id ?? item.key)?.get(link.type)?.size ?? 0)
                        : 0;
                      const info = link
                        ? `${link.source} — ${link.type.replaceAll("_", " ")} → ${link.target}\nDirect relationship ${link.id} · v${link.version}\nArtifacts v${model.records.get(link.source)?.version} → v${record.version}\n${link.scope}`
                        : `${record.key} · v${record.version}\n${record.statement}`;
                      const isProposed = Boolean(
                        context.proposed?.keys.has(item.key) ||
                        (link && context.proposed?.links.has(link.id)),
                      );
                      const proposedBadge = isProposed
                        ? '<span class="matrix-proposed-badge" title="Proposed · not saved">Proposed</span>'
                        : "";
                      return `<button tabindex="-1" class="trace-artifact ${link?.id === state.edge ? "active-trace-link" : ""} ${isProposed ? "proposed-trace" : ""}" data-grid-artifact="${esc(item.key)}" ${link ? `data-matrix-edge="${esc(link.id)}" aria-label="${esc(link.source)} ${esc(link.type.replaceAll("_", " "))} ${esc(link.target)}"` : ""} title="${esc(info)}">${keyName(record)}${proposedBadge}${parentCount > 1 ? '<span class="shared-reference" title="Shared canonical artifact with multiple recorded sources" aria-label="Shared artifact">↗</span>' : ""}</button>`;
                    })
                    .join("")
                : source
                  ? `<span class="cell-empty-label">${permitted ? "No matching link" : "Choose a permitted relationship"}</span>`
                  : '<span class="cell-empty-label">—</span>';
            }
            return `<td role="gridcell" aria-selected="${Boolean(inRange(state, index, column, spans[index][column]))}" aria-colindex="${column + 1}" aria-rowindex="${index + 2}" rowspan="${spans[index][column]}" data-grid-row="${index}" data-grid-col="${column}" class="trace-cell ${inRange(state, index, column, spans[index][column]) ? "grid-range-selected" : ""} ${selected ? "grid-cell-selected" : ""} ${items.some((item) => item.linkId === state.edge) ? "selected-link" : ""}" tabindex="${selected || (!state.matrixCell && index === 0 && column === 0) ? "0" : "-1"}">${contents}${editable && permitted ? `<button class="cell-add" data-cell-add aria-label="Link ${esc(shortType(step.targetType))} from ${esc(source)}">＋ Link ${esc(shortType(step.targetType))}</button>` : ""}</td>`;
          })
          .join("")}</tr>`,
    )
    .join("");
  return html;
}
export function renderRelationshipTable(
  {
    state,
    model,
    head,
    data,
  }: MatrixRenderContext & {
    state: MatrixRenderContext["state"] & {
      matrixScope: string;
      filter: string;
      pathLinkIds: ReadonlySet<string> | null;
    };
  },
  keys: string[],
  links: WorkspaceRelationship[],
  header: string,
  summary: () => string,
) {
  const e = esc;
  const cells = new Map<string, Map<string, WorkspaceRelationship[]>>();
  for (const link of links) {
    const row = cells.get(link.source) ?? new Map<string, WorkspaceRelationship[]>();
    const cell = row.get(link.target) ?? [];
    cell.push(link);
    row.set(link.target, cell);
    cells.set(link.source, row);
  }
  const rows =
    state.matrixScope === "selected" ? keys.filter((key) => key === state.selected) : keys;
  return `<div class="matrix">${header}<div class="matrix-controls"><label>Scope <select id="matrix-scope"><option value="selected">${e(state.selected)} only</option><option value="neighborhood" ${state.matrixScope === "neighborhood" ? "selected" : ""}>Visible neighborhood</option></select></label><label>Relationships <select id="matrix-filter"><option value="all">All</option>${[...new Set(model.links.map((link) => link.type))].map((type) => `<option value="${e(type)}" ${state.filter === type ? "selected" : ""}>${e(titleCase(type))}</option>`).join("")}</select></label></div><table><thead><tr><th>Source → Target</th>${keys.map((key) => `<th>${mono(key)}</th>`).join("")}</tr></thead><tbody>${rows
    .map(
      (key) =>
        `<tr class="${key === state.selected ? "selected" : ""}"><td><button data-related="${e(key)}">${mono(key)}${e(model.records.get(key)!.title)}</button></td>${keys
          .map((target) => {
            const cell = cells.get(key)?.get(target) ?? [];
            return `<td class="mark ${cell.some((link) => link.id === state.edge) ? "selected-link" : ""}">${cell.length ? cell.map((link) => `<button data-matrix-edge="${e(link.id)}" title="${e(titleCase(link.type))}" aria-label="${e(key)} ${e(titleCase(link.type))} ${e(target)}">${link.type === "verified_by" ? "◇" : "●"}</button>`).join("") : state.revision === head && allowedTypes(data.schema, model.records.get(key)!, model.records.get(target)!).length ? `<button data-cell-source="${e(key)}" data-cell-target="${e(target)}" aria-label="Connect ${e(key)} to ${e(target)}" title="Create a typed relationship">＋</button>` : "·"}</td>`;
          })
          .join("")}</tr>`,
    )
    .join(
      "",
    )}</tbody></table>${!rows.length ? "<p>The selected artifact is not present at this revision.</p>" : ""}<p class="legend">● Recorded link &nbsp; ◇ Verification link &nbsp; · No recorded link</p>${state.pathLinkIds ? summary() : ""}</div>`;
}

export function renderGridEditor(context: MatrixRenderContext) {
  if (!context.state.matrixDraft) return "";
  return `<div id="matrix-cell-popover" popover="manual" role="dialog" aria-modal="false" aria-label="Matrix cell editor">${editor(context, context.state.matrixDraft)}</div>`;
}
