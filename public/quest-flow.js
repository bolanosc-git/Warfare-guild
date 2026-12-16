import { questAvailableToCharacter } from "./quest-eligibility.js";
import { questFlowRecords } from "./quest-flow-data.js";

const records = new Map(questFlowRecords.map(([id, name, ...after]) => [id, { id, name, after }]));
const successors = new Map();
for (const quest of records.values()) {
  for (const before of quest.after) {
    if (!successors.has(before)) successors.set(before, []);
    successors.get(before).push(quest.id);
  }
}

const prerequisites = id => records.get(id)?.after ?? [];
const followUps = id => successors.get(id) ?? [];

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

export function buildQuestFlows(quests, character) {
  const indexed = new Map(quests.map(quest => [quest.id, quest]));
  const indexedIds = [...indexed.keys()];
  const eligible = id => records.has(id) && questAvailableToCharacter(id, character);
  const previousIds = collectQuestIds(indexedIds, prerequisites, eligible);
  const laterIds = collectQuestIds(indexedIds, followUps, eligible);
  // Branches that share a prerequisite are independent unless the dungeon has a quest on that branch.
  const included = collectQuestIds(laterIds, prerequisites, eligible);
  const shown = new Set();
  const series = [];
  const standalone = [];

  for (const quest of quests) {
    if (shown.has(quest.id)) continue;
    const component = collectQuestIds([quest.id], id => [...prerequisites(id), ...followUps(id)],
      id => included.has(id));
    if (component.size === 1) {
      shown.add(quest.id);
      standalone.push(quest);
      continue;
    }

    const visited = new Set();
    const steps = [];
    function visit(id) {
      if (visited.has(id)) return;
      visited.add(id);
      const after = prerequisites(id).filter(before => component.has(before));
      after.forEach(visit);
      const entry = indexed.get(id) ?? records.get(id);
      const context = indexed.has(id) ? "" : previousIds.has(id) || !laterIds.has(id) ? "Prerequisite" : "Follow-up";
      steps.push({
        ...entry,
        context,
        after: after.map(before => indexed.get(before) ?? records.get(before))
      });
    }
    component.forEach(visit);
    component.forEach(id => shown.add(id));
    series.push({ quest, steps });
  }

  return { series, standalone };
}
