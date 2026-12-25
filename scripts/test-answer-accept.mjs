// Node test for the "a correct answer is never judged wrong" rules: the namesake pick (Who Are Ya, Contexto),
// Name the Logo's team spellings, Starting Five's slot decision, Guess the Award Winner by player id and Career Path via
// the shared name lookup. Also what counts as a repeated guess (Starting Five, NBA Grid, Wordle).
//   npm run test:answer-accept      (node --experimental-strip-types; Node >= 22.6)
import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

// The sources import their siblings without extensions (bundler style): add ".ts", as test-name-lookup.mjs does.
register("data:text/javascript," + encodeURIComponent(`
  export async function resolve(spec, ctx, next) {
    if (/^\\.\\.?\\//.test(spec) && !/\\.[cm]?[jt]s$/.test(spec) && ctx.parentURL?.includes("/src/")) return next(spec + ".ts", ctx);
    return next(spec, ctx);
  }`));
const { buildNameLookup, pickGuessId } = await import("../src/utils/questions.ts");
const { matchAnswer, nameKey, sameName } = await import("../src/utils/answerMatch.ts");
const { nbaTeams, teamAnswerAliases } = await import("../src/constants/nbaTeams.ts");
const { foundAgain, judgeGuess, lineupSlots, placeGuess } = await import("../src/utils/startingFive.ts");
const { cellGuessKey, guessKey, wordTried } = await import("../src/utils/repeatGuess.ts");
const { acceptedAnswers, idsHitWinner } = await import("../src/utils/awardSeasons.ts");

const NAMES = [
  { id: 698, full_name: "Eddie Johnson", aliases: [] },
  { id: 77144, full_name: "Eddie Johnson", aliases: [] },
  { id: 76, full_name: "Kareem Abdul-Jabbar", aliases: ["Lew Alcindor"] },
  { id: 977, full_name: "Kobe Bryant", aliases: [] },
  { id: 255, full_name: "Grant Hill", aliases: [] },
  { id: 467, full_name: "Jason Kidd", aliases: [] },
  { id: 896, full_name: "Tim Hardaway", aliases: [] },
  { id: 203501, full_name: "Tim Hardaway Jr.", aliases: [] },
  { id: 1626164, full_name: "Karl-Anthony Towns", aliases: [] },
  { id: 920, full_name: "A.C. Green", aliases: [] },
  { id: 56, full_name: "Gary Payton", aliases: [] },
  { id: 1627780, full_name: "Gary Payton II", aliases: [] },
  { id: 1192, full_name: "Jaren Jackson", aliases: [] },
  { id: 1628991, full_name: "Jaren Jackson Jr.", aliases: [] },
  { id: 1626171, full_name: "Bobby Portis Jr.", aliases: [] },
  { id: 201144, full_name: "Mike Conley", aliases: [] },
];
const lookup = buildNameLookup(NAMES);

test("resolveIds: an exact name wins outright, then the suffix-less match, then a suffix the name lacks", () => {
  assert.deepEqual(lookup.resolveIds("Gary Payton"), [56], "the father's exact name is only the father");
  assert.deepEqual(lookup.resolveIds("Gary Payton II"), [1627780]);
  assert.deepEqual(lookup.resolveIds("Jaren Jackson"), [1192]);
  assert.deepEqual(lookup.resolveIds("Tim Hardaway"), [896]);
  assert.deepEqual(lookup.resolveIds("Bobby Portis"), [1626171], "no father: the suffix-less name finds him");
  assert.deepEqual(lookup.resolveIds("Mike Conley Jr"), [201144]);
  assert.deepEqual(lookup.resolveIds("Eddie Johnson"), [698, 77144], "namesakes stay together");
  assert.deepEqual(lookup.resolveIds("Nobody Here"), []);
  assert.deepEqual(lookup.toIds("Gary Payton"), [56, 1627780], "toIds keeps its wider behaviour (Tic-Tac-Toe)");
});

test("pickGuessId: the target when he shares the typed name, else the first accepted namesake", () => {
  const ids = lookup.resolveIds("Eddie Johnson");
  assert.equal(pickGuessId(ids, 77144), 77144, "mystery is the second Eddie Johnson");
  assert.equal(pickGuessId(ids, 698), 698);
  assert.equal(pickGuessId(ids, 977), 698, "another mystery: the first namesake");
  assert.equal(pickGuessId(ids, null), 698);
  assert.equal(pickGuessId(ids, 977, (id) => id === 77144), 77144, "Contexto: the first one with a rank");
  assert.equal(pickGuessId(ids, 977, () => false), null);
  assert.equal(pickGuessId([], 698), null);
});

test("Who Are Ya / Contexto pick: the father's exact name never resolves to the son", () => {
  assert.equal(pickGuessId(lookup.resolveIds("Gary Payton"), 1627780), 56, "a wrong guess (Gary Payton), not the mystery");
  assert.equal(pickGuessId(lookup.resolveIds("Gary Payton"), 1627780, (id) => id === 1627780), null, "Contexto: the father has no rank");
  assert.equal(pickGuessId(lookup.resolveIds("Gary Payton II"), 1627780), 1627780);
  assert.equal(pickGuessId(lookup.resolveIds("Bobby Portis"), 1626171), 1626171);
});

const logoRight = (typed, team) => matchAnswer(typed, [{ answer: team, aliases: teamAnswerAliases(team) }]) === 0;

test("Name the Logo: nicknames, unshared cities, abbreviations and short forms", () => {
  for (const typed of ["Lakers", "lakers", "LA Lakers", "LAL", "Los Angeles Lakers"]) assert.ok(logoRight(typed, "Los Angeles Lakers"), typed);
  for (const typed of ["Sixers", "76ers", "Philly", "Philadelphia", "PHI"]) assert.ok(logoRight(typed, "Philadelphia 76ers"), typed);
  for (const typed of ["Boston", "Celtics", "BOS"]) assert.ok(logoRight(typed, "Boston Celtics"), typed);
  for (const typed of ["LA Clippers", "Clippers", "Clips", "Los Angeles Clippers"]) {
    assert.ok(logoRight(typed, "Los Angeles Clippers"), typed);
    assert.ok(logoRight(typed, "LA Clippers"), `${typed} (data spells it LA Clippers)`);
  }
  for (const typed of ["Blazers", "Trail Blazers", "Trailblazers", "Portland"]) assert.ok(logoRight(typed, "Portland Trail Blazers"), typed);
  for (const typed of ["OKC", "Thunder", "Oklahoma City"]) assert.ok(logoRight(typed, "Oklahoma City Thunder"), typed);
  for (const typed of ["Wolves", "T-Wolves", "Timberwolves"]) assert.ok(logoRight(typed, "Minnesota Timberwolves"), typed);
  for (const typed of ["Dubs", "GSW", "Golden State", "Warriors"]) assert.ok(logoRight(typed, "Golden State Warriors"), typed);
  for (const typed of ["Pels", "Nola", "New Orleans"]) assert.ok(logoRight(typed, "New Orleans Pelicans"), typed);
  for (const typed of ["NY Knicks", "Knicks", "New York"]) assert.ok(logoRight(typed, "New York Knicks"), typed);
  assert.ok(logoRight("Cavs", "Cleveland Cavaliers"));
  assert.ok(logoRight("Mavs", "Dallas Mavericks"));
});

test("Name the Logo: a shared city, a former name or another team is not accepted", () => {
  for (const typed of ["Los Angeles", "LA"]) {
    assert.ok(!logoRight(typed, "Los Angeles Lakers"), typed);
    assert.ok(!logoRight(typed, "Los Angeles Clippers"), typed);
  }
  assert.ok(!logoRight("SuperSonics", "Oklahoma City Thunder"));
  assert.ok(!logoRight("Seattle", "Oklahoma City Thunder"));
  assert.ok(!logoRight("Bobcats", "Charlotte Hornets"));
  assert.ok(!logoRight("New Jersey Nets", "Brooklyn Nets"));
  assert.ok(!logoRight("Clippers", "Los Angeles Lakers"));
  assert.ok(!logoRight("Lakers", "Los Angeles Clippers"));
});

test("Name the Logo: every one of the 30 teams accepts its full name and nickname, and no spelling names two teams", () => {
  assert.equal(nbaTeams.length, 30);
  const owner = new Map();
  for (const team of nbaTeams) {
    const nickname = team.endsWith("Trail Blazers") ? "Trail Blazers" : team.split(" ").pop();
    assert.ok(logoRight(team, team), team);
    assert.ok(logoRight(nickname, team), `${team}: ${nickname}`);
    for (const spelling of teamAnswerAliases(team)) {
      const key = spelling.toLowerCase();
      assert.ok(!owner.has(key) || owner.get(key) === team, `"${spelling}" accepted for ${owner.get(key)} and ${team}`);
      owner.set(key, team);
    }
  }
});

// A 2-2-1 lineup whose box-score slots differ from the cards a fan would pick: Butler started at F.
const LINEUP = [
  { name: "Kyle Lowry", position: "G" },
  { name: "Tyler Herro", position: "G" },
  { name: "Jimmy Butler", position: "F" },
  { name: "Tim Hardaway Jr.", position: "F" },
  { name: "Bam Adebayo", position: "C" },
];

test("Starting Five: the reveal puts each starter in his family's first free card, found ones where they were found", () => {
  assert.deepEqual(lineupSlots(LINEUP), { PG: "Kyle Lowry", SG: "Tyler Herro", PF: "Jimmy Butler", SF: "Tim Hardaway Jr.", C: "Bam Adebayo" });
  assert.deepEqual(lineupSlots(LINEUP, { PG: "Tyler Herro" }), { PG: "Tyler Herro", SG: "Kyle Lowry", PF: "Jimmy Butler", SF: "Tim Hardaway Jr.", C: "Bam Adebayo" });
  const left = [];
  lineupSlots([...LINEUP, { name: "Extra Guard", position: "G" }], {}, (p) => left.push(p.name));
  assert.deepEqual(left, ["Extra Guard"], "a lineup that is not 2-2-1 leaves the extra player out");
});

test("Starting Five: a starter on his own family's card fills that card", () => {
  assert.deepEqual(placeGuess(LINEUP, "SG", "Kyle Lowry", {}), { slot: "SG", name: "Kyle Lowry" });
  assert.deepEqual(placeGuess(LINEUP, "C", "bam adebayo", {}), { slot: "C", name: "Bam Adebayo" });
});

test("Starting Five: a starter typed on another family's card goes to his own card at the reveal", () => {
  assert.deepEqual(placeGuess(LINEUP, "SG", "Jimmy Butler", {}), { slot: "PF", name: "Jimmy Butler" });
  assert.deepEqual(placeGuess(LINEUP, "PG", "Jimmy Butler", { PF: "Tim Hardaway Jr." }), { slot: "SF", name: "Jimmy Butler" });
  assert.deepEqual(placeGuess(LINEUP, "C", "Kyle Lowry", { PG: "Tyler Herro" }), { slot: "SG", name: "Kyle Lowry" });
});

// Starting Five's autocomplete list (/trivia/all-players/), as the keys the game builds from it.
const KNOWN = new Set([...NAMES.map((n) => n.full_name), "Marvin Bagley III", "Kyle Lowry", "Tyler Herro",
  "Jimmy Butler", "Bam Adebayo"].map(nameKey));

test("Starting Five: spaces and a one-sided suffix are forgiven; found starters and outsiders are not right", () => {
  assert.deepEqual(placeGuess(LINEUP, "SF", "Tim Hardaway Jr", {}, KNOWN), { slot: "SF", name: "Tim Hardaway Jr." });
  assert.equal(placeGuess(LINEUP, "PG", "Kyle Lowry", { SG: "Kyle Lowry" }, KNOWN), null);
  assert.equal(placeGuess(LINEUP, "PG", "Dwyane Wade", {}, KNOWN), null);
  assert.ok(sameName("Karl Anthony Towns", "Karl-Anthony Towns", KNOWN));
  assert.ok(sameName("A C Green", "A.C. Green", KNOWN));
  assert.ok(sameName("Karl Anthony Towns", "Karl-Anthony Towns"), "the same key needs no player list");
  assert.ok(sameName("Bobby Portis", "Bobby Portis Jr.", KNOWN), "no father in the list");
  assert.ok(sameName("Mike Conley Jr", "Mike Conley", KNOWN), "a suffix the starter's name lacks");
  assert.ok(!sameName("Tim Hardaway", "Penny Hardaway", KNOWN));
  assert.ok(!sameName("", "Tim Hardaway", KNOWN));
});

test("Starting Five: a real player's name never fills another player's card", () => {
  assert.equal(placeGuess(LINEUP, "SF", "Tim Hardaway", {}, KNOWN), null, "the father is a real player");
  assert.ok(!sameName("Gary Payton II", "Gary Payton", KNOWN), "the son never fills the father's card");
  assert.ok(!sameName("Gary Payton", "Gary Payton II", KNOWN), "the father never fills the son's card");
  assert.ok(!sameName("Tim Hardaway Jr.", "Tim Hardaway", KNOWN), "the son never fills a 1997 Tim Hardaway");
  assert.ok(!sameName("Marvin Bagley II", "Marvin Bagley III", KNOWN), "two different suffixes");
  assert.ok(!sameName("Bobby Portis", "Bobby Portis Jr."), "without the player list only the same key counts");
  const bagley = [{ name: "Marvin Bagley III", position: "F" }, { name: "Gary Payton", position: "G" }];
  assert.equal(placeGuess(bagley, "PF", "Marvin Bagley II", {}, KNOWN), null);
  assert.equal(placeGuess(bagley, "PG", "Gary Payton II", {}, KNOWN), null);
});

test("Starting Five: retyping a starter already found, on any card, is 'Already found', never a lost life", () => {
  const found = { SF: "Tim Hardaway Jr.", PG: "Kyle Lowry" };
  // The renderer asks placeGuess first: a found starter is no new find…
  assert.equal(placeGuess(LINEUP, "PF", "Tim Hardaway Jr.", found, KNOWN), null);
  // …and foundAgain then names him, so the guess is neutral instead of wrong.
  assert.equal(foundAgain("Tim Hardaway Jr.", found, KNOWN), "Tim Hardaway Jr.");
  assert.equal(foundAgain("tim hardaway jr", found, KNOWN), "Tim Hardaway Jr.", "the same spelling rules as a find");
  assert.equal(foundAgain("Kyle Lowry", found, KNOWN), "Kyle Lowry", "typed on another family's card");
  assert.equal(foundAgain("Jimmy Butler", found, KNOWN), null, "a starter still to find is not 'already found'");
  assert.equal(foundAgain("Tim Hardaway", found, KNOWN), null, "the father is another real player: still a wrong guess");
  assert.equal(foundAgain("Dwyane Wade", found, KNOWN), null);
  assert.equal(foundAgain("Kyle Lowry", {}, KNOWN), null, "nothing found yet");
});

test("Starting Five: a wrong name typed again, on any card, is a repeat, never a second lost life", () => {
  const tried = new Set();
  const judge = (posKey, typed) => judgeGuess(LINEUP, posKey, typed, {}, tried, KNOWN);
  const first = judge("PG", "Nikola Jokić");
  assert.deepEqual(first, { kind: "wrong", key: guessKey("Nikola Jokić") });
  tried.add(first.key);
  assert.deepEqual(judge("PG", "Nikola Jokić"), { kind: "repeat" }, "the same card");
  assert.deepEqual(judge("C", "Nikola Jokić"), { kind: "repeat" }, "another card");
  assert.deepEqual(judge("SF", "nikola jokic"), { kind: "repeat" }, "case and accents ignored");
  assert.equal(judge("PG", "Dwyane Wade").kind, "wrong", "a different wrong player is not a repeat");
});

test("Starting Five: a found or right starter is judged before the tried names", () => {
  const found = { PG: "Kyle Lowry" };
  assert.deepEqual(judgeGuess(LINEUP, "SG", "Kyle Lowry", found, new Set([guessKey("Kyle Lowry")]), KNOWN),
    { kind: "found-again", name: "Kyle Lowry" });
  // Typed before the names list loaded ("Bobby Portis" for "Bobby Portis Jr.") it was wrong; later it must score.
  const lineup = [{ name: "Bobby Portis Jr.", position: "F" }];
  const early = judgeGuess(lineup, "PF", "Bobby Portis", {}, new Set(), null);
  assert.equal(early.kind, "wrong");
  assert.deepEqual(judgeGuess(lineup, "PF", "Bobby Portis", {}, new Set([early.key]), KNOWN),
    { kind: "correct", slot: "PF", name: "Bobby Portis Jr." });
});

test("Starting Five: a name with a suffix is not a repeat of the name without it", () => {
  const without = LINEUP.filter((p) => p.name !== "Tim Hardaway Jr.");
  const tried = new Set([guessKey("Tim Hardaway")]);
  assert.equal(judgeGuess(without, "SF", "Tim Hardaway Jr.", {}, tried, KNOWN).kind, "wrong");
});

test("NBA Grid: a repeat is the same player on the same cell", () => {
  assert.equal(cellGuessKey("0-1", "Nikola Jokić"), cellGuessKey("0-1", "nikola jokic"), "case and accents ignored");
  assert.notEqual(cellGuessKey("0-1", "Nikola Jokić"), cellGuessKey("1-0", "Nikola Jokić"), "another cell");
  assert.notEqual(cellGuessKey("0-1", "Nikola Jokić"), cellGuessKey("0-1", "Dwyane Wade"), "another player");
});

test("Wordle: a word already submitted is tried", () => {
  const rows = ["CURRY", null, null];
  assert.ok(wordTried("CURRY", rows));
  assert.ok(wordTried("curry", rows), "case ignored");
  assert.ok(!wordTried("JAMES", rows));
  assert.ok(!wordTried("CURRY", [null, null, null]), "an empty board");
});

test("Tic-Tac-Toe solo: a cell takes the player the typed name means, the fitting unused namesake first", () => {
  // TicTacToe.tsx handleSoloSubmit: resolveIds, then the first id that fits the cell and is unused, else the first.
  const pick = (typed, valid, used = new Set()) => {
    const ids = lookup.resolveIds(typed);
    return ids.find((x) => valid.includes(x) && !used.has(x)) ?? ids[0] ?? null;
  };
  assert.equal(pick("Gary Payton", [1627780]), 56, "the father, who does not fit: never claims the son's cell");
  assert.equal(pick("Tim Hardaway", [203501]), 896, "same for Tim Hardaway / Jr.");
  assert.equal(pick("Gary Payton II", [1627780]), 1627780);
  assert.equal(pick("Bobby Portis", [1626171]), 1626171, "no father: the suffix-less name still finds him");
  assert.equal(pick("Eddie Johnson", [77144]), 77144, "namesakes: the one who fits");
  assert.equal(pick("Eddie Johnson", [698, 77144], new Set([698])), 77144, "namesakes: the one not used yet");
  assert.equal(pick("Nobody Here", [56]), null);
});

const mvpRight = (guess, row) => idsHitWinner(row, lookup.resolveIds(guess)) || matchAnswer(guess, acceptedAnswers(row)) >= 0;
const mvp1971 = {
  season: "1970-71", mvp: "Kareem Abdul-Jabbar", award: "MVP", prompt: "Who was the MVP in 1970-71?",
  winners: [{ name: "Kareem Abdul-Jabbar", person_id: 76, team: "Milwaukee Bucks", team_logo_url: null }],
};
const roy1995 = {
  season: "1994-95", mvp: "Grant Hill", award: "Rookie of the Year", prompt: "Who was the Rookie of the Year in 1994-95?",
  winners: [
    { name: "Grant Hill", person_id: 255, team: "Detroit Pistons", team_logo_url: null },
    { name: "Jason Kidd", person_id: 467, team: "Dallas Mavericks", team_logo_url: null },
  ],
};

test("Guess the Award Winner: an alias, a spacing variant and any co-winner are right", () => {
  assert.ok(mvpRight("Lew Alcindor", mvp1971));
  assert.ok(mvpRight("Kareem Abdul Jabbar", mvp1971));
  assert.ok(mvpRight("Jason Kidd", roy1995));
  assert.ok(mvpRight("grant hill", roy1995));
  assert.ok(!mvpRight("Kobe Bryant", mvp1971));
  assert.ok(!mvpRight("Lew Alcindor", roy1995));
});

test("Guess the Award Winner: the father's exact name is not the son's award", () => {
  const dpoy2023 = {
    season: "2022-23", mvp: "Jaren Jackson Jr.", award: "Defensive Player of the Year",
    prompt: "Who was the Defensive Player of the Year in 2022-23?",
    winners: [{ name: "Jaren Jackson Jr.", person_id: 1628991, team: "Memphis Grizzlies", team_logo_url: null }],
  };
  assert.ok(!mvpRight("Jaren Jackson", dpoy2023));
  assert.ok(mvpRight("Jaren Jackson Jr", dpoy2023));
  assert.ok(mvpRight("jaren jackson jr.", dpoy2023));
});

test("Guess the Award Winner: an old row without person_id still accepts the exact name", () => {
  const legacy = { season: "1999-00", mvp: "Kobe Bryant" };
  assert.equal(idsHitWinner(legacy, [977]), false);
  assert.ok(mvpRight("Kobe Bryant", legacy));
});

const careerRight = (raw, player) =>
  lookup.resolveIds(raw).includes(player.person_id) || matchAnswer(raw, [{ answer: player.full_name, aliases: player.aliases }]) === 0;

test("Career Path: the shared lookup accepts suffix-less, hyphen-less and dot-less names", () => {
  assert.ok(careerRight("Karl Anthony Towns", { person_id: 1626164, full_name: "Karl-Anthony Towns", aliases: [] }));
  assert.ok(careerRight("A C Green", { person_id: 920, full_name: "A.C. Green", aliases: [] }));
  assert.ok(careerRight("Bobby Portis", { person_id: 1626171, full_name: "Bobby Portis Jr.", aliases: [] }), "no father");
  assert.ok(careerRight("Mike Conley Jr", { person_id: 201144, full_name: "Mike Conley", aliases: [] }));
  assert.ok(careerRight("Tim Hardaway Jr", { person_id: 203501, full_name: "Tim Hardaway Jr.", aliases: [] }));
  assert.ok(!careerRight("Kobe Bryant", { person_id: 203501, full_name: "Tim Hardaway Jr.", aliases: [] }));
});

test("Career Path: the father's exact name is not the son", () => {
  assert.ok(!careerRight("Gary Payton", { person_id: 1627780, full_name: "Gary Payton II", aliases: [] }));
  assert.ok(!careerRight("Tim Hardaway", { person_id: 203501, full_name: "Tim Hardaway Jr.", aliases: [] }));
  assert.ok(!careerRight("Jaren Jackson", { person_id: 1628991, full_name: "Jaren Jackson Jr.", aliases: [] }));
  assert.ok(careerRight("Gary Payton", { person_id: 56, full_name: "Gary Payton", aliases: [] }));
});

test("Fan Favorites / matchAnswer: a space typed for a hyphen, apostrophe or dot still hits the slot", () => {
  const board = [
    { answer: "Shai Gilgeous-Alexander", aliases: ["sga"] },
    { answer: "Shaquille O'Neal", aliases: ["shaq"] },
    { answer: "K.C. Jones", aliases: ["kc jones"] },
    { answer: "Karl-Anthony Towns", aliases: [] },
  ];
  assert.equal(matchAnswer("Shai Gilgeous Alexander", board), 0);
  assert.equal(matchAnswer("Shaquille O Neal", board), 1);
  assert.equal(matchAnswer("shaquille oneal", board), 1);
  assert.equal(matchAnswer("K C Jones", board), 2);
  assert.equal(matchAnswer("Karl Anthony Towns", board), 3);
  assert.equal(matchAnswer("Shai", board), -1, "a partial name is still not an answer");
  assert.equal(matchAnswer("  ", board), -1);
});
