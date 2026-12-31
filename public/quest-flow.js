import { questAvailableToCharacter } from "./quest-eligibility.js";
import { questFlowRecords, questFlowBreadcrumbs, questFlowMinLevels, questFlowAlternativePrerequisites } from "./quest-flow-data.js";
import { canonicalQuestId, dungeonQuestCatalog, questKindLabels, countsForDungeon, eligibleDungeonQuests, questIdSet, meetsQuestLevel } from "./dungeon-quests.js";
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
  for (const before of new Set([...quest.after, ...(questFlowAlternativePrerequisites.get(quest.id) ?? [])])) append(requiredSuccessors, before, quest.id);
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
const eligible = (id, character) => (records.has(id) || catalogEntries.has(id)) && questAvailableToCharacter(id, character);
const observedQuests = character => questIdSet([...(character.completedQuestIds ?? []), ...(character.activeQuestIds ?? [])]);
function required(id, character, observed) {
  const options = questFlowAlternativePrerequisites.get(id);
  const base = records.get(id)?.after ?? [];
  if (!options) return base;
  const available = options.filter(option => eligible(option, character));
  const completed = questIdSet(character.completedQuestIds);
  const chosen = available.find(option => completed.has(option)) ??
    available.find(option => observed.has(option)) ??
    // Finishing Trinkets already unlocks the long A Taste of Flame route.
    (id === 4024 && completed.has(3481) && available.includes(4022) ? 4022 : available[0]);
  return [...base.filter(pre => !options.includes(pre)), ...(chosen == null ? [] : [chosen])];
}
const entryFor = id => {
  const entry = catalogEntries.get(id) ?? records.get(id) ?? { id, name: `Quest #${id}` };
  return { ...entry, minLevel: entry.minLevel ?? questFlowMinLevels.get(id) };
};

export function requiredQuestSteps(questId, character, observed = observedQuests(character)) {
  return required(canonicalQuestId(questId), character, observed).filter(id => eligible(id, character)).map(entryFor);
}


// A dungeon's readiness index is its level-eligible objectives plus the
// transitive REQUIRED predecessors of those objectives, not the entire chain.
// Do not seed from optional entries, follow-ups or optional breadcrumbs.
export function dungeonReadiness(guide, character, observed = null) {
  const known = observed ?? observedQuests(character);
  const objectives = eligibleDungeonQuests(guide, character, known);
  const objectiveIds = new Set(objectives.map(quest => quest.id));
  const steps = new Map();
  const visited = new Set();
  function visit(quest) {
    if (visited.has(quest.id)) return;
    visited.add(quest.id);
    requiredQuestSteps(quest.id, character, known).forEach(visit);
    steps.set(quest.id, quest);
  }
  objectives.forEach(visit);
  const prerequisites = [...steps.values()].filter(quest => !objectiveIds.has(quest.id));
  return { objectives, objectiveIds, prerequisites, steps: [...steps.values()] };
}

// A picked-up or completed quest is evidence that earlier chain steps no
// longer block it, even if an Armory snapshot omits a predecessor's flag.
// Keep this separate from matrix counts, which use recorded completion only.
export function dungeonPreparation(guide, character) {
  const completed = questIdSet(character.completedQuestIds);
  const active = questIdSet(character.activeQuestIds);
  const hasCompletion = Boolean(character.completedAvailable && Array.isArray(character.completedQuestIds));
  const hasActive = Boolean(character.activeAvailable && Array.isArray(character.activeQuestIds));
  const known = new Set([...completed, ...active]);
  const readiness = dungeonReadiness(guide, character, known);
  const unfinished = readiness.objectives.filter(quest => !completed.has(quest.id));
  const satisfied = new Set(completed);
  const seenEvidence = new Set();
  function satisfyEarlier(id) {
    if (seenEvidence.has(id)) return;
    seenEvidence.add(id);
    for (const pre of requiredQuestSteps(id, character, known)) {
      satisfied.add(pre.id);
      satisfyEarlier(pre.id);
    }
  }
  readiness.steps.forEach(quest => {
    if (completed.has(quest.id) || active.has(quest.id)) satisfyEarlier(quest.id);
  });
  const needed = new Map();
  const visited = new Set();
  function visit(quest) {
    if (visited.has(quest.id) || satisfied.has(quest.id)) return;
    visited.add(quest.id);
    if (!active.has(quest.id)) requiredQuestSteps(quest.id, character, known).forEach(visit);
    needed.set(quest.id, quest);
  }
  unfinished.forEach(visit);
  const steps = [...needed.values()].map(quest => {
    const objective = readiness.objectiveIds.has(quest.id);
    const locations = (dungeonLocations.get(quest.id) ?? []).filter(Boolean);
    const isActive = active.has(quest.id);
    const before = isActive ? [] : requiredQuestSteps(quest.id, character, known).filter(pre => !satisfied.has(pre.id));
    const levelLocked = !isActive && !meetsQuestLevel(quest, character);
    const blocked = !isActive && before.length > 0;
    const action = isActive ? "Continue" : levelLocked ? `Level ${quest.minLevel}+` :
      !hasCompletion ? "Check status" : blocked ? "After prerequisite" :
      objective && quest.kind === "origin" ? "Obtain inside" : hasActive ? "Pick up" : "Check quest log";
    return { quest, objective, locations, isActive, before, levelLocked, blocked, action };
  });
  const preparation = steps.filter(step => !step.objective);
  const objectives = steps.filter(step => step.objective);
  // A dependency that is itself an objective in this same dungeon progresses
  // during the run, not before entering it. Only external prerequisites block prep.
  const prepRemaining = preparation.length;
  const readyObjectives = objectives.filter(step => !step.blocked && !step.levelLocked);
  return { ...readiness, unfinished, steps, preparation, remainingObjectives: objectives,
    prepRemaining, readyObjectives, hasCompletion, hasActive };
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
  const known = new Set([...completedIds, ...activeIds]);
  const current = { ...character, completedQuestIds: [...completedIds] };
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
    const before = requiredQuestSteps(id, current, known).filter(step => !completedIds.has(step.id));
    if (!before.length && hasCompletion) steps.set(id, entryFor(id));
    else before.forEach(step => visit(step.id));
  }
  requiredQuestSteps(target, current, known).forEach(step => visit(step.id));
  return [...steps.values()];
}

export function buildQuestFlows(quests, character, known = observedQuests(character)) {
  const before = id => required(id, character, known);
  const predecessors = id => [...before(id), ...(breadcrumbBefore.get(id) ?? [])];
  const successors = id => [...(requiredSuccessors.get(id) ?? []).filter(child => before(child).includes(id)), ...(breadcrumbAfter.get(id) ?? [])];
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
    const requiredBefore = before(id).filter(pre => allowed(pre) && component.has(pre));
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
      after: requiredBefore.map(pre => indexed.get(pre) ?? entryFor(pre)),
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
