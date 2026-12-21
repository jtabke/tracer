import type { Entity, Relationship, SchemaObject } from "../../src/core/model.ts";
import { read } from "../api.ts";
import { escapeHtml as e } from "./html.ts";
import { titleCase } from "./presentation.ts";

import { columnWidthAttr, resizeHandle } from "./table-columns.ts";

export type Direction = "incoming" | "outgoing";
export type Connection = { other: Entity; link: Relationship };
type Query = {
  revision: number;
  ids: string[];
  type: string;
  direction: Direction;
  after?: string;
};
type Row = { id: string; entries: Connection[]; nextAfter?: string };
type Activate = (
  id: string,
  direction: Direction,
  type: string,
  entry?: Connection,
  quick?: { cell: HTMLElement; opener: HTMLElement },
) => void;
export function linkColumn(
  schema: SchemaObject,
  type: string,
  direction: Direction,
  choice: string | undefined,
  historical: boolean,
) {
  const incoming = direction === "incoming";
  const types = historical
    ? []
    : Object.keys(schema.relationshipTypes).filter((name) => {
        const allowed = schema.relationshipTypes[name][incoming ? "target" : "source"];
        return !allowed || allowed.includes(type);
      });
  const selected = choice ?? (incoming ? "decomposes_into" : "");
  return { types, direction, selected: types.includes(selected) ? selected : "" };
}
export type Column = ReturnType<typeof linkColumn>;
export function linkOptions({ types, selected, direction }: Column) {
  if (!types.length) return "";
  return `<label>${direction === "incoming" ? "Incoming" : "Outgoing"} links <select id="records-${direction}"><option value="">Hidden</option>${types.map((type) => `<option value="${e(type)}" ${type === selected ? "selected" : ""}>${e(titleCase(type))}</option>`).join("")}</select></label>`;
}
export function linkHeading({ selected, direction }: Column, widths: ReadonlyMap<string, number>) {
  if (!selected) return "";
  const outgoing = direction === "outgoing";
  const label = outgoing ? "Outgoing" : selected === "decomposes_into" ? "Parents" : "Incoming";
  const colKey = `link:${direction}`;
  return `<th scope="col" data-col-key="${colKey}"${columnWidthAttr(widths, colKey)}>${label} <small>${outgoing ? "→" : "←"} ${e(titleCase(selected))}</small>${resizeHandle(colKey)}</th>`;
}
export function linkCell(
  { selected, direction }: Column,
  key: string,
  widths: ReadonlyMap<string, number>,
) {
  const colKey = `link:${direction}`;
  return selected
    ? `<td class="record-incoming" data-col-key="${colKey}"${columnWidthAttr(widths, colKey)} data-${direction}="${e(key)}">Loading links…</td>`
    : "";
}
async function lookup({ ids, direction, ...query }: Query): Promise<Row[]> {
  if (direction === "outgoing") {
    const rows = await read("/api/workspace-outgoing", { ...query, sources: ids });
    return rows.map(({ source, entries, nextAfter }) => ({
      id: source,
      entries: entries.map(({ target, link }) => ({ other: target, link })),
      nextAfter,
    }));
  }
  const rows = await read("/api/workspace-incoming", { ...query, targets: ids });
  return rows.map(({ target, entries, nextAfter }) => ({
    id: target,
    entries: entries.map(({ source, link }) => ({ other: source, link })),
    nextAfter,
  }));
}
function button(cell: HTMLElement, label: string, action: () => void) {
  const element = document.createElement("button");
  element.type = "button";
  element.textContent = label;
  element.onclick = action;
  cell.append(element);
  return element;
}
function mount(
  cell: HTMLElement,
  row: Row,
  query: Query,
  activate: Activate,
  signal: AbortSignal,
  editable: boolean,
) {
  const { direction, type } = query;
  const key = cell.dataset[direction]!;
  function show() {
    cell.textContent = row.entries.length ? "" : "No matching links";
    for (const entry of row.entries) {
      const name = entry.other.key ?? entry.other.id;
      const item = button(cell, name, () => activate(row.id, direction, type, entry));
      item.setAttribute(`data-${direction}-link`, entry.link.id);
      item.setAttribute("aria-label", `Inspect ${name} for ${key}`);
    }
    if (row.nextAfter) {
      const next = button(cell, "More…", () => more(next));
    }
    if (editable) {
      const quick = button(cell, "@", () =>
        activate(row.id, direction, type, undefined, { cell, opener: quick }),
      );
      quick.className = "record-quick-link";
      quick.title = "Quick connect (@)";
      quick.setAttribute("data-quick-connect", direction);
      quick.setAttribute("aria-label", `Quick connect ${direction} ${type} for ${key}`);
      button(cell, "+ Connect", () => activate(row.id, direction, type)).setAttribute(
        "aria-label",
        `Connect ${direction} ${type} for ${key}`,
      );
    }
  }
  async function more(next: HTMLButtonElement) {
    next.disabled = true;
    try {
      const [page] = await lookup({ ...query, ids: [row.id], after: row.nextAfter });
      if (signal.aborted) return;
      const index = row.entries.length;
      row.entries.push(...page.entries);
      row.nextAfter = page.nextAfter;
      show();
      cell.querySelectorAll("button")[index]?.focus();
    } catch {
      next.disabled = false;
      next.textContent = "More unavailable · Retry";
    }
  }
  show();
}
export function createLinkLookup(activate: Activate) {
  let last = "",
    pending: Promise<Row[]> | undefined;
  return async function bind(
    form: HTMLFormElement,
    query: Query,
    signal: AbortSignal,
    editable: boolean,
  ) {
    const cells = Array.from(form.querySelectorAll<HTMLElement>(`[data-${query.direction}]`));
    if (!cells.length) return;
    const key = JSON.stringify(query);
    if (!pending || last !== key) {
      last = key;
      pending = lookup(query);
    }
    function retry() {
      if (signal.aborted) return;
      cells.forEach((cell) => {
        cell.textContent = "Loading links…";
      });
      pending = undefined;
      void bind(form, query, signal, editable);
    }
    try {
      const rows = await pending;
      if (signal.aborted) return;
      rows.forEach((row, index) => mount(cells[index], row, query, activate, signal, editable));
    } catch {
      if (!signal.aborted)
        cells.forEach((cell) => {
          cell.textContent = "Links unavailable. ";
          button(cell, "Retry", retry);
        });
    }
  };
}
