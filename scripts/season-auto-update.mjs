import { plainText } from "./season-source-parser.mjs";

const DAY = 86_400_000;
const offsets = { UTC: 0, GMT: 0, PDT: -7, PST: -8, EDT: -4, EST: -5, CDT: -5, CST: -6, CEST: 2, CET: 1 };
const zoneNames = { PT: "America/Los_Angeles", ET: "America/New_York", CT: "America/Chicago", PDT: "America/Los_Angeles", PST: "America/Los_Angeles", EDT: "America/New_York", EST: "America/New_York", CDT: "America/Chicago", CST: "America/Chicago", CEST: "Europe/Paris", CET: "Europe/Paris" };
const regionalOffsets = { PT: [-8, -7], ET: [-5, -4], CT: [-6, -5] };
const months = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
const datePattern = /\b(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(20\d{2}))?\s*(?:,|at)?\s*(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?\s*(UTC|GMT|PDT|PST|PT|EDT|EST|ET|CDT|CST|CT|CEST|CET)\b/gi;
const excluded = /\b(preview|reveal|livestream|stream|beta|PTR|maintenance|drops|sale|race|patch notes|early access to|estimated|tentative|expected|approximately|delayed|postponed|cancelled)\b/i;
const launch = /\b(?:season launch\s*:|(?:season|league|ladder|cycle|Path of Exile(?: [12])?)\b.{0,100}?\b(?:will\s+)?(?:begins?|starts?|launch(?:es)?|arrives?|releases?|go(?:es)? live)\b)/i;

// Maintainer policy: PoE 1 date-only launch announcements use 4 PM Eastern.
// This is an estimate, never an official time or a rule for other games.
export function parsePoeLaunchDay(text, published, now = new Date()) {
  const pattern = /\b(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(20\d{2}))?\s*\(?P[DS]T\b\)?/gi;
  const anchor = Number.isFinite(Date.parse(published)) ? Date.parse(published) : now.getTime();
  const dates = [];
  for (const [, monthText, dayText, yearText] of text.matchAll(pattern)) {
    const month = months.indexOf(monthText.toLowerCase().slice(0, 3));
    const day = Number(dayText);
    const years = yearText ? [Number(yearText)] : [-1, 0, 1].map((delta) => new Date(anchor).getUTCFullYear() + delta);
    const candidates = years.map((year) => {
      const date = new Date(Date.UTC(year, month, day, 16));
      return date.getUTCMonth() === month && date.getUTCDate() === day ? date.getTime() : NaN;
    }).filter(Number.isFinite).sort((a, b) => Math.abs(a - anchor) - Math.abs(b - anchor));
    if (!candidates.length || (candidates.length > 1 && Math.abs(candidates[0] - anchor) === Math.abs(candidates[1] - anchor))) return null;
    // Resolve the Eastern offset on the launch day, rather than on the scan day.
    const easternHour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }).format(candidates[0]));
    const date = candidates[0] + (16 - easternHour) * 3_600_000;
    if (date < now.getTime() || date > now.getTime() + 365 * DAY) return null;
    dates.push(new Date(date).toISOString().replace(".000Z", "Z"));
  }
  const unique = [...new Set(dates)];
  return unique.length === 1 ? unique[0] : null;
}

// A calendar-day announcement carries no clock time. Keep it separate from
// startDate so clients never count down to an invented midnight or auto-promote it.
export function parseAnnouncedStartDay(text, published, now = new Date()) {
  if (/\b\d{1,2}(?::\d{2}|\s*(?:AM|PM))\b/i.test(text)) return null;
  const pattern = /\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(20\d{2}))?\s+P[DS]?T\b/gi;
  const anchor = Number.isFinite(Date.parse(published)) ? Date.parse(published) : now.getTime();
  const days = [];
  for (const [, monthText, dayText, yearText] of text.matchAll(pattern)) {
    const month = months.indexOf(monthText.toLowerCase().slice(0, 3));
    const day = Number(dayText);
    const years = yearText ? [Number(yearText)] : [-1, 0, 1].map((delta) => new Date(anchor).getUTCFullYear() + delta);
    const candidates = years.map((year) => new Date(Date.UTC(year, month, day)))
      .filter((date) => date.getUTCMonth() === month && date.getUTCDate() === day)
      .sort((a, b) => Math.abs(a.getTime() - anchor) - Math.abs(b.getTime() - anchor));
    if (!candidates.length || (candidates.length > 1 && Math.abs(candidates[0].getTime() - anchor) === Math.abs(candidates[1].getTime() - anchor))) return null;
    if (Math.abs(candidates[0].getTime() - now.getTime()) > 365 * DAY) return null;
    days.push(candidates[0].toISOString().slice(0, 10));
  }
  const unique = [...new Set(days)];
  return unique.length === 1 ? { date: unique[0], timeZone: "America/Los_Angeles" } : null;
}

export function announcementLines(body) {
  return body.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(?:p|div|h[1-6]|li|section)>|<br\s*\/?>|\[\/?(?:p|h[1-6])\]/gi, "\n")
    .replace(/\[[^\]\n]+\]/g, " ").split(/\n+/).map(plainText).filter(Boolean);
}

// Only precise times are eligible. Missing years use the nearest occurrence to
// the publication date, or the scan date when the announcement is undated.
export function parseLaunchDate(text, published, now = new Date()) {
  const results = [];
  for (const match of text.matchAll(datePattern)) {
    const [, monthText, dayText, yearText, hourText, minuteText, meridiem, zone] = match;
    const month = months.indexOf(monthText.toLowerCase().slice(0, 3));
    const day = Number(dayText), minute = Number(minuteText || 0);
    let hour = Number(hourText);
    if (meridiem) {
      if (hour < 1 || hour > 12) return null;
      hour = hour % 12 + (/^p/i.test(meridiem) ? 12 : 0);
    } else if (!minuteText) return null;
    if (hour > 23 || minute > 59 || day < 1 || day > 31) return null;
    const publicationDate = Date.parse(published);
    const anchor = Number.isFinite(publicationDate) ? publicationDate : now.getTime();
    if (!Number.isFinite(anchor)) return null;
    const years = yearText ? [Number(yearText)] : [-1, 0, 1].map((delta) => new Date(anchor).getUTCFullYear() + delta);
    const candidates = years.flatMap((year) => {
      const local = new Date(Date.UTC(year, month, day, hour, minute));
      if (local.getUTCMonth() !== month || local.getUTCDate() !== day) return [];
      return (regionalOffsets[zone.toUpperCase()] || [offsets[zone.toUpperCase()]])
        .map((offset) => local.getTime() - offset * 3_600_000).filter((date) => {
          const zoneName = zoneNames[zone.toUpperCase()];
          if (!zoneName) return true;
          const parts = new Intl.DateTimeFormat("en-US", { timeZone: zoneName, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(date);
          const part = (type) => Number(parts.find((item) => item.type === type)?.value);
          return part("year") === year && part("month") === month + 1 && part("day") === day && part("hour") === hour && part("minute") === minute;
        });
    }).filter(Number.isFinite).sort((a, b) => Math.abs(a - anchor) - Math.abs(b - anchor));
    // Regional PT/ET/CT times during the repeated DST hour are ambiguous.
    if (regionalOffsets[zone.toUpperCase()] && candidates.length && candidates.filter((date) => Math.abs(date - candidates[0]) <= 3_600_000).length > 1) return null;
    if (!candidates.length || (!yearText && candidates.length > 1 && Math.abs(candidates[0] - anchor) === Math.abs(candidates[1] - anchor))) return null;
    const date = candidates[0];
    if (date < now.getTime() - 180 * DAY || date > now.getTime() + 365 * DAY) return null;
    results.push(new Date(date).toISOString().replace(".000Z", "Z"));
  }
  const unique = [...new Set(results)];
  return unique.length === 1 ? unique[0] : null;
}

function seasonTitle(gameId, lines) {
  const patterns = {
    projectDiablo2: /^Season \d+: [\p{L}\d '\u2019-]+$/u,
    diablo2Resurrected: /\bLadder Season \d+\b/i,
    diablo4: /\bSeason of [\p{L} '\u2019-]+/u,
    lastEpoch: /\bSeason \d+: [\p{L}\d '\u2019-]+/u,
    poe: /\bPath of Exile(?: 1)?: [\p{L}\d '\u2019-]+/u,
    poe2: /\bPath of Exile 2: [\p{L}\d '\u2019-]+/u,
    torchlightInfinite: /^New Seasonal Mechanic: [\p{L}\d '\u2019-]+$/u,
  };
  const found = [];
  for (const line of lines) {
    if (gameId === "poe2") {
      const league = line.match(/^(?:In the |The )([\p{Lu}][\p{L}\d '\u2019-]+?) Challenge League\b/u);
      if (league) { found.push(league[1]); continue; }
    }
    const match = line.match(patterns[gameId]);
    if (!match) continue;
    const title = match[0].replace(/\s+(?:will\s+)?(?:launch(?:es|ing)?|begin(?:s)?|start(?:s)?|arrive(?:s)?|go(?:es)? live)\b.*$/i, "")
      .replace(/\s+(?:releases?|for free|on (?:January|February|March|April|May|June|July|August|September|October|November|December))\b.*$/i, "")
      .replace(/^New Seasonal Mechanic: /, "").replace(/^Path of Exile(?: [12])?: /, "").trim();
    if (title.length > 3 && title.length < 100 && !excluded.test(title)) found.push(title);
  }
  const unique = [...new Set(found)];
  return unique.length === 1 ? unique[0] : null;
}

export function extractSeasonUpdate(gameId, article, now = new Date()) {
  if (typeof article.body !== "string") return { reason: "Article body unavailable" };
  if (excluded.test(article.title)) return { reason: "Not a season launch announcement" };
  const lines = announcementLines(article.body);
  // PoE feeds cross-post both games. Require the matching game in the article.
  if (gameId === "poe" && /Path of Exile 2/i.test(article.title)) return { reason: "Announcement is for Path of Exile 2" };
  if (gameId === "poe2" && /Path of Exile(?: 1)?:/i.test(article.title)) return { reason: "Announcement is for Path of Exile 1" };
  const headlineTitle = seasonTitle(gameId, [plainText(article.title)]);
  const title = (["poe", "diablo4"].includes(gameId) ? headlineTitle : null) || seasonTitle(gameId, lines.filter((line) => launch.test(line) && !excluded.test(line))) || seasonTitle(gameId, [...lines, article.title]);
  if (!title) return { reason: "No unambiguous season title" };
  const dates = [];
  for (const line of [...lines, plainText(article.title)]) {
    // Blizzard's launch introduction says "Sanctuary starting <date>";
    // later paragraphs contain old season names and Twitch reward dates.
    const blizzardLaunch = gameId === "diablo4" && headlineTitle && /\bSanctuary starting\b/i.test(line);
    if (gameId === "diablo4" && /\b(?:cosmetic|reliquar(?:y|ies)|Twitch|rewards?)\b/i.test(line)) continue;
    if ((!launch.test(line) && !blizzardLaunch) || excluded.test(line)) continue;
    const namedTitle = seasonTitle(gameId, [line]);
    if (namedTitle && namedTitle !== title) continue;
    // A paragraph mentioning multiple seasons is unsafe to associate automatically.
    if ([...line.matchAll(/\b(?:Season|League|Cycle) \d+\b/gi)].length > 1) continue;
    const date = parseLaunchDate(line, article.published, now);
    if (date) dates.push(date);
  }
  const unique = [...new Set(dates)];
  if (unique.length === 0 && gameId === "poe2" && /\bFull Release\b/i.test(article.title)) {
    const day = parseAnnouncedStartDay(plainText(article.title), article.published, now);
    if (day) return { update: { title, startDate: null, status: "unknown", announcedStart: day, source: article.link, published: article.published } };
  }
  if (unique.length === 0 && gameId === "poe" && headlineTitle &&
      /\bPath of Exile(?: 1)?:/i.test(article.title) &&
      (/\breleases?\b/i.test(article.title) || /^Play Path of Exile/i.test(article.title)) &&
      // Never override an explicit or ambiguous clock time with the fallback.
      !/\b\d{1,2}(?::\d{2}|\s*(?:AM|PM))\b/i.test([...lines.filter((line) => launch.test(line) && !excluded.test(line)), article.title].join(" "))) {
    const startDate = parsePoeLaunchDay(plainText(article.title), article.published, now);
    if (startDate) return { update: { title, startDate, status: "estimated", source: article.link, published: article.published } };
  }
  if (unique.length !== 1) return { reason: "Launch time is missing, ambiguous, or has an unclear year/timezone", suggestedTitle: title };
  return { update: { title, startDate: unique[0], source: article.link, published: article.published } };
}

export function applySeasonUpdates(dataset, gameId, updates, now = new Date()) {
  const result = structuredClone(dataset);
  const game = result.games[gameId];
  const changed = [];
  const stamp = now.toISOString().replace(".000Z", "Z");
  // Conflicting claims are never resolved by array order or a guessed date.
  const byTitle = new Map();
  for (const update of updates) {
    const key = update.title.toLowerCase();
    const group = byTitle.get(key) || [];
    group.push(update);
    byTitle.set(key, group);
  }
  const safe = [...byTitle.values()].flatMap((group) => {
    const precise = group.filter((item) => item.startDate);
    if (!precise.length) {
      const days = group.filter((item) => item.announcedStart);
      return new Set(days.map((item) => JSON.stringify(item.announcedStart))).size === 1 ? [days[0]] : [];
    }
    const official = precise.filter((item) => item.status !== "estimated");
    const preferred = official.length ? official : precise;
    return new Set(preferred.map((item) => item.startDate)).size === 1 ? [preferred[0]] : [];
  });
  const dates = new Map();
  const key = (item) => item.startDate || JSON.stringify(item.announcedStart);
  for (const update of safe) dates.set(key(update), (dates.get(key(update)) || 0) + 1);
  for (const update of safe.filter((item) => dates.get(key(item)) === 1).sort((a, b) => Date.parse(a.startDate || a.announcedStart.date) - Date.parse(b.startDate || b.announcedStart.date))) {
    if (!update.startDate) {
      if (game.nextSeason.status !== "unknown" || update.title.toLowerCase() === game.currentSeason.title.toLowerCase() ||
          Date.parse(update.announcedStart.date) <= Date.parse(game.currentSeason.startDate)) continue;
      const next = { title: update.title, startDate: null, status: "unknown", announcedStart: update.announcedStart };
      if (game.nextSeason.title === next.title && game.nextSeason.announcedStart?.date === next.announcedStart.date && game.nextSeason.announcedStart?.timeZone === next.announcedStart.timeZone) continue;
      game.nextSeason = next;
      game.source = update.source;
      game.lastUpdated = stamp;
      changed.push(`${game.gameName}: ${update.title} — ${update.announcedStart.date} (${update.announcedStart.timeZone}; time TBA)`);
      continue;
    }
    const start = Date.parse(update.startDate);
    const current = Date.parse(game.currentSeason.startDate);
    // Never rewrite history or silently revise an already-confirmed date.
    if (start <= current || update.title.toLowerCase() === game.currentSeason.title.toLowerCase()) continue;
    if (game.nextSeason.status === "confirmed" && game.nextSeason.title?.toLowerCase() === update.title.toLowerCase() && game.nextSeason.startDate !== update.startDate) continue;
    if (start <= now.getTime()) {
      if (update.status === "estimated") continue;
      if (game.nextSeason.status === "confirmed" && Date.parse(game.nextSeason.startDate) > start) continue;
      game.currentSeason = { id: `${gameId}-${update.startDate.slice(0, 10)}-${update.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-$/, "")}`, title: update.title, startDate: update.startDate, endDate: null };
      game.nextSeason = { title: null, startDate: null, status: "unknown" };
    } else {
      if (game.nextSeason.status === "confirmed") continue;
      const next = { title: update.title, startDate: update.startDate, status: update.status || "confirmed" };
      if (game.nextSeason.title === next.title && game.nextSeason.startDate === next.startDate && game.nextSeason.status === next.status) continue;
      game.nextSeason = next;
    }
    game.source = update.source;
    game.lastUpdated = stamp;
    changed.push(`${game.gameName}: ${update.title} — ${update.startDate}`);
  }
  if (changed.length) result.updatedAt = stamp;
  return { dataset: result, changed };
}
