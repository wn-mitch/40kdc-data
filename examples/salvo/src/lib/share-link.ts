/**
 * A Salvo matchup as a link: the attacker, its army and edits, the target and its defences, and
 * the declared scenario, packed into the URL fragment (never sent to a server). Opening the link
 * restores the matchup exactly; an imported list travels as the unit picked from it.
 */
import { deflateSync, inflateSync, strFromU8, strToU8 } from "fflate";

import type { Scenario } from "./scenario.js";
import type { ContextFlags, ManualTarget, PhaseChoice } from "./store.svelte.js";

/** The fragment key the matchup travels under: `#m=<token>`. */
const KEY = "m";

export type SharedMatchup = {
  v: 1;
  attacker: {
    factionId: string | null;
    detachmentIds: string[];
    detachmentCap: number;
    unitId: string | null;
    attachedUnitIds: string[];
    memberModelCounts: Record<string, number>;
    phase: PhaseChoice;
    weaponCounts: Record<string, Record<string, number>>;
    lineInclusion: Record<string, boolean>;
    buffOverrides: Record<string, boolean>;
    manualBuffs: string[];
    contextFlags: ContextFlags;
    targetDistance: number | null;
    supportUnitIds: string[];
    scenario: Scenario;
    mortalSources: string[];
  };
  target: {
    /** A target picked from an imported list travels as its dataset unit. */
    mode: "dataset" | "manual";
    factionId: string | null;
    unitId: string | null;
    presetId: string | null;
    stats: ManualTarget;
    detachmentId: string | null;
    stratagemIds: string[];
    enhancementId: string | null;
    wargear: Record<string, number> | null;
    levers: Record<string, boolean>;
  };
};

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array {
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

/** The matchup as a URL-safe token. */
export function encodeMatchup(matchup: SharedMatchup): string {
  return toBase64Url(deflateSync(strToU8(JSON.stringify(matchup)), { level: 9 }));
}

/** The matchup a token carries, or null when it is not one this version of Salvo wrote. */
export function decodeMatchup(token: string): SharedMatchup | null {
  try {
    const value = JSON.parse(strFromU8(inflateSync(fromBase64Url(token)))) as SharedMatchup;
    return value?.v === 1 && value.attacker && value.target ? value : null;
  } catch {
    return null;
  }
}

/** The link that opens `matchup` from `base` (the page's own URL without its fragment). */
export function matchupLink(base: string, matchup: SharedMatchup): string {
  return `${base.split("#")[0]}#${KEY}=${encodeMatchup(matchup)}`;
}

/** The matchup in a URL fragment (`#m=…`), if it carries one. */
export function matchupFromHash(hash: string): SharedMatchup | null {
  const token = new URLSearchParams(hash.replace(/^#/, "")).get(KEY);
  return token ? decodeMatchup(token) : null;
}
