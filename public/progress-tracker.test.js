import assert from "node:assert/strict";
import { test } from "node:test";
import { characterProgressSummary, guildProgressSummary, progressTrackerPage } from "./progress-tracker.js";
import { characterDungeonMatrix } from "./planning.js";
import { dungeonClearProgress } from "./progress-catalog.js";

const shaman = { id: 1, name: "Grum", slug: "grum", level: 60, className: "Shaman", race: "Orc",
  completedAvailable: true, activeAvailable: true, encountersAvailable: true,
  completedQuestIds: [7668, 8258, 2864, 2865, 1198, 1740, 999999], activeQuestIds: [6561, 1198, 1740], encounters: [] };

test("tracker filters Alliance, wrong-class and unknown quest IDs and deduplicates alternate flags", () => {
  const row = characterProgressSummary(shaman);
  const matrix = characterDungeonMatrix(shaman);
  assert.equal(row.completed, 3);
  assert.equal(row.active, 1);
  assert.equal(row.completion, matrix.completion);
  assert.equal(row.total, matrix.total);
  assert.equal(row.questComplete, matrix.cells.filter(cell => cell.status === "complete").length);
  assert.ok(row.eligibleDungeons > 0);
  assert.equal(row.cleared, 0);
  assert.equal(row.partial, 0);
});

test("dungeon clear records are unique, exact-wing-specific, and independent of dungeon quests", () => {
  const entries = [
    { character_id: 1, kind: "dungeon", entry_key: "ragefire-chasm", data: { status: "cleared" } },
    { character_id: 1, kind: "dungeon-log", entry_key: "ragefire-chasm", data: { status: "partial" } },
    { character_id: 1, kind: "dungeon-log", entry_key: "wailing-caverns", data: { status: "partial" } },
    { character_id: 2, kind: "dungeon", entry_key: "gnomeregan", data: { status: "cleared" } }
  ];
  const character = { ...shaman, encountersAvailable: false, encounters: [
    { name: "Ragefire Chasm", status: "cleared" },
    { name: "Ragefire Chasm", status: "partial" },
    { name: "Scarlet Monastery", status: "cleared" }
  ] };
  const row = characterProgressSummary(character, entries);
  assert.equal(row.cleared, 1);
  assert.equal(row.partial, 1);
  assert.equal(row.encountersAvailable, false);
  assert.equal(dungeonClearProgress([], character.encounters).find(item => item.dungeon.id === "ragefire-chasm").status, "cleared");
  const allQuestComplete = { ...shaman, completedQuestIds: characterDungeonMatrix(shaman).cells.flatMap(cell => cell.eligible.map(quest => quest.id)) };
  const all = characterProgressSummary(allQuestComplete);
  assert.equal(all.dungeonQuests, 100);
  assert.equal(all.questComplete, all.eligibleDungeons);
  assert.equal(all.cleared, 0);
});

test("missing history is unknown, verified empty history is zero, and aggregate denominators exclude unknown histories", () => {
  const missing = characterProgressSummary({ ...shaman, id: 2, completedAvailable: false, activeAvailable: false, encountersAvailable: false });
  const empty = characterProgressSummary({ ...shaman, completedQuestIds: [], activeQuestIds: [] });
  assert.equal(missing.completed, null);
  assert.equal(missing.dungeonQuests, null);
  assert.equal(missing.cleared, null);
  assert.equal(empty.completed, 0);
  assert.equal(empty.dungeonQuests, 0);
  assert.equal(empty.cleared, 0);
  const summary = guildProgressSummary([missing, empty]);
  assert.equal(summary.total, empty.total);
  assert.equal(summary.completion, 0);
  assert.equal(summary.completedCoverage, 1);
  assert.equal(summary.encounterCoverage, 1);
  assert.equal(guildProgressSummary([missing]).completed, null);
});

test("tracker renders sortable columns, searchable roster, character links and data coverage", () => {
  const html = progressTrackerPage({ characters: [shaman, { id: 2, slug: "unknown", name: "Unknown", level: 1, className: "Priest", race: "Undead" }] });
  assert.match(html, /Progress Tracker/);
  assert.match(html, /href="\/character\/grum\/progress"/);
  assert.match(html, /data-sort-key="dungeonQuests"/);
  assert.match(html, /data-sort-key="cleared"/);
  assert.match(html, /data-tracker-search/);
  assert.match(html, /data-tracker-class/);
  assert.match(html, /1 of 2 characters with completion history/);
  assert.match(html, /History unavailable/);
  assert.match(html, /No level-eligible quests/);
  assert.match(progressTrackerPage({ characters: [] }, true), /Preview roster/);
});

test("removed Hall of Thanes is excluded from every tracked dungeon metric, including legacy clear records", () => {
  const character = {...shaman, completedQuestIds:[96395], encounters:[{name:"Hall of Thanes",status:"cleared"}]};
  const entries = [{character_id:1,kind:"dungeon",entry_key:"hall-of-thanes",data:{status:"cleared"}}];
  assert.equal(characterDungeonMatrix(character).cells.length,32);
  assert.equal(characterDungeonMatrix(character).completion,0);
  assert.equal(dungeonClearProgress(entries,character.encounters).length,32);
  assert.equal(characterProgressSummary(character,entries).cleared,0);
  assert.ok(!dungeonClearProgress(entries,character.encounters).some(row=>row.dungeon.id==="hall-of-thanes"));
});
