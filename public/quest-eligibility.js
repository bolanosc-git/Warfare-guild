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

// QuestieDB Forever 0d50b8d and the current Tier 0.5 guide document the
// following class routes. The older snapshot described several shared summons
// as neutral/all-class, which incorrectly offered both paths to every character.
for (const [id, mask] of [
  [8962, 129], [8963, 1280], [8964, 12], [8965, 82],
  [8966, 129], [8967, 1280], [8968, 12], [8969, 82],
  [8985, 9], [8986, 1090], [8987, 144], [8988, 260],
  [8989, 1090], [8990, 9], [8991, 144], [8992, 260]
]) {
  requirementsByQuest.set(id, { classMask: mask, raceMask: 0 });
}
// Seeking the Kor Gem is specifically the Forsaken Paladin version.
requirementsByQuest.set(95042, { classMask: 2, raceMask: 2 });
// The documented neutral Tier 0.5 lead-in is absent from the old snapshot.
requirementsByQuest.set(8960, { classMask: 0, raceMask: 0 });
// The latest Forever tables and actual Tauren/Troll guild completion snapshots
// confirm this Horde-wide prerequisite; the old snapshot restricted it to Orc/Undead.
requirementsByQuest.set(99156, { classMask: 0, raceMask: 0 });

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
