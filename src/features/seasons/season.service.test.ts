import { describe, expect, it } from "vitest";
import bundled from "../../data/default-seasons.json";
import { SeasonService, type SeasonCache, type SeasonRemoteSource } from "./season.service";
import type { SeasonDataset } from "./season.types";

class MemoryCache implements SeasonCache {
  written: SeasonDataset | null = null;
  constructor(private value: unknown = null, private readonly shouldThrow = false) {}
  async read(): Promise<unknown> { if (this.shouldThrow) throw new Error("unavailable"); return this.value; }
  async write(dataset: SeasonDataset): Promise<void> { this.written = dataset; this.value = dataset; }
}

const source = (value: unknown, shouldThrow = false): SeasonRemoteSource => ({ fetch: async () => { if (shouldThrow) throw new Error("offline"); return value; } });

describe("SeasonService", () => {
  it("refreshes the missed Diablo and PoE 2 announcements and retains them offline", async () => {
    const old = structuredClone(bundled) as SeasonDataset;
    old.updatedAt = "2026-11-14T06:18:05Z";
    old.games.diablo4.currentSeason = { id: "d4-previous", title: "Season of Hell's Legacy", startDate: "2026-09-15T16:30:00Z" };
    old.games.poe2.nextSeason = { title: null, startDate: null, status: "unknown" };
    const published = structuredClone(old);
    published.updatedAt = "2026-12-01T20:00:00Z";
    published.games.diablo4.currentSeason = { id: "d4-tyrael", title: "Season of Tyrael’s Gambit", startDate: "2026-12-01T17:30:00Z" };
    published.games.poe2.nextSeason = { title: "Conquerors of Wraeclast", startDate: null, status: "unknown", announcedStart: { date: "2026-12-11", timeZone: "America/Los_Angeles" } };
    const cache = new MemoryCache(old);
    const service = new SeasonService(cache, source(published), old);
    const result = await service.refresh((await service.loadLocal()).data);
    expect(result.origin).toBe("remote");
    expect(result.data.games.diablo4.currentSeason.title).toBe("Season of Tyrael’s Gambit");
    expect(result.data.games.poe2.nextSeason.title).toBe("Conquerors of Wraeclast");
    expect(result.data.games.poe2.nextSeason.announcedStart?.date).toBe("2026-12-11");
    const offline = await new SeasonService(cache, source(null, true), old).resolve();
    expect(offline.origin).toBe("cache");
    expect(offline.data).toEqual(result.data);
  });

  it("refreshes an unknown PoE season from the published estimated launch without reinstalling", async () => {
    const old = structuredClone(bundled) as SeasonDataset;
    old.updatedAt = "2026-10-31T05:37:33.139Z";
    old.games.poe.nextSeason = { title: null, startDate: null, status: "unknown" };
    const published = structuredClone(old);
    published.updatedAt = "2026-11-11T19:00:00Z";
    published.games.poe.lastUpdated = published.updatedAt;
    published.games.poe.nextSeason = { title: "Covens of Umbra", startDate: "2026-11-13T21:00:00Z", status: "estimated" };
    const cache = new MemoryCache(old);
    const service = new SeasonService(cache, source(published), old);
    const local = await service.loadLocal();
    expect(local.data.games.poe.nextSeason.status).toBe("unknown");
    const result = await service.refresh(local.data);
    expect(result.origin).toBe("remote");
    expect(result.data.games.poe.nextSeason).toEqual({ title: "Covens of Umbra", startDate: "2026-11-13T21:00:00Z", status: "estimated" });
    expect(cache.written?.games.poe.nextSeason).toEqual(result.data.games.poe.nextSeason);
  });

  it("loads valid remote data first and caches it", async () => {
    const remoteData = structuredClone(bundled) as SeasonDataset;
    remoteData.updatedAt = "2026-09-29T12:00:00Z";
    const cache = new MemoryCache();
    const result = await new SeasonService(cache, source(remoteData)).resolve();
    expect(result.origin).toBe("remote");
    expect(cache.written?.updatedAt).toBe(remoteData.updatedAt);
  });

  it("falls back to a valid cache when remote is unavailable", async () => {
    const result = await new SeasonService(new MemoryCache(bundled), source(null, true)).resolve();
    expect(result.origin).toBe("cache");
  });

  it("falls back to bundled data for corrupt or unavailable caches", async () => {
    expect((await new SeasonService(new MemoryCache("corrupt")).loadLocal()).origin).toBe("bundled");
    expect((await new SeasonService(new MemoryCache(null, true)).loadLocal()).origin).toBe("bundled");
  });

  it("replaces an older valid cache with newer bundled data", async () => {
    const older = structuredClone(bundled) as SeasonDataset;
    older.updatedAt = "2026-09-28T12:00:00Z";
    older.games.projectDiablo2.currentSeason = { id: "pd2-placeholder", title: "Current Season", startDate: "2026-08-01T00:00:00Z", endDate: null };
    const cache = new MemoryCache(older);
    const result = await new SeasonService(cache).loadLocal();
    expect(result.origin).toBe("bundled");
    expect(result.data.games.projectDiablo2.currentSeason.id).toBe(bundled.games.projectDiablo2.currentSeason.id);
    expect(cache.written?.updatedAt).toBe(bundled.updatedAt);
  });

  it("rejects malformed remote data without replacing the cache", async () => {
    const cache = new MemoryCache(bundled);
    const result = await new SeasonService(cache, source({ schemaVersion: 1 })).resolve();
    expect(result.origin).toBe("cache");
    expect(cache.written).toBeNull();
  });

  it("keeps current data when a refresh is not newer", async () => {
    const cache = new MemoryCache();
    const result = await new SeasonService(cache, source(bundled)).refresh(bundled as SeasonDataset);
    expect(result.data.updatedAt).toBe(bundled.updatedAt);
    expect(cache.written).toBeNull();
  });
});
