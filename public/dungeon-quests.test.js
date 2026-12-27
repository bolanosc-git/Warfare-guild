import assert from "node:assert/strict";
import { test } from "node:test";
import { dungeonQuestCatalog, dungeonQuestById, eligibleDungeonQuests, questIdSet, countsForDungeon } from "./dungeon-quests.js";
import { questAvailableToCharacter, questAvailableToHorde } from "./quest-eligibility.js";
import { buildQuestFlows, nextQuestPrerequisites, requiredQuestSteps } from "./quest-flow.js";
import { characterDungeonMatrix, buildDungeonPlan, planningPage } from "./planning.js";
import { dungeons } from "./progress-catalog.js";

const member = (extra = {}) => ({
  id: 1, name: "Grum", slug: "grum", race: "Orc", className: "Warrior", level: 60,
  activeAvailable: true, completedAvailable: true, activeQuestIds: [], completedQuestIds: [], ...extra
});
const ids = entries => entries.map(q => q.id);
const guide = dungeon => dungeonQuestById.get(dungeon);
const row = (character, dungeon) => characterDungeonMatrix(character).cells.find(cell => cell.dungeon.id === dungeon);
const flow = (dungeon, character, id) => buildQuestFlows(guide(dungeon).entries, character).series
  .find(series => series.steps.some(step => step.id === id))?.steps ?? [];

test("all 33 Horde dungeon and wing indexes are curated, nonempty, unique, and level-aware", () => {
  assert.equal(dungeonQuestCatalog.length, 33);
  assert.deepEqual(dungeonQuestCatalog.map(g => g.dungeonId), dungeons.map(d => d.id));
  for (const g of dungeonQuestCatalog) {
    assert.ok(g.guideUrl && g.entries.length, g.dungeonId);
    assert.equal(new Set(ids(g.entries)).size, g.entries.length, g.dungeonId);
    assert.ok(g.entries.every(q => questAvailableToHorde(q.id) && q.name && q.kind));
    assert.ok(g.quests.every(q => countsForDungeon(q) && Number.isInteger(q.minLevel) && q.minLevel > 0), g.dungeonId);
    assert.deepEqual(g.quests, g.entries.filter(countsForDungeon));
  }
  assert.deepEqual(ids(guide("shapers-terrace").quests).sort((a,b) => a-b), [95926,95928,97049]);
  assert.ok(!dungeonQuestById.has("deadmines") && !dungeonQuestById.has("stockade"));
});

test("unrelated outdoor quests and wrong-instance assignments are not in reviewed indexes", () => {
  const removed = {
    "sunken-temple": [7850,7849,7861,7862,7845,8418],
    "blackrock-depths": [3441,3442,3443,3452,3453,3454,3462,3463,3481],
    "city-of-dalaran": [6561,6565,6922],
    "drowned-city": [92422,92401],
    "alcaz-prison": [92422,92401],
    "blackmaw-hold": [92422,92401],
    "shadowfang-keep": [95036,91858],
    "scarlet-graveyard": [1048],
    "razorfen-kraul": [1113],
    "dire-maul-north": [7461],
    "upper-blackrock-spire": [4133],
    "kroldok-stronghold": [95056,94969],
    "blackfathom-deeps": [1198],
    "hall-of-thanes": [96394],
    "scholomance": [7668]
  };
  for (const [dungeon, banned] of Object.entries(removed)) {
    assert.ok(banned.every(id => !ids(guide(dungeon).entries).includes(id)), dungeon);
    const result = buildQuestFlows(guide(dungeon).entries, member({className:"Paladin",race:"Undead"}));
    const displayed = [...result.standalone, ...result.series.flatMap(series => series.steps)];
    // Hearts of Zeal is the genuine subsequent SM quest after the RFK guano objective;
    // it may appear as a contextual follow-up, never a counted RFK objective.
    assert.ok(banned.every(id => !displayed.some(quest => quest.id === id &&
      !(dungeon === "razorfen-kraul" && id === 1113 && quest.kind === "context"))), dungeon);
  }
});

test("Sunken Temple retains the documented class quests one per eligible character at level 50", () => {
  const classes = [
    ["Druid","Tauren",9053], ["Hunter","Troll",8232], ["Mage","Troll",8253],
    ["Priest","Undead",8257], ["Rogue","Orc",8236], ["Shaman","Tauren",8413],
    ["Warlock","Orc",8422], ["Warrior","Orc",8425]
  ];
  const finalIds = classes.map(x => x[2]);
  for (const [className,race,id] of classes) {
    const character = member({ className,race,level:50 });
    assert.deepEqual(ids(eligibleDungeonQuests(guide("sunken-temple"),character)).filter(n => finalIds.includes(n)), [id]);
    assert.ok(!ids(eligibleDungeonQuests(guide("sunken-temple"),{...character,level:49})).includes(id));
    const steps = flow("sunken-temple",character,id);
    assert.equal(steps.find(q => q.id === id)?.kind,"objective");
    assert.ok(steps.length >= 3);
    const counted = steps.filter(countsForDungeon);
    assert.deepEqual(ids(counted),[id]);
  }
  assert.ok(!ids(eligibleDungeonQuests(guide("sunken-temple"),member({className:"Paladin",race:"Undead"}))).some(i => finalIds.includes(i) || i===8418));
});

test("Sunken Temple: outdoor prerequisites and other-dungeon steps stay in order and never inflate the objective count", () => {
  const character = member({completedQuestIds:[3520,3527,4787,1424,7850,7849,1445]});
  const cell = row(character,"sunken-temple");
  assert.equal(cell.count,0);
  const chain = flow("sunken-temple",character,3528);
  const sequence = [3520,3527,4787,3528];
  assert.deepEqual(ids(chain).filter(id => sequence.includes(id)),sequence);
  assert.deepEqual(ids(chain.filter(countsForDungeon)),[3528]);
  assert.equal(row({...character,completedQuestIds:[...character.completedQuestIds,3528]},"sunken-temple").count,1);
});

test("Shaper's Terrace and low-level matrices show level-locked, never false green or No Index", () => {
  const immature = row(member({level:54}),"shapers-terrace");
  assert.equal(immature.status,"level-locked");
  assert.equal(immature.total,0);
  assert.ok(immature.hasDetails);
  const current = row(member({level:55,completedQuestIds:[95926,95928]}),"shapers-terrace");
  assert.deepEqual([current.count,current.total,current.status],[2,3,"incomplete"]);
  const finished = row(member({level:55,completedQuestIds:[95926,95928,97049]}),"shapers-terrace");
  assert.equal(finished.status,"complete");
  assert.equal(row(member({completedAvailable:false}),"shapers-terrace").status,"unknown");
  assert.equal(row(member(),"scarlet-graveyard").status,"not-applicable");
  assert.ok(row(member(),"scarlet-graveyard").hasDetails);
});

test("matrix deduplicates shared quests across wings and recognizes either Darkreaver completion ID", () => {
  const character = member({className:"Shaman",race:"Tauren",completedQuestIds:[1048,7668,8258,1113]});
  const matrix = characterDungeonMatrix(character);
  assert.equal(matrix.completion,2);
  for (const wing of ["scarlet-library","scarlet-armory","scarlet-cathedral"]) assert.equal(row(character,wing).count,1);
  const scholo = row(character,"scholomance");
  assert.equal(scholo.count,1);
  assert.equal(ids(scholo.eligible).filter(id => id===8258 || id===7668).length,1);
  assert.equal(row({...character,completedQuestIds:[7668]},"scholomance").count,1);
  assert.equal(row(member({completedQuestIds:[7668]}),"scholomance").count,0);
  assert.equal(questAvailableToCharacter(1049,member({race:"Undead"})),false);
  assert.equal(questAvailableToCharacter(99156,member({race:"Tauren"})),true);
  assert.deepEqual(ids(requiredQuestSteps(92422,member({race:"Troll"}))),[99156]);
  assert.equal(questAvailableToCharacter(95042,member({race:"Undead",className:"Paladin"})),true);
  assert.equal(questAvailableToCharacter(95042,member({race:"Orc",className:"Paladin"})),false);
});

test("repeatables and outdoor delivery quests remain visible without affecting readiness or recommendations", () => {
  const character = member({completedQuestIds:[96246,97327,92067,86746,92346,92422],activeQuestIds:[96246,97327,92067]});
  const plan = buildDungeonPlan({characters:[character]});
  const blackmaw = plan.find(r => r.dungeon.id==="blackmaw-hold");
  assert.equal(blackmaw.active,0);
  assert.equal(row(character,"blackmaw-hold").count,0);
  assert.ok([96246,97327,92067].every(id => ids(blackmaw.relatedQuests).includes(id)));
  assert.ok(!ids(blackmaw.quests).includes(92422));
  // One-time, instance-required quest item starters do count, but their handoffs do not.
  assert.equal(row(member({completedQuestIds:[6522,6521]}),"razorfen-kraul").count,1);
  assert.equal(row(member({completedQuestIds:[6522,6521]}),"razorfen-downs").count,0);
});

test("prerequisite blocker uses completion history even if the prerequisite is not active", () => {
  const character = member({level:45});
  assert.deepEqual(ids(nextQuestPrerequisites(2865,character,questIdSet([]),questIdSet([]),true)),[2864]);
  assert.deepEqual(ids(nextQuestPrerequisites(2865,character,questIdSet([2864]),questIdSet([]),true)),[]);
  assert.deepEqual(ids(nextQuestPrerequisites(2865,character,questIdSet([]),questIdSet([2865]),true)),[]);
  assert.deepEqual(ids(nextQuestPrerequisites(2865,character,questIdSet([]),questIdSet([]),false)),[]);
  const steps = flow("blackrock-depths",character,4132);
  assert.deepEqual(ids(steps).filter(id => [4122,4121,4132].includes(id)),[4122,4121,4132]);
  assert.ok(!ids(steps).includes(4082));
  assert.deepEqual(ids(requiredQuestSteps(3444,character)),[3380]);
  assert.deepEqual(ids(requiredQuestSteps(8255,member({race:"Undead",className:"Priest"}))),[]);
});

test("optional Tier 0.5 summons match all nine class routes without requiring other classes' quests", () => {
  const cases = [
    ["Warrior","Orc",8966,8990], ["Mage","Troll",8966,8991], ["Hunter","Troll",8968,8992],
    ["Rogue","Orc",8968,8990], ["Paladin","Undead",8969,8989], ["Shaman","Tauren",8969,8989],
    ["Priest","Undead",8969,8991], ["Druid","Tauren",8967,8989], ["Warlock","Orc",8967,8992]
  ];
  const summons = [8966,8967,8968,8969,8989,8990,8991,8992];
  for (const [className,race,left,right] of cases) {
    const character = member({className,race});
    assert.deepEqual(summons.filter(id => questAvailableToCharacter(id,character)), [left,right]);
    assert.deepEqual(ids(requiredQuestSteps(8970,character)),[left]);
    assert.deepEqual(ids(requiredQuestSteps(8994,character)),[right]);
    assert.ok(dungeonQuestCatalog.flatMap(g => g.entries).filter(q => summons.includes(q.id)).every(q => !countsForDungeon(q)));
  }
});

test("rendered planner provides locked, optional and complete cells with navigable breakdown links", () => {
  const result = planningPage("planner",{characters:[member({level:54}),member({id:2,slug:"other",level:60,completedQuestIds:[95926,95928,97049]})]}).result;
  assert.match(result,/matrix-level-locked" data-matrix-dungeon="shapers-terrace"/);
  assert.match(result,/matrix-complete" data-matrix-dungeon="shapers-terrace"/);
  assert.match(result,/matrix-not-applicable" data-matrix-dungeon="scarlet-graveyard"/);
  assert.match(result,/progress\?dungeon=scarlet-graveyard/);
  assert.match(result,/Prerequisites, follow-ups & optional quests/);
  assert.match(result,/Shared quests count once/);
  assert.doesNotMatch(result,/No index<\/span>/);
});
