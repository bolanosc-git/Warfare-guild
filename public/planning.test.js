import assert from "node:assert/strict";
import { test } from "node:test";
import { buildDungeonPlan, characterDungeonMatrix, planningPage } from "./planning.js";
import { dungeonQuestById, questIdSet } from "./dungeon-quests.js";
import { countRecentSims, latestReports } from "./sim-reports.js";
import { esc } from "./ui.js";

test("dungeon recommendations prioritize shared active quests and expose completion counts", () => {
  const guide = dungeonQuestById.get("ragefire-chasm");
  const questId = guide.quests[0].id;
  const data = { characters: [
    { id: 1, name: "Grum", slug: "grum", level: 15, activeAvailable: true, completedAvailable: true, activeQuestIds: [questId], completedQuestIds: [] },
    { id: 2, name: "Kaela", slug: "kaela", level: 16, activeAvailable: true, completedAvailable: true, activeQuestIds: [questId], completedQuestIds: [questId] }
  ] };
  const plan = buildDungeonPlan(data);
  assert.equal(plan[0].dungeon.id, "ragefire-chasm");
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

test("Uldaman matrix requirements identify exactly the one missing counted quest before broader chains", () => {
  const character = { id: 1, slug: "eusebius-pontiff", name: "Eusebius Pontiff", level: 53, className: "Hunter", race: "Troll" };
  const done = [2258, 2202, 2278, 2283, 2284, 2318, 2338, 2339];
  const progress = { completed: { available: true, quests: done.map(id => ({ id, name: "Quest #" + id })) }, active: { available: true, quests: [] } };
  const location = globalThis.location;
  globalThis.location = { search: "?dungeon=uldaman" };
  try {
    const renderDungeon = () => planningPage("character", { progress }, character).result
      .match(/data-selected-dungeon-quest open>[\s\S]*?<\/details>/)?.[0] ?? "";
    const requirements = html => html.match(/data-matrix-requirements[\s\S]*?<\/section>/)?.[0] ?? "";
    const first = renderDungeon();
    const summary = requirements(first);
    assert.match(first, /8\/9 quests complete · 1 missing/);
    assert.match(summary, /1 counted quest still needed/);
    assert.match(summary, /5 objectives \+ 4 prerequisites/);
    assert.deepEqual([...summary.matchAll(/data-matrix-missing-quest-id="(\d+)"/g)].map(m => Number(m[1])), [2418]);
    assert.match(summary, /Missing<\/span><a [^>]*quest=2418\b[^>]*>Power Stones/);
    assert.match(first, /data-quest-id="2418"[^>]*data-matrix-counted="true"/);
    assert.match(first, /data-quest-id="2203"[^>]*data-matrix-counted="false"/);
    assert.ok(first.indexOf("data-matrix-requirements") < first.indexOf("<h4>Uldaman Reagent Run</h4>"));
    progress.active.quests.push({id:2418,name:"Power Stones"});
    assert.match(requirements(renderDungeon()), /Active<\/span><a [^>]*quest=2418\b/);
    progress.completed.quests.push({id:2418,name:"Power Stones"});
    const complete = renderDungeon();
    assert.match(complete, /9\/9 quests complete · 0 missing/);
    assert.match(requirements(complete), /All counted quests complete/);
    assert.doesNotMatch(requirements(complete), /data-matrix-missing-quest-id/);
    progress.completed.quests = progress.completed.quests.filter(q => q.id !== 2258);
    const prereq = requirements(renderDungeon());
    assert.match(prereq, /data-matrix-missing-quest-id="2258"/);
    assert.match(prereq, /Required prerequisite · Quest #2258/);
    progress.completed.available = false;
    assert.match(requirements(renderDungeon()), /Completion history is unavailable/);
    assert.doesNotMatch(requirements(renderDungeon()), /data-matrix-missing-quest-id/);
  } finally {
    if (location === undefined) delete globalThis.location;
    else globalThis.location = location;
  }
});

test("every dungeon breakdown matches the Planner's exact counted and missing quest IDs for all Horde profiles", () => {
  const classes = ["Warrior","Paladin","Hunter","Rogue","Priest","Shaman","Mage","Warlock","Druid"];
  const races = ["Orc","Undead","Tauren","Troll","Skyborne"];
  const location = globalThis.location;
  globalThis.location = { search: "" };
  function verify(character) {
    const { completedQuestIds, activeQuestIds, completedAvailable, activeAvailable, ...profile } = character;
    const progress = {
      completed: { available: completedAvailable, quests: completedQuestIds.map(id => ({ id, name: "Quest #" + id })) },
      active: { available: activeAvailable, quests: activeQuestIds.map(id => ({ id, name: "Quest #" + id })) }
    };
    const html = planningPage("character", { progress }, profile).result;
    const panels = new Map([...html.matchAll(/<details class="planner-details character-dungeon-quest"[^>]*><summary><span><strong>([^<]+)<\/strong><\/span><span class="subtle">([^<]+)<\/span><\/summary>([\s\S]*?)<\/details>/g)]
      .map(([,dungeon,headline,body]) => [dungeon, {headline, body}]));
    const matrix = characterDungeonMatrix(character);
    assert.equal(panels.size, 32);
    const done = questIdSet(completedQuestIds);
    for (const cell of matrix.cells) {
      const label = [character.className,character.race,character.level,cell.dungeon.id].join("/");
      const panel = panels.get(esc(cell.dungeon.name));
      assert.ok(panel,label);
      const counted = [...panel.body.matchAll(/data-quest-id="(\d+)"[^>]*data-matrix-counted="true"/g)].map(m=>Number(m[1]));
      assert.deepEqual(counted.sort((a,b)=>a-b),cell.eligible.map(q=>q.id).sort((a,b)=>a-b),label+" counted");
      const summary = panel.body.match(/data-matrix-requirements[\s\S]*?<\/section>/)?.[0];
      const missing = [...(summary ?? "").matchAll(/data-matrix-missing-quest-id="(\d+)"/g)].map(m=>Number(m[1]));
      if (!cell.total) {
        assert.equal(summary,undefined,label);
        assert.match(panel.headline,/No level-eligible/,label);
      } else if (cell.count === null) {
        assert.match(summary,/Completion history is unavailable/,label);
        assert.deepEqual(missing,[],label);
      } else {
        assert.equal(panel.headline,`${cell.count}/${cell.total} quests complete · ${cell.total-cell.count} missing`,label);
        assert.deepEqual(missing,cell.eligible.filter(q=>!done.has(q.id)).map(q=>q.id),label+" missing");
        assert.equal(missing.length,cell.total-cell.count,label);
        assert.ok(summary.includes(`${cell.objectives.length} objectives + ${cell.prerequisites.length} prerequisites`),label);
        assert.ok(cell.count !== cell.total || summary.includes("All counted quests complete"),label);
      }
    }
  }
  try {
    for (const className of classes) for (const race of races) {
      for (const level of [1,10,20,30,40,50,60]) {
        const base = {id:1,slug:"test-character",name:"Test",className,race,level,completedAvailable:true,activeAvailable:true,completedQuestIds:[],activeQuestIds:[]};
        const eligible = [...new Set(characterDungeonMatrix(base).cells.flatMap(cell=>cell.eligible.map(q=>q.id)))];
        verify({...base,completedQuestIds:eligible.filter((_,i)=>i%3===0),activeQuestIds:eligible.filter((_,i)=>i%3===1)});
        if (level === 60) verify({...base,completedQuestIds:eligible});
      }
    }
    const warlock = {id:1,slug:"warlock",name:"Warlock",className:"Warlock",race:"Orc",level:60,completedAvailable:true,activeAvailable:true,
      completedQuestIds:[3441,3442,3443,3452,3453,3454,3462,3463,3481,4022,8419],activeQuestIds:[4024,8421]};
    verify(warlock);
    verify({...warlock,completedAvailable:false,completedQuestIds:[],activeQuestIds:[]});
    verify({...warlock,className:"Shaman",completedQuestIds:[7668,1048,1113,1109],activeQuestIds:[]});
  } finally {
    if (location === undefined) delete globalThis.location;
    else globalThis.location = location;
  }
});
