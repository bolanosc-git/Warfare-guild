import assert from "node:assert/strict";
import { test } from "node:test";
import { levelingPlan, levelingPage, startingRaces } from "./leveling.js";
import { dungeons } from "./progress-catalog.js";

test("every level for each Horde race has suitable questing or endgame zones", () => {
  for (const [race] of startingRaces) {
    for (let level = 1; level <= 60; level++) {
      const plan = levelingPlan({ race, level });
      assert.equal(plan.kind, level === 60 ? "endgame" : "leveling");
      assert.ok(plan.zones.length >= 1 && plan.zones.length <= 3);
      assert.ok(plan.zones.every(zone => zone.min <= level && level <= zone.max));
      for (const dungeon of plan.dungeons) {
        assert.ok(dungeons.includes(dungeon));
        const [min, max] = dungeon.levels.split("–").map(Number);
        assert.ok(min <= level && level <= max);
      }
      if (level === 60) {
        assert.equal(plan.next, null);
      } else {
        assert.ok(plan.next.level > level && plan.next.level <= 60);
        if (plan.next.level < 60) {
          assert.notEqual(plan.next.name, plan.zones[0].name);
          assert.equal(plan.next.name, levelingPlan({ race, level: plan.next.level }).zones[0].name);
        }
      }
    }
  }
});

test("starter recommendations respect race, including the Forever Skyborne route", () => {
  const cases = [["Troll", "Durotar"], ["Orc", "Durotar"], ["Tauren", "Mulgore"], ["Undead", "Tirisfal Glades"], ["Windshaper Skyborne", "Zephras Isle"]];
  for (const [race, zone] of cases) {
    assert.equal(levelingPlan({ level: 1, race }).zones[0].name, zone);
  }
  assert.equal(levelingPlan({ level: 12, race: "Windshaper Skyborne" }).zones[0].name, "Zephras Isle");
  assert.equal(levelingPlan({ level: 13, race: "Windshaper Skyborne" }).zones[0].name, "The Barrens");
  assert.equal(levelingPlan({ level: 13, race: "Undead" }).zones[0].name, "Silverpine Forest");
  assert.equal(levelingPlan({ level: 1, race: "" }).starterUnknown, true);
});

test("Forever-specific zones and prepared dungeon runs appear at suitable levels", () => {
  const plan = level => levelingPlan({ level, race: "Tauren" });
  assert.equal(plan(42).zones[0].name, "Riverglades");
  assert.ok(plan(42).zones.some(zone => zone.name === "Shen'dralas"));
  assert.ok(plan(42).dungeons.some(dungeon => dungeon.id === "kroldok-stronghold"));
  assert.equal(plan(44).zones[0].name, "Tanaris");
  assert.ok(plan(47).dungeons.some(dungeon => dungeon.id === "zulfarrak"));
  assert.equal(plan(48).zones[0].name, "The Hinterlands");
  assert.equal(plan(52).zones[0].name, "Un'Goro Crater");
  assert.equal(plan(58).zones[0].name, "Mount Hyjal");
  assert.equal(plan(60).kind, "endgame");
});

test("unknown levels fail gracefully and the page renders selected character, sortable roster and level preview", () => {
  for (const level of [undefined, null, "", 0, 61, "unknown", 3.5]) {
    assert.equal(levelingPlan({ level }).kind, "unknown");
  }
  const members = [
    { slug: "one", name: "One <&>", className: "Warrior", level: 42, race: "Tauren" },
    { slug: "two", name: "Two", level: 60, race: "Orc" }
  ];
  const page = levelingPage(members, "?character=one");
  assert.match(page, /One &lt;&amp;&gt; · Level 42/);
  assert.match(page, /\/character\/one\/progress\?dungeon=kroldok-stronghold/);
  assert.match(page, /data-sort-list="leveling-roster"/);
  assert.match(page, /Level cap reached/);
  assert.match(levelingPage(members, "?character=preview&level=5&race=Tauren"), /Level 5 · Preview[\s\S]+Mulgore/);
  assert.match(levelingPage([], ""), /No guild characters available/);
  assert.match(levelingPage(members, "?character=bad&level=999"), /Level 42/);
});
