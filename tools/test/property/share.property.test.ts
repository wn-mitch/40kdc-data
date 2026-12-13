import { describe, expect, it } from "vitest";
import {
  decodeShareList,
  encodeShareList,
  type ShareBattleSize,
  type ShareList,
  type ShareLoadoutEntry,
  type ShareUnit,
} from "../../src/share/codec.js";
import {
  decodeShareToken,
  encodeShareToken,
  ShareRegistryIndex,
  type ShareRegistry,
} from "../../src/share/index.js";
import { SHARE_REGISTRY } from "../../src/share/registry.generated.js";
import { expectMutationCaught, forall, type Rng } from "./pbt.js";

const UNICODE_NAMES = [
  "",
  "A",
  "Strike Force Alpha",
  "T’au Brôkhyr — 2000pts",
  "日本語リスト ⚔️",
  "Κόσμος / Ελληνικά",
  "Line\tTab & Quotes \"'",
] as const;

const UNICODE_GRANTS = [
  "CHARACTER",
  "BATTLELINE",
  "T’AU EMPIRE",
  "BRÔKHYR",
  "カスタム",
] as const;

const VARINT_BOUNDARIES = [1, 2, 5, 10, 127, 128, 129, 255, 16383, 16384] as const;

function genShareList(rng: Rng, registry: ShareRegistry = SHARE_REGISTRY): ShareList {
  const factions = registry.kinds.faction;
  const detachments = registry.kinds.detachment;
  const units = registry.kinds.unit;
  const wargear = registry.kinds.wargear;
  const enhancements = registry.kinds.enhancement;
  const allyRules = registry.kinds.ally_rule;
  const dispositions = registry.kinds.disposition;

  const canonical = (id: string): string => registry.aliases[id] ?? id;
  const unitCount = rng.int(0, 7);
  const builtUnits: ShareUnit[] = [];

  for (let i = 0; i < unitCount; i++) {
    const isAlly = allyRules.length > 0 && factions.length > 0 && rng.bool(0.2);
    const hasEnh = enhancements.length > 0 && rng.bool(0.35);
    const hasAttach = i > 0 && rng.bool(0.3);
    const grantCount = rng.bool(0.35) ? rng.int(1, 3) : 0;
    const loadoutCount = wargear.length > 0 && rng.bool(0.75) ? rng.int(1, 4) : 0;

    const loadout: ShareLoadoutEntry[] = [];
    for (let l = 0; l < loadoutCount; l++) {
      const wgId = canonical(rng.pick(wargear));
      const count = rng.bool(0.25) ? rng.pick(VARINT_BOUNDARIES) : rng.int(1, 20);
      loadout.push([wgId, count]);
    }

    builtUnits.push({
      datasheetId: canonical(rng.pick(units)),
      modelCount: rng.bool(0.25) ? rng.pick(VARINT_BOUNDARIES) : rng.int(1, 20),
      isWarlord: rng.bool(0.15),
      enhancementId: hasEnh ? canonical(rng.pick(enhancements)) : null,
      allyFactionId: isAlly ? canonical(rng.pick(factions)) : null,
      allyRuleId: isAlly ? canonical(rng.pick(allyRules)) : null,
      attachedToOrdinal: hasAttach ? rng.int(0, i - 1) : null,
      grants: Array.from({ length: grantCount }, () => rng.pick(UNICODE_GRANTS)),
      loadout,
    });
  }

  const detCount = detachments.length > 0 ? rng.int(0, Math.min(3, detachments.length)) : 0;
  const battleSize: ShareBattleSize = rng.bool(0.5) ? "strike-force" : "incursion";

  return {
    name: rng.pick(UNICODE_NAMES),
    factionId: factions.length > 0 && rng.bool(0.85) ? canonical(rng.pick(factions)) : null,
    detachmentIds: Array.from({ length: detCount }, () => canonical(rng.pick(detachments))),
    battleSize,
    disposition: dispositions.length > 0 && rng.bool(0.75) ? canonical(rng.pick(dispositions)) : null,
    units: builtUnits,
  };
}

function* shrinkShareList(list: ShareList): Iterable<ShareList> {
  if (list.units.length > 0) {
    yield {
      ...list,
      units: list.units.slice(0, -1).map((u) => ({
        ...u,
        attachedToOrdinal:
          u.attachedToOrdinal !== null && u.attachedToOrdinal >= list.units.length - 1
            ? null
            : u.attachedToOrdinal,
      })),
    };
  }
  if (list.detachmentIds.length > 0) {
    yield { ...list, detachmentIds: list.detachmentIds.slice(0, -1) };
  }
  if (list.name.length > 0) {
    yield { ...list, name: "" };
  }
}

describe("Property tests: share-v1 tokens", () => {
  it("round-trips valid lists across optional fields, attachments, Unicode, and varint boundaries", () => {
    forall(
      "share-token-roundtrip",
      (rng) => genShareList(rng, SHARE_REGISTRY),
      (list) => {
        const token = encodeShareToken(list);
        expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
        const decoded = decodeShareToken(token);
        expect(decoded.ok).toBe(true);
        if (decoded.ok) {
          expect(decoded.list).toEqual(list);
        }
      },
      { trials: 120, seed: 0x248101, shrink: shrinkShareList },
    );
  });

  it("handles historical tokens, registry additions, aliases, and stale registry slots", () => {
    const v1: ShareRegistry = {
      version: 1,
      kinds: {
        faction: ["space-marines", "aeldari"],
        detachment: ["gladius-task-force", "old-detachment-id"],
        unit: ["intercessor-squad", "old-unit-id", "captain"],
        wargear: ["bolt-rifle", "old-weapon-id", "power-fist"],
        enhancement: ["artificer-armour"],
        ally_rule: ["freeblades"],
        disposition: ["take-and-hold"],
      },
      aliases: {},
      tombstones: [],
    };
    const v2: ShareRegistry = {
      version: 2,
      kinds: {
        faction: [...v1.kinds.faction, "tyranids"],
        detachment: [...v1.kinds.detachment, "vanguard-onslaught"],
        unit: [...v1.kinds.unit, "termagants"],
        wargear: [...v1.kinds.wargear, "fleshborer"],
        enhancement: [...v1.kinds.enhancement, "stalking-forward"],
        ally_rule: [...v1.kinds.ally_rule],
        disposition: [...v1.kinds.disposition, "purge-the-foe"],
      },
      aliases: {
        "old-detachment-id": "new-detachment-id",
        "old-unit-id": "new-unit-id",
        "old-weapon-id": "new-weapon-id",
      },
      tombstones: ["old-unit-id"],
    };

    const idx1 = new ShareRegistryIndex(v1);
    const idx2 = new ShareRegistryIndex(v2);

    // 1. Historical v1 tokens decode cleanly under v2, rewriting aliased IDs.
    forall(
      "historical-v1-decodes-under-v2-with-aliases",
      (rng) => genShareList(rng, v1),
      (list) => {
        const token = encodeShareList(list, idx1);
        const decoded = decodeShareList(token, idx2);
        expect(decoded.ok).toBe(true);
        if (!decoded.ok) return;

        const rewrite = (id: string | null): string | null =>
          id === null ? null : (v2.aliases[id] ?? id);
        const expected: ShareList = {
          ...list,
          factionId: rewrite(list.factionId),
          detachmentIds: list.detachmentIds.map((d) => v2.aliases[d] ?? d),
          disposition: rewrite(list.disposition),
          units: list.units.map((u) => ({
            ...u,
            datasheetId: v2.aliases[u.datasheetId] ?? u.datasheetId,
            enhancementId: rewrite(u.enhancementId),
            allyFactionId: rewrite(u.allyFactionId),
            allyRuleId: rewrite(u.allyRuleId),
            loadout: u.loadout.map(([wg, cnt]) => [v2.aliases[wg] ?? wg, cnt]),
          })),
        };
        expect(decoded.list).toEqual(expected);

        // Encoding the rewritten list under v2 produces the exact same token bytes
        // except for the registryVersion header varint (which is 1 vs 2).
        const reencoded = encodeShareList(decoded.list, idx2);
        const decodedAgain = decodeShareList(reencoded, idx2);
        expect(decodedAgain).toEqual({ ok: true, list: expected });
      },
      { trials: 80, seed: 0x248102, shrink: shrinkShareList },
    );

    // 2. Tokens using newly added v2 slots report stale-registry when decoded under v1.
    const v2OnlyList: ShareList = {
      name: "New Tyranids",
      factionId: "tyranids",
      detachmentIds: ["vanguard-onslaught"],
      battleSize: "strike-force",
      disposition: "purge-the-foe",
      units: [
        {
          datasheetId: "termagants",
          modelCount: 10,
          isWarlord: true,
          enhancementId: "stalking-forward",
          allyFactionId: null,
          allyRuleId: null,
          attachedToOrdinal: null,
          grants: [],
          loadout: [["fleshborer", 10]],
        },
      ],
    };
    const v2Token = encodeShareList(v2OnlyList, idx2);
    expect(decodeShareList(v2Token, idx1)).toEqual({ ok: false, reason: "stale-registry" });
    expect(decodeShareList(v2Token, idx2)).toEqual({ ok: true, list: v2OnlyList });
  });

  it("rejects malformed, truncated, and corrupted tokens without throwing", () => {
    forall(
      "malformed-share-tokens-rejected",
      (rng) => {
        const valid = encodeShareToken(genShareList(rng, SHARE_REGISTRY));
        const mode = rng.int(0, 3);
        if (mode === 0) return "";
        if (mode === 1) return valid.slice(0, rng.int(1, Math.max(1, valid.length - 2)));
        if (mode === 2) return `!!!${valid}###`;
        // Flip the first character to corrupt the formatVersion byte
        const first = valid[0] === "A" ? "Z" : "A";
        return first + valid.slice(1);
      },
      (badToken) => {
        const res = decodeShareToken(badToken);
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(["malformed", "stale-registry"]).toContain(res.reason);
        }
      },
      { trials: 80, seed: 0x248103 },
    );
  });

  it("catches deliberate mutations (dropping an attachment)", () => {
    expectMutationCaught("drop-unit-attachment", () => {
      const list: ShareList = {
        name: "Attached",
        factionId: SHARE_REGISTRY.kinds.faction[0]!,
        detachmentIds: [SHARE_REGISTRY.kinds.detachment[0]!],
        battleSize: "strike-force",
        disposition: SHARE_REGISTRY.kinds.disposition[0]!,
        units: [
          {
            datasheetId: SHARE_REGISTRY.kinds.unit[0]!,
            modelCount: 5,
            isWarlord: false,
            enhancementId: null,
            allyFactionId: null,
            allyRuleId: null,
            attachedToOrdinal: null,
            grants: [],
            loadout: [],
          },
          {
            datasheetId: SHARE_REGISTRY.kinds.unit[1]!,
            modelCount: 1,
            isWarlord: true,
            enhancementId: null,
            allyFactionId: null,
            allyRuleId: null,
            attachedToOrdinal: 0,
            grants: [],
            loadout: [],
          },
        ],
      };
      const token = encodeShareToken(list);
      const decoded = decodeShareToken(token);
      expect(decoded.ok).toBe(true);
      if (decoded.ok) {
        // Deliberately drop the attachment before asserting equality
        const mutated = {
          ...decoded.list,
          units: decoded.list.units.map((u) => ({ ...u, attachedToOrdinal: null })),
        };
        expect(mutated).toEqual(list);
      }
    });
  });
});
