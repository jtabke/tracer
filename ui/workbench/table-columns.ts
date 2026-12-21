import { escapeHtml as e } from "./html.ts";

const MIN_COLUMN_WIDTH = 96;
const MAX_COLUMN_WIDTH = 640;

export function clampColumnWidth(width: number) {
  return Math.round(Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTH, width)));
}

export function columnWidthAttr(widths: ReadonlyMap<string, number>, key: string) {
  const width = widths.get(key);
  return width ? ` data-resized style="--col-width:${width}px"` : "";
}

export function resizeHandle(key: string) {
  return `<span class="col-resize-handle" aria-hidden="true" title="Drag to resize · Double-click to reset" data-resize-col="${e(key)}"></span>`;
}

function applyColumnWidth(table: HTMLTableElement, key: string, width?: number) {
  const selector = `[data-col-key="${CSS.escape(key)}"]`;
  table.querySelectorAll<HTMLElement>(selector).forEach((cell) => {
    if (width === undefined) {
      cell.removeAttribute("data-resized");
      cell.style.removeProperty("--col-width");
    } else {
      cell.setAttribute("data-resized", "");
      cell.style.setProperty("--col-width", `${width}px`);
    }
  });
}

export function bindColumnResize(
  form: HTMLFormElement,
  widths: Map<string, number>,
  signal: AbortSignal,
  onReset: () => void,
) {
  const table = form.querySelector<HTMLTableElement>("table");
  if (!table) return;
  let active: { key: string; startX: number; startWidth: number } | undefined;

  table.addEventListener(
    "pointerdown",
    (event) => {
      const handle = (event.target as HTMLElement).closest<HTMLElement>("[data-resize-col]");
      if (!handle || event.button !== 0) return;
      const th = handle.closest("th");
      if (!th) return;
      event.preventDefault();
      event.stopPropagation();
      active = {
        key: handle.dataset.resizeCol!,
        startX: event.clientX,
        startWidth: th.getBoundingClientRect().width,
      };
      table.setAttribute("data-resizing", "");
    },
    { signal },
  );

  window.addEventListener(
    "pointermove",
    (event) => {
      if (!active) return;
      const next = clampColumnWidth(active.startWidth + (event.clientX - active.startX));
      widths.set(active.key, next);
      applyColumnWidth(table, active.key, next);
    },
    { signal },
  );

  const finish = () => {
    if (!active) return;
    active = undefined;
    table.removeAttribute("data-resizing");
  };
  window.addEventListener("pointerup", finish, { signal });
  window.addEventListener("pointercancel", finish, { signal });

  table.addEventListener(
    "dblclick",
    (event) => {
      const handle = (event.target as HTMLElement).closest<HTMLElement>("[data-resize-col]");
      if (!handle) return;
      event.preventDefault();
      const key = handle.dataset.resizeCol!;
      widths.delete(key);
      applyColumnWidth(table, key);
      onReset();
    },
    { signal },
  );
}
