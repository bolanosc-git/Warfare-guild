import { esc, intro, sortData, sortSelect } from "./ui.js";
import { characterDungeonMatrix } from "./planning.js";
import { dungeonClearProgress, dungeons } from "./progress-catalog.js";
import { questIdSet } from "./dungeon-quests.js";
import { questAvailableToCharacter } from "./quest-eligibility.js";

const format = new Intl.NumberFormat("en-US");
const number = value => value == null ? "—" : format.format(value);
const percentage = (done, total) => done == null || !total ? null : Math.floor(done / total * 100);
const totalKnown = values => values.some(value => value != null) ? values.reduce((sum, value) => sum + (value ?? 0), 0) : null;

function questCount(character, key, available) {
  if (!character[available] || !Array.isArray(character[key])) return null;
  return [...questIdSet(character[key])].filter(id => questAvailableToCharacter(id, character)).length;
}

export function characterProgressSummary(character, entries = []) {
  const completed = questCount(character, "completedQuestIds", "completedAvailable");
  const active = questCount(character, "activeQuestIds", "activeAvailable");
  const { cells, total, completion } = characterDungeonMatrix(character);
  const eligibleDungeons = cells.filter(cell => cell.total > 0);
  const dungeonQuests = percentage(completion, total);
  const questComplete = completion == null ? null : eligibleDungeons.filter(cell => cell.status === "complete").length;
  const clears = dungeonClearProgress(entries.filter(entry => entry.character_id === character.id), character.encounters);
  const encountersAvailable = character.encountersAvailable === true && Array.isArray(character.encounters);
  const hasClearRecords = clears.some(clear => clear.status !== "none");
  const cleared = encountersAvailable || hasClearRecords ? clears.filter(clear => clear.status === "cleared").length : null;
  const partial = encountersAvailable || hasClearRecords ? clears.filter(clear => clear.status === "partial").length : null;
  return { character, completed, active, total, completion, dungeonQuests, questComplete,
    eligibleDungeons: eligibleDungeons.length, cleared, partial, encountersAvailable };
}

export function guildProgressSummary(rows) {
  const known = rows.filter(row => row.completion != null);
  const completion = totalKnown(known.map(row => row.completion));
  const total = known.reduce((sum, row) => sum + row.total, 0);
  return {
    completed: totalKnown(rows.map(row => row.completed)),
    active: totalKnown(rows.map(row => row.active)),
    completion, total, dungeonQuests: percentage(completion, total),
    questComplete: totalKnown(known.map(row => row.questComplete)),
    eligibleDungeons: known.reduce((sum, row) => sum + row.eligibleDungeons, 0),
    cleared: totalKnown(rows.map(row => row.cleared)), partial: totalKnown(rows.map(row => row.partial)),
    completedCoverage: known.length,
    activeCoverage: rows.filter(row => row.active != null).length,
    encounterCoverage: rows.filter(row => row.encountersAvailable).length
  };
}

function meter(done, total) {
  const percent = percentage(done, total);
  return percent == null ? "" : '<progress class="tracker-meter" max="' + total + '" value="' + done +
    '" aria-label="' + percent + '% complete"></progress>';
}

function stat(label, value, detail, bar = "") {
  return '<div class="tracker-stat"><span class="tracker-label">' + esc(label) + '</span><strong>' +
    esc(value) + '</strong>' + bar + '<small>' + esc(detail) + '</small></div>';
}

const sortFields = [
  ["level", "Level", "desc"], ["name", "Character", "asc"], ["completed", "Completed quests", "desc"],
  ["active", "Active quests", "desc"], ["dungeonQuests", "Dungeon quest %", "desc"],
  ["questComplete", "Quest-complete dungeons", "desc"], ["cleared", "Recorded clears", "desc"]
];
const sortOptions = sortFields.flatMap(([key, label, direction]) => [
  [key + ":" + direction, label + (direction === "asc" ? " (A–Z)" : " (highest first)")],
  [key + ":" + (direction === "asc" ? "desc" : "asc"), label + (direction === "asc" ? " (Z–A)" : " (lowest first)")]
]);

function heading(key, label, direction) {
  return '<th scope="col"><button class="sort-column" type="button" data-sort-column="tracker-characters" data-sort-key="' +
    key + '" data-sort-direction="' + direction + '">' + esc(label) + '<span class="sort-indicator" aria-hidden="true"></span></button></th>';
}

function rowHtml(row) {
  const { character, completed, active, completion, total, dungeonQuests, eligibleDungeons, questComplete, cleared, partial, encountersAvailable } = row;
  const values = { level: character.level, name: character.name, completed, active, dungeonQuests, questComplete, cleared };
  const href = "/character/" + encodeURIComponent(character.slug) + "/progress";
  const ratio = total ? number(completion) + " / " + number(total) : "—";
  const questDetail = total ? (dungeonQuests == null ? "History unavailable" : dungeonQuests + "% complete") : "No level-eligible quests";
  const dungeonsDone = eligibleDungeons ? number(questComplete) + " / " + number(eligibleDungeons) : "—";
  return '<tr data-tracker-character data-name="' + esc(character.name.toLowerCase()) + '" data-class="' + esc(character.className) + '" ' + sortData(values) + '>' +
    '<td class="tracker-level" data-label="Level">' + number(character.level) + '</td>' +
    '<th scope="row" class="tracker-character"><a class="link" href="' + href + '" data-nav>' + esc(character.name) + '</a><small>' +
      esc([character.race, character.className].filter(Boolean).join(" · ")) + '</small></th>' +
    '<td data-label="Completed quests"><strong>' + number(completed) + '</strong>' + (completed == null ? '<small>History unavailable</small>' : '') + '</td>' +
    '<td data-label="Active quests"><strong>' + number(active) + '</strong>' + (active == null ? '<small>Log unavailable</small>' : '') + '</td>' +
    '<td class="tracker-quest-meter" data-label="Dungeon quests"><strong>' + ratio + '</strong>' + meter(completion, total) + '<small>' + questDetail + '</small></td>' +
    '<td data-label="Quest-complete dungeons"><strong>' + dungeonsDone + '</strong><small>' +
      (eligibleDungeons ? "Level-eligible dungeons" : "No eligible dungeons") + '</small></td>' +
    '<td data-label="Recorded clears"><strong>' + number(cleared) + '</strong><small>' +
      (partial == null ? "History unavailable" : partial + " partial" + (encountersAvailable ? "" : " · guild records only")) + '</small></td></tr>';
}

export function progressTrackerPage(data, demo = false) {
  const rows = (data.characters ?? []).map(character => characterProgressSummary(character, data.entries ?? []));
  const summary = guildProgressSummary(rows);
  const characters = rows.length;
  const coverage = (count, label) => count + " of " + characters + " characters " + label;
  const classes = [...new Set(rows.map(row => row.character.className))].filter(Boolean).sort();
  const timestamp = data.checkedAt && Number.isFinite(Date.parse(data.checkedAt))
    ? new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" }).format(new Date(data.checkedAt)) : null;
  return intro("Progress Tracker", "Compare every guild character’s quest history and dungeon progression.", {
    action: '<a class="button" href="/dungeon-planner" data-nav>Open Dungeon Planner</a>'
  }) + '<div class="frame content" data-progress-tracker>' +
    '<section class="tracker-summary" aria-label="Guild progress summary">' +
      stat("Recorded quests completed", number(summary.completed), coverage(summary.completedCoverage, "with completion history")) +
      stat("Active quests", number(summary.active), coverage(summary.activeCoverage, "with active quest logs")) +
      stat("Dungeon quests", summary.dungeonQuests == null ? "—" : summary.dungeonQuests + "%", summary.completion == null ? "Completion history unavailable" :
        number(summary.completion) + " / " + number(summary.total) + " eligible quests & prerequisites", meter(summary.completion, summary.total)) +
      stat("Quest-complete dungeons", summary.questComplete == null ? "—" : number(summary.questComplete) + " / " + number(summary.eligibleDungeons), "Across characters with quest history") +
      stat("Recorded dungeon clears", number(summary.cleared), summary.partial == null ? "No encounter history or guild clear records" :
        number(summary.partial) + " partial · " + coverage(summary.encounterCoverage, "with Armory encounter history")) +
    '</section>' +
    '<p class="tracker-snapshot subtle">' + esc(demo ? "Preview roster · no live quest history" :
      timestamp ? "Snapshot checked " + timestamp : "Snapshot time unavailable") + ' · ' + characters + ' guild characters</p>' +
    '<section class="panel tracker-panel"><div class="panel-heading"><div><h2>Character progression</h2>' +
      '<p>Select a character to open their complete quest and dungeon breakdown.</p></div></div>' +
      '<div class="tracker-toolbar"><label>Find a character<input type="search" data-tracker-search placeholder="Character name" autocomplete="off"></label>' +
      '<label>Class<select data-tracker-class><option value="">All classes</option>' +
      classes.map(name => '<option value="' + esc(name) + '">' + esc(name) + '</option>').join("") + '</select></label>' +
      sortSelect("tracker-characters", sortOptions, "character progression") +
      '<p class="subtle tracker-count" data-tracker-count role="status">' + characters + ' characters</p></div>' +
      '<div class="tracker-table-scroll"><table class="tracker-table"><thead><tr>' +
      sortFields.map(([key, label, direction]) => heading(key, label === "Dungeon quest %" ? "Dungeon quests" : label, direction)).join("") +
      '</tr></thead><tbody data-sort-list="tracker-characters">' + rows.map(rowHtml).join("") +
      '</tbody></table></div><p class="empty" data-tracker-empty' + (rows.length ? " hidden" : "") + '>No matching guild characters.</p></section>' +
    '<details class="panel tracker-notes"><summary>How progression is counted</summary><ul>' +
    '<li>Completed and active quest counts cover recorded Horde-eligible quests, filtered by class and race. Unknown quest IDs and duplicate variants are excluded.</li>' +
    '<li>Dungeon quests include level-eligible objectives and required prerequisites, including outdoor quests. Shared prerequisites count once per character, consistent with the Planner matrix. The total grows as characters qualify for new quests.</li>' +
    '<li>Quest-complete dungeons are eligible dungeons or wings with every counted quest and prerequisite completed, not necessarily boss clears.</li>' +
    '<li>Recorded clears are unique dungeons or wings from the ' + dungeons.length + '-entry Horde catalog with full clears recorded in the Armory or guild checklist. Partial runs (including imported Warcraft Logs boss kills) are separate. Only exact dungeon/wing matches are counted.</li>' +
    '<li>— indicates unavailable data or no eligible quests. Guild totals include only known data; an unpublished Armory history is not treated as zero.</li>' +
    '</ul></details></div>';
}

export function bindProgressTracker(root) {
  const search = root.querySelector("[data-tracker-search]");
  const classFilter = root.querySelector("[data-tracker-class]");
  const rows = [...root.querySelectorAll("[data-tracker-character]")];
  const count = root.querySelector("[data-tracker-count]");
  const empty = root.querySelector("[data-tracker-empty]");
  function filter() {
    const query = search.value.trim().toLowerCase();
    let shown = 0;
    for (const row of rows) {
      row.hidden = !row.dataset.name.includes(query) || Boolean(classFilter.value && classFilter.value !== row.dataset.class);
      if (!row.hidden) shown++;
    }
    count.textContent = shown + " of " + rows.length + " characters";
    empty.hidden = shown !== 0;
  }
  search.addEventListener("input", filter);
  classFilter.addEventListener("change", filter);
}
