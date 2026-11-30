/*
  Nation names, parties and senate rules. Loaded after config.js and wins over it,
  so you can change these without ever touching your Supabase keys.
  Change only the names/short names/colours/numbers on the right. Do NOT change the ids on the left.
*/
(function () {
  var c = window.ELECTION_CONFIG = window.ELECTION_CONFIG || {};
  c.nations = {
    "maradon": "Maradon",
    "flumina": "Flumina",
    "seafaria": "Seafaria",
    "corcelia": "Corcelia",
    "narellan": "Narellan",
    "athens": "Athens",
    "igt-town": "IGT Town"
  };
  c.parties = {
    "blue": { name: "The Toner Campaign", short: "Toner", color: "#1063DF" },
    "gold": { name: "Og for Aljanna", short: "Og", color: "#DDAA22" },
    "red":  { name: "Aljanna Progressive Party", short: "Progressive", color: "#D32F2F" },
    "green": { name: "MAGA (Make Aljanna Great Again)", short: "MAGA", color: "#2E9E4F" }
  };
  // The main race. Change these three to rename it everywhere (currently set for the presidential election; the Aljanna mayor election used Aljanna Mayor Election / Mayor / mayor).
  c.raceTitle = "Leader of the World";
  c.raceShort = "President";     // nav tab, labels
  c.raceLower = "president";     // used in sentences, e.g. "Run for mayor"
  // Senate seats each nation elects. The top candidates in that nation win.
  c.senateSeatsPerNation = 2;
  // Seats per nation. Any nation not listed here gets senateSeatsPerNation. 0 = no senators for now.
  c.senateSeats = {
    "maradon": 2, "narellan": 2, "seafaria": 2, "corcelia": 2,
    "flumina": 1, "athens": 1
  };
  // Nations listed here are greyed out on the senate map like IGT Town (no seats, no voting). Empty = everyone takes part.
c.senateExcluded = [];
})();
