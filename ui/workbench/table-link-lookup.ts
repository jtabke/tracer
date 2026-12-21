import type { Entity } from "../../src/core/model.ts";
import { read } from "../api.ts";
import { primaryField } from "./authoring-fields.ts";
import { escapeHtml as e } from "./html.ts";
import { displayValue } from "./table-model.ts";
import {
  addConnection,
  allowedEndpointTypes,
  connectionOperation,
  hasRequiredLinkFields,
  routeLabel,
  type LinkContext,
  type LinkSubject,
} from "./table-link-editor.ts";

function placePopover(popover: HTMLElement, anchor: HTMLElement) {
  const rect = anchor.getBoundingClientRect();
  const width = Math.min(320, window.innerWidth - 16);
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
  const below = window.innerHeight - rect.bottom;
  popover.style.width = `${width}px`;
  popover.style.left = `${left}px`;
  if (below >= 220 || below >= rect.top) {
    popover.style.top = `${Math.min(rect.bottom + 4, window.innerHeight - 160)}px`;
    popover.style.bottom = "";
  } else {
    popover.style.top = "";
    popover.style.bottom = `${Math.max(8, window.innerHeight - rect.top + 4)}px`;
  }
}

async function fetchCandidates(subject: LinkSubject, query: string) {
  const types = allowedEndpointTypes(subject.schema, subject.type, subject.direction);
  const search = query.trim() || undefined;
  const pages = await Promise.all(
    types.slice(0, 6).map((type) => read("/api/entities", { type, search, limit: 6 })),
  );
  const items: Entity[] = [];
  const seen = new Set<string>();
  for (const page of pages) {
    for (const item of page.items) {
      if (item.id === subject.row.id || seen.has(item.id)) continue;
      seen.add(item.id);
      items.push(item);
      if (items.length >= 6) return items;
    }
  }
  return items;
}

function candidateSnippet(subject: LinkSubject, item: Entity) {
  const fields = subject.schema.entityTypes[item.type]?.fields ?? {};
  const primary = primaryField(fields);
  const text = primary ? displayValue(item.fields[primary]) : "";
  return text.length > 72 ? text.slice(0, 72) + "…" : text;
}

export function openInlineLinkLookup(
  context: LinkContext,
  subject: LinkSubject,
  anchor: HTMLElement,
  signal: AbortSignal,
) {
  document.querySelector(".record-link-lookup")?.remove();
  const popover = document.createElement("div");
  popover.className = "record-link-lookup";
  popover.setAttribute("role", "region");
  popover.setAttribute("aria-label", `Quick connect ${subject.row.key}`);
  popover.innerHTML = `<div class="record-link-route">${routeLabel(subject)}</div><input type="search" role="combobox" aria-autocomplete="list" aria-expanded="true" aria-label="Quick connect ${e(subject.row.key)}" placeholder="Search ID or title…" maxlength="200"><div class="record-link-results" role="listbox"></div><p class="form-error" role="alert"></p><div class="record-link-footer"><button type="button" data-quick-create>+ Create new…</button><button type="button" data-quick-close>Cancel</button></div>`;
  document.body.append(popover);
  placePopover(popover, anchor);

  const input = popover.querySelector<HTMLInputElement>("input")!;
  const results = popover.querySelector<HTMLElement>(".record-link-results")!;
  const error = popover.querySelector<HTMLElement>(".form-error")!;
  const local = new AbortController();
  let items: Entity[] = [];
  let activeIndex = -1;
  let generation = 0;
  let busy = false;

  function close(restoreFocus = false) {
    local.abort();
    popover.remove();
    if (restoreFocus && anchor.isConnected) anchor.focus({ preventScroll: true });
  }
  signal.addEventListener("abort", () => close(false), { once: true });

  function highlight(next: number) {
    activeIndex = items.length ? (next + items.length) % items.length : -1;
    results.querySelectorAll<HTMLButtonElement>("[role=option]").forEach((button, index) => {
      button.setAttribute("aria-selected", String(index === activeIndex));
    });
  }

  async function select(item: Entity) {
    if (busy || context.locked()) return;
    if (hasRequiredLinkFields(subject.schema, subject.type)) {
      close(false);
      addConnection(context, subject, { mode: "existing", selected: item });
      return;
    }
    busy = true;
    popover.inert = true;
    error.textContent = "";
    try {
      const op = connectionOperation(subject, item, {});
      const saved = await context.commit([op], error, subject.schema.version);
      if (!saved) return;
      close(false);
      context.notify(`Connection saved · ${subject.row.key}`);
      context.render();
    } catch (reason) {
      error.textContent = reason instanceof Error ? reason.message : String(reason);
    } finally {
      busy = false;
      if (popover.isConnected) popover.inert = false;
    }
  }

  function renderItems() {
    results.replaceChildren();
    if (!items.length) {
      results.textContent = "No matching records";
      activeIndex = -1;
      return;
    }
    items.forEach((item, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.setAttribute("role", "option");
      button.setAttribute("aria-selected", String(index === 0));
      const key = document.createElement("strong");
      key.textContent = item.key ?? item.id;
      const snippet = document.createElement("span");
      snippet.textContent = candidateSnippet(subject, item);
      button.append(key, snippet);
      button.onclick = () => void select(item);
      results.append(button);
    });
    activeIndex = 0;
  }

  async function load() {
    const request = ++generation;
    results.textContent = "Searching…";
    try {
      const found = await fetchCandidates(subject, input.value);
      if (request !== generation || !popover.isConnected) return;
      items = found;
      renderItems();
      placePopover(popover, anchor);
    } catch {
      if (request === generation && popover.isConnected)
        results.textContent = "Search unavailable.";
    }
  }

  popover.addEventListener(
    "keydown",
    (event) => {
      if (event.isComposing || event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      close(true);
    },
    { signal: local.signal },
  );
  input.addEventListener("input", () => void load(), { signal: local.signal });
  input.addEventListener(
    "keydown",
    (event) => {
      if (event.isComposing) return;
      if (event.key === "ArrowDown") {
        event.preventDefault();
        highlight(activeIndex + 1);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        highlight(activeIndex - 1);
      } else if (event.key === "Enter" && activeIndex >= 0 && items[activeIndex]) {
        event.preventDefault();
        void select(items[activeIndex]);
      }
    },
    { signal: local.signal },
  );

  popover.querySelector<HTMLButtonElement>("[data-quick-create]")!.onclick = () => {
    const query = input.value.trim();
    close(false);
    addConnection(context, subject, { mode: "create", query });
  };
  popover.querySelector<HTMLButtonElement>("[data-quick-close]")!.onclick = () => close(true);

  window.addEventListener(
    "pointerdown",
    (event) => {
      if (!popover.contains(event.target as Node) && !anchor.contains(event.target as Node))
        close(false);
    },
    { signal: local.signal, capture: true },
  );

  input.focus({ preventScroll: true });
  void load();
}
