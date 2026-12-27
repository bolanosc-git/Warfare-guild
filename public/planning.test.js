import assert from "node:assert/strict";
import { test } from "node:test";
import { buildDungeonPlan, planningPage } from "./planning.js";
import { dungeonQuestById } from "./dungeon-quests.js";
import { countRecentSims, latestReports } from "./sim-reports.js";

test("dungeon recommendations prioritize shared active quests and expose completion counts", () => {
  const guide = dungeonQuestById.get("hall-of-thanes");
  const questId = guide.quests[0].id;
  const data = { characters: [
    { id: 1, name: "Grum", slug: "grum", level: 15, activeAvailable: true, completedAvailable: true, activeQuestIds: [questId], completedQuestIds: [] },
    { id: 2, name: "Kaela", slug: "kaela", level: 16, activeAvailable: true, completedAvailable: true, activeQuestIds: [questId], completedQuestIds: [questId] }
  ] };
  const plan = buildDungeonPlan(data);
  assert.equal(plan[0].dungeon.id, "hall-of-thanes");
  assert.equal(plan[0].shared, 1);
  assert.deepEqual(plan[0].quests.find(quest => quest.id === questId).active.map(member => member.id), [1, 2]);
  assert.equal(plan[0].quests.find(quest => quest.id === questId).completed, 1);
});

test("roster sim coverage counts characters with recent results", () => {
  const now = Date.parse("2026-11-24T12:00:00Z");
  const members = [
    { id: 1, slug: "grum", name: "Grum", level: 60 },
    { id: 2, slug: "kaela", name: "Kaela", level: 55 }
  ];
  const reports = [{ characterId: 1, date: new Date(now - 5 * 86400000).toISOString(), dps: 100 }];
  assert.equal(countRecentSims(members, latestReports(reports), now), 1);
});

test("Horde plans exclude Alliance quests and count class quests for eligible members only", () => {
  const roster = [
    { id: 1, name: "Eusebius", slug: "eusebius", className: "Priest", race: "Undead" },
    { id: 2, name: "Tharok", slug: "tharok", className: "Warrior", race: "Orc" },
    { id: 3, name: "Mogra", slug: "mogra", className: "Warlock", race: "Orc" }
  ].map(character => ({
    ...character, level: 30, activeAvailable: true, completedAvailable: true,
    activeQuestIds: [1198, "6561", "1740", "1838"], completedQuestIds: [1198, "1740", "1838"]
  }));
  const plan = buildDungeonPlan({ characters: roster });
  const bfd = plan.find(row => row.dungeon.id === "blackfathom-deeps");
  assert.ok(!bfd.quests.some(quest => quest.id === 1198 || quest.id === 1200));
  assert.deepEqual(bfd.quests.find(quest => quest.id === 6561).active.map(member => member.id), [1, 2, 3]);
  const orb = bfd.quests.find(quest => quest.id === 1740);
  assert.deepEqual(orb.active.map(member => member.id), [3]);
  assert.deepEqual(orb.completedMembers.map(member => member.id), [3]);
  const brutalArmor = plan.flatMap(row => row.quests).find(quest => quest.id === 1838);
  assert.deepEqual(brutalArmor.eligibleMembers.map(member => member.id), [2]);
});

test("character progress filters both Armory lists as well as the indexed dungeon quests", () => {
  const character = { id: 1, name: "Eusebius", slug: "eusebius", className: "Priest", race: "Undead" };
  const quests = [
    { id: 1198, name: "In Search of Thaelrid" },
    { id: 6561, name: "Horde Blackfathom Villainy" },
    { id: 1740, name: "Wrong class quest" },
    { id: 91858, name: "Diplomatic Incident" },
    { id: 999999, name: "Unknown quest" }
  ];
  const log = { available: true, quests };
  const location = globalThis.location;
  globalThis.location = { search: "?dungeon=blackfathom-deeps" };
  try {
    const { result, completed } = planningPage("character", { progress: { active: log, completed: log } }, character);
    assert.doesNotMatch(result, /In Search of Thaelrid|Wrong class quest|Diplomatic Incident|Unknown quest|Orb of Soran/);
    assert.match(result, /Horde Blackfathom Villainy/);
    assert.deepEqual(completed.map(quest => quest.id), [6561]);
  } finally {
    if (location === undefined) delete globalThis.location;
    else globalThis.location = location;
  }
});

test("character breakdown shows the full dungeon quest flow and updates prerequisite status", () => {
  const character = { id: 1, slug: "grum", name: "Grum", level: 45, className: "Shaman", race: "Orc" };
  const active = { available: true, quests: [] };
  const completed = { available: true, quests: [] };
  const location = globalThis.location;
  globalThis.location = { search: "?dungeon=zulfarrak" };
  try {
    const renderDungeon = () => planningPage("character", { progress: { active, completed } }, character)
      .result.match(/data-selected-dungeon-quest open>[\s\S]*?<\/details>/)?.[0] ?? "";
    const chain = html => html.match(/<h4>Scarab Shells<\/h4>[\s\S]*?<\/ol>/)?.[0] ?? "";
    const before = renderDungeon();
    assert.match(chain(before), /quest=2864\b[\s\S]+Later in series[\s\S]+quest=2865\b[\s\S]+After [\s\S]+quest=2864\b/);
    assert.match(before, /quest=2933\b[\s\S]+quest=2934\b[\s\S]+quest=2935\b[\s\S]+quest=2936\b[\s\S]+quest=2937\b/);

    completed.quests = [{ id: 2864, name: "Tran'rek" }, { id: 2934, name: "Undamaged Venom Sac" }];
    const after = renderDungeon();
    assert.match(chain(after), /Completed<\/span><a [^>]*quest=2864\b[\s\S]+Missing<\/span><a [^>]*quest=2865\b/);
    assert.match(after, /2\/13 quests complete/);
    completed.quests.push({ id: 2865, name: "Scarab Shells" });
    assert.match(renderDungeon(), /3\/13 quests complete/);
  } finally {
    if (location === undefined) delete globalThis.location;
    else globalThis.location = location;
  }
});
