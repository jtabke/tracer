import type { Operation } from "../../src/application/commands.ts";
import { canonical } from "../../src/core/evidence.ts";
import type { Fields } from "../../src/core/model.ts";
import type { WorkspaceEntity, WorkspaceRelationship } from "./workspace-snapshot.ts";

export type StagedCreate = {
  id: string;
  key: string;
  type: string;
  fields: Fields;
  schemaVersion: number;
};

export type StagedUpdate = {
  id: string;
  key: string;
  type: string;
  version: number;
  before: Fields;
  after: Fields;
  changedFields: string[];
  schemaVersion: number;
};

export type StagedLink = {
  id: string;
  sourceId: string;
  sourceKey: string;
  sourceVersion: number;
  targetId: string;
  targetKey: string;
  targetVersion: number;
  type: string;
  fields: Fields;
  schemaVersion: number;
};

type ProposalSummary = {
  total: number;
  creates: number;
  updates: number;
  links: number;
};

function toWorkspaceEntity(item: StagedCreate): WorkspaceEntity {
  return {
    id: item.id,
    key: item.key,
    type: item.type,
    version: 1,
    title: String(item.fields.title ?? item.key),
    statement: String(item.fields.statement ?? ""),
    fields: item.fields,
  };
}

function toWorkspaceLink(item: StagedLink): WorkspaceRelationship {
  return {
    id: item.id,
    source: item.sourceKey,
    target: item.targetKey,
    type: item.type,
    version: 1,
    scope: String(item.fields.scope ?? ""),
    fields: item.fields,
  };
}

function checkVersion(schemaVersion: number, expected: number) {
  if (schemaVersion !== expected)
    throw new Error("The model changed since this proposal was staged. Review and restage.");
}

export function createWorkspaceProposal() {
  const creates = new Map<string, StagedCreate>();
  const updates = new Map<string, StagedUpdate>();
  const links = new Map<string, StagedLink>();

  function keyTaken(key: string, ignoreId?: string) {
    const lower = key.toLowerCase();
    for (const item of creates.values())
      if (item.id !== ignoreId && item.key.toLowerCase() === lower) return true;
    return false;
  }

  function stageCreate(item: StagedCreate) {
    if (keyTaken(item.key, item.id))
      throw new Error(`Identifier ${item.key} is already staged in the proposal.`);
    creates.set(item.id, item);
  }

  function stageUpdate(item: StagedUpdate) {
    const existing = updates.get(item.id);
    if (!existing) {
      if (!item.changedFields.length) throw new Error("Change a value before staging.");
      updates.set(item.id, item);
      return;
    }
    const mergedAfter = { ...existing.after };
    for (const field of item.changedFields) {
      if (Object.hasOwn(item.after, field)) mergedAfter[field] = item.after[field];
      else delete mergedAfter[field];
    }
    const changedFields = [
      ...new Set([...Object.keys(existing.before), ...Object.keys(mergedAfter)]),
    ].filter((name) => canonical(existing.before[name]) !== canonical(mergedAfter[name]));
    if (!changedFields.length) {
      updates.delete(item.id);
      return;
    }
    updates.set(item.id, {
      ...existing,
      after: mergedAfter,
      changedFields,
      schemaVersion: item.schemaVersion,
    });
  }

  function stageLink(item: StagedLink) {
    const duplicate = [...links.values()].some(
      (link) =>
        link.sourceId === item.sourceId &&
        link.targetId === item.targetId &&
        link.type === item.type,
    );
    if (duplicate) throw new Error("That proposed relationship is already staged.");
    links.set(item.id, item);
  }

  function removeCreate(id: string) {
    creates.delete(id);
    for (const [linkId, link] of links)
      if (link.sourceId === id || link.targetId === id) links.delete(linkId);
  }

  function removeUpdate(id: string) {
    updates.delete(id);
  }

  function removeLink(id: string) {
    links.delete(id);
  }

  function clear() {
    creates.clear();
    updates.clear();
    links.clear();
  }

  function summary(): ProposalSummary {
    return {
      total: creates.size + updates.size + links.size,
      creates: creates.size,
      updates: updates.size,
      links: links.size,
    };
  }

  function operations(schemaVersion: number): Operation[] {
    const result: Operation[] = [];
    for (const item of creates.values()) {
      checkVersion(item.schemaVersion, schemaVersion);
      result.push({
        op: "entity.create",
        id: item.id,
        input: { key: item.key, type: item.type, fields: item.fields },
      });
    }
    for (const item of updates.values()) {
      checkVersion(item.schemaVersion, schemaVersion);
      result.push({
        op: "entity.update",
        id: item.id,
        expectedVersion: item.version,
        input: { fields: item.after },
      });
    }
    for (const item of links.values()) {
      checkVersion(item.schemaVersion, schemaVersion);
      result.push({
        op: "relationship.create",
        id: item.id,
        rejectExisting: true,
        expectedEndpoints: {
          sourceVersion: item.sourceVersion,
          targetVersion: item.targetVersion,
        },
        input: {
          source: item.sourceId,
          target: item.targetId,
          type: item.type,
          fields: item.fields,
        },
      });
    }
    return result;
  }

  function proposedEntityKeys() {
    return new Set([...creates.values()].map((item) => item.key));
  }

  function proposedEditedKeys() {
    return new Set([...updates.values()].map((item) => item.key));
  }

  function proposedLinkIds() {
    return new Set(links.keys());
  }

  function createsOfType(type: string) {
    return [...creates.values()].filter((item) => item.type === type);
  }

  function stagedUpdateFor(id: string) {
    return updates.get(id);
  }

  function projectEntities(records: ReadonlyMap<string, WorkspaceEntity>) {
    const next = new Map(records);
    for (const item of creates.values()) next.set(item.key, toWorkspaceEntity(item));
    return next;
  }

  function projectLinks(baseLinks: readonly WorkspaceRelationship[]) {
    if (!links.size) return [...baseLinks];
    return [...baseLinks, ...[...links.values()].map(toWorkspaceLink)];
  }

  return {
    creates: () => [...creates.values()],
    updates: () => [...updates.values()],
    links: () => [...links.values()],
    stageCreate,
    stageUpdate,
    stageLink,
    removeCreate,
    removeUpdate,
    removeLink,
    clear,
    summary,
    count: () => creates.size + updates.size + links.size,
    operations,
    proposedEntityKeys,
    proposedEditedKeys,
    proposedLinkIds,
    createsOfType,
    stagedUpdateFor,
    projectEntities,
    projectLinks,
    owns: (id: string) => creates.has(id) || updates.has(id),
  };
}

export type WorkspaceProposal = ReturnType<typeof createWorkspaceProposal>;
