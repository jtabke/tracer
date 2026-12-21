import { ensure, record, json, knownProperties, type Schema } from "./model.ts";
export type CollectionFilter = {
  field: string;
  operator: "equals" | "contains" | "min" | "max";
  value: string | number | boolean;
};
export type CollectionScope = {
  filter?: CollectionFilter;
  sort?: { field: string; direction: "asc" | "desc" };
};
export type CollectionView = CollectionScope & {
  kind: "collection";
  type: string;
  columns: string[];
  incoming?: string;
  outgoing?: string;
  search?: string;
};
function name(value: unknown): asserts value is string {
  ensure(
    typeof value === "string" && value.trim() && value.length <= 200,
    "validation",
    "Expected a collection field or type name",
  );
}
function filter(value: unknown): CollectionFilter {
  ensure(record(value), "validation", "Invalid collection filter");
  knownProperties(value, ["field", "operator", "value"]);
  name(value.field);
  const { operator } = value;
  ensure(
    operator === "equals" || operator === "contains" || operator === "min" || operator === "max",
    "validation",
    "Unknown collection comparison",
  );
  const v = value.value;
  ensure(
    (typeof v === "string" && v.length <= 200) || typeof v === "number" || typeof v === "boolean",
    "validation",
    "Invalid collection comparison value",
  );
  return { field: value.field, operator, value: v };
}
export function collectionScope(value: unknown): CollectionScope {
  ensure(json(value) && record(value), "validation", "Invalid collection query");
  knownProperties(value, ["filter", "sort"]);
  const result: CollectionScope = {};
  if (value.filter !== undefined) result.filter = filter(value.filter);
  if (value.sort !== undefined) {
    const sort = value.sort;
    ensure(record(sort), "validation", "Invalid collection sort");
    knownProperties(sort, ["field", "direction"]);
    name(sort.field);
    ensure(
      sort.direction === "asc" || sort.direction === "desc",
      "validation",
      "Invalid sort direction",
    );
    result.sort = { field: sort.field, direction: sort.direction };
  }
  return result;
}
export function collectionView(value: Record<string, unknown>): CollectionView {
  const { kind, type, columns, incoming, outgoing, search, ...query } = value;
  ensure(kind === "collection", "validation", "Expected collection");
  name(type);
  ensure(
    Array.isArray(columns) && columns.length <= 100 && new Set(columns).size === columns.length,
    "validation",
    "Choose up to 100 distinct property columns",
  );
  columns.forEach(name);
  const result: CollectionView = { kind, type, columns: [...columns], ...collectionScope(query) };
  if (incoming !== undefined) {
    name(incoming);
    result.incoming = incoming;
  }
  if (outgoing !== undefined) {
    name(outgoing);
    result.outgoing = outgoing;
  }
  if (search !== undefined) {
    ensure(
      typeof search === "string" && search.length <= 200,
      "validation",
      "Filter text must be at most 200 characters",
    );
    if (search.trim()) result.search = search.trim();
  }
  return result;
}
export function validateCollectionScope(schema: Schema, type: string, scope: CollectionScope) {
  ensure(
    Object.hasOwn(schema.entityTypes, type),
    "validation",
    "Collection record type is unavailable",
  );
  const fields = schema.entityTypes[type].fields;
  function scalar(field: string) {
    ensure(
      Object.hasOwn(fields, field) && fields[field].type !== "json",
      "validation",
      `Choose a declared non-JSON field: ${field}`,
    );
    return fields[field].type;
  }
  if (scope.sort) scalar(scope.sort.field);
  if (scope.filter) {
    const { field, operator, value } = scope.filter;
    const expected = scalar(field);
    ensure(typeof value === expected, "validation", `Expected ${expected} for ${field}`);
    ensure(
      operator === "equals" ||
        (operator === "contains" ? expected === "string" && value !== "" : expected === "number"),
      "validation",
      `Invalid comparison for ${field}`,
    );
  }
}
export function validateCollection(schema: Schema, view: CollectionView) {
  validateCollectionScope(schema, view.type, view);
  for (const field of view.columns)
    ensure(
      Object.hasOwn(schema.entityTypes[view.type].fields, field),
      "validation",
      `Missing collection field: ${field}`,
    );
  for (const dir of ["incoming", "outgoing"] as const) {
    const link = view[dir];
    if (!link) continue;
    ensure(
      Object.hasOwn(schema.relationshipTypes, link),
      "validation",
      `Missing collection relationship: ${link}`,
    );
    const allowed = schema.relationshipTypes[link][dir === "incoming" ? "target" : "source"];
    ensure(
      !allowed || allowed.includes(view.type),
      "validation",
      `Incompatible ${dir} relationship: ${link}`,
    );
  }
}
