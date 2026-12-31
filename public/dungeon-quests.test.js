import assert from "node:assert/strict";
import { test } from "node:test";
import { dungeonQuestCatalog, dungeonQuestById, eligibleDungeonQuests, questIdSet, countsForDungeon } from "./dungeon-quests.js";
import { questAvailableToCharacter, questAvailableToHorde } from "./quest-eligibility.js";
import { buildQuestFlows, nextQuestPrerequisites, requiredQuestSteps, dungeonReadiness, dungeonPreparation } from "./quest-flow.js";
import { characterDungeonMatrix, buildDungeonPlan, planningPage, personalizedDungeonRecommendation } from "./planning.js";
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

test("all 32 tracked Horde dungeon and wing indexes are curated, nonempty, unique, and level-aware", () => {
  assert.equal(dungeonQuestCatalog.length, 32);
  assert.deepEqual(dungeonQuestCatalog.map(g => g.dungeonId), dungeons.map(d => d.id));
  for (const g of dungeonQuestCatalog) {
    assert.ok(g.guideUrl && g.entries.length, g.dungeonId);
    assert.equal(new Set(ids(g.entries)).size, g.entries.length, g.dungeonId);
    assert.ok(g.entries.every(q => questAvailableToHorde(q.id) && q.name && q.kind));
    assert.ok(g.quests.every(q => countsForDungeon(q) && Number.isInteger(q.minLevel) && q.minLevel > 0), g.dungeonId);
    assert.deepEqual(g.quests, g.entries.filter(countsForDungeon));
  }
  assert.deepEqual(ids(guide("shapers-terrace").quests).sort((a,b) => a-b), [95926,95928,97049]);
  assert.ok(!dungeonQuestById.has("hall-of-thanes"));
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

test("Sunken Temple: genuine outdoor and other-dungeon prerequisites count, unrelated outdoor quests do not", () => {
  const character = member({completedQuestIds:[3520,3527,4787,1424,7850,7849,1445]});
  const cell = row(character,"sunken-temple");
  assert.equal(cell.count,5);
  assert.ok([3520,3527,4787,1424,1429,1444].every(id => ids(cell.prerequisites).includes(id)));
  assert.ok([7850,7849].every(id => !ids(cell.eligible).includes(id)));
  const chain = flow("sunken-temple",character,3528);
  const sequence = [3520,3527,4787,3528];
  assert.deepEqual(ids(chain).filter(id => sequence.includes(id)),sequence);
  assert.deepEqual(ids(chain.filter(countsForDungeon)),[3528]);
  assert.equal(row({...character,completedQuestIds:[...character.completedQuestIds,3528]},"sunken-temple").count,6);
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

});

test("Scarlet Monastery Graveyard counts both Horde quests plus the genuine prerequisite", () => {
  const graveyard = "scarlet-graveyard";
  assert.deepEqual(ids(guide(graveyard).quests), [1051, 1113]);
  assert.equal(row(member({level:24}),graveyard).status,"level-locked");
  for (const [className,race] of [["Warrior","Orc"],["Priest","Undead"],["Shaman","Tauren"],["Hunter","Troll"],["Paladin","Undead"]]) {
    const character = member({className,race,level:25});
    assert.deepEqual([row(character,graveyard).count,row(character,graveyard).total,row(character,graveyard).status],[0,1,"incomplete"]);
    const higher = {...character,level:30,completedQuestIds:[1051,1109]};
    const cell = row(higher,graveyard);
    assert.deepEqual([cell.count,cell.total,cell.status],[2,3,"incomplete"]);
    assert.deepEqual(ids(cell.prerequisites),[1109]);
    assert.deepEqual(ids(cell.objectives),[1051,1113]);
    const complete = {...higher,completedQuestIds:[1051,1109,1113]};
    assert.deepEqual([row(complete,graveyard).count,row(complete,graveyard).total,row(complete,graveyard).status],[3,3,"complete"]);
    assert.equal(row({...complete,completedAvailable:false},graveyard).status,"unknown");
    const prep = dungeonPreparation(guide(graveyard),{...character,level:30});
    assert.equal(prep.steps.find(step => step.quest.id===1051).action,"Obtain inside");
    assert.deepEqual(ids(prep.preparation.map(step=>step.quest)),[1109]);
    assert.equal(prep.steps.find(step=>step.quest.id===1113).blocked,true);
    const matrix = characterDungeonMatrix(complete);
    assert.equal(matrix.completion,3);
  }
  for (const wing of ["scarlet-library","scarlet-armory","scarlet-cathedral"]) {
    assert.equal(guide(wing).entries.find(quest=>quest.id===1113).kind,"shared");
  }
  const data = {characters:[member({level:30,completedQuestIds:[1051,1109]})]};
  const plan = buildDungeonPlan(data).find(r=>r.dungeon.id===graveyard);
  assert.deepEqual(ids(plan.quests),[1051,1113]);
  assert.deepEqual(ids(plan.prerequisiteQuests),[1109]);
  assert.match(planningPage("planner",data).result,/matrix-incomplete" data-matrix-dungeon="scarlet-graveyard"[\s\S]*?× 2\/3/);
});

test("matrix deduplicates shared quests across wings and recognizes either Darkreaver completion ID", () => {
  const character = member({className:"Shaman",race:"Tauren",completedQuestIds:[1048,7668,8258,1113]});
  const matrix = characterDungeonMatrix(character);
  assert.equal(matrix.completion,3);
  for (const wing of ["scarlet-library","scarlet-armory","scarlet-cathedral"]) assert.equal(row(character,wing).count,2);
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

test("optional repeatables and unrelated outdoor quests do not count; genuine preparation does", () => {
  const character = member({completedQuestIds:[96246,97327,92067,86746,92346,92422],activeQuestIds:[96246,97327,92067]});
  const plan = buildDungeonPlan({characters:[character]});
  const blackmaw = plan.find(r => r.dungeon.id==="blackmaw-hold");
  assert.equal(blackmaw.active,0);
  assert.equal(row(character,"blackmaw-hold").count,2);
  assert.ok(ids(blackmaw.prerequisiteQuests).includes(92346));
  assert.ok([96246,97327,92067].every(id => ids(blackmaw.relatedQuests).includes(id)));
  assert.ok(!ids(blackmaw.quests).includes(92422));
  assert.ok(ids(blackmaw.prerequisiteQuests).includes(86746));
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

test("rendered planner provides locked, incomplete and complete cells with navigable breakdown links", () => {
  const result = planningPage("planner",{characters:[member({level:54}),member({id:2,slug:"other",level:60,completedQuestIds:[95926,95928,97049]})]}).result;
  assert.match(result,/matrix-level-locked" data-matrix-dungeon="shapers-terrace"/);
  assert.match(result,/matrix-complete" data-matrix-dungeon="shapers-terrace"/);
  assert.match(result,/matrix-incomplete" data-matrix-dungeon="scarlet-graveyard"/);
  assert.match(result,/progress\?dungeon=scarlet-graveyard/);
  assert.match(result,/Required prerequisites<\/strong>/);
  assert.match(result,/Other quest-chain steps & optional quests/);
  assert.match(result,/Shared quests count once/);
  assert.doesNotMatch(result,/No index<\/span>/);
});

test("matrix includes all transitive prerequisites, deduped and class-specific, without counting optional or high-level chains", () => {
  const warrior = member({level:50});
  const cell = row(warrior,"sunken-temple");
  assert.ok(ids(cell.prerequisites).includes(3520));
  assert.ok(ids(cell.prerequisites).includes(3527));
  assert.ok(ids(cell.prerequisites).includes(4787));
  assert.ok(ids(cell.objectives).includes(8425));
  const priest = member({level:50,className:"Priest",race:"Undead"});
  assert.ok(ids(row(priest,"sunken-temple").objectives).includes(8257));
  assert.ok(!ids(row(priest,"sunken-temple").eligible).includes(8425));
  assert.ok(!ids(row({...priest,level:49},"sunken-temple").eligible).includes(8257));
  const seen = new Set(characterDungeonMatrix(warrior).cells.flatMap(cell => ids(cell.eligible)));
  assert.equal(characterDungeonMatrix(warrior).total,seen.size);
  for (const g of dungeonQuestCatalog) {
    const r = dungeonReadiness(g,warrior);
    assert.equal(new Set(ids(r.steps)).size,r.steps.length);
    assert.ok(r.steps.every(q => questAvailableToCharacter(q.id,warrior)));
    const order = ids(r.steps);
    for (const q of r.steps) {
      assert.ok(requiredQuestSteps(q.id,warrior).every(p => order.indexOf(p.id) >= 0 && order.indexOf(p.id) < order.indexOf(q.id)),g.dungeonId + ":" + q.id);
    }
    const displayed = buildQuestFlows(g.entries,warrior);
    const displayIds = ids([...displayed.standalone,...displayed.series.flatMap(series => series.steps)]);
    assert.ok(order.every(id => displayIds.includes(id)), g.dungeonId);
  }
});

test("Zul'Farrak task plan shows Tran'rek first, all Spider God prerequisites in order, and excludes follow-ups", () => {
  const character = member({level:45});
  const prep = dungeonPreparation(guide("zulfarrak"),character);
  const step = id => prep.steps.find(s => s.quest.id === id);
  assert.deepEqual(ids(prep.steps.map(s => s.quest)).filter(id => [2933,2934,2935,2936].includes(id)),[2933,2934,2935,2936]);
  assert.equal(step(2864).action,"Pick up");
  assert.equal(step(2865).action,"After prerequisite");
  assert.deepEqual(ids(step(2865).before),[2864]);
  assert.equal(step(2864).objective,false);
  assert.equal(step(2933).blocked,false);
  assert.equal(step(2935).blocked,true);
  assert.equal(step(2937),undefined);
  assert.equal(step(4787),undefined);
  const withTranrek = dungeonPreparation(guide("zulfarrak"),{...character,completedQuestIds:[2864]});
  assert.equal(withTranrek.steps.find(s => s.quest.id===2865).action,"Pick up");
  const withActive = dungeonPreparation(guide("zulfarrak"),{...character,activeQuestIds:[2865]});
  assert.equal(withActive.steps.find(s => s.quest.id===2865).action,"Continue");
  assert.ok(!withActive.steps.some(s => s.quest.id===2864));
  const withComplete = dungeonPreparation(guide("zulfarrak"),{...character,completedQuestIds:[2865]});
  assert.ok(!withComplete.steps.some(s => [2864,2865].includes(s.quest.id)));
  const unknown = dungeonPreparation(guide("zulfarrak"),{...character,completedAvailable:false});
  assert.equal(unknown.steps.find(s => s.quest.id===2864).action,"Check status");
  assert.equal(unknown.steps.find(s => s.quest.id===2865).action,"Check status");
  assert.equal(row(character,"zulfarrak").total,13);
});

test("personalized next dungeon prefers level-appropriate options and shows counted preparation", () => {
  const character = member({level:45,activeQuestIds:[2865]});
  const plan = buildDungeonPlan({characters:[character]});
  const choice = personalizedDungeonRecommendation(character,plan);
  assert.equal(choice.row.dungeon.id,"zulfarrak");
  assert.ok(choice.inRange);
  const result = planningPage("planner",{characters:[character]}).result;
  assert.match(result,/Recommended next dungeon: Zul&#39;Farrak/);
  assert.match(result,/Complete these prerequisites next/);
  assert.match(result,/Then follow the remaining quest chain in order/);
  assert.match(result,/data-task-quest-id="2933"[^>]*>[\s\S]*?Required prerequisite · counted in matrix/);
  assert.match(result,/8 objectives \+ 5 prerequisites/);
});

test("every remaining dungeon has a counted objective for all Horde class/race profiles, or is level-locked", () => {
  const classes = ["Warrior","Paladin","Hunter","Rogue","Priest","Shaman","Mage","Warlock","Druid"];
  const races = ["Orc","Undead","Tauren","Troll","Skyborne"];
  for (const className of classes) for (const race of races) {
    for (const level of [1,10,20,30,40,50,60]) {
      const character = member({className,race,level});
      const matrix = characterDungeonMatrix(character);
      assert.equal(matrix.cells.length,32);
      const total = new Set();
      for (const cell of matrix.cells) {
        const label = `${className}/${race}/${level}/${cell.dungeon.id}`;
        assert.ok(["incomplete","level-locked"].includes(cell.status),label);
        assert.equal(cell.status === "level-locked",cell.total === 0,label);
        if (level === 60) assert.ok(cell.total > 0,label);
        const ordered = ids(cell.eligible);
        assert.equal(new Set(ordered).size,cell.total,label);
        for (const quest of cell.eligible) {
          total.add(quest.id);
          assert.ok(questAvailableToCharacter(quest.id,character),label);
          for (const pre of requiredQuestSteps(quest.id,character)) {
            assert.ok(ordered.indexOf(pre.id) >= 0 && ordered.indexOf(pre.id) < ordered.indexOf(quest.id),label + ":" + quest.id);
          }
        }
      }
      assert.equal(matrix.total,total.size);
    }
  }
});

test("one-time shared and dungeon-start quests count, along with their complete required chains", () => {
  const character = member();
  for (const [dungeon, objectives, prerequisites] of [
    ["wailing-caverns",[962,1491,1486],[865]],
    ["scarlet-graveyard",[1113],[1109]],
    ["scarlet-library",[1113],[1109]],
    ["scarlet-armory",[1113],[1109]],
    ["scarlet-cathedral",[1113],[1109]],
    ["uldaman",[2202,2418],[2258]],
    ["maraudon",[7066],[]],
    ["sunken-temple",[1445],[1424,1429,1444]],
    ["blackmaw-hold",[92070],[]],
    ["upper-blackrock-spire",[5160,5047],[]]
  ]) {
    const cell = row(character,dungeon);
    assert.ok(objectives.every(id => ids(cell.objectives).includes(id)),dungeon);
    assert.ok(prerequisites.every(id => ids(cell.eligible).includes(id)),dungeon);
  }
  assert.ok(!ids(row(character,"razorfen-downs").eligible).includes(6626)); // unrelated outdoor task
  for (const [dungeon,optionalLeadIns] of [["blackrock-depths",[4324,4133]],["upper-blackrock-spire",[4769]]]) {
    const cell = row(character,dungeon);
    assert.ok(optionalLeadIns.every(id => !ids(cell.eligible).includes(id)));
    const displayed = buildQuestFlows(guide(dungeon).entries,character);
    const steps = displayed.series.flatMap(group => group.steps);
    assert.ok(optionalLeadIns.every(id => steps.some(q => q.id===id && q.context.startsWith("Optional lead-in"))));
  }
});

test("Blackmaw Reclamation counts all ten sequential and parallel prerequisite steps", () => {
  const character = member({level:47});
  const order = [86746,86752,86791,86777,86792,86796,86797,86798,87346,86814,92065];
  const cell = row(character,"blackmaw-hold");
  assert.deepEqual(ids(cell.eligible).filter(id => order.includes(id)),order);
  assert.deepEqual(ids(flow("blackmaw-hold",character,92065)).filter(id=>order.includes(id)),order);
  assert.deepEqual(ids(requiredQuestSteps(86797,character)),[86777,86792,86796]);
  const prep = dungeonPreparation(guide("blackmaw-hold"),character);
  assert.equal(prep.steps.find(step => step.quest.id===86746).action,"Pick up");
  assert.deepEqual(ids(prep.steps.find(step => step.quest.id===92065).before),[86814]);
  assert.equal(row({...character,completedQuestIds:order},"blackmaw-hold").count,order.length);
});

test("BRD and the Warlock Sunken Temple class chain count only the qualifying alternate route", () => {
  const brd = "blackrock-depths";
  const character = member({level:60});
  const longPath = [3441,3442,3443,3452,3453,3454,3462,3463,3481,4022];
  const short = row(character,brd);
  assert.ok(ids(short.eligible).includes(4023));
  assert.ok(longPath.every(id => !ids(short.eligible).includes(id)));
  const alternative = {...character,completedQuestIds:longPath};
  const long = row(alternative,brd);
  assert.equal(long.total,short.total+9);
  assert.equal(long.count,10);
  assert.ok(!ids(long.eligible).includes(4023));
  assert.deepEqual(ids(long.eligible).filter(id=>longPath.includes(id)),longPath);
  assert.deepEqual(ids(flow(brd,alternative,4024)).filter(id=>longPath.includes(id)),longPath);
  assert.deepEqual(ids(requiredQuestSteps(4024,{...character,activeQuestIds:[4022]})),[4022]);
  assert.equal(dungeonPreparation(guide(brd),alternative).steps.find(step=>step.quest.id===4024).blocked,false);
  assert.deepEqual(ids(nextQuestPrerequisites(4024,character,questIdSet(longPath),questIdSet([]),true)),[]);
  const warlock = member({className:"Warlock",race:"Orc",level:50});
  const st = "sunken-temple";
  assert.ok(ids(row(warlock,st).eligible).includes(8420));
  assert.ok(!ids(row(warlock,st).eligible).includes(8419));
  const introductory = {...warlock,completedQuestIds:[8419]};
  assert.ok(ids(row(introductory,st).eligible).includes(8419));
  assert.ok(!ids(row(introductory,st).eligible).includes(8420));
  assert.equal(row(introductory,st).total,row(warlock,st).total);
  assert.equal(dungeonPreparation(guide(st),introductory).steps.find(step=>step.quest.id===8421).blocked,false);
  assert.deepEqual(ids(nextQuestPrerequisites(8421,warlock,questIdSet([8419]),questIdSet([]),true)),[]);
  assert.ok(!ids(row(character,st).eligible).includes(8419));
});
