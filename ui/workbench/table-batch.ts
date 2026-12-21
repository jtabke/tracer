import { canonical } from "../../src/core/evidence.ts";
import { validateFields } from "../../src/core/model.ts";
import type { Fields, Json, Field } from "../../src/core/model.ts";
import type { Operation } from "../../src/application/commands.ts";
import type { TableView } from "./table-renderer.ts";
import { proposedFields } from "./authoring-fields.ts";
import { gridRange } from "./matrix-selection.ts";

export type Point = { row: number; column: number };
type Page = Pick<TableView, "schema" | "type" | "columns" | "records">;
type Change = {
  id: string;
  key: string;
  field: string;
  before: Json | undefined;
  after: Json | undefined;
};
type Values = Map<string, Fields>;
const limit = 500;
// TSV has no header. Preserve empty rows and quoted tabs/newlines, including doubled quotes.
function clipboardRows(text: string) {
  if (!text || new TextEncoder().encode(text).length > 512 * 1024)
    throw new Error("Paste 1 byte to 512 KiB of tab-separated text.");
  const rows: string[][] = [];
  const input = text.replace(/\r\n?/g, "\n").replace(/\n$/, "");
  const token = /(?:"((?:[^"]|"")*)"|([^\t\n]*))(\t|\n|$)/y;
  let cells: string[] = [];
  for (let count = 0; count < limit; count++) {
    const match = token.exec(input);
    if (!match || match[2]?.startsWith('"')) throw new Error("Malformed quoted clipboard cell.");
    cells.push(match[1] === undefined ? match[2] : match[1].replaceAll('""', '"'));
    if (match[3] === "\t") continue;
    if (rows.length && rows[0].length !== cells.length)
      throw new Error("Paste a rectangle with equal row lengths.");
    rows.push(cells);
    cells = [];
    if (!match[3]) return rows;
  }
  throw new Error(`Select at most ${limit} cells.`);
}
function convert(field: string, definition: Field, raw: string) {
  if (definition.type === "boolean") {
    raw = raw.trim().toLowerCase();
    if (raw && !["true", "false"].includes(raw)) throw new Error("Use true or false.");
  }
  if (
    definition.type === "number" &&
    raw.trim() &&
    !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(raw.trim())
  )
    throw new Error("Enter a decimal number.");
  const fields = proposedFields({ [field]: definition }, { [field]: raw });
  return get(fields, field);
}
function get(fields: Fields, name: string) {
  return Object.hasOwn(fields, name) ? fields[name] : undefined;
}
function differences(page: Page, values: Values) {
  const changes: Change[] = [];
  for (const { id, key, fields } of page.records) {
    const next = values.get(id);
    if (!next) continue;
    for (const field of page.columns) {
      const before = get(fields, field),
        after = get(next, field);
      if (canonical(before) !== canonical(after)) changes.push({ id, key, field, before, after });
    }
  }
  return changes;
}
function checkBudget(next: Values, delta: Change[]) {
  // Leave space for operation metadata and the HTTP command envelope.
  const ids = new Set(delta.map((change) => change.id));
  const encoder = new TextEncoder();
  let bytes = 0;
  for (const id of ids) {
    bytes += encoder.encode(JSON.stringify(next.get(id))).length;
    if (bytes > 900 * 1024)
      throw new Error("Too much data for one proposal. Select fewer records.");
  }
}
function area(anchor: Point, focus: Point) {
  return gridRange({ matrixAnchor: anchor, matrixCell: focus })!;
}
type Range = ReturnType<typeof area>;
function destination(range: Range, rows: string[][]) {
  const { top, left, bottom, right } = range;
  if (rows.length === 1 && rows[0].length === 1) return range;
  const end = top + rows.length - 1,
    last = left + rows[0].length - 1;
  if ((top !== bottom || left !== right) && (end !== bottom || last !== right))
    throw new Error("Paste dimensions must match the selection, or start at one cell.");
  return { top, left, bottom: end, right: last };
}
function checkOwners(delta: Change[], conflict?: (id: string) => string | undefined) {
  if (!conflict) return;
  for (const id of new Set(delta.map((change) => change.id))) {
    const reason = conflict(id);
    if (reason) throw new Error(reason);
  }
}
export function tableBatch(
  page: Page,
  start: Point,
  conflict?: (id: string) => string | undefined,
) {
  let anchor = start,
    focus = start;
  let history: Values[] = [new Map()],
    index = 0;
  const values = () => history[index];
  const range = () => area(anchor, focus);
  const changes = () => differences(page, values());
  function matches(next: Page) {
    return (
      page.schema.version === next.schema.version &&
      page.type === next.type &&
      JSON.stringify(page.columns) === JSON.stringify(next.columns) &&
      page.records.length === next.records.length &&
      page.records.every(
        ({ id, version }, i) => id === next.records[i].id && version === next.records[i].version,
      )
    );
  }
  function stage(box: Range, read: (r: number, c: number) => Json | undefined) {
    const { top, left, bottom, right } = box;
    if (bottom >= page.records.length || right >= page.columns.length)
      throw new Error("Paste exceeds the visible rows or property columns.");
    if ((bottom - top + 1) * (right - left + 1) > limit)
      throw new Error(`Select at most ${limit} cells.`);
    const next = new Map(values());
    for (let r = top; r <= bottom; r++) {
      const record = page.records[r];
      const fields = { ...(next.get(record.id) ?? record.fields) };
      for (let c = left; c <= right; c++) {
        const name = page.columns[c];
        const value = read(r, c);
        if (value === undefined) delete fields[name];
        else
          Object.defineProperty(fields, name, {
            value,
            enumerable: true,
            configurable: true,
            writable: true,
          });
      }
      validateFields(page.schema.entityTypes[page.type], fields);
      next.set(record.id, fields);
    }
    const delta = differences(page, next);
    checkOwners(delta, conflict);
    checkBudget(next, delta);
    if (delta.length > limit) throw new Error(`Review at most ${limit} changes at once.`);
    if (JSON.stringify(delta) === JSON.stringify(changes())) return;
    history = [...history.slice(0, index + 1).slice(-20), next];
    index = history.length - 1;
    anchor = { row: top, column: left };
    focus = { row: bottom, column: right };
  }
  function paste(text: string) {
    const rows = clipboardRows(text),
      box = destination(range(), rows);
    stage(box, (r, c) => {
      const name = page.columns[c];
      const raw = rows[(r - box.top) % rows.length][(c - box.left) % rows[0].length];
      try {
        return convert(name, page.schema.entityTypes[page.type].fields[name], raw);
      } catch (error) {
        throw new Error(
          `${page.records[r].key} · ${name}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    });
  }
  function fill() {
    const box = range();
    if (box.top === box.bottom) throw new Error("Select at least two rows to fill down.");
    const source = page.records[box.top];
    const fields = values().get(source.id) ?? source.fields;
    stage(box, (_, c) => get(fields, page.columns[c]));
  }
  function operations(): Operation[] {
    const ids = new Set(changes().map((change) => change.id));
    return page.records
      .filter((row) => ids.has(row.id))
      .map(({ id, version }) => ({
        op: "entity.update",
        id,
        expectedVersion: version,
        input: { fields: values().get(id)! },
      }));
  }
  return {
    page,
    matches,
    range,
    changes,
    paste,
    fill,
    operations,
    focus: () => focus,
    select(point: Point, extend: boolean) {
      if (!extend) anchor = point;
      focus = point;
    },
    undo() {
      if (index > 0) index--;
    },
    redo() {
      if (index < history.length - 1) index++;
    },
    canUndo: () => index > 0,
    canRedo: () => index < history.length - 1,
  };
}
export type Batch = ReturnType<typeof tableBatch>;
