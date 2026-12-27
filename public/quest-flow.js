import { questAvailableToCharacter } from "./quest-eligibility.js";
import { questFlowRecords, questFlowBreadcrumbs, questFlowMinLevels } from "./quest-flow-data.js";
import { canonicalQuestId, dungeonQuestCatalog, questKindLabels, countsForDungeon } from "./dungeon-quests.js";
import { dungeonById } from "./progress-catalog.js";

const records = new Map(questFlowRecords.map(([id, name, ...after]) => [id, { id, name, after, minLevel: questFlowMinLevels.get(id) }]));
const requiredSuccessors = new Map();
const breadcrumbBefore = new Map();
const breadcrumbAfter = new Map();
const append = (map, id, value) => {
  if (!map.has(id)) map.set(id, []);
  map.get(id).push(value);
};
for (const quest of records.values()) {
  for (const before of quest.after) append(requiredSuccessors, before, quest.id);
}
for (const [before, after] of questFlowBreadcrumbs) {
  append(breadcrumbBefore, after, before);
  append(breadcrumbAfter, before, after);
}

// Quest names from the curated dungeon catalog take precedence over older chain metadata.
const catalogEntries = new Map();
const dungeonLocations = new Map();
for (const guide of dungeonQuestCatalog) {
  for (const quest of guide.entries) {
    if (!catalogEntries.has(quest.id) || countsForDungeon(quest)) catalogEntries.set(quest.id, quest);
    if (countsForDungeon(quest)) append(dungeonLocations, quest.id, dungeonById.get(guide.dungeonId)?.name);
  }
}
const required = id => records.get(id)?.after ?? [];
const predecessors = id => [...required(id), ...(breadcrumbBefore.get(id) ?? [])];
const successors = id => [...(requiredSuccessors.get(id) ?? []), ...(breadcrumbAfter.get(id) ?? [])];
const eligible = (id, character) => (records.has(id) || catalogEntries.has(id)) && questAvailableToCharacter(id, character);
const entryFor = id => catalogEntries.get(id) ?? records.get(id) ?? { id, name: `Quest #${id}` };

export function requiredQuestSteps(questId, character) {
  return required(canonicalQuestId(questId)).filter(id => eligible(id, character)).map(entryFor);
}

function collectQuestIds(startIds, related, include) {
  const visited = new Set(startIds);
  const pending = [...startIds];
  while (pending.length) {
    for (const id of related(pending.pop())) {
      if (visited.has(id) || !include(id)) continue;
      visited.add(id);
      pending.push(id);
    }
  }
  return visited;
}

// A known unfinished prerequisite blocks pickup even when not already in the
// character's active log. With no completion snapshot, never assert it is missing.
export function nextQuestPrerequisites(questId, character, completedIds, activeIds, hasCompletion) {
  const target = canonicalQuestId(questId);
  if (completedIds.has(target) || activeIds.has(target)) return [];
  const steps = new Map();
  const visited = new Set();
  function visit(id) {
    if (visited.has(id) || completedIds.has(id)) return;
    visited.add(id);
    if (activeIds.has(id)) {
      steps.set(id, entryFor(id));
      return;
    }
    const before = requiredQuestSteps(id, character).filter(step => !completedIds.has(step.id));
    if (!before.length && hasCompletion) steps.set(id, entryFor(id));
    else before.forEach(step => visit(step.id));
  }
  requiredQuestSteps(target, character).forEach(step => visit(step.id));
  return [...steps.values()];
}

export function buildQuestFlows(quests, character) {
  const filtered = quests.filter(quest => questAvailableToCharacter(quest.id, character));
  const indexed = new Map(filtered.map(quest => [quest.id, quest]));
  // Explicit outdoor steps remain visible, but do not seed expansion into unrelated
  // sibling chains. Expand only from a real objective, optional task or dungeon-origin handoff.
  const anchors = filtered.filter(quest => quest.kind !== "context").map(quest => quest.id);
  const allowed = id => eligible(id, character);
  const previousIds = collectQuestIds(anchors, predecessors, allowed);
  const laterIds = collectQuestIds(anchors, successors, allowed);
  const included = collectQuestIds(laterIds, predecessors, allowed);
  for (const id of indexed.keys()) included.add(id);
  const shown = new Set();
  const series = [];
  const standalone = [];

  function describe(id, component) {
    const indexedEntry = indexed.get(id);
    const entry = indexedEntry ?? entryFor(id);
    const before = required(id).filter(before => allowed(before) && component.has(before));
    const optionalBefore = (breadcrumbBefore.get(id) ?? []).filter(before => allowed(before) && component.has(before));
    const isContext = !indexedEntry || indexedEntry.kind === "context";
    let context = questKindLabels[entry.kind] ?? "";
    if (isContext) {
      const isLeadIn = (breadcrumbAfter.get(id) ?? []).some(after => component.has(after));
      const relation = isLeadIn ? "Optional lead-in" : previousIds.has(id) ? "Prerequisite" : laterIds.has(id) ? "Follow-up" : "Quest-chain context";
      const locations = dungeonLocations.get(id)?.filter(Boolean);
      const location = locations?.length ? " · " + locations.join(" / ") : "";
      context = relation + location;
    }
    return {
      ...entry,
      // An external step is contextual even if it is an objective in another dungeon.
      kind: isContext ? "context" : entry.kind,
      context,
      minLevel: entry.minLevel ?? questFlowMinLevels.get(id),
      after: before.map(before => indexed.get(before) ?? entryFor(before)),
      optionalBefore: optionalBefore.map(before => indexed.get(before) ?? entryFor(before))
    };
  }

  // Visit actual objectives before context so chain headings are meaningful.
  const ordered = [...filtered].sort((a, b) => Number(a.kind === "context") - Number(b.kind === "context"));
  for (const quest of ordered) {
    if (shown.has(quest.id)) continue;
    const component = collectQuestIds([quest.id], id => [...predecessors(id), ...successors(id)],
      id => included.has(id) && allowed(id));
    if (component.size === 1) {
      shown.add(quest.id);
      standalone.push(describe(quest.id, component));
      continue;
    }
    const visited = new Set();
    const steps = [];
    function visit(id) {
      if (visited.has(id)) return;
      visited.add(id);
      predecessors(id).filter(before => component.has(before)).forEach(visit);
      steps.push(describe(id, component));
    }
    component.forEach(visit);
    component.forEach(id => shown.add(id));
    const titleQuest = filtered.find(entry => component.has(entry.id) && ["objective", "shared", "origin"].includes(entry.kind)) ?? quest;
    series.push({ quest: titleQuest, steps });
  }
  return { series, standalone };
}
