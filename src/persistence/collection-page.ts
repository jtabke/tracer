import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import type { CollectionScope } from "../core/collection.ts";
import { decodeEntity } from "./native-codec.ts";

// Compare terminal digit runs by magnitude without casting to a fixed-width number.
// Equal numbers use the original spelling; records without human keys follow keyed rows.
const prefix = "rtrim(e.human_key, '0123456789')";
const digits = `ltrim(substr(e.human_key, length(${prefix}) + 1), '0')`;
const identifierOrder = `${prefix} COLLATE BINARY NULLS LAST, length(${digits}), ${digits} COLLATE BINARY, e.human_key COLLATE BINARY`;

function comparison(operator: NonNullable<CollectionScope["filter"]>["operator"]) {
  return operator === "min" ? ">=" : operator === "max" ? "<=" : "=";
}

// The application has checked scalar field types and pinned the project head.
// Bind field names as values: schema keys are not SQL identifiers or JSON paths.
export function collectionPage(
  db: DatabaseSync,
  type: string,
  { filter, sort }: CollectionScope,
  offset: number,
  limit: number,
) {
  const params: SQLInputValue[] = [];
  const field = "(SELECT value FROM json_each(e.attributes_json) WHERE key=?)";
  let order = "e.id COLLATE BINARY",
    condition = "";
  if (sort) {
    params.push(sort.field);
    order = `sort_value ${sort.direction === "desc" ? "DESC" : "ASC"} NULLS LAST, ${order}`;
  } else order = `${identifierOrder}, ${order}`;
  params.push(type);
  if (filter) {
    const compare = comparison(filter.operator);
    condition =
      filter.operator === "contains" ? `AND instr(${field},?)>0` : `AND ${field} ${compare} ?`;
    params.push(
      filter.field,
      typeof filter.value === "boolean" ? Number(filter.value) : filter.value,
    );
  }
  const rows = db
    .prepare(
      `SELECT e.*${sort ? `, ${field} AS sort_value` : ""} FROM entities e WHERE e.type=? ${condition} ORDER BY ${order} LIMIT ? OFFSET ?`,
    )
    .all(...params, limit + 1, offset);
  return {
    items: rows.slice(0, limit).map(decodeEntity),
    nextAfter: rows.length > limit ? String(offset + limit) : undefined,
  };
}
