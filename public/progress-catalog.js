// Horde dungeon names and unlock chains are cross-checked against
// Blizzard's Forever dungeon guide and the sources linked from the Progress page.
// Alliance-only dungeons are excluded from the shared Horde catalog.
export const dungeons = [
  ["hall-of-thanes", "Hall of Thanes", "13–18"], ["ragefire-chasm", "Ragefire Chasm", "13–18"],
  ["ruins-of-lordaeron", "Ruins of Lordaeron", "15–20"], ["wailing-caverns", "Wailing Caverns", "15–25"],
  ["shadowfang-keep", "Shadowfang Keep", "22–30"],
  ["excavation-site", "Excavation Site", "24–29"],
  ["blackfathom-deeps", "Blackfathom Deeps", "24–32"], ["city-of-dalaran", "City of Dalaran", "28–33"],
  ["scarlet-graveyard", "Scarlet Monastery: Graveyard", "28–45"], ["scarlet-library", "Scarlet Monastery: Library", "28–45"],
  ["scarlet-armory", "Scarlet Monastery: Armory", "28–45"], ["scarlet-cathedral", "Scarlet Monastery: Cathedral", "28–45"],
  ["gnomeregan", "Gnomeregan", "29–38"], ["razorfen-kraul", "Razorfen Kraul", "30–40"],
  ["drowned-city", "The Drowned City", "35–40"], ["kroldok-stronghold", "Krol'dok Stronghold", "40–45"],
  ["razorfen-downs", "Razorfen Downs", "40–50"], ["uldaman", "Uldaman", "42–52"],
  ["zulfarrak", "Zul'Farrak", "44–54"], ["maraudon", "Maraudon", "45–57"],
  ["alcaz-prison", "Alcaz Prison", "48–53"], ["sunken-temple", "Sunken Temple", "50–60"],
  ["blackrock-depths", "Blackrock Depths", "52–60"], ["blackmaw-hold", "Blackmaw Hold", "55–60"],
  ["lower-blackrock-spire", "Lower Blackrock Spire", "55–60"], ["shapers-terrace", "Shaper's Terrace", "58–60"],
  ["upper-blackrock-spire", "Upper Blackrock Spire", "58–60"], ["scholomance", "Scholomance", "58–60"],
  ["stratholme-live", "Stratholme: Live", "58–60"], ["stratholme-undead", "Stratholme: Undead", "58–60"],
  ["dire-maul-east", "Dire Maul: East", "58–60"], ["dire-maul-west", "Dire Maul: West", "58–60"],
  ["dire-maul-north", "Dire Maul: North", "58–60"]
].map(([id, name, levels]) => ({ id, name, levels }));

export const unlocks = [
  ["dalaran-horde", "City of Dalaran", "Dalaran Sewer Key", [
    "Prison Break-In", "Key to the City", "Dalaran Patrols", "Blood in the Streets", "Heart of Disruption", "Shrewd Negotiations"
  ]],
  ["onyxia-horde", "Onyxia’s Lair", "Drakefire Amulet", [
    "Blood and Thunder", "Warlord's Command", "Eitrigg's Wisdom", "For The Horde!", "What the Wind Carries",
    "The Champion of the Horde", "The Testament of Rexxar", "Oculus Illusions", "Emberstrife",
    "The Test of Skulls, Scryer", "The Test of Skulls, Somnus", "The Test of Skulls, Chronalis", "The Test of Skulls, Axtroz",
    "Ascension...", "Blood of the Black Dragon Champion"
  ]],
  ["upper-blackrock-spire", "Upper Blackrock Spire", "Seal of Ascension", ["Seal of Ascension (collect the gems)", "Seal of Ascension (forge the seal)"]],
  ["scholomance-horde", "Scholomance", "Skeleton Key", [
    "A Call to Arms: The Plaguelands!", "Scholomance", "Skeletal Fragments", "Mold Rhymes With...",
    "Fire Plume Forged", "Araj's Scarab", "The Key to Scholomance"
  ]],
  ["maraudon", "Maraudon shortcut", "Scepter of Celebras", ["Legends of Maraudon", "The Scepter of Celebras"]],
  ["blackrock-depths", "Blackrock Depths doors", "Shadowforge Key", ["Dark Iron Legacy"]],
  ["molten-core", "Molten Core", "Attunement to the Core", ["Attunement to the Core"]],
  ["blackwing-lair", "Blackwing Lair", "Orb of Command", ["Blackhand's Command"]]
].map(([id, name, reward, steps]) => ({ id, name, reward, steps: steps.map((name, index) => ({ id: `${id}-${index + 1}`, name })) }));

export const dungeonById = new Map(dungeons.map(dungeon => [dungeon.id, dungeon]));
export const unlockStepIds = new Set(unlocks.flatMap(unlock => unlock.steps.map(step => step.id)));

// A full clear must come from a recorded dungeon result, never quest completion.
export function dungeonClearProgress(entries = [], encounters = []) {
  const statuses = new Map(entries.filter(entry => entry.kind === "dungeon").map(entry => [entry.entry_key, entry.data]));
  const logEntries = new Map(entries.filter(entry => entry.kind === "dungeon-log").map(entry => [entry.entry_key, entry.data]));
  const statusRank = { none: 0, partial: 1, cleared: 2 };
  const fromArmory = new Map();
  for (const entry of encounters) {
    const name = entry.name?.toLowerCase();
    if (name && (statusRank[entry.status] ?? 0) > (statusRank[fromArmory.get(name)] ?? 0)) {
      fromArmory.set(name, entry.status);
    }
  }
  return dungeons.map(dungeon => {
    const record = statuses.get(dungeon.id) ?? {};
    const imported = logEntries.get(dungeon.id) ?? {};
    const observed = fromArmory.get(dungeon.name.toLowerCase());
    const results = [record.status, imported.status, observed];
    const status = results.includes("cleared") ? "cleared" : results.includes("partial") ? "partial" : "none";
    return { dungeon, record, imported, observed, status };
  });
}
