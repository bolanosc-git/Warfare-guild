import { hordeQuestGroups } from "./quest-eligibility-data.js";

const classBits = new Map([
  ["warrior", 1], ["paladin", 2], ["hunter", 4], ["rogue", 8],
  ["priest", 16], ["shaman", 64], ["mage", 128], ["warlock", 256], ["druid", 1024]
]);
const hordeRaceBits = new Map([
  ["orc", 1], ["undead", 2], ["forsaken", 2], ["tauren", 4],
  ["troll", 8], ["windshaper skyborne", 16], ["skyborne", 16]
]);
const hordeRaceIds = new Map([[2, 1], [5, 2], [6, 4], [8, 8], [96, 16]]);
const requirementsByQuest = new Map();

for (const [classMask, raceMask, questIds] of hordeQuestGroups) {
  const requirements = { classMask, raceMask };
  for (const entry of questIds.trim().split(/\s+/)) {
    const [first, last = first] = entry.split("-").map(Number);
    for (let id = first; id <= last; id++) requirementsByQuest.set(id, requirements);
  }
}

export function questAvailableToHorde(questId) {
  return requirementsByQuest.has(Number(questId));
}

export function questAvailableToCharacter(questId, character) {
  const requirements = requirementsByQuest.get(Number(questId));
  if (!requirements || !character) return false;
  const { classMask, raceMask } = requirements;
  const classBit = classBits.get(character.className?.trim().toLowerCase()) ?? 0;
  const raceBit = character.raceId == null
    ? hordeRaceBits.get(character.race?.trim().toLowerCase()) ?? 0
    : hordeRaceIds.get(character.raceId) ?? 0;
  return (!classMask || Boolean(classMask & classBit)) &&
    (!raceMask || Boolean(raceMask & raceBit));
}
