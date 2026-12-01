import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { extractSeasonUpdate, parseLaunchDate, applySeasonUpdates } from "./season-auto-update.mjs";
import { loadAnnouncements, sources, isOfficialArticle } from "./season-sources.mjs";
import { validateSeasonDataset } from "../src/features/seasons/season.schema.ts";

const now = new Date("2026-10-11T12:00:00Z");
const article = (body, title = "New season launch") => ({ title, body, published: "2026-10-01T12:00:00Z", link: "https://torchlight.xd.com/" });
const original = JSON.parse(await readFile(new URL("../data/seasons.json", import.meta.url), "utf8"));
const fixture = () => ({
  ...structuredClone(original), updatedAt: "2026-10-01T00:00:00Z",
  games: { ...structuredClone(original.games), torchlightInfinite: {
    gameId: "torchlightInfinite", gameName: "Torchlight: Infinite",
    currentSeason: { id: "tli-old", title: "Previous", startDate: "2026-07-01T00:00:00Z", endDate: null },
    nextSeason: { title: null, startDate: null, status: "unknown" },
    source: "https://torchlight.xd.com/", lastUpdated: "2026-10-01T00:00:00Z",
  } },
});
const update = (title = "Tartarus", startDate = "2026-10-16T02:00:00Z") => ({ title, startDate, source: "https://torchlight.xd.com/" });

for (const [gameId, body, expected] of [
  ["poe", "<p>Path of Exile: New Embers launches on October 15, 2026 at 7 PM PDT.</p>", "New Embers"],
  ["poe2", "<p>Path of Exile 2: New Depths launches on October 15, 2026 at 7 PM PDT.</p>", "New Depths"],
  ["diablo4", "<p>Season of New Shadows starts on October 15, 2026 at 7 PM PDT.</p>", "Season of New Shadows"],
  ["diablo2Resurrected", "<p>Ladder Season 16 begins on October 15, 2026 at 7 PM PDT.</p>", "Ladder Season 16"],
  ["lastEpoch", "[p][b]Season 6: New Ages[/b] launches on October 15, 2026 at 7 PM PDT.[/p]", "Season 6: New Ages"],
  ["projectDiablo2", "<h2>Season 15: New Alliance</h2><p>The season begins October 15, 2026 at 7 PM PDT.</p>", "Season 15: New Alliance"],
  ["torchlightInfinite", "<div>New Seasonal Mechanic: Tartarus</div><div>SEASON LAUNCH: Oct 15, 2026, 7 PM PDT</div>", "Tartarus"],
]) {
  test(`extracts an explicit developer launch for ${gameId}`, () => {
    const result = extractSeasonUpdate(gameId, article(body), now);
    assert.equal(result.update?.title, expected, result.reason);
    assert.equal(result.update?.startDate, "2026-10-16T02:00:00Z");
  });
}

test("handles publication-year inference across New Year", () => {
  assert.equal(parseLaunchDate("January 5 at 19:00 UTC", "2026-12-20T00:00:00Z", new Date("2026-12-21T00:00:00Z")), "2027-01-05T19:00:00Z");
});
test("uses the nearest year for undated announcements across year boundaries", () => {
  assert.equal(parseLaunchDate("October 15 at 7 PM PDT", "", now), "2026-10-16T02:00:00Z");
  assert.equal(parseLaunchDate("January 5 at 19:00 UTC", "", new Date("2026-12-21T00:00:00Z")), "2027-01-05T19:00:00Z");
  assert.equal(parseLaunchDate("December 28 at 19:00 UTC", "", new Date("2027-01-02T00:00:00Z")), "2026-12-28T19:00:00Z");
});
test("extracts Tartarus from an undated homepage without using the preview date", () => {
  const result = extractSeasonUpdate("torchlightInfinite", {
    ...article('<div>Season preview starts Oct 16, 10 AM PDT</div><div>New Seasonal Mechanic: Tartarus</div><div>SEASON LAUNCH: Oct 15, 7 PM PDT</div>'), published: "",
  }, now);
  assert.equal(result.update?.title, "Tartarus", result.reason);
  assert.equal(result.update?.startDate, "2026-10-16T02:00:00Z");
});
test("never guesses missing times or timezones", () => {
  for (const text of ["October 15, 2026", "October 15, 2026 at 7 PM", "October 15, 2026 at 7 PT"]) {
    assert.equal(parseLaunchDate(text, "", now), null);
  }
});
test("rejects impossible dates, ambiguous 12-hour times, stale dates and timezone mismatches", () => {
  for (const text of ["February 30, 2026 at 19:00 UTC", "October 15, 2026 at 13 PM PDT", "October 15, 2026 at 7 PST", "October 15, 2026 at 7 PM PST", "January 1, 2020 at 19:00 UTC", "October 15, 2026 at 25:00 UTC"]) {
    assert.equal(parseLaunchDate(text, "", now), null, text);
  }
  assert.equal(parseLaunchDate("November 15, 2026 at 7 PM PST", "", now), "2026-11-16T03:00:00Z");
});
test("rejects conflicting launch times", () => {
  const body = "<h2>Ladder Season 16</h2><p>The season begins October 15, 2026 at 7 PM PDT.</p><p>The season begins October 16, 2026 at 7 PM PDT.</p>";
  assert.equal(extractSeasonUpdate("diablo2Resurrected", article(body), now).update, undefined);
});
test("ignores preview, beta, sale, race and patch announcements", () => {
  for (const title of ["Season preview", "Season beta", "Season sale", "Season race", "Season patch notes", "Season delayed"]) {
    const result = extractSeasonUpdate("diablo2Resurrected", article("<p>Ladder Season 16 begins October 15, 2026 at 7 PM PDT.</p>", title), now);
    assert.equal(result.update, undefined, title);
  }
});
test("does not treat script content or a preview date as the launch", () => {
  const body = '<h2>Ladder Season 16</h2><script>"The season begins October 15, 2026 at 7 PM PDT"</script><p>The season preview starts October 15, 2026 at 7 PM PDT.</p>';
  assert.equal(extractSeasonUpdate("diablo2Resurrected", article(body), now).update, undefined);
});
test("keeps multiple seasons and cross-posted games separate", () => {
  const body = "<p>Ladder Season 16 begins October 15, 2026 at 7 PM PDT.</p><p>Ladder Season 17 begins October 16, 2026 at 7 PM PDT.</p>";
  assert.equal(extractSeasonUpdate("diablo2Resurrected", article(body), now).update, undefined);
  assert.equal(extractSeasonUpdate("poe", article("<p>Path of Exile 2: New Depths launches October 15, 2026 at 7 PM PDT.</p>", "Path of Exile 2: New Depths"), now).update, undefined);
});
test("adds an upcoming season without mutating the input, and is idempotent", () => {
  const input = fixture();
  const result = applySeasonUpdates(input, "torchlightInfinite", [update()], now);
  assert.equal(result.dataset.games.torchlightInfinite.nextSeason.title, "Tartarus");
  assert.equal(result.dataset.games.torchlightInfinite.nextSeason.status, "confirmed");
  assert.equal(input.games.torchlightInfinite.nextSeason.status, "unknown");
  assert.equal(result.dataset.updatedAt, "2026-10-11T12:00:00Z");
  assert.equal(validateSeasonDataset(result.dataset).success, true);
  assert.deepEqual(applySeasonUpdates(result.dataset, "torchlightInfinite", [update()], now).changed, []);
});
test("promotes a launched season, clears old next-season data, and retains other games", () => {
  const input = fixture();
  const result = applySeasonUpdates(input, "torchlightInfinite", [update("New Current", "2026-10-10T02:00:00Z")], now);
  assert.equal(result.dataset.games.torchlightInfinite.currentSeason.title, "New Current");
  assert.equal(result.dataset.games.torchlightInfinite.nextSeason.status, "unknown");
  assert.deepEqual(result.dataset.games.poe, input.games.poe);
});
test("preserves history, confirmed dates and timestamps when no reliable update exists", () => {
  const input = fixture();
  input.games.torchlightInfinite.nextSeason = { title: "Tartarus", startDate: "2026-10-16T02:00:00Z", status: "confirmed" };
  for (const candidates of [[], [update("Old", "2026-06-01T00:00:00Z")], [update("Tartarus", "2026-10-17T02:00:00Z")], [update("Different", "2026-10-20T02:00:00Z")]]) {
    assert.deepEqual(applySeasonUpdates(input, "torchlightInfinite", candidates, now).dataset, input);
  }
});
test("rejects conflicting sources regardless of input order", () => {
  const input = fixture();
  for (const candidates of [[update(), update("Tartarus", "2026-10-17T02:00:00Z")], [update(), update("Different")]]) {
    assert.deepEqual(applySeasonUpdates(input, "torchlightInfinite", candidates, now).dataset, input);
    assert.deepEqual(applySeasonUpdates(input, "torchlightInfinite", candidates.reverse(), now).dataset, input);
  }
});
test("covers every configured game with a trusted source", () => {
  assert.deepEqual(sources.map((item) => item.gameId).sort(), Object.keys(original.games).sort());
  for (const source of sources) {
    assert.equal(isOfficialArticle("https://attacker.invalid/season", source), false);
    assert.equal(isOfficialArticle("javascript:alert(1)", source), false);
  }
});
test("filters Steam feeds to the matching game's developer announcements", async () => {
  const source = sources.find((item) => item.gameId === "poe");
  const item = { appid: source.appid, feedname: "steam_community_announcements", title: "Season launch", contents: "Launch details", date: 1790856000, url: "https://steamcommunity.com/games/238960/announcements/detail/1" };
  const fetcher = async () => new Response(JSON.stringify({ appnews: { appid: source.appid, newsitems: [item, { ...item, appid: 999 }, { ...item, feedname: "third_party" }, { ...item, url: "https://attacker.invalid" }] } }));
  assert.equal((await loadAnnouncements(source, fetcher)).length, 1);
});
test("source failures and malformed feeds reject without producing updates", async () => {
  const source = sources[0];
  await assert.rejects(loadAnnouncements(source, async () => new Response("offline", { status: 503 })));
  await assert.rejects(loadAnnouncements(source, async () => new Response("{broken")));
  await assert.rejects(loadAnnouncements(source, async () => new Response('{"appnews":{"appid":999}}')));
});

test("loads Blizzard articles only from the official origin", async () => {
  const source = sources.find((item) => item.gameId === "diablo4");
  const properties = { title: "New Season", newsUrl: "https://news.blizzard.com/en-us/article/1/new-season", lastUpdated: "2026-10-01T12:00:00Z" };
  const fetcher = async () => new Response(JSON.stringify({ contentItems: [{ properties }, { properties: { ...properties, newsUrl: "https://attacker.invalid/season" } }] }));
  const articles = await loadAnnouncements(source, fetcher);
  assert.equal(articles.length, 1);
  assert.equal(articles[0].body, null);
  assert.equal(articles[0].published, properties.lastUpdated);
});

// Regression: the monitor used to discard PoE headlines at its pre-filter,
// then fail to extract the plural release verb or a date without a clock time.
test("accepts actual PoE release headlines through the scan filter", async () => {
  const { isSeasonAnnouncement } = await import("./season-source-parser.mjs");
  for (const title of ["Path of Exile: Covens of Umbra Releases on November 13 PST!", "Play Path of Exile 1: Covens of Umbra on November 13 PST"]) {
    assert.equal(isSeasonAnnouncement(title), true);
    const result = extractSeasonUpdate("poe", { ...article("Our November expansion introduces a new challenge league."), title, published: "2026-11-06T23:00:24Z" }, new Date("2026-11-11T12:00:00Z"));
    assert.equal(result.update?.title, "Covens of Umbra", result.reason);
    assert.equal(result.update?.startDate, "2026-11-13T21:00:00Z");
    assert.equal(result.update?.status, "estimated");
  }
});

test("PoE fallback uses Eastern daylight saving on the launch day and handles New Year", () => {
  for (const [date, published, scan, expected] of [
    ["July 24 PDT", "2026-07-01T00:00:00Z", "2026-07-10T00:00:00Z", "2026-07-24T20:00:00Z"],
    ["November 13 PST", "2026-10-30T00:00:00Z", "2026-10-31T00:00:00Z", "2026-11-13T21:00:00Z"],
    ["January 5 PST", "2026-12-20T00:00:00Z", "2026-12-21T00:00:00Z", "2027-01-05T21:00:00Z"],
  ]) {
    const result = extractSeasonUpdate("poe", { ...article(""), title: `Path of Exile 1: New Embers Releases on ${date}!`, published }, new Date(scan));
    assert.equal(result.update?.startDate, expected, result.reason);
  }
});

test("date-only policy is restricted to PoE 1 launch headlines and valid upcoming dates", () => {
  const scan = new Date("2026-11-11T12:00:00Z");
  for (const [gameId, title] of [
    ["poe2", "Path of Exile 2: New Depths Releases on November 13 PST!"],
    ["poe", "Path of Exile 2: New Depths Releases on November 13 PST!"],
    ["poe", "Path of Exile: New Embers Preview on November 13 PST!"],
    ["poe", "Path of Exile: New Embers Releases on February 30, 2027 PST!"],
    ["poe", "Path of Exile: New Embers Releases on November 10, 2026 PST!"],
    ["poe", "Path of Exile: New Embers Releases on November 13!"],
    ["poe", "Path of Exile: New Embers Releases on November 13 at 7 PM!"],
    ["poe", "Path of Exile: New Embers Releases on November 13 PST and November 14 PST!"],
  ]) assert.equal(extractSeasonUpdate(gameId, { ...article(""), title }, scan).update, undefined, title);
});

test("explicit PoE launch time supersedes the inferred time without publishing churn", () => {
  const scan = new Date("2026-11-11T12:00:00Z");
  const inferred = { title: "Covens of Umbra", startDate: "2026-11-13T21:00:00Z", status: "estimated", source: original.games.poe.source };
  const input = structuredClone(original);
  input.games.poe.nextSeason = { title: null, startDate: null, status: "unknown" };
  const first = applySeasonUpdates(input, "poe", [inferred], scan);
  assert.equal(first.changed.length, 1);
  assert.equal(first.dataset.games.poe.nextSeason.status, "estimated");
  assert.deepEqual(applySeasonUpdates(first.dataset, "poe", [inferred], scan).changed, []);
  const explicit = { ...inferred, startDate: "2026-11-13T20:00:00Z", status: "confirmed" };
  for (const updates of [[inferred, explicit], [explicit, inferred]]) {
    const next = applySeasonUpdates(first.dataset, "poe", updates, scan);
    assert.equal(next.dataset.games.poe.nextSeason.startDate, explicit.startDate);
    assert.equal(next.dataset.games.poe.nextSeason.status, "confirmed");
    assert.equal(validateSeasonDataset(next.dataset).success, true);
  }
  const late = applySeasonUpdates(first.dataset, "poe", [inferred], new Date("2026-11-14T00:00:00Z"));
  assert.deepEqual(late.dataset, first.dataset);
});

test("uses explicit PoE 1 clock times and does not confuse a reveal time with launch", () => {
  const scan = new Date("2026-11-11T12:00:00Z");
  const title = "Path of Exile 1: Covens of Umbra Releases on November 13 PST!";
  const explicit = extractSeasonUpdate("poe", { ...article("Path of Exile 1: Covens of Umbra launches on November 13, 2026 at 12 PM PST."), title }, scan);
  assert.equal(explicit.update?.startDate, "2026-11-13T20:00:00Z");
  assert.notEqual(explicit.update?.status, "estimated");
  const reveal = extractSeasonUpdate("poe", { ...article("Tune in to the broadcast on November 6 at 12:30 PM PST."), title }, scan);
  assert.equal(reveal.update?.startDate, "2026-11-13T21:00:00Z");
  assert.equal(reveal.update?.status, "estimated");
});

test("converts regional Pacific time using the launch day's DST rules", () => {
  const scan = new Date("2026-12-01T20:00:00Z");
  for (const [text, expected] of [
    ["December 1, 2026 at 9:30 a.m. PT", "2026-12-01T17:30:00Z"],
    ["July 15, 2026 at 9:30 a.m. PT", "2026-07-15T16:30:00Z"],
    ["March 14, 2027 at 2:30 a.m. PT", null],
    ["November 1, 2026 at 1:30 a.m. PT", null],
  ]) assert.equal(parseLaunchDate(text, "2026-11-24T19:31:11Z", scan), expected, text);
});

const tyrael = {
  title: "Advance the War Against Death in Season of Tyrael’s Gambit",
  link: "https://news.blizzard.com/en-us/article/24316979/advance-the-war-against-death-in-season-of-tyraels-gambit",
  published: "2026-11-24T19:31:11Z",
  body: `<p>With the continuing threat posed by the Úllo Sar death cult, you’ll join Tyrael in a redoubled effort in the war to thwart their takeover of Sanctuary starting December 1, 2026 at 9:30 a.m. PT.</p>
    <p>In Season of Death Awakening, the Corrupted Reaper terrorized Sanctuary. In Season of Tyrael’s Gambit, she brings reinforcements.</p>
    <p>Features from Season of Hell’s Legacy carry forward.</p>
    <p>When Season of Tyrael’s Gambit launches, earn a cosmetic from December 1 to December 15 at 11:00 am PT.</p>`,
};

test("extracts Tyrael's launch without confusing past seasons or reward dates", () => {
  const result = extractSeasonUpdate("diablo4", tyrael, new Date("2026-12-01T20:00:00Z"));
  assert.equal(result.update?.title, "Season of Tyrael’s Gambit", result.reason);
  assert.equal(result.update?.startDate, "2026-12-01T17:30:00Z");
  const input = structuredClone(original);
  input.games.diablo4.currentSeason = { id: "previous", title: "Season of Hell's Legacy", startDate: "2026-09-15T16:30:00Z" };
  input.games.diablo4.nextSeason = { title: null, startDate: null, status: "unknown" };
  const before = applySeasonUpdates(input, "diablo4", [result.update], new Date("2026-11-30T20:00:00Z"));
  assert.equal(before.dataset.games.diablo4.nextSeason.status, "confirmed");
  const after = applySeasonUpdates(before.dataset, "diablo4", [result.update], new Date("2026-12-01T20:00:00Z"));
  assert.equal(after.dataset.games.diablo4.currentSeason.title, result.update.title);
  assert.equal(after.dataset.games.diablo4.nextSeason.status, "unknown");
  assert.deepEqual(applySeasonUpdates(after.dataset, "diablo4", [result.update], new Date("2026-12-02T20:00:00Z")).changed, []);
});

const fullRelease = {
  title: "Path of Exile 2 Full Release on December 11 PST",
  body: "[p]Path of Exile 2 fully releases on December 11![/p][p]In the Conquerors of Wraeclast Challenge League, join Varek and his mercenaries and conquer Wraeclast![/p]",
  published: "2026-11-06T23:00:25Z",
  link: "https://steamstore-a.akamaihd.net/news/externalpost/steam_community_announcements/1848664643347683",
};

test("detects the PoE 2 full release and preserves the announced day without inventing an hour", async () => {
  const { isSeasonAnnouncement } = await import("./season-source-parser.mjs");
  assert.equal(isSeasonAnnouncement(fullRelease.title), true);
  const scan = new Date("2026-12-01T20:00:00Z");
  const result = extractSeasonUpdate("poe2", fullRelease, scan);
  assert.equal(result.update?.title, "Conquerors of Wraeclast", result.reason);
  assert.equal(result.update?.startDate, null);
  assert.deepEqual(result.update?.announcedStart, { date: "2026-12-11", timeZone: "America/Los_Angeles" });
  const input = structuredClone(original);
  input.games.poe2.currentSeason = { id: "poe2-forbidden-rites", title: "Forbidden Rites", startDate: "2026-09-04T20:00:00Z" };
  input.games.poe2.nextSeason = { title: null, startDate: null, status: "unknown" };
  const applied = applySeasonUpdates(input, "poe2", [result.update], scan);
  assert.deepEqual(applied.dataset.games.poe2.currentSeason, input.games.poe2.currentSeason);
  assert.equal(applied.dataset.games.poe2.nextSeason.status, "unknown");
  assert.equal(validateSeasonDataset(applied.dataset).success, true);
  assert.deepEqual(applySeasonUpdates(applied.dataset, "poe2", [result.update], scan).changed, []);
  const late = applySeasonUpdates(applied.dataset, "poe2", [result.update], new Date("2026-12-12T20:00:00Z"));
  assert.deepEqual(late.dataset.games.poe2.currentSeason, input.games.poe2.currentSeason);
  const precise = { ...result.update, startDate: "2026-12-11T19:00:00Z", status: "confirmed" };
  const upgraded = applySeasonUpdates(applied.dataset, "poe2", [result.update, precise], scan);
  assert.equal(upgraded.dataset.games.poe2.nextSeason.startDate, precise.startDate);
  assert.equal(upgraded.dataset.games.poe2.nextSeason.status, "confirmed");
  assert.equal(upgraded.dataset.games.poe2.nextSeason.announcedStart, undefined);
});

test("keeps malformed or conflicting PoE 2 launch days out of automatic updates", () => {
  for (const title of [
    "Path of Exile 2 Full Release on February 30, 2027 PST",
    "Path of Exile 2 Full Release on December 11 PST and December 12 PST",
    "Path of Exile 2 Full Release Preview on December 11 PST",
  ]) assert.equal(extractSeasonUpdate("poe2", { ...fullRelease, title }, new Date("2026-12-01T20:00:00Z")).update, undefined, title);
});
