import { ensure } from "../core/model.ts";
import type { Entity, Relationship, Revision } from "../core/model.ts";
import type { Transaction } from "./ports/repository.ts";
import { queryShape, validatePageLimit } from "./native-query-support.ts";
import { nativeTimeline } from "./temporal.ts";

export type WindowQuery = { keys?: string[]; ids?: string[] };
import {
  collectionScope,
  validateCollectionScope,
  type CollectionScope,
} from "../core/collection.ts";
export type WorkspacePage = {
  collection?: CollectionScope;
  revision: number;
  kind: "entity" | "relationship";
  type?: string;
  after?: string;
};
export type IncomingQuery = { revision: number; targets: string[]; type: string; after?: string };
export type EventQuery = {
  head: number;
  revision: number;
  subject?: string;
  before?: number;
  limit?: number;
};

async function focusNodes(tx: Transaction, query: WindowQuery, first: Entity[]) {
  const nodes = new Map<string, Entity>();
  for (const key of query.keys ?? []) {
    const item = (await tx.query("entity", { key, limit: 1 })).items[0] as Entity | undefined;
    if (item) nodes.set(item.id, item);
  }
  for (const id of query.ids ?? []) {
    const item = await tx.get("entity", id);
    if (item) nodes.set(item.id, item);
  }
  if (!nodes.size && first.length) nodes.set(first[0].id, first[0]);
  return nodes;
}
async function neighborhood(tx: Transaction, query: WindowQuery, first: Entity[]) {
  const nodes = await focusNodes(tx, query, first);
  const links = new Map<string, Relationship>();
  const queue = [...nodes.keys()];
  // Bound both the native reads and wire payload, independently of total project size.
  for (let i = 0; i < Math.min(16, queue.length) && links.size < 256; i++) {
    const incident = await tx.query("relationship", {
      incident: queue[i],
      limit: Math.min(128, 256 - links.size),
    });
    for (const link of incident.items as Relationship[]) {
      links.set(link.id, link);
      const id = link.source === queue[i] ? link.target : link.source;
      if (!nodes.has(id)) {
        const item = await tx.get("entity", id);
        ensure(item, "referential_integrity", "Missing connection endpoint");
        nodes.set(id, item);
        queue.push(id);
      }
    }
  }
  return { entities: [...nodes.values()], relationships: [...links.values()], partial: true };
}

/** A bounded first view and its clock/identity in one SQLite snapshot. Tiny projects already fit the window. */
export async function workspaceWindow(tx: Transaction, query: WindowQuery) {
  queryShape(query, ["keys", "ids"], "Invalid workspace focus");
  for (const values of [query.keys, query.ids])
    ensure(
      values === undefined ||
        (Array.isArray(values) &&
          values.length <= 60 &&
          values.every((v) => typeof v === "string")),
      "validation",
      "Invalid workspace focus",
    );
  const page = await tx.query("entity", { limit: 32 });
  const first = page.items as Entity[];
  const edges = !page.nextAfter
    ? await tx.orderedRelationships(undefined, { limit: 128 })
    : undefined;
  const scope =
    edges && !edges.nextAfter
      ? { entities: first, relationships: edges.items as Relationship[], partial: false }
      : await neighborhood(tx, query, first);
  const timeline = await nativeTimeline(tx);
  const earliest = await tx.changesets(0, 1);
  const changesets =
    timeline.items[0]?.id === earliest[0]?.id ? timeline.items : [...earliest, ...timeline.items];
  const recent: Revision[] = [];
  for (const entity of scope.entities.slice(0, 8)) {
    for (let v = Math.max(1, entity.version - 1); v <= entity.version; v++) {
      const revision = await tx.getRevision("entity", entity.id, v);
      if (revision) recent.push(revision);
    }
  }
  return {
    ...scope,
    schema: (await tx.get("schema", "project")) ?? null,
    projectRevision: timeline.head,
    changesets,
    recent,
  };
}

async function scopedPage(tx: Transaction, query: WorkspacePage, head: number) {
  ensure(
    query.kind === "entity" && query.type,
    "validation",
    "Choose a record type for this collection",
  );
  ensure(query.revision === head, "conflict", "Project changed. Refresh the collection.");
  const scope = collectionScope(query.collection);
  const schema = await tx.get("schema", "project");
  ensure(schema, "validation", "Missing project schema");
  validateCollectionScope(schema, query.type, scope);
  const offset = Number(query.after ?? 0);
  ensure(
    Number.isSafeInteger(offset) && offset >= 0 && String(offset) === (query.after ?? "0"),
    "validation",
    "Invalid collection continuation",
  );
  const page = await tx.collectionPage(query.type, scope, offset, 1000);
  return { entities: page.items, relationships: [], nextAfter: page.nextAfter };
}
/** Plain pages support historical reads. Typed collections require the pinned current head. */
export async function workspacePage(
  tx: Transaction,
  query: WorkspacePage,
): Promise<{ entities: Entity[]; relationships: Relationship[]; nextAfter?: string }> {
  queryShape(query, ["revision", "kind", "type", "after", "collection"], "Invalid workspace page");
  const head = await tx.headRevision();
  ensure(
    (query.kind === "entity" || query.kind === "relationship") &&
      (query.after === undefined || typeof query.after === "string") &&
      (query.type === undefined || typeof query.type === "string"),
    "validation",
    "Invalid workspace page",
  );
  ensure(
    Number.isSafeInteger(query.revision) && query.revision >= 0 && query.revision <= head,
    "validation",
    "Invalid workspace revision",
  );
  if (query.collection !== undefined) return scopedPage(tx, query, head);
  const filters = { after: query.after, type: query.type, limit: 1000 };
  if (query.kind === "relationship") {
    const page = await tx.orderedRelationships(
      query.revision === head ? undefined : query.revision,
      filters,
    );
    return { entities: [], relationships: page.items, nextAfter: page.nextAfter };
  }
  const page =
    query.revision === head
      ? await tx.query(query.kind, filters)
      : await tx.queryAt(query.kind, query.revision, filters);
  return {
    entities: page.items as Entity[],
    relationships: [],
    nextAfter: page.nextAfter,
  };
}

export type OutgoingQuery = Omit<IncomingQuery, "targets"> & { sources: string[] };
export async function workspaceOutgoing(tx: Transaction, query: OutgoingQuery) {
  queryShape(query, ["revision", "sources", "type", "after"], "Invalid outgoing lookup");
  const { sources, ...rest } = query;
  const rows = await connectionRows(tx, { ...rest, targets: sources }, "source");
  return rows.map(({ id, entries, nextAfter }) => ({
    source: id,
    entries: entries.map(({ other, link }) => ({ target: other, link })),
    nextAfter,
  }));
}

/** Page by visible identity, not by whatever happens to be in the graph window. */
export async function workspaceIncoming(tx: Transaction, query: IncomingQuery) {
  queryShape(query, ["revision", "targets", "type", "after"], "Invalid incoming lookup");
  const rows = await connectionRows(tx, query, "target");
  return rows.map(({ id, entries, nextAfter }) => ({
    target: id,
    entries: entries.map(({ other, link }) => ({ source: other, link })),
    nextAfter,
  }));
}
async function connectionRows(tx: Transaction, query: IncomingQuery, side: "source" | "target") {
  const { revision, targets: ids, type, after } = query;
  const noun = side === "target" ? "target" : "source";
  ensure(
    Array.isArray(ids) &&
      ids.length > 0 &&
      ids.length <= 51 &&
      ids.every((id) => typeof id === "string" && id.length > 0) &&
      new Set(ids).size === ids.length,
    "validation",
    `Choose 1–51 distinct ${noun}s`,
  );
  ensure(
    after === undefined || (ids.length === 1 && typeof after === "string"),
    "validation",
    `Continue one ${noun} at a time`,
  );
  ensure(
    Number.isSafeInteger(revision) && revision >= 0,
    "validation",
    "Invalid workspace revision",
  );
  ensure(
    (await tx.headRevision()) === revision,
    "conflict",
    "Project changed. Refresh before inspecting connections.",
  );
  const schema = await tx.get("schema", "project");
  ensure(
    schema && typeof type === "string" && Object.hasOwn(schema.relationshipTypes, type),
    "validation",
    "Unknown connection type",
  );
  const rows = [];
  for (const id of ids) {
    ensure(await tx.get("entity", id), "validation", `Unknown ${noun}`);
    const page = await tx.query("relationship", { [side]: id, type, after, limit: 5 });
    const entries = [];
    for (const link of page.items as Relationship[]) {
      const other = await tx.get("entity", side === "source" ? link.target : link.source);
      ensure(other, "referential_integrity", "Missing connection endpoint");
      entries.push({ other, link });
    }
    rows.push({ id, entries, nextAfter: page.nextAfter });
  }
  return rows;
}

async function eventVersions(tx: Transaction, at: number) {
  const entries: Revision[] = [],
    prior: Revision[] = [];
  const seen = new Set<string>();
  let after: string | undefined;
  do {
    const page = await tx.history({ atRevision: at, limit: 1000, after });
    for (const entry of page.items) {
      entries.push(entry);
      if (!seen.has(entry.id) && entry.version > 1) {
        const previous = await tx.getRevision(entry.kind, entry.id, entry.version - 1);
        if (previous) prior.push(previous);
      }
      seen.add(entry.id);
    }
    ensure(
      entries.length <= 10000,
      "validation",
      "Changeset exceeds 10,000 detail entries; inspect paged native history",
    );
    after = page.nextAfter;
  } while (after);
  return { entries, prior };
}

export async function workspaceEvent(tx: Transaction, query: EventQuery) {
  queryShape(query, ["head", "revision", "subject", "before", "limit"], "Invalid history page");
  ensure(
    query.subject === undefined || typeof query.subject === "string",
    "validation",
    "Invalid history subject",
  );
  const head = await tx.headRevision();
  ensure(query.head === head, "conflict", "Project changed while reading. Refresh before editing.");
  const at = query.revision,
    before = query.before ?? head + 1,
    limit = query.limit ?? 30;
  ensure(
    Number.isSafeInteger(at) &&
      at > 0 &&
      at <= head &&
      Number.isSafeInteger(before) &&
      before > 0 &&
      before <= head + 1,
    "validation",
    "Invalid history page",
  );
  validatePageLimit(limit, 200, "History page limit must be 1–200");
  const change = (await tx.changesets(at - 1, 1))[0];
  ensure(change?.projectRevision === at, "validation", "Native revision does not exist");
  const first = await tx.changeFeed(before, limit + 1, query.subject);
  const detail = await eventVersions(tx, at);
  const schema = (await tx.getAt("schema", "project", at)) ?? null;
  return {
    change,
    schema,
    feed: first.slice(0, limit),
    more: first.length > limit,
    ...detail,
  };
}
