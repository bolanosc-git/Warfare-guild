import { dungeons, unlocks, dungeonClearProgress } from "./progress-catalog.js";
import { esc, intro, validUrl, sortCompare, sortData, sortSelect } from "./ui.js";
import {
  dungeonQuestById, questEligibleNow, questIdSet,
  meetsQuestLevel, countsForDungeon, questKindLabels
} from "./dungeon-quests.js";
import { questAvailableToCharacter } from "./quest-eligibility.js";
import { buildQuestFlows, dungeonReadiness, dungeonPreparation, requiredQuestSteps } from "./quest-flow.js";
import { queueMutation } from "./offline.js";

const timeFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" });
const dungeonStatus = { none: "No clear recorded", partial: "Partial clear", cleared: "Cleared" };
const reportHosts = ["warcraftlogs.com", "www.warcraftlogs.com", "forever.warcraftlogs.com", "classic.warcraftlogs.com"];
const empty = message => `<p class="empty">${esc(message)}</p>`;
const standIn = id => `<span class="subtle">${id ? "Former member" : "Unassigned"}</span>`;

function memberLink(member, progress = false) {
  if (!member) return standIn(true);
  return `<a class="link" href="/character/${encodeURIComponent(member.slug)}${progress ? "/progress" : ""}" data-nav>${esc(member.name)}</a>`;
}

function action(label, payload, primary = false) {
  return `<button type="button" class="button ${primary ? "primary" : "quiet"}" data-planning-action="${esc(JSON.stringify(payload))}">${esc(label)}</button>`;
}

function collapsibleSection(label, text, inner, open = false, tools = "") {
  return `<details class="panel planner-section"${open ? " open" : ""}>
    <summary class="panel-heading"><div><h2>${esc(label)}</h2>${text ? `<p>${esc(text)}</p>` : ""}</div></summary>
    ${tools}<div class="planner-section-body">${inner}</div>
  </details>`;
}

const questOrder = [
  ["name:asc", "Quest name (A–Z)"], ["name:desc", "Quest name (Z–A)"],
  ["id:asc", "Lowest quest ID"], ["id:desc", "Highest quest ID"]
];

export function profileTabs(character, progress) {
  const url = `/character/${encodeURIComponent(character.slug)}`;
  return `<nav class="profile-tabs" aria-label="Character sections"><a class="button" href="${url}" data-nav ${!progress ? 'aria-current="page"' : ""}>Gear &amp; build</a><a class="button" href="${url}/progress" data-nav ${progress ? 'aria-current="page"' : ""}>Progress</a><a class="button" href="/leveling?character=${encodeURIComponent(character.slug)}" data-nav>Leveling guide</a></nav>`;
}

function listRow(title, detail, control = "", badge = "", sort = null) {
  return `<div class="detail-row line" ${sort ? sortData(sort) : ""}><div class="planner-row-title"><div class="planner-row-heading"><strong>${title}</strong>${badge}</div>${detail ? `<small>${detail}</small>` : ""}</div>${control}</div>`;
}

function questList(quests) {
  return quests.map(quest => listRow(esc(quest.name), `Quest #${quest.id}`, "", "", { name: quest.name, id: quest.id })).join("");
}

function characterDungeonQuestSection(character, progress, selectedDungeonId) {
  const completedAvailable = Boolean(character.completedAvailable || progress?.completed?.available);
  const activeAvailable = Boolean(character.activeAvailable || progress?.active?.available);
  const completedIds = questIdSet([
    ...(character.completedQuestIds ?? []),
    ...(progress?.completed?.quests ?? []).map(quest => quest.id)
  ]);
  const activeIds = questIdSet([
    ...(character.activeQuestIds ?? []),
    ...(progress?.active?.quests ?? []).map(quest => quest.id)
  ]);
  const observed = new Set([...completedIds, ...activeIds]);
  const flowCharacter = { ...character, completedQuestIds: [...completedIds] };
  const selectedGuide = dungeonQuestById.get(selectedDungeonId);
  const selected = Boolean(selectedGuide?.entries.some(quest =>
    questAvailableToCharacter(quest.id, character)));
  const rows = dungeons.map(dungeon => {
    const guide = dungeonQuestById.get(dungeon.id);
    if (!guide?.entries?.length) return "";
    const entries = guide.entries.filter(quest => questAvailableToCharacter(quest.id, character));
    if (!entries.length) return "";
    const readiness = dungeonReadiness(guide, flowCharacter, observed);
    const goals = readiness.steps;
    const countedIds = new Set(goals.map(quest => quest.id));
    const eligibleGoals = guide.quests.filter(quest => questAvailableToCharacter(quest.id, character));
    const remaining = completedAvailable ? goals.filter(quest => !completedIds.has(quest.id)) : [];
    const count = completedAvailable ? goals.length - remaining.length : null;
    const locked = eligibleGoals.length - readiness.objectives.length;
    const summary = !goals.length
      ? locked ? `No level-eligible dungeon objectives · ${locked} level-locked` : "No counted objectives for this character"
      : count === null
        ? goals.length + ' dungeon quests & prerequisites · completion history unavailable'
        : count + '/' + goals.length + ' quests complete · ' + (goals.length - count) + ' missing';
    const { series, standalone } = buildQuestFlows(entries, flowCharacter, observed);
    const stepStatus = (quest, after) => {
      const complete = completedIds.has(quest.id);
      const active = activeIds.has(quest.id);
      const levelLocked = !complete && !active && !meetsQuestLevel(quest, character);
      // Only confirmed prerequisites block pickup; optional introductions do not.
      const later = !levelLocked && !complete && !active && completedAvailable &&
        after?.some(before => !completedIds.has(before.id));
      const status = complete ? "Completed" : active ? "Active" : levelLocked ? `Level ${quest.minLevel}+` :
        later ? "Later in series" : completedAvailable ? (countedIds.has(quest.id) ? "Missing" : "Not completed") : "Unverified";
      const statusClass = complete ? "status-cleared" : active ? "status-partial" : (later || levelLocked) ? "status-series-wait" :
        status === "Missing" ? "status-quest-missing" : "";
      return { status, statusClass };
    };
    const renderStep = quest => {
      const { status, statusClass } = stepStatus(quest, quest.after);
      const isPrerequisite = countedIds.has(quest.id) && !readiness.objectiveIds.has(quest.id);
      const contextLabel = isPrerequisite ? ["Required prerequisite · counted in matrix", ...(quest.context ?? "").split(" · ").slice(1)].join(" · ") :
        [quest.context, countedIds.has(quest.id) ? "counted in matrix" : "not counted"].filter(Boolean).join(" · ");
      const context = contextLabel ? `<span class="quest-step-context">${esc(contextLabel)}</span>` : "";
      const sequence = quest.after?.length
        ? `<small>After ${quest.after.map(wowheadQuest).join(" and ")}</small>`
        : "";
      const breadcrumb = quest.optionalBefore?.length
        ? `<small>Optional lead-in: ${quest.optionalBefore.map(wowheadQuest).join(" and ")}</small>` : "";
      const note = quest.note ? `<small>${esc(quest.note)}</small>` : "";
      return `<li data-quest-id="${quest.id}" data-quest-kind="${esc(quest.kind ?? "context")}" data-matrix-counted="${countedIds.has(quest.id)}"><span class="status-tag ${statusClass}">${esc(status)}</span>${wowheadQuest(quest)}${context}${sequence}${breadcrumb}${note}</li>`;
    };
    // Build the short list from the very same readiness index as the matrix,
    // not from optional rows or the broader chronological quest flow.
    const remainingRows = remaining.map(quest => {
      const { status, statusClass } = stepStatus(quest, requiredQuestSteps(quest.id, flowCharacter, observed));
      const role = readiness.objectiveIds.has(quest.id) ? "Dungeon objective" : "Required prerequisite";
      const note = quest.note ? `<small>${esc(quest.note)}</small>` : "";
      return `<li data-matrix-missing-quest-id="${quest.id}"><span class="status-tag ${statusClass}">${esc(status)}</span>${wowheadQuest(quest)}<span class="quest-step-context">${esc(role)} · Quest #${quest.id}</span>${note}</li>`;
    }).join("");
    const matrixBreakdown = goals.length ? `<section class="quest-matrix-summary task-series-group" data-matrix-requirements aria-label="Matrix quest requirements">
      <div class="quest-matrix-heading"><h4>${count === null ? "Counted quest requirements" : remaining.length ? `${remaining.length} counted ${remaining.length === 1 ? "quest" : "quests"} still needed` : "All counted quests complete"}</h4>
      <span class="quest-step-context">${readiness.objectives.length} objectives + ${readiness.prerequisites.length} prerequisites</span></div>
      ${count === null ? `<p class="character-quest-note">Completion history is unavailable; outstanding quests cannot be confirmed.</p>` : remaining.length ? `<ul class="character-quest-steps">${remainingRows}</ul>` : ""}
    </section>` : "";
    const chains = series.map(({ quest, steps }) =>
      `<section class="task-series-group">
        <h4>${esc(quest.name)}</h4>
        <ol class="character-quest-steps quest-flow-steps" role="list">${steps.map(renderStep).join("")}</ol>
      </section>`).join("");
    const group = (label, items) => items.length ? `<section class="task-series-group">
      <h4>${esc(label)}</h4><ul class="character-quest-steps">${items.map(renderStep).join("")}</ul>
    </section>` : "";
    const otherQuests = group("Other dungeon objectives", standalone.filter(countsForDungeon)) +
      group("Prerequisites, follow-ups & dungeon handoffs", standalone.filter(quest => quest.kind === "context" || quest.kind === "handoff")) +
      group("Optional & entrance quests", standalone.filter(quest => quest.kind === "optional"));
    const isSelected = dungeon.id === selectedDungeonId;
    return '<details class="planner-details character-dungeon-quest"' +
      (isSelected ? ' id="selected-dungeon-quest" data-selected-dungeon-quest open' : '') +
      '>' +
      '<summary><span><strong>' + esc(dungeon.name) + '</strong></span><span class="subtle">' + esc(summary) + '</span></summary>' +
      '<p class="character-quest-note">Counts include level-eligible dungeon objectives and their required prerequisites, including outdoor or other-dungeon steps. Optional lead-ins and unrelated follow-ups do not count. Completion is based on recorded Armory flags.' +
      (locked && goals.length ? ' ' + locked + ' additional objective(s) require a higher level.' : '') +
      (completedAvailable ? (activeAvailable ? ' Active means the quest is in the current log.' : ' Active quest snapshot unavailable.') :
        ' Completion history is unavailable, so missing status cannot be confirmed.') + '</p>' +
      matrixBreakdown + chains + otherQuests + '</details>';
  }).join("");
  const inner = rows || empty("No Horde dungeon quests are indexed.");
  return collapsibleSection(
    "Dungeon quest breakdown",
    "Follow each quest series from first to last. Dungeon objectives, shared quests, outdoor prerequisites, handoffs and optional tasks are labeled separately.",
    inner,
    selected
  );
}

function availableQuests(progress) {
  const active = progress?.active;
  const completed = progress?.completed;
  const synced = active?.updatedAt ? `Armory snapshot · ${timeFormat.format(new Date(active.updatedAt))}` : progress?.checkedAt ? `Checked ${timeFormat.format(new Date(progress.checkedAt))}` : "";
  const list = active?.available
    ? questList(active.quests) || empty("No active quests in the latest snapshot.")
    : empty("The Armory has no active quest snapshot available.");
  const done = completed?.available
    ? `<div class="planner-filter"><label for="completed-query">Find a completed quest</label><input type="search" id="completed-query" data-completed-query placeholder="Search by name or ID">${sortSelect("completed-quests", questOrder, "completed quests")}<p class="subtle" data-completed-count></p></div>
        <div class="quest-results" data-completed-results role="region" aria-label="Completed quest results" tabindex="0">${empty("Loading quest history…")}</div>
        <div data-completed-more></div>`
    : empty("The Armory has no completed quest history available.");
  const activeSection = collapsibleSection("Active quests", synced, `<div data-sort-list="active-quests">${list}</div>`, true,
    active?.quests?.length ? `<div class="planner-section-tools">${sortSelect("active-quests", questOrder, "active quests")}</div>` : "");
  const completedSection = collapsibleSection("Completed quests", completed?.available ? `${completed.quests.length} eligible quests recorded by the Armory` : "", done);
  return `<div class="quest-grid">${activeSection}${completedSection}</div>`;
}

function dungeonChecklist(member, entries, progress, writable, canImport) {
  const rows = dungeonClearProgress(entries, progress?.encounters).map(({ dungeon, record: row, imported, observed, status: current }, catalogIndex) => {
    const log = validUrl(row.log || imported.log, reportHosts);
    const tags = [`Levels ${dungeon.levels}`, row.note, imported.kills?.length ? `${imported.kills.length} logged boss kills` : "",
      row.status ? "Guild record" : observed ? "Blizzard Armory" : imported.status ? "Warcraft Logs" : ""].filter(Boolean);
    const level = Number(dungeon.levels.split(/[–-]/)[0]) || 0;
    const status = { none: 0, partial: 1, cleared: 2 }[current];
    return listRow(esc(dungeon.name), tags.map(esc).join(" · ") + (log ? ` · <a class="link" href="${log}" target="_blank" rel="noopener">View log</a>` : ""),
      writable ? action("Edit", { action: "dungeon", character: member.slug, dungeon: dungeon.id, name: dungeon.name, progress: row.status ?? current, note: row.note ?? "", log: row.log ?? "", canImport }) : "",
      `<span class="status-tag status-${current}">${dungeonStatus[current]}</span>`, { name: dungeon.name, level, status, catalog: catalogIndex });
  }).join("");
  const order = [
    ["catalog:asc", "Catalog order"], ["name:asc", "Dungeon (A–Z)"], ["name:desc", "Dungeon (Z–A)"],
    ["status:asc", "Needs progress first"], ["status:desc", "Most complete first"],
    ["level:asc", "Lowest level"], ["level:desc", "Highest level"]
  ];
  const tools = `<div class="planner-section-tools">${sortSelect("character-dungeons", order, "dungeon checklist")}</div>`;
  return collapsibleSection("Dungeon checklist", "A clear applies to the listed dungeon or wing. Guild entries can include a Warcraft Logs link.",
    `<div class="planner-scroll" data-sort-list="character-dungeons">${rows}</div>`, true, tools);
}

function unlockChecklist(member, entries, progress, writable) {
  const completed = new Set(entries.filter(entry => entry.kind === "unlock").map(entry => entry.entry_key));
  const armoryNames = new Set((progress?.completed?.quests ?? []).filter(quest => !quest.name.startsWith("Quest #")).map(quest => quest.name.toLowerCase()));
  const manualOnly = new Set(["upper-blackrock-spire-1", "upper-blackrock-spire-2"]);
  const rows = unlocks.map((unlock, index) => {
    const target = `unlock-${unlock.id}`;
    const steps = unlock.steps.map(step => {
      const synced = !manualOnly.has(step.id) && armoryNames.has(step.name.toLowerCase());
      return { ...step, synced, done: synced || completed.has(step.id) };
    });
    const count = steps.filter(step => step.done).length;
    const stepRows = steps.map((step, index) => listRow(
      esc(step.name), step.synced ? "Completed · Armory" : step.done ? "Completed · Guild checklist" : "Open step",
      writable && !step.synced ? action(step.done ? "Undo" : "Mark done",
        { action: "unlock", character: member.slug, step: step.id, name: step.name, done: !step.done }) : "",
      "", { index, name: step.name, done: Number(step.done) })).join("");
    const stepOrder = [
      ["index:asc", "Quest chain order"], ["name:asc", "Step (A–Z)"], ["name:desc", "Step (Z–A)"],
      ["done:asc", "Open steps first"], ["done:desc", "Completed steps first"]
    ];
    return `<details class="planner-details" ${sortData({ index, name: unlock.name, progress: count / steps.length })}>
      <summary><span><strong>${esc(unlock.name)}</strong> <span class="subtle">· ${esc(unlock.reward)}</span></span><span class="subtle">${count}/${steps.length}${count === steps.length ? " · Recorded complete" : ""}</span></summary>
      ${steps.length > 1 ? `<div class="planner-section-tools">${sortSelect(target, stepOrder, `${unlock.name} steps`)}</div>` : ""}
      <div data-sort-list="${target}">${stepRows}</div>
    </details>`;
  }).join("");
  const order = [
    ["index:asc", "Checklist order"], ["name:asc", "Attunement (A–Z)"], ["name:desc", "Attunement (Z–A)"],
    ["progress:asc", "Least progress"], ["progress:desc", "Most progress"]
  ];
  return collapsibleSection("Attunements & unlocks", "Horde checklists with Armory matches and guild-confirmed steps.",
    `<div data-sort-list="attunements">${rows}</div><p class="panel-note"><a class="link" href="https://wowforever.fit/attunements/" target="_blank" rel="noopener">View attunement guides</a></p>`,
    false, `<div class="planner-section-tools">${sortSelect("attunements", order, "attunements")}</div>`);
}

function wowheadQuest(quest) {
  return `<a href="https://www.wowhead.com/forever/quest=${quest.id}" data-wowhead="quest=${quest.id}&amp;domain=forever" target="_blank" rel="noopener">${esc(quest.name)}</a>`;
}

function dungeonPriority(dungeon, characters, observations) {
  const guide = dungeonQuestById.get(dungeon.id);
  const [minLevel, maxLevel] = dungeon.levels.split(/[–-]/).map(Number);
  const inRangeMembers = characters.filter(character => character.level >= minLevel && character.level <= maxLevel);
  const highestLevel = Math.max(0, ...characters.map(character => character.level ?? 0));
  const activeMembers = quest => characters.filter(character => {
    const snapshot = observations.get(character);
    return snapshot.active.has(quest.id) && questEligibleNow(quest, character, snapshot.observed);
  });
  const active = (guide?.quests ?? []).reduce((sum, quest) => sum + activeMembers(quest).length, 0);
  const shared = (guide?.quests ?? []).filter(quest => activeMembers(quest).length > 1).length;
  return { dungeon, guide, active, shared, inRange: inRangeMembers.length, inRangeMembers, minLevel, levelDistance: Math.abs(highestLevel - maxLevel) };
}

export function buildDungeonPlan(data) {
  const characters = data.characters ?? [];
  const observations = new Map(characters.map(character => {
    const active = questIdSet(character.activeQuestIds);
    const completed = questIdSet(character.completedQuestIds);
    return [character, { active, completed, observed: new Set([...active, ...completed]) }];
  }));
  const ranked = dungeons.map(dungeon => dungeonPriority(dungeon, characters, observations))
    .sort((left, right) => right.shared - left.shared || right.active - left.active || right.inRange - left.inRange || left.levelDistance - right.levelDistance || left.minLevel - right.minLevel);
  function summarize(quests, applies = (quest, character) => questEligibleNow(quest, character, observations.get(character).observed)) {
    return quests.map(quest => {
      const eligibleMembers = characters.filter(character => applies(quest, character));
      const checkedMembers = eligibleMembers.filter(character => character.completedAvailable);
      const completedMembers = checkedMembers.filter(character => observations.get(character).completed.has(quest.id));
      return {
        ...quest,
        eligibleMembers,
        active: eligibleMembers.filter(character => observations.get(character).active.has(quest.id)),
        completedMembers,
        incompleteMembers: checkedMembers.filter(character => !observations.get(character).completed.has(quest.id)),
        unknownMembers: eligibleMembers.filter(character => !character.completedAvailable),
        completed: completedMembers.length,
        checked: checkedMembers.length
      };
    }).filter(quest => quest.eligibleMembers.length);
  }
  return ranked.map(row => {
    const prerequisiteMembers = new Map();
    const prerequisites = new Map();
    for (const character of characters) {
      for (const quest of dungeonReadiness(row.guide, character, observations.get(character).observed).prerequisites) {
        prerequisites.set(quest.id, { ...quest, readinessRole: "Required prerequisite" });
        if (!prerequisiteMembers.has(quest.id)) prerequisiteMembers.set(quest.id, new Set());
        prerequisiteMembers.get(quest.id).add(character);
      }
    }
    return {
      ...row,
      quests: summarize(row.guide?.quests ?? []),
      prerequisiteQuests: summarize([...prerequisites.values()], (quest, character) => prerequisiteMembers.get(quest.id).has(character)),
      relatedQuests: summarize((row.guide?.entries ?? []).filter(quest => !countsForDungeon(quest) && !prerequisites.has(quest.id)))
    };
  });
}

function matrixHeader(label, key, direction, attributes = "") {
  return `<th scope="col" ${attributes}><button type="button" class="sort-column"
    data-sort-column="dungeon-matrix" data-sort-key="${key}" data-sort-direction="${direction}">${esc(label)}<span class="sort-indicator" aria-hidden="true"></span></button></th>`;
}

// The total and each dungeon use the same eligibility and the same normalized
// history. Shared quests count in each relevant wing, but only once in the total.
export function characterDungeonMatrix(character) {
  const history = character.completedAvailable && Array.isArray(character.completedQuestIds)
    ? questIdSet(character.completedQuestIds) : null;
  const observed = questIdSet([...(character.activeQuestIds ?? []), ...(character.completedQuestIds ?? [])]);
  const totalIds = new Set();
  const cells = dungeons.map(dungeon => {
    const guide = dungeonQuestById.get(dungeon.id);
    const classEligible = (guide?.quests ?? []).filter(quest => questAvailableToCharacter(quest.id, character));
    const { objectives, prerequisites, steps: eligible } = dungeonReadiness(guide, character, observed);
    eligible.forEach(quest => totalIds.add(quest.id));
    const total = eligible.length;
    const count = total && history ? eligible.filter(quest => history.has(quest.id)).length : null;
    const hasDetails = Boolean(guide?.entries.some(quest => questAvailableToCharacter(quest.id, character)));
    const status = !guide?.entries?.length ? "unknown" : !classEligible.length ? "not-applicable" :
      !total ? "level-locked" : count === null ? "unknown" : count === total ? "complete" : "incomplete";
    return { dungeon, total, count, status, hasDetails, classEligible, eligible, objectives, prerequisites };
  });
  const completion = history ? [...totalIds].filter(id => history.has(id)).length : null;
  return { cells, total: totalIds.size, completion };
}

function dungeonMatrix(characters) {
  const title = "Dungeon quest completion matrix";
  if (!characters.length) return collapsibleSection(title, "", empty("No characters on the roster."));

  const headings = dungeons.map(({ id, name }) =>
    matrixHeader(name, id, "desc", `data-matrix-dungeon="${id}" data-dungeon-name="${esc(name.toLowerCase())}"`)).join("");

  const rows = characters.map(character => {
    const { cells, total: eligibleTotal, completion } = characterDungeonMatrix(character);
    const totalLabel = completion === null
      ? `${eligibleTotal} dungeon quests and required prerequisites. Armory completion history unavailable.`
      : `${completion} of ${eligibleTotal} dungeon quests and required prerequisites complete (shared quests counted once).`;
    const totalCell = `<td class="matrix-total" title="${esc(totalLabel)}">
      <span aria-hidden="true">${completion ?? "—"}/${eligibleTotal}</span>
      <span class="matrix-visually-hidden">${esc(totalLabel)}</span>
    </td>`;
    const sortKeys = { name: character.name, completion };
    const cellHtml = cells.map(({ dungeon: { id, name }, total, count, status, hasDetails, classEligible, eligible, objectives, prerequisites }) => {
      const label = status === "not-applicable" ? "No counted objectives for this character's class/race" :
        status === "level-locked" ? "Dungeon quest objectives require a higher character level" :
        status === "unknown" ? (!dungeonQuestById.get(id)?.entries?.length ? "No quests indexed" : `No Armory completion history · ${objectives.length} objectives + ${prerequisites.length} prerequisites`) :
        `${count} of ${total} quests complete · ${objectives.length} objectives + ${prerequisites.length} prerequisites${eligible.some(quest => quest.kind === "shared") ? " (includes shared objectives)" : ""}${classEligible.length > objectives.length ? " · additional objectives level-locked" : ""}`;
      const value = status === "not-applicable" ? "N/A" :
        status === "level-locked" ? "Level locked" :
        status === "unknown" ? (total ? "—/" + total : "No index") :
        (status === "complete" ? "✓" : "×") + " " + count + "/" + total;
      sortKeys[id] = count;
      const profileLabel = `Open ${character.name}'s ${name} quest details: ${label}`;
      const href = "/character/" + encodeURIComponent(character.slug ?? character.id ?? "") +
        "/progress?dungeon=" + encodeURIComponent(id);
      const cellContent = hasDetails
        ? '<a class="matrix-cell-link" href="' + href + '" data-nav aria-label="' + esc(profileLabel) + '">' +
          '<span aria-hidden="true">' + esc(value) + '</span></a>'
        : '<span aria-hidden="true">' + esc(value) + '</span>';
      return '<td class="matrix-' + status + '" data-matrix-dungeon="' + id + '" title="' + esc(label) + '">' +
        cellContent + '<span class="matrix-visually-hidden">' + esc(label) + '</span></td>';
    }).join("");
    return `<tr ${sortData(sortKeys)}>${totalCell}<th class="matrix-character" scope="row">${memberLink(character, true)}${character.level == null ? "" : `<small>Level ${esc(character.level)}</small>`}</th>${cellHtml}</tr>`;
  }).join("");

  const tools = `<div class="matrix-toolbar">
    <label for="matrix-dungeon-search">Filter dungeon columns
      <input id="matrix-dungeon-search" type="search" placeholder="Dungeon or wing name" autocomplete="off" data-matrix-search>
    </label>
    <ul class="matrix-legend" aria-label="Completion key">
      <li class="matrix-complete"><span aria-hidden="true">✓</span> All complete</li>
      <li class="matrix-incomplete"><span aria-hidden="true">×</span> Incomplete</li>
      <li class="matrix-unknown"><span aria-hidden="true">—</span> No history or quest index</li>
      <li class="matrix-level-locked">Level locked</li>
      <li class="matrix-not-applicable">N/A</li>
    </ul>
  </div>`;
  const body = `<div class="matrix-scroll" data-matrix-scroll role="region" tabindex="0" aria-label="Scrollable dungeon quest matrix">
    <table class="dungeon-matrix">
      <caption class="matrix-visually-hidden">Dungeon quest and required prerequisite completion by guild character</caption>
      <thead><tr>${matrixHeader("Quests", "completion", "desc", 'class="matrix-total"')}${matrixHeader("Character", "name", "asc", 'class="matrix-character"')}${headings}</tr></thead>
      <tbody data-sort-list="dungeon-matrix" data-sort-default="completion:desc">${rows}</tbody>
    </table>
  </div>
  <p class="empty" data-matrix-empty role="status" hidden>No matching dungeons.</p>
  <p class="panel-note">Quests shows completed / level-eligible dungeon objectives plus all required prerequisite steps, including outdoor and other-dungeon quests. Only one qualifying route counts for alternative prerequisites. Optional lead-ins, unrelated follow-ups and handoffs do not count. Shared quests count once in the character total; a shared quest's completion flag applies to each relevant wing.</p>`;
  return collapsibleSection(title, "Scroll to compare dungeons and select a column heading to sort.", body, true, tools);
}

function questProgressLines(quests) {
  if (!quests.length) return empty("No level-eligible objectives for the current roster.");
  return quests.map((quest, index) => {
    const activeNames = quest.active.map(member => memberLink(member, true)).join(", ") || "None active in the latest snapshots";
    const complete = quest.completedMembers.length;
    const incomplete = quest.incompleteMembers.length;
    const unknown = quest.unknownMembers.length;
    const completion = quest.checked
      ? `<div class="quest-status-counts"><span class="status-tag status-cleared">${complete} completed</span><span class="status-tag status-partial">${incomplete} not completed</span>${unknown ? `<span class="status-tag">${unknown} untracked</span>` : ""}</div>`
      : '<span class="status-tag">Quest history unavailable</span>';
    const characterGroup = (title, list, statusClass) => `<section class="quest-character-group"><strong class="status-tag ${statusClass}">${title} · ${list.length}</strong><p>${list.map(member => memberLink(member, true)).join(", ") || "None"}</p></section>`;
    const details = quest.checked || unknown ? `<details class="quest-character-status"><summary>View characters</summary><div class="quest-status-groups">
      ${characterGroup("Completed", quest.completedMembers, "status-cleared")}
      ${characterGroup("Not completed", quest.incompleteMembers, "status-partial")}
      ${unknown ? characterGroup("No snapshot", quest.unknownMembers, "") : ""}
      </div></details>` : "";
    return `<div class="dungeon-quest line" ${sortData({ name: quest.name, id: quest.id, active: quest.active.length, completed: complete, index })}>
      <div class="dungeon-quest-main"><strong>${wowheadQuest(quest)}</strong><small>${esc(quest.readinessRole ?? questKindLabels[quest.kind] ?? "Quest-chain step")}${quest.minLevel ? " · Level " + quest.minLevel + "+" : ""}</small>${quest.note ? `<small>${esc(quest.note)}</small>` : ""}<small><b>Active:</b> ${activeNames}</small>${completion}${details}</div>
    </div>`;
  }).join("");
}

function dungeonCard(row, priority, section) {
  const { dungeon } = row;
  const target = `${section}-${dungeon.id}`;
  const activeLabel = row.active ? `${row.active} active quest ${row.active === 1 ? "match" : "matches"}` : "No active quest matches";
  const guideLink = row.guide ? `<a class="link" href="${esc(row.guide.guideUrl)}" target="_blank" rel="noopener">Dungeon guide</a>` : "";
  const order = [
    ["index:asc", "Quest index order"], ...questOrder,
    ["active:desc", "Most active characters"], ["active:asc", "Fewest active characters"],
    ["completed:desc", "Most completed"], ["completed:asc", "Least completed"]
  ];
  return `<details class="panel planner-details dungeon-plan-card" data-dungeon-card data-dungeon-name="${esc(dungeon.name.toLowerCase())}"
    ${sortData({ name: dungeon.name, priority, shared: row.shared, active: row.active, range: row.inRange, level: row.minLevel })}
    ${priority === 0 && section === "recommended" ? "open" : ""}>
    <summary class="dungeon-card-summary"><span><strong>${esc(dungeon.name)}</strong><span class="subtle">Levels ${esc(dungeon.levels)} · ${row.inRange} in range · ${esc(activeLabel)}</span></span></summary>
    <div class="dungeon-card-content">
      <p class="panel-note"><strong>In suggested level range</strong> · ${row.inRangeMembers.map(member => memberLink(member, true)).join(", ") || "No characters"}</p>
      ${row.quests.length > 1 ? `<div class="planner-section-tools">${sortSelect(target, order, `${dungeon.name} quests`)}</div>` : ""}
      <h3>Dungeon objectives</h3>
      <div class="dungeon-quest-list" data-sort-list="${target}">${questProgressLines(row.quests)}</div>
      ${row.prerequisiteQuests.length ? `<details class="planner-details"><summary><strong>Required prerequisites</strong><span class="subtle">${row.prerequisiteQuests.length} · counted in matrix</span></summary>${row.prerequisiteQuests.length > 1 ? `<div class="planner-section-tools">${sortSelect(target + "-prerequisites", order, `${dungeon.name} prerequisites`)}</div>` : ""}<div class="dungeon-quest-list" data-sort-list="${target}-prerequisites">${questProgressLines(row.prerequisiteQuests)}</div></details>` : ""}
      ${row.relatedQuests.length ? `<details class="planner-details"><summary><strong>Other quest-chain steps & optional quests</strong><span class="subtle">${row.relatedQuests.length} · not counted</span></summary>${row.relatedQuests.length > 1 ? `<div class="planner-section-tools">${sortSelect(target + "-related", order, `${dungeon.name} related quests`)}</div>` : ""}<div class="dungeon-quest-list" data-sort-list="${target}-related">${questProgressLines(row.relatedQuests)}</div></details>` : ""}
      ${guideLink ? `<p class="panel-note">${guideLink}</p>` : ""}
    </div>
  </details>`;
}

function characterQuestSection(characters, plan) {
  const order = [
    ["name:asc", "Character (A–Z)"], ["name:desc", "Character (Z–A)"],
    ["level:desc", "Highest level"], ["level:asc", "Lowest level"],
    ["quests:desc", "Most active quests"], ["quests:asc", "Fewest active quests"]
  ];
  const rows = characters.map(character => {
    const activeIds = questIdSet(character.activeQuestIds);
    const groups = character.activeAvailable ? plan.map(({ dungeon, quests }) => ({
      dungeon, quests: quests.filter(quest => activeIds.has(Number(quest.id)) &&
        questAvailableToCharacter(quest.id, character))
    })).filter(group => group.quests.length) : [];
    const count = new Set(groups.flatMap(group => group.quests.map(quest => quest.id))).size;
    const status = character.activeAvailable
      ? (count ? `${count} active dungeon ${count === 1 ? "quest" : "quests"}` : "No indexed dungeon quests active")
      : "Active quest log unavailable";
    const links = groups.length ? `<ul class="character-quest-groups">${groups.map(({ dungeon, quests }) =>
      `<li><strong>${esc(dungeon.name)}</strong><span>${quests.map(wowheadQuest).join(", ")}</span></li>`).join("")}</ul>` : "";
    return `<div class="character-quest-row line" ${sortData({ name: character.name, level: character.level, quests: character.activeAvailable ? count : null })}>
      <div><strong>${memberLink(character, true)}</strong>${character.level != null ? `<span class="subtle"> · Level ${esc(character.level)}</span>` : ""}</div>
      ${links ? `<details class="quest-character-status"><summary>${esc(status)}</summary>${links}</details>` : `<p class="subtle">${esc(status)}</p>`}
    </div>`;
  }).join("");
  return collapsibleSection("Active dungeon quests by character", "See which indexed dungeon quests each character has picked up. Character links open the full quest log.",
    `<div data-sort-list="character-quests">${rows || empty("No characters on the roster.")}</div>`, true,
    characters.length ? `<div class="planner-section-tools">${sortSelect("character-quests", order, "characters by active dungeon quests")}</div>` : "");
}

// Prefer the actual suggested level range over lower-level dungeons with
// many easy quests. Within the range, favor active objectives and shared runs.
export function personalizedDungeonRecommendation(character, plan) {
  const level = character.level == null || character.level === "" || !Number.isFinite(Number(character.level))
    ? null : Number(character.level);
  return plan.map((row, index) => {
    const prep = dungeonPreparation(row.guide, character);
    if (!prep.unfinished.length || !prep.remainingObjectives.length) return null;
    const [min, max] = row.dungeon.levels.split(/[–-]/).map(Number);
    const inRange = level !== null && level >= min && level <= max;
    const distance = level === null ? 0 : Math.max(min - level, level - max, 0);
    const activeCount = prep.remainingObjectives.filter(step => step.isActive).length;
    const sharedActive = row.quests.filter(quest => prep.unfinished.some(entry => entry.id === quest.id) &&
      quest.active.some(member => member.id !== character.id)).length;
    return { row, prep, level, inRange, distance, belowRange: level !== null && level < min, activeCount, sharedActive, index };
  }).filter(Boolean).sort((left, right) =>
    Number(right.inRange) - Number(left.inRange) ||
    left.distance - right.distance ||
    right.activeCount - left.activeCount ||
    right.sharedActive - left.sharedActive ||
    right.prep.readyObjectives.length - left.prep.readyObjectives.length ||
    left.prep.prepRemaining - right.prep.prepRemaining ||
    left.index - right.index
  )[0] ?? null;
}

function personalizedTaskResult(character, plan) {
  const recommendation = personalizedDungeonRecommendation(character, plan);
  const prefix = '<div class="task-list-result" data-personalized-task-list-for="' + esc(character.id ?? character.slug) + '" hidden>';
  if (!recommendation) {
    return prefix + empty(character.completedAvailable
      ? "All currently level-eligible dungeon objectives are complete for this character. Higher-level and optional quests may remain."
      : "No dungeon quest recommendations are available from the current roster data.") + '</div>';
  }
  const { row, prep, level, inRange, belowRange, activeCount, sharedActive } = recommendation;
  const reasons = [
    inRange ? `Level ${level} is in the suggested range` : `Suggested levels ${row.dungeon.levels}`,
    activeCount ? `${activeCount} dungeon objective(s) already active` : "",
    sharedActive ? `${sharedActive} quest(s) also active for guild members` : ""
  ].filter(Boolean);
  const status = !prep.hasCompletion ? "Completion history unavailable — verify quest status in game." :
    prep.prepRemaining ? `${prep.prepRemaining} required preparation step(s) remaining before all dungeon quests can be unlocked.` :
      "No outstanding external prerequisites for the remaining objectives. Pick up available quests before entering.";
  const renderStep = ({ quest, objective, locations, isActive, before, levelLocked, blocked, action }) => {
    const badgeClass = isActive ? "status-partial" : blocked || levelLocked ? "status-series-wait" : "status-partial";
    const description = objective ? (quest.kind === "origin" ? "Dungeon quest starter" : "Dungeon objective") :
      "Required prerequisite" + (locations.length ? " · " + locations.join(" / ") : "");
    return `<li data-task-quest-id="${quest.id}"><span class="status-tag ${badgeClass}">${esc(action)}</span>${wowheadQuest(quest)}
      <small>${esc(description)} · counted in matrix</small>
      ${before.length ? `<small>After ${before.map(wowheadQuest).join(" and ")}</small>` : ""}
      ${quest.note ? `<small>${esc(quest.note)}</small>` : ""}</li>`;
  };
  const group = (name, steps) => steps.length ? `<section class="task-series-group"><h4>${esc(name)}</h4><ol class="task-list-steps" role="list">${steps.map(renderStep).join("")}</ol></section>` : "";
  const next = prep.steps.filter(step => !step.blocked && !step.levelLocked);
  const later = prep.steps.filter(step => step.blocked || step.levelLocked);
  const guide = row.guide?.guideUrl ? `<a class="link" href="${esc(row.guide.guideUrl)}" target="_blank" rel="noopener">Dungeon guide</a>` : "";
  const detailLink = `<a class="link" href="/character/${encodeURIComponent(character.slug ?? character.id)}/progress?dungeon=${encodeURIComponent(row.dungeon.id)}" data-nav>Full quest progression</a>`;
  return prefix + `<h3>${belowRange ? "Prepare for: " : "Recommended next dungeon: "}${esc(row.dungeon.name)}</h3>
    <p class="panel-note">${esc(reasons.join(" · "))} · ${prep.remainingObjectives.length} ${prep.hasCompletion ? "unfinished" : "to review"} dungeon objective(s).</p>
    <p class="panel-note">${esc(status)} ${guide} · ${detailLink}</p>
    ${belowRange ? '<p class="panel-note">Below the suggested dungeon level; work on available preparation while leveling.</p>' : ""}
    ${!prep.hasActive ? '<p class="panel-note">Active quest log unavailable — check pickup status in game.</p>' : ""}
    ${group("Complete these prerequisites next", next.filter(step => !step.objective))}
    ${group("Pick up or continue these dungeon quests", next.filter(step => step.objective))}
    ${group("Then follow the remaining quest chain in order", later)}
    <p class="panel-note">An active or completed later quest no longer needs its earlier steps for pickup. Matrix totals are based on recorded quest completion history.</p></div>`;
}

function personalizedTaskListSection(characters, plan) {
  const roster = [...characters].sort((left, right) => String(left.name).localeCompare(String(right.name)));
  const options = roster.map(character =>
    `<option value="${esc(character.id ?? character.slug)}">${esc(character.name)}${character.level != null ? ` · Level ${esc(character.level)}` : ""}</option>`
  ).join("");
  const results = roster.map(character => personalizedTaskResult(character, plan)).join("");
  const inner = `<div class="task-list-selector">
      <label for="planner-task-character">Select a character from the guild roster</label>
      <select id="planner-task-character" data-task-list-character>
        <option value="">Choose a character</option>${options}
      </select>
    </div>
    <div class="task-list-results" aria-live="polite">${results}</div>`;
  return collapsibleSection("Personalized Task List", "Choose a character to see their recommended next dungeon, required preparation and remaining quest chain in order.", inner);
}

function dungeonPlanner(data) {
  const plan = buildDungeonPlan(data);
  const characters = data.characters ?? [];
  const available = characters.filter(character => character.activeAvailable || character.completedAvailable).length;
  const recommended = plan.slice(0, 5);
  const checked = data.checkedAt ? `Armory checked ${timeFormat.format(new Date(data.checkedAt))}` : "";
  const introText = available ? `${available} of ${characters.length} characters have quest snapshots. Open a dungeon to see active quests, completion, and who’s in level range.` : "Armory quest logs are unavailable. You can still use the dungeon guides and level ranges.";
  const dungeonSort = [
    ["priority:asc", "Recommended"], ["name:asc", "Dungeon (A–Z)"], ["name:desc", "Dungeon (Z–A)"],
    ["level:asc", "Lowest level range"], ["level:desc", "Highest level range"],
    ["shared:desc", "Most shared quests"], ["shared:asc", "Fewest shared quests"],
    ["active:desc", "Most active quests"], ["active:asc", "Fewest active quests"],
    ["range:desc", "Most characters in range"], ["range:asc", "Fewest characters in range"]
  ];
  const recommendedRuns = recommended.map((row, index) => dungeonCard(row, index, "recommended")).join("") || empty("No dungeons are indexed.");
  const allRuns = plan.map((row, index) => dungeonCard(row, index, "catalog")).join("");
  const controls = `<div class="planner-filter"><label for="dungeon-search">Find a dungeon</label><input id="dungeon-search" type="search" placeholder="Search by dungeon name" data-dungeon-search autocomplete="off">${sortSelect("all-dungeons", dungeonSort, "all dungeons")}</div>`;
  return `<div class="dungeon-planner" data-planning>
    <p class="notice" role="status">${esc(introText)}</p>
    ${dungeonMatrix(characters)}
    ${personalizedTaskListSection(characters, plan)}
    ${characterQuestSection(characters, plan)}
    ${collapsibleSection("Recommended next runs", checked, `<div class="dungeon-index" data-sort-list="recommended-dungeons">${recommendedRuns}</div>`, true,
      `<div class="planner-section-tools">${sortSelect("recommended-dungeons", dungeonSort, "recommended dungeons")}</div>`)}
    ${collapsibleSection("All Forever dungeons", "Search guides and quest progress.", `<div class="dungeon-index" data-sort-list="all-dungeons">${allRuns}</div>
      <p class="empty" data-dungeon-empty hidden>No matching dungeons.</p>
      <p class="panel-note"><a href="https://www.wowhead.com/forever/guide/dungeons/every-dungeon-quest-location" target="_blank" rel="noopener">Full Wowhead Forever dungeon quest index</a> · Quest availability can depend on faction and character progress.</p>`, false, controls)}
  </div>`;
}

function eligibleQuestHistory(progress, character) {
  if (!progress || !character) return undefined;
  const eligible = log => log && ({
    ...log,
    quests: (log.quests ?? []).filter(quest => questAvailableToCharacter(quest.id, character))
  });
  return { ...progress, active: eligible(progress.active), completed: eligible(progress.completed) };
}

export function planningPage(view, data, character, status) {
  const titles = { character: character?.name ?? "Character unavailable", planner: "Dungeon planner" };
  const subtitles = { character: character ? `Level ${character.level} · ${character.className}` : "This character is unavailable.", planner: "Choose the next dungeon using shared quests, character levels, and completion progress." };
  const entries = data.entries ?? [];
  const progress = eligibleQuestHistory(data.progress, character);
  let body;
  if (view === "character") {
    const selectedDungeonId = new URLSearchParams(location.search).get("dungeon");
    body = character ? profileTabs(character, true) +
      characterDungeonQuestSection(character, progress, selectedDungeonId) + availableQuests(progress) +
      dungeonChecklist(character, entries, progress, data.writable, data.logs) +
      unlockChecklist(character, entries, progress, data.writable) : "";
  } else if (view === "planner") {
    body = dungeonPlanner(data);
  }
  return {
    title: `${titles[view]}${view === "character" ? " Progress" : ""} | Warfare`,
    result: intro(titles[view], subtitles[view], { back: view === "character" }) + (view === "planner"
      ? `<div class="frame content">${status ? `<p class="notice" role="status">${esc(status)}</p>` : ""}${body}</div>`
      : `<div class="frame content planner-grid" data-planning>
        ${status ? `<p class="notice" role="status">${esc(status)}</p>` : ""}${body}
        <dialog aria-labelledby="planner-dialog-title" data-planner-dialog></dialog>
        </div>`),
    completed: progress?.completed?.quests ?? []
  };
}

function labels(payload) {
  const p = payload;
  if (p.action === "dungeon") return {
    title: `Record ${p.name}`, fields: `<label>Status <select name="progress">${Object.entries(dungeonStatus).map(([value, label]) => `<option value="${value}">${label}</option>`).join("")}</select></label>
      <label>Notes (optional) <input name="note" maxlength="200" placeholder="Bosses defeated or run details"></label>
      <label>Warcraft Logs report (optional) <input type="url" name="log" maxlength="300"></label>`,
    importButton: p.canImport
  };
  if (p.action === "unlock") return { title: p.done ? "Mark unlock step done" : "Reopen unlock step", description: p.name };
}

function openPlanningDialog(dialog, payload, members, onSaved) {
  const view = labels(payload);
  const member = members.find(member => member.slug === payload.character);
  const memberField = member ? `<p class="subtle">Character · ${esc(member.name)}</p>` : '<p class="subtle">Character unavailable in the current roster.</p>';
  const confirmLabel = "Save";
  dialog.innerHTML = `<form>
    <h2 id="planner-dialog-title" class="section-title">${esc(view.title)}</h2>
    ${view.description ? `<p class="subtle">${esc(view.description)}</p>` : ""}
    ${memberField}${view.fields ?? ""}
    <p class="form-status" role="status"></p>
    <div class="actions"><button type="submit" class="button primary">${confirmLabel}</button>
      ${view.importButton ? '<button type="submit" class="button" value="import-log">Import logged kills</button>' : ""}
      <button type="button" class="button" data-close-planning>Back</button></div>
    </form>`;
  const form = dialog.querySelector("form");
  for (const element of form.elements) {
    if (element.name && typeof payload[element.name] === "string") {
      element.value = payload[element.name];
    }
  }
  const dismiss = dialog.querySelector("[data-close-planning]");
  dismiss.addEventListener("click", () => dialog.close());
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(form));
    const data = { ...payload, ...fields };
    if (event.submitter?.value === "import-log") data.action = "import-log";
    const feedback = form.querySelector(".form-status");
    const buttons = [...form.querySelectorAll('button[type="submit"]')];
    buttons.forEach(button => { button.disabled = true; });
    feedback.textContent = "Saving…";
    try {
      const res = await fetch("/api/planning", { method: "POST", headers: {
        "Content-Type": "application/json"
      }, body: JSON.stringify(data) });
      const result = await res.json();
      if (!res.ok) throw Error(result.error ?? "This update could not be saved.");
      dialog.close();
      onSaved(result.message || "Saved.");
    } catch (error) {
      if (error instanceof TypeError && data.action !== "import-log") {
        try {
          queueMutation(data);
          dialog.close();
          onSaved("Saved on this device. It will sync when Warfare is back online.");
        } catch (queueError) {
          feedback.textContent = queueError.message;
        }
      } else {
        feedback.textContent = error.message;
      }
    } finally {
      buttons.forEach(button => { button.disabled = false; });
    }
  });
  dialog.showModal();
}

export function bindPlanning(main, members, onSaved, completed) {
  const root = main.querySelector("[data-planning]");
  const dialog = root.querySelector("[data-planner-dialog]");
  if (dialog) root.addEventListener("click", event => {
    const button = event.target.closest("[data-planning-action]");
    if (button) openPlanningDialog(dialog, JSON.parse(button.dataset.planningAction), members, onSaved);
  });
  const selectedDungeonDetails = root.querySelector("[data-selected-dungeon-quest]");
  if (selectedDungeonDetails) requestAnimationFrame(() => selectedDungeonDetails.scrollIntoView({ block: "start" }));
  const taskCharacter = root.querySelector("[data-task-list-character]");
  if (taskCharacter) {
    const taskLists = [...root.querySelectorAll("[data-personalized-task-list-for]")];
    taskCharacter.addEventListener("change", event => {
      const selectedCharacter = event.currentTarget.value;
      for (const taskList of taskLists) {
        taskList.hidden = taskList.dataset.personalizedTaskListFor !== selectedCharacter;
      }
    });
  }
  const matrixSearch = root.querySelector("[data-matrix-search]");
  if (matrixSearch) {
    const viewport = root.querySelector("[data-matrix-scroll]");
    const headings = [...viewport.querySelectorAll("thead [data-matrix-dungeon]")];
    const cells = [...viewport.querySelectorAll("[data-matrix-dungeon]")];
    const noMatches = root.querySelector("[data-matrix-empty]");
    const filter = () => {
      const query = matrixSearch.value.trim().toLowerCase();
      const matching = new Set(headings.filter(cell => cell.dataset.dungeonName.includes(query))
        .map(cell => cell.dataset.matrixDungeon));
      for (const cell of cells) cell.hidden = !matching.has(cell.dataset.matrixDungeon);
      viewport.hidden = !matching.size;
      noMatches.hidden = Boolean(matching.size);
      viewport.scrollLeft = 0;
    };
    matrixSearch.addEventListener("input", filter);
    if (matrixSearch.value) filter();
  }
  root.querySelector("[data-dungeon-search]")?.addEventListener("input", event => {
    const query = event.currentTarget.value.trim().toLowerCase();
    let matches = 0;
    for (const card of root.querySelectorAll('[data-sort-list="all-dungeons"] > [data-dungeon-card]')) {
      card.hidden = !card.dataset.dungeonName.includes(query);
      if (!card.hidden) matches++;
    }
    root.querySelector("[data-dungeon-empty]").hidden = matches > 0;
  });
  const completedQuery = root.querySelector("[data-completed-query]");
  if (completedQuery) {
    const target = root.querySelector("[data-completed-results]");
    const completedSort = root.querySelector('[data-sort-target="completed-quests"]');
    const more = root.querySelector("[data-completed-more]");
    const count = root.querySelector("[data-completed-count]");
    let limit = 40;
    const update = () => {
      const query = completedQuery.value.trim().toLowerCase();
      const result = completed.filter(quest => quest.name.toLowerCase().includes(query) || String(quest.id).includes(query));
      result.sort((left, right) => sortCompare(completedSort.value, left, right));
      const visible = result.slice(0, limit);
      count.textContent = `Showing ${visible.length} of ${result.length}`;
      target.innerHTML = visible.length ? questList(visible) : empty("No matching quests.");
      more.innerHTML = result.length > limit ? '<p class="panel-note"><button type="button" class="button quiet" data-more-completed>Show more</button></p>' : "";
    };
    const reset = () => {
      limit = 40;
      update();
      target.scrollTop = 0;
    };
    completedQuery.addEventListener("input", reset);
    completedSort.addEventListener("change", reset);
    more.addEventListener("click", event => {
      if (!event.target.closest("[data-more-completed]")) return;
      limit += 40;
      update();
      (more.querySelector("button") ?? target).focus();
    });
    update();
  }
}
