import { zones, route, levelingSources } from "./leveling-data.js";
import { dungeons } from "./progress-catalog.js";
import { esc, intro, panel, sortData } from "./ui.js";

export const startingRaces = [
  ["Orc", "durotar"], ["Troll", "durotar"], ["Tauren", "mulgore"],
  ["Undead", "tirisfal"], ["Windshaper Skyborne", "zephras"]
];
const available = (zone, level) => zone.min <= level && level <= zone.max;

function startingZone(race) {
  const value = String(race ?? "").toLowerCase();
  if (value.includes("skyborne") || value.includes("windshaper")) return "zephras";
  if (value.includes("forsaken") || value.includes("undead")) return "tirisfal";
  return startingRaces.find(([name]) => name.toLowerCase() === value)?.[1] ?? null;
}

function stageFor(character, level) {
  const start = startingZone(character.race);
  const starter = level <= 11 || (start === "zephras" && level === 12);
  const step = starter ? {
    min: 1, max: start === "zephras" ? 12 : 11,
    ids: start ? [start] : ["durotar", "mulgore", "tirisfal"],
    tip: start ? "Finish your starting story and unlock the next travel routes before leaving." : "Choose the starting zone for your Horde race."
  } : route.find(stage => stage.min <= level && level <= stage.max);
  const ids = [...step.ids];
  // Undead can continue on the same continent rather than cross to Kalimdor.
  if (start === "tirisfal" && level >= 12 && level <= 17 && ids.includes("silverpine")) {
    ids.splice(ids.indexOf("silverpine"), 1);
    ids.unshift("silverpine");
  }
  return { step, picks: ids.map(id => zones[id]).filter(zone => available(zone, level)).slice(0, 3), starterUnknown: starter && !start };
}

export function levelingPlan(character) {
  const level = Number(character?.level);
  if (!Number.isInteger(level) || level < 1 || level > 60) return { kind: "unknown", level: null, zones: [], dungeons: [] };
  if (level === 60) return { kind: "endgame", level, zones: ["hyjal", "eastern", "silithus"].map(id => zones[id]), dungeons: [], next: null };
  const { step, picks, starterUnknown } = stageFor(character, level);
  // Skip consecutive brackets that retain the same recommended destination.
  let next = { level: 60, name: "Endgame progression" };
  for (let upcoming = level + 1; upcoming < 60; upcoming++) {
    const name = stageFor(character, upcoming).picks[0]?.name;
    if (name && name !== picks[0]?.name) {
      next = { level: upcoming, name };
      break;
    }
  }
  const related = new Set(picks.flatMap(zone => zone.dungeonIds));
  // Only recommend existing Horde catalog dungeons inside their level ranges;
  // prioritize those near the recommended zones, then early dungeon staples.
  const eligibleDungeons = dungeons.filter(dungeon => {
    const [min, max] = dungeon.levels.split("–").map(Number);
    return level >= min && level <= max;
  });
  const dungeonPicks = eligibleDungeons.filter(dungeon => related.has(dungeon.id));
  if (!dungeonPicks.length) {
    const early = ["ragefire-chasm", "ruins-of-lordaeron", "wailing-caverns", "shadowfang-keep"];
    dungeonPicks.push(...eligibleDungeons.filter(dungeon => early.includes(dungeon.id)).slice(0, 2));
  }
  return { kind: "leveling", level, min: step.min, max: step.max, zones: picks, starterUnknown, tip: step.tip, next, dungeons: dungeonPicks };
}

const memberUrl = member => `/leveling?character=${encodeURIComponent(member.slug)}`;
const progressUrl = member => `/character/${encodeURIComponent(member.slug)}/progress`;
const external = (url, label) => `<a class="link" href="${esc(url)}" target="_blank" rel="noopener">${esc(label)}</a>`;

function zoneCard(zone, label) {
  return `<article class="leveling-zone">
    <div class="leveling-zone-label"><span>${esc(label)}</span><small>Lv ${zone.min}–${zone.max}</small></div>
    <h3>${esc(zone.name)}</h3><p class="subtle">${esc(zone.region)}</p>
    <dl><dt>Quest hub</dt><dd>${esc(zone.hub)}</dd></dl>
    <p>${esc(zone.note)}</p>
    ${external(zone.url, "Zone map & quests ↗")}
  </article>`;
}

function selectionDetail(character, preview = false) {
  const plan = levelingPlan(character);
  const label = preview ? `Level ${plan.level} · Preview` : `${character.name}${plan.level ? ` · Level ${plan.level}` : ""} · ${character.className || character.race || "Horde"}`;
  if (plan.kind === "unknown") return panel("Questing recommendation", label, '<p class="empty">No character level available. Use the level preview to browse recommendations.</p>');
  const endgame = plan.kind === "endgame";
  const cards = plan.zones.map((zone, index) => zoneCard(zone, endgame ? (index === 0 ? "Endgame zone" : "Alternative") : plan.starterUnknown ? "Starting option" : index === 0 ? "Recommended now" : "Alternative")).join("");
  const dungeons = plan.dungeons.map(dungeon => {
    const url = preview ? "/dungeon-planner" : `${progressUrl(character)}?dungeon=${encodeURIComponent(dungeon.id)}`;
    return `<a class="leveling-dungeon" href="${url}" data-nav>${esc(dungeon.name)} <small>${esc(dungeon.levels)}</small></a>`;
  }).join("");
  return `<section class="panel leveling-recommendation" aria-label="Character recommendation">
    <div class="panel-heading"><div><h2>${esc(label)}</h2><p>${endgame ? "Level cap reached · focus on rewards and progression" : `Suggested route · levels ${plan.min}–${plan.max}`}</p></div>
      ${!preview ? `<a class="button quiet" href="${progressUrl(character)}" data-nav>Quest progress</a>` : ""}
    </div>
    <div class="leveling-zone-grid">${cards}</div>
    <div class="leveling-plan-footer">
      ${endgame ? '<p><strong>Level 60:</strong> Focus on gear rewards, reputation, dungeon quests and attunements rather than experience.</p><a class="button" href="/dungeon-planner" data-nav>Open dungeon planner</a>' :
      `<p><strong>Efficiency tip:</strong> ${esc(plan.tip)}</p>
      <div class="leveling-next"><span class="subtle">Next stop · Level ${plan.next.level}</span><strong>${esc(plan.next.name)}</strong></div>`}
    </div>
    ${dungeons ? `<div class="leveling-related"><h3>Dungeon quests to combine with this route</h3><p class="subtle">In your level range. Check the quest prerequisites and completion status before entering.</p><div class="leveling-dungeons">${dungeons}</div></div>` : ""}
  </section>`;
}

function column(label, key, direction = "asc") {
  return `<th scope="col"><button class="sort-column" type="button" data-sort-column="leveling-roster" data-sort-key="${key}" data-sort-direction="${direction}">${label} <span class="sort-indicator" aria-hidden="true"></span></button></th>`;
}

function rosterGuide(members, selected) {
  if (!members.length) return '<p class="empty">No guild characters available.</p>';
  return `<div class="leveling-table-scroll" tabindex="0" role="region" aria-label="Guild leveling recommendations">
    <table class="leveling-table"><thead><tr>${column("Level", "level", "desc")}${column("Character", "name")}${column("Recommended zone", "zone")}${column("Next stop", "next")}</tr></thead>
    <tbody data-sort-list="leveling-roster" data-sort-default="level:desc">${members.map(member => {
      const plan = levelingPlan(member);
      const zone = plan.kind === "endgame" ? "Endgame" : plan.starterUnknown ? "Choose race’s starting zone" : plan.zones[0]?.name;
      const next = plan.next ? `${plan.next.name} · Lv ${plan.next.level}` : null;
      return `<tr data-leveling-member="${esc(member.slug)}"${member.slug === selected ? ' class="leveling-selected"' : ""} ${sortData({ level: plan.level, name: member.name, zone, next: plan.next?.name })}>
        <td class="level">${esc(plan.level ?? "—")}</td>
        <th scope="row"><a class="link" href="${memberUrl(member)}" data-nav>${esc(member.name)}</a><small>${esc(member.className)}</small></th>
        <td>${esc(zone ?? "Level unavailable")}${plan.kind === "leveling" && !plan.starterUnknown ? `<small>${esc(plan.zones[0]?.hub)}</small>` : plan.kind === "endgame" ? "<small>Level cap reached</small>" : ""}</td>
        <td>${esc(next ?? "—")}</td>
      </tr>`;
    }).join("")}</tbody></table></div>`;
}

function routeOverview() {
  const stages = [{ min: 1, max: 11, label: "Race starting zone (Skyborne through 12)" },
    ...route.map(step => ({ ...step, label: step.ids.map(id => zones[id].name).slice(0, 3).join(" · ") })),
    { min: 60, max: 60, label: "Endgame quests, reputation & dungeon progression" }];
  return `<details class="panel planner-section"><summary><div><h2>Full Horde leveling route</h2><p>Browse the suggested journey from level 1 to 60.</p></div></summary>
    <ol class="leveling-route">${stages.map(stage => `<li><span>Lv ${stage.min}${stage.min === stage.max ? "" : `–${stage.max}`}</span><strong>${esc(stage.label)}</strong></li>`).join("")}</ol></details>`;
}

export function levelingPage(members, search = "", demo = false) {
  const query = new URLSearchParams(search);
  const ordered = [...members].sort((a, b) => a.name.localeCompare(b.name));
  const defaultMember = ordered.filter(member => levelingPlan(member).kind === "leveling").sort((a,b) => b.level - a.level)[0] ?? ordered[0];
  const preview = query.get("character") === "preview" || !ordered.length;
  const selected = preview ? null : ordered.find(member => member.slug === query.get("character")) ?? defaultMember;
  const requested = Number(query.get("level"));
  const previewLevel = Number.isInteger(requested) && requested >= 1 && requested <= 60 ? requested : 40;
  const previewRace = startingRaces.some(([race]) => race === query.get("race")) ? query.get("race") : "Orc";
  return intro("Leveling guide", "Find the best questing destinations for each Horde character's current level.", { action: '<a class="button" href="/dungeon-planner" data-nav>Dungeon planner</a>' }) +
    `<div class="frame content leveling-page" data-leveling>
      ${demo ? '<p class="notice">Preview data · The roster below is an example.</p>' : ""}
      <form class="leveling-controls" data-leveling-form>
        <label>Character <select name="character">${ordered.map(member => `<option value="${esc(member.slug)}"${member.slug === selected?.slug ? " selected" : ""}>${esc(member.name)} · Lv ${esc(member.level ?? "—")}</option>`).join("")}<option value="preview"${preview ? " selected" : ""}>Preview any level</option></select></label>
        <label data-level-preview${preview ? "" : " hidden"}>Level <select name="level">${Array.from({length: 60}, (_, i) => `<option value="${i + 1}"${i + 1 === previewLevel ? " selected" : ""}>${i + 1}</option>`).join("")}</select></label>
        <label data-race-preview${preview && previewLevel <= 12 ? "" : " hidden"}>Race <select name="race">${startingRaces.map(([race]) => `<option${race === previewRace ? " selected" : ""}>${esc(race)}</option>`).join("")}</select></label>
      </form>
      <div data-leveling-detail>${selectionDetail(selected ?? { level: previewLevel, race: previewRace }, preview)}</div>
      <p class="subtle leveling-method">Recommendations use your Armory roster level and starting race. These are suggested visit windows, not a live count of unfinished outdoor quests or measured XP per hour. Stay in a productive zone if you still have suitable quests.</p>
      ${panel("Guild questing destinations", "Select a character to see their recommended hubs and alternatives.", rosterGuide(ordered, selected?.slug))}
      ${routeOverview()}
      <p class="subtle leveling-sources">Route references · ${levelingSources.map(([label, url]) => external(url, label)).join(" · ")}</p>
    </div>`;
}

export function bindLeveling(root, members) {
  const form = root.querySelector("[data-leveling-form]");
  if (!form) return;
  form.addEventListener("submit", event => event.preventDefault());
  form.addEventListener("change", () => {
    const { character, level, race } = Object.fromEntries(new FormData(form));
    const member = members.find(member => member.slug === character);
    const preview = !member;
    form.querySelector("[data-level-preview]").hidden = !preview;
    form.querySelector("[data-race-preview]").hidden = !preview || Number(level) > 12;
    root.querySelector("[data-leveling-detail]").innerHTML = selectionDetail(member ?? { level, race }, preview);
    root.querySelectorAll("[data-leveling-member]").forEach(row => row.classList.toggle("leveling-selected", row.dataset.levelingMember === member?.slug));
    const params = new URLSearchParams({ character: member?.slug ?? "preview" });
    if (preview) { params.set("level", level); params.set("race", race); }
    history.replaceState({}, "", `/leveling?${params}`);
  });
}
