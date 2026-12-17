/** The Listhammer pass-through: forwards listSummary for a well-formed id only. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./helpers";

afterEach(() => vi.unstubAllGlobals());

describe("GET /listhammer/api/listSummary", () => {
  it("forwards a well-formed id to Listhammer and returns its JSON with CORS", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      urls.push(String(url));
      return new Response(JSON.stringify({ result: { event_players: { listText: "Army" } } }), { status: 200 });
    });
    const res = await api("/listhammer/api/listSummary?listId=abc123");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ result: { event_players: { listText: "Army" } } });
    expect(urls).toEqual(["https://listhammer.info/api/listSummary?listId=abc123"]);
  });

  it("rejects an id that could steer the upstream request", async () => {
    const spy = vi.fn();
    vi.stubGlobal("fetch", spy);
    expect((await api("/listhammer/api/listSummary?listId=abc%26x%3D1")).status).toBe(400);
    expect((await api("/listhammer/api/listSummary")).status).toBe(400);
    expect(spy).not.toHaveBeenCalled();
  });

  it("maps an upstream failure to 502", async () => {
    vi.stubGlobal("fetch", async () => new Response("nope", { status: 500 }));
    expect((await api("/listhammer/api/listSummary?listId=abc123")).status).toBe(502);
  });
});
