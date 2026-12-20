// Horde questing recommendations for Forever (reviewed December 2026).
// These are practical visit windows, not hard requirements or measured XP rates.
// Sources: Blizzard's Forever zone announcements, Wowhead's Forever zone guides,
// Mobalytics' Horde route (Dec 8, 2026), and ONN's Horde hub guide (Dec 16, 2026).
// The legacy zones use Classic-based hub/range guidance where Forever differs or
// an official per-zone range is not published. See the visible sources on the page.
export const levelingSources = [
  ["Blizzard · Forever zones", "https://worldofwarcraft.blizzard.com/en-us/news/24315820"],
  ["Mobalytics · Horde leveling", "https://mobalytics.gg/wow-forever/guides/horde-leveling-guide"],
  ["Wowhead · New zones", "https://www.wowhead.com/forever/guide/zones-maps-locations-rewards"],
  ["Wowhead · Riverglades guide", "https://www.wowhead.com/forever/guide/riverglades-zone-overview"],
  ["ONN · Horde quest hubs", "https://www.oraclenewsnetwork.com/guides/horde-leveling-30-60"]
];

const zone = (name, min, max, region, hub, note, guide, dungeonIds = []) => ({
  name, min, max, region, hub, note, url: typeof guide === "number" ? `https://www.wowhead.com/forever/zone=${guide}` : guide, dungeonIds
});

export const zones = {
  durotar: zone("Durotar", 1, 11, "Kalimdor", "Valley of Trials → Sen'jin Village → Razor Hill", "Follow the Orc and Troll starting chains, then finish the Razor Hill quests before heading west.", 14),
  mulgore: zone("Mulgore", 1, 11, "Kalimdor", "Camp Narache → Bloodhoof Village", "Complete the Tauren starting chains around the village before traveling to the Barrens.", 215),
  tirisfal: zone("Tirisfal Glades", 1, 11, "Eastern Kingdoms", "Deathknell → Brill", "Work outward from Deathknell and collect the Brill quest clusters.", 85),
  zephras: zone("Zephras Isle", 1, 12, "Skyborne starting zone", "Starting chain → Valanaar", "Follow the Windshaper starting story; take the Horde skyboat toward Thunder Bluff once finished.", "https://www.wowhead.com/forever/guide/zephras-isle-zone-overview"),
  barrens: zone("The Barrens", 10, 25, "Kalimdor", "The Crossroads → Ratchet → Camp Taurajo", "Collect several nearby objectives at each hub. Move south as the northern quests become easy.", 17, ["wailing-caverns", "razorfen-kraul"]),
  silverpine: zone("Silverpine Forest", 10, 20, "Eastern Kingdoms", "The Sepulcher", "A natural continuation from Brill; cluster the quests around the Sepulcher before pushing south.", 130, ["shadowfang-keep"]),
  stonetalon: zone("Stonetalon Mountains", 16, 28, "Kalimdor", "Sun Rock Retreat", "Use the Horde flight path to complete the surrounding objectives in batches.", 406),
  hillsbrad: zone("Hillsbrad Foothills", 22, 32, "Eastern Kingdoms", "Tarren Mill", "Take the local quest chains, especially if you are already questing in Silverpine.", 267, ["shadowfang-keep", "city-of-dalaran"]),
  ashenvale: zone("Ashenvale", 20, 30, "Kalimdor", "Splintertree Post → Zoram'gar Outpost", "Work one hub at a time to avoid long trips across the forest.", 331, ["blackfathom-deeps"]),
  needles: zone("Thousand Needles", 25, 35, "Kalimdor", "Freewind Post → Shimmering Flats", "Finish the Freewind tasks, then stack the raceway's collection and kill objectives together.", 400, ["razorfen-kraul"]),
  arathi: zone("Arathi Highlands", 30, 36, "Eastern Kingdoms", "Hammerfall", "Group the nearby outdoor quests; save lengthy or elite objectives for guildmates.", 45),
  desolace: zone("Desolace", 30, 40, "Kalimdor", "Ghost Walker Post → Shadowprey Village", "Complete the local centaur chains; they also offer a natural path toward Shen'dralas.", 405, ["maraudon"]),
  stv: zone("Stranglethorn Vale", 33, 45, "Eastern Kingdoms", "Grom'gol Base Camp → Booty Bay", "Combine hunting and troll objectives in the north before moving to the southern quests. Expect contested travel.", 33, ["drowned-city"]),
  dustwallow: zone("Dustwallow Marsh", 35, 44, "Kalimdor", "Brackenwall Village", "A useful detour from the Barrens when nearby quests run low. Avoid the tougher elite objectives while solo.", 15, ["alcaz-prison"]),
  badlands: zone("Badlands", 36, 45, "Eastern Kingdoms", "Kargath", "A compact bridge into the low 40s with Uldaman preparation and goblin quest hubs.", 3, ["uldaman"]),
  riverglades: zone("Riverglades", 38, 44, "Eastern Kingdoms", "Rog'mar → Powderfuse Port", "Prioritize the local story at about level 40. Its quest clusters unlock several Krol'dok objectives; take the boat from Steamwheedle Port or enter via Badlands.", 16591, ["kroldok-stronghold"]),
  shendralas: zone("Shen'dralas", 40, 46, "Kalimdor", "Desolace → Valley of Bones", "Follow the Desolace centaur prerequisites into this new area. A worthwhile alternative if you have already finished Riverglades.", 16651, ["razorfen-downs", "maraudon"]),
  tanaris: zone("Tanaris", 43, 50, "Kalimdor", "Gadgetzan → Steamwheedle Port", "Bundle desert collection and kill quests with Zul'Farrak preparation. The nearby boat connects to Riverglades.", 440, ["zulfarrak"]),
  feralas: zone("Feralas", 42, 50, "Kalimdor", "Camp Mojache", "Pick up the overlapping outdoor objectives around the Horde camp and work outward in loops.", 357, ["maraudon"]),
  hinterlands: zone("The Hinterlands", 46, 51, "Eastern Kingdoms", "Revantusk Village", "Collect the village's kill quests in batches. Bring guildmates for Jintha'alor elites.", 47),
  searing: zone("Searing Gorge", 47, 52, "Eastern Kingdoms", "Thorium Point", "Complete multiple objectives in the same mining areas; a useful short stop between dungeon runs.", 51, ["blackrock-depths"]),
  swamp: zone("Swamp of Sorrows", 42, 50, "Eastern Kingdoms", "Stonard", "Work the local Horde chains and prepare for Sunken Temple later.", 8, ["sunken-temple"]),
  ungoro: zone("Un'Goro Crater", 50, 55, "Kalimdor", "Marshal's Refuge", "Pick up quests and crystal objectives before circling the crater, returning with several completed objectives at once.", 490, ["shapers-terrace"]),
  felwood: zone("Felwood", 50, 56, "Kalimdor", "Bloodvenom Post → Timbermaw Hold approach", "Combine corruption and collection quests, then build toward the route into Winterspring.", 361),
  burning: zone("Burning Steppes", 52, 58, "Eastern Kingdoms", "Flame Crest", "Collect local quests and prepare Blackrock Mountain objectives while nearby.", 46, ["blackrock-depths", "lower-blackrock-spire"]),
  western: zone("Western Plaguelands", 53, 58, "Eastern Kingdoms", "The Bulwark", "Start with the Horde chains at the Tirisfal border and work through the farm objectives before heading east.", 28, ["scholomance"]),
  eastern: zone("Eastern Plaguelands", 55, 60, "Eastern Kingdoms", "Light's Hope Chapel", "Combine outdoor Scourge objectives with Stratholme preparation and Argent Dawn progression.", 139, ["stratholme-live", "stratholme-undead"]),
  winterspring: zone("Winterspring", 55, 60, "Kalimdor", "Everlook", "Finish Timbermaw passage and complete the Everlook-area quests before heading toward Hyjal.", 618),
  hyjal: zone("Mount Hyjal", 56, 60, "Kalimdor", "Darkwhisper Gorge → Tainted Foothills", "Enter from southern Winterspring. Start with the lower-area quests and group up for elites; delay until 58 if the enemies are too tough.", "https://www.wowhead.com/forever/guide/zones-maps-locations-rewards"),
  silithus: zone("Silithus", 56, 60, "Kalimdor", "Cenarion Hold", "Bundle Cenarion Circle objectives; prioritize regular outdoor quests before elites.", 137)
};

// The first entry is the recommended destination; subsequent entries are
// alternatives for characters who have finished its quests or are nearby.
// No Alliance-only hubs or class quest recommendations are included.
export const route = [
  { min: 12, max: 15, ids: ["barrens", "silverpine"], tip: "Open the flight path, set a hearthstone at your quest hub, and prepare early dungeon quests." },
  { min: 16, max: 21, ids: ["barrens", "silverpine", "stonetalon"], tip: "Keep quest loops together; don't cross continents for a single ordinary hand-in." },
  { min: 22, max: 25, ids: ["hillsbrad", "stonetalon", "ashenvale", "barrens"], tip: "Choose the continent you are already on when both routes have suitable quests." },
  { min: 26, max: 29, ids: ["needles", "ashenvale", "stonetalon", "hillsbrad"], tip: "Use Freewind Post to start Thousand Needles, or finish your existing forest quests first." },
  { min: 30, max: 32, ids: ["arathi", "needles", "desolace", "hillsbrad"], tip: "Stack quest objectives and prepare the next dungeon series before your group is ready." },
  { min: 33, max: 35, ids: ["needles", "stv", "desolace", "arathi"], tip: "The Shimmering Flats offers a compact set of overlapping objectives." },
  { min: 36, max: 39, ids: ["stv", "badlands", "dustwallow", "desolace", "riverglades"], tip: "Build toward level 40 before committing to the Riverglades story." },
  { min: 40, max: 43, ids: ["riverglades", "shendralas", "badlands", "stv", "tanaris", "feralas"], tip: "Finish the Riverglades story before Krol'dok Stronghold to unlock more dungeon quests." },
  { min: 44, max: 47, ids: ["tanaris", "feralas", "riverglades", "shendralas", "badlands", "hinterlands", "swamp"], tip: "Collect Zul'Farrak and Maraudon prerequisites while completing nearby outdoor quests." },
  { min: 48, max: 50, ids: ["hinterlands", "tanaris", "feralas", "searing", "ungoro"], tip: "Save Jintha'alor elites for a group. Quest in a nearby alternative if Revantusk is finished." },
  { min: 51, max: 54, ids: ["ungoro", "felwood", "searing", "western", "burning"], tip: "Plan circular routes around Un'Goro and return with several hand-ins together." },
  { min: 55, max: 56, ids: ["western", "felwood", "eastern", "winterspring", "hyjal", "burning"], tip: "Finish the accessible Plaguelands chains; Hyjal is an option at 56 if your gear and group support it." },
  { min: 57, max: 59, ids: ["hyjal", "eastern", "winterspring", "silithus", "western"], tip: "Use the remaining high-level quest clusters for the final push toward 60." }
];
