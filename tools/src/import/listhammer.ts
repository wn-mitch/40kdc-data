/**
 * Listhammer (listhammer.info) list links. A link such as
 * `https://listhammer.info/list/43195440e3860f330f` names a list whose text is
 * served by Listhammer's `/api/listSummary` endpoint as the GW app export, which
 * the `gw` importer already reads. These helpers turn a link into that text;
 * nothing here parses the list itself.
 */

/** Listhammer's own origin. Browsers need a CORS proxy in its place. */
export const LISTHAMMER_ORIGIN = "https://listhammer.info";

const LINK = /^(?:https?:\/\/)?(?:www\.)?listhammer\.info\/list\/([A-Za-z0-9]+)\/?(?:[?#]\S*)?$/i;

/** The list id when `input` is (only) a Listhammer list link, else null. */
export function listhammerListId(input: string): string | null {
  return LINK.exec(input.trim())?.[1] ?? null;
}

/**
 * The list text inside a `/api/listSummary` response: the organiser's override
 * when there is one, else the submitted text. Null when the response has none.
 */
export function listhammerListText(summary: unknown): string | null {
  const player = (summary as { result?: { event_players?: Record<string, unknown> } } | null)?.result
    ?.event_players;
  for (const text of [player?.listTextOverride, player?.listText]) {
    if (typeof text === "string" && text.trim()) return text;
  }
  return null;
}

export type ListhammerFetchResult = { ok: true; text: string } | { ok: false; message: string };

/**
 * Fetch the list text a Listhammer link names. `origin` replaces
 * {@link LISTHAMMER_ORIGIN} for a proxy that serves the same `/api/listSummary`
 * path; browsers need one because Listhammer sends no CORS headers.
 */
export async function fetchListhammerList(
  link: string,
  opts: { origin?: string; fetch?: typeof fetch } = {},
): Promise<ListhammerFetchResult> {
  const id = listhammerListId(link);
  if (!id) return { ok: false, message: "not a Listhammer list link" };
  const origin = (opts.origin ?? LISTHAMMER_ORIGIN).replace(/\/$/, "");
  const doFetch = opts.fetch ?? fetch;
  let res: Response;
  try {
    res = await doFetch(`${origin}/api/listSummary?listId=${encodeURIComponent(id)}`);
  } catch {
    return { ok: false, message: "couldn't reach Listhammer" };
  }
  if (!res.ok) return { ok: false, message: `Listhammer answered ${res.status}` };
  // An unknown id comes back 200 with `{"result":null}`.
  const summary = (await res.json().catch(() => null)) as { result?: unknown } | null;
  if (!summary?.result) return { ok: false, message: "Listhammer has no list with that link" };
  const text = listhammerListText(summary);
  return text ? { ok: true, text } : { ok: false, message: "that Listhammer list has no text list" };
}
