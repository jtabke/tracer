import { tableBatch, type Batch, type Point } from "./table-batch.ts";
import type { TableView } from "./table-renderer.ts";
import type { EditingContext } from "./editing-context.ts";
import { tableDestination, displayValue } from "./table-model.ts";
import { reviewGroup } from "./proposal-review.ts";
import { differences, type Item } from "./proposal-group.ts";
import type { WorkspaceData } from "./workspace-session.ts";

type Options = Pick<EditingContext, "dialog" | "commit" | "render" | "notify"> & {
  properties: import("./property-edits.ts").PropertyEditor;
  data(): WorkspaceData;
  inspect(title: string, body: string): void;
  locked(): boolean;
  pending(): boolean;
  historical(): boolean;
};
const point = (cell: HTMLElement) => ({
  row: cell.closest("tr")!.sectionRowIndex,
  column: Number(cell.dataset.col) - 1,
});
function groupItems(batch: Batch): Item[] {
  const changes = batch.changes();
  return batch.operations().map((op) => {
    if (op.op !== "entity.update") throw new Error("Expected property edits.");
    const record = batch.page.records.find((item) => item.id === op.id)!;
    return {
      record,
      proposal: op.input.fields,
      fields: changes.filter((change) => change.id === op.id).map((change) => change.field),
    };
  });
}
function toolbar() {
  return `<strong>Selected cells</strong><span data-range-size></span><button type="button" data-range="fill">Fill down</button><button type="button" data-range="undo">Undo</button><button type="button" data-range="redo">Redo</button><button type="button" data-range="review"></button><button type="button" data-range="exit"></button><span role="alert" class="form-error"></span>`;
}
function markSelection(form: HTMLFormElement, batch: Batch) {
  const { top, left, bottom, right } = batch.range();
  const current = batch.focus();
  let active: HTMLElement | undefined;
  form.querySelectorAll<HTMLElement>("[data-col]").forEach((cell) => {
    const { row, column } = point(cell);
    const selected = top <= row && row <= bottom && left <= column && column <= right;
    cell.parentElement!.setAttribute("aria-selected", String(selected));
    cell.tabIndex = -1;
    if (row === current.row && column === current.column) {
      active = cell;
      cell.tabIndex = 0;
    }
  });
  form.querySelector("[data-range-size]")!.textContent =
    `${bottom - top + 1} × ${right - left + 1}`;
  active?.focus({ preventScroll: true });
  active?.scrollIntoView({ block: "nearest", inline: "nearest" });
}
function move(batch: Batch, event: KeyboardEvent) {
  const { row, column } = batch.focus();
  const { records, columns } = batch.page;
  const next = tableDestination(
    row,
    column,
    event.key,
    event.shiftKey,
    columns.length,
    records.length,
  );
  if (!next) return false;
  batch.select({ row: next.row, column: next.col }, event.shiftKey && event.key !== "Tab");
  return true;
}
function selectEvents(
  form: HTMLFormElement,
  signal: AbortSignal,
  batch: Batch,
  run: (action: string, text?: string) => void,
) {
  let dragging = false;
  function select(cell: HTMLElement, extend: boolean) {
    batch.select(point(cell), extend);
    markSelection(form, batch);
  }
  form.addEventListener(
    "mousedown",
    (event) => {
      const cell = (event.target as HTMLElement).closest<HTMLElement>("[data-col]");
      if (!cell || !Number(cell.dataset.col) || event.button !== 0) return;
      event.preventDefault();
      dragging = true;
      select(cell, event.shiftKey);
    },
    { signal },
  );
  form.addEventListener(
    "mouseover",
    (event) => {
      if (!dragging || event.buttons !== 1) return;
      const cell = (event.target as HTMLElement).closest<HTMLElement>("[data-col]");
      if (cell && Number(cell.dataset.col)) select(cell, true);
    },
    { signal },
  );
  window.addEventListener(
    "mouseup",
    () => {
      dragging = false;
    },
    { signal },
  );
  form.addEventListener(
    "click",
    (event) => {
      const button = (event.target as HTMLElement).closest("button");
      if (button?.dataset.range) run(button.dataset.range);
      if (!event.detail && button && Number(button.dataset.col)) select(button, event.shiftKey);
    },
    { signal },
  );
  form.addEventListener(
    "paste",
    (event) => {
      event.preventDefault();
      run("paste", event.clipboardData?.getData("text/plain") ?? "");
    },
    { signal },
  );
  form.addEventListener(
    "keydown",
    (event) => {
      if (!(event.target as HTMLElement).hasAttribute("data-col")) return;
      const action = shortcut(event);
      if (action) run(action);
      else if (move(batch, event)) markSelection(form, batch);
      else return;
      event.preventDefault();
      event.stopPropagation();
    },
    { signal },
  );
}
function shortcut(event: KeyboardEvent) {
  if (event.key === "Escape") return "exit";
  if (!event.ctrlKey && !event.metaKey) return;
  switch (event.key.toLowerCase()) {
    case "z":
      return event.shiftKey ? "redo" : "undo";
    case "y":
      return "redo";
    case "d":
      return "fill";
    case "enter":
      return "review";
  }
}
export function createRangeEditor(options: Options) {
  let current: Batch | undefined,
    error = "";
  function start(view: TableView, at: Point, text?: string) {
    if (
      options.locked() ||
      view.draft ||
      view.historical ||
      !view.columns.length ||
      !view.records.length
    )
      return;
    current = tableBatch(view, at, options.properties.conflict);
    error = "";
    if (text !== undefined) stage(current, "paste", text);
    else options.render();
  }
  function exit() {
    if (options.pending()) return;
    if (current?.changes().length && !window.confirm("Discard all pending Table changes?")) return;
    current = undefined;
    options.render();
  }
  function canApply(batch: Batch, stale: boolean) {
    return !stale && batch === current && !options.locked() && !options.historical();
  }
  function review(batch: Batch, stale: boolean) {
    if (!batch.changes().length) return;
    const items = groupItems(batch);
    options.inspect(
      "Review Table changes",
      '<form class="workspace-form" id="range-review"></form>',
    );
    const form = options.dialog.querySelector<HTMLFormElement>("#range-review")!;
    if (!canApply(batch, stale)) {
      form.innerHTML =
        differences(items) + "<p>Table changed or unavailable. Cannot apply this proposal.</p>";
      return;
    }
    reviewGroup(
      options,
      form,
      { schema: batch.page.schema, revision: options.data().snapshotReference.revision },
      items,
      (count) => {
        current = undefined;
        options.notify(`${count} records saved in one changeset.`);
        options.render();
      },
    );
  }
  function stage(batch: Batch, action: string, text?: string) {
    error = "";
    try {
      if (action === "paste") batch.paste(text ?? "");
      if (action === "fill") batch.fill();
      if (action === "undo") batch.undo();
      if (action === "redo") batch.redo();
    } catch (reason) {
      error = reason instanceof Error ? reason.message : String(reason);
    }
    options.render();
  }
  function bind(form: HTMLFormElement, view: TableView, signal: AbortSignal) {
    const batch = current;
    if (!batch || view.historical) return false;
    const stale = !batch.matches(view);
    const bar = form.querySelector<HTMLElement>(".records-tools")!;
    bar.innerHTML = toolbar();
    form.querySelector(".records-choices")?.remove();
    form
      .querySelectorAll<HTMLButtonElement>(".records-pager button")
      .forEach((button) => (button.disabled = true));
    const action = (name: string) =>
      bar.querySelector<HTMLButtonElement>(`[data-range="${name}"]`)!;
    const count = batch.changes().length;
    action("review").textContent = `Review ${count} changes`;
    action("review").disabled = !count || view.saving;
    action("exit").textContent = count ? "Discard changes" : "Done";
    action("exit").disabled = view.saving;
    action("undo").disabled = stale || !batch.canUndo();
    action("redo").disabled = stale || !batch.canRedo();
    action("fill").disabled = stale || view.locked;
    bar.querySelector(".form-error")!.textContent = stale
      ? "Records or columns changed. Review your captured values before discarding."
      : error;
    form.querySelector(":scope > small")!.textContent =
      "Drag or Shift+arrows to select · Paste tab-separated values · Ctrl/⌘ D to fill down · Review before saving";
    form.querySelector("table")!.setAttribute("aria-multiselectable", "true");
    if (!stale) {
      markSelection(form, batch);
    }
    selectEvents(form, signal, batch, (action, text) => {
      if (action === "exit") return exit();
      if (action === "review") return review(batch, stale);
      if (!stale && !options.locked()) stage(batch, action, text);
    });
    return true;
  }
  return {
    bind,
    start,
    pending(view: TableView) {
      if (!current || view.historical) return;
      const cells = new Map<string, Map<string, string>>();
      if (current.matches(view))
        for (const { id, field, after } of current.changes()) {
          const row = cells.get(id) ?? new Map<string, string>();
          row.set(field, displayValue(after));
          cells.set(id, row);
        }
      return cells;
    },
    active: () => Boolean(current),
    owns: (id: string) => Boolean(current?.changes().some((change) => change.id === id)),
    dirty: () => Boolean(current?.changes().length),
  };
}
