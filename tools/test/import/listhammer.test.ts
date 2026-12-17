import { describe, it, expect } from "vitest";
import {
  fetchListhammerList,
  listhammerListId,
  listhammerListText,
} from "../../src/import/listhammer.js";

const summary = (player: Record<string, unknown>) => ({ result: { event_players: player } });

function stubFetch(status: number, body: unknown): { fetch: typeof fetch; urls: string[] } {
  const urls: string[] = [];
  const f = (async (url: string) => {
    urls.push(url);
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { fetch: f, urls };
}

describe("listhammerListId", () => {
  it("reads the id from a list link, with or without scheme, www, query or trailing slash", () => {
    expect(listhammerListId("https://listhammer.info/list/43195440e3860f330f")).toBe("43195440e3860f330f");
    expect(listhammerListId("  listhammer.info/list/9969e68c433073a240/  ")).toBe("9969e68c433073a240");
    expect(listhammerListId("http://www.listhammer.info/list/abc123?ref=x")).toBe("abc123");
  });

  it("rejects other sites, other Listhammer pages, and links inside longer text", () => {
    expect(listhammerListId("https://listhammer.info/events/8db6f61d9d0c3948a5")).toBeNull();
    expect(listhammerListId("https://notlisthammer.info/list/abc123")).toBeNull();
    expect(listhammerListId("My list https://listhammer.info/list/abc123")).toBeNull();
  });
});

describe("listhammerListText", () => {
  it("prefers the organiser's override over the submitted text", () => {
    expect(listhammerListText(summary({ listText: "submitted", listTextOverride: "fixed" }))).toBe("fixed");
    expect(listhammerListText(summary({ listText: "submitted", listTextOverride: null }))).toBe("submitted");
    expect(listhammerListText(summary({ listText: "  ", listTextOverride: "" }))).toBeNull();
    expect(listhammerListText({ result: null })).toBeNull();
  });
});

describe("fetchListhammerList", () => {
  it("asks the given origin's listSummary for the link's id", async () => {
    const stub = stubFetch(200, summary({ listText: "Army (2000 points)" }));
    const r = await fetchListhammerList("https://listhammer.info/list/abc123", {
      origin: "https://proxy.example/listhammer/",
      fetch: stub.fetch,
    });
    expect(r).toEqual({ ok: true, text: "Army (2000 points)" });
    expect(stub.urls).toEqual(["https://proxy.example/listhammer/api/listSummary?listId=abc123"]);
  });

  it("reports an unknown id, which Listhammer answers 200 with a null result", async () => {
    const r = await fetchListhammerList("listhammer.info/list/abc123", { fetch: stubFetch(200, { result: null }).fetch });
    expect(r).toEqual({ ok: false, message: "Listhammer has no list with that link" });
  });

  it("does not fetch for a non-Listhammer input", async () => {
    const stub = stubFetch(200, {});
    const r = await fetchListhammerList("Army (2000 points)", { fetch: stub.fetch });
    expect(r.ok).toBe(false);
    expect(stub.urls).toEqual([]);
  });
});
