/**
 * Unit tests for the native list-builder logic. Runs in node against the
 * embedded dataset twin (no browser). The Roster round-trip is also pinned
 * cross-impl in 40kdc-data's conformance suite; here we verify the builder's
 * own derivations and that what it emits re-imports unchanged.
 */
import { describe, it, expect } from 'vitest';
import { ds } from './dataset';
import {
	emptyBuilderState,
	baseUnitPoints,
	pointsTierMissing,
	unitPoints,
	unitsForFaction,
	detachmentsForFaction,
	eligibleEnhancements,
	defaultLoadout,
	builderUnitToDatacardData,
	wargearOptionsFor,
	loadoutViolations,
	totalPoints,
	pointsLimit,
	nextCopyCost,
	canAfford,
	builderViolations,
	detachmentTagConflicts,
	builderToRoster,
	builderToRosterJson,
	rosterTextToBuilderState,
	unitRaw,
	groupUnitsByRole,
	groupDraftByRole,
	roleOf,
	sectionOf,
	cloneBuilderUnit,
	loadoutSummary,
	reconcileLoadout,
	withModelCount,
	loadoutBounds,
	clampCount,
	itemName,
	unitTypeKeywords,
	alliesForState,
	allyPointsLimit,
	unitMatchesQuery,
	groupAlliesByGod,
	canBeWarlord,
	isLeader,
	attachableBodyguards,
	effectiveKeywords,
	configurationSuggestionsFor,
	applyConfigurationSuggestion,
	selectableGrantsFor,
	chapterBarredIds,
	otherFactionUnits,
	type BuilderState,
	type BuilderUnit,
} from './builder';
import { tryImportRoster } from '@alpaca-software/40kdc-data';

/** First Space Marines unit with a points table and a model-count range. */
function sampleUnit() {
	const u = unitsForFaction('adeptus-astartes').find(
		(x) => (x.points?.length ?? 0) > 0 && x.model_count != null,
	);
	if (!u) throw new Error('no sample SM unit with points + model_count');
	return u;
}

function makeUnit(datasheetId: string, modelCount: number): BuilderUnit {
	const raw = unitRaw(datasheetId)!;
	return {
		key: 'k0',
		datasheetId,
		modelCount,
		loadout: defaultLoadout(raw, modelCount),
		enhancementId: null,
		isWarlord: false,
	};
}

describe('builder points', () => {
	it('picks the highest tier whose threshold the model count reaches', () => {
		const u = sampleUnit();
		const tiers = (u.points ?? []).slice().sort((a, b) => a.models - b.models);
		expect(tiers.length).toBeGreaterThan(0);
		// At each tier's model count, cost equals that tier's cost.
		for (const t of tiers) {
			expect(baseUnitPoints(u, t.models)).toBe(t.cost);
		}
		// Below the smallest tier, falls back to the smallest tier's cost.
		expect(baseUnitPoints(u, tiers[0].models - 1)).toBe(tiers[0].cost);
	});

	it('flags a model count below the smallest points tier', () => {
		const u = sampleUnit();
		const minModels = Math.min(...(u.points ?? []).map((t) => t.models));
		expect(pointsTierMissing(u, minModels - 1)).toBe(true);
		expect(pointsTierMissing(u, minModels)).toBe(false);
	});

	// Regression for the reported crash: resizing a range-priced unit (Reavers:
	// 3 models @75, or 4–6 models @150) must price every size in the range at
	// 150 — not fall through to the 3-model tier (75) — and a count outside the
	// range must be flagged, never silently mispriced.
	it('prices every size of a range-priced unit and flags oversize (range resize)', () => {
		const fac = 'drukhari';
		const raw = unitRaw('reavers', undefined, fac)!;
		expect(baseUnitPoints(raw, 3)).toBe(75);
		for (const n of [4, 5, 6]) expect(baseUnitPoints(raw, n)).toBe(150);
		const mk = (mc: number, key: string): BuilderUnit => ({
			key,
			datasheetId: 'reavers',
			modelCount: mc,
			loadout: defaultLoadout(raw, mc),
			enhancementId: null,
			isWarlord: false,
		});
		// A 5-model squad is priced at the 4-6 tier (the regression priced it at the 3-model 75);
		// Reavers carry no priced wargear.
		expect(totalPoints({ ...emptyBuilderState(), factionId: fac, units: [mk(5, 'v')] })).toBe(150);
		// Below the floor and above the ceiling are flagged; legal sizes are not.
		expect(pointsTierMissing(raw, 2)).toBe(true);
		expect(pointsTierMissing(raw, 6)).toBe(false);
		expect(pointsTierMissing(raw, 7)).toBe(true);
		const over = { ...emptyBuilderState(), factionId: fac, units: [mk(7, 'o')] };
		expect(builderViolations(over).some((iss) => iss.unitKey === 'o')).toBe(true);
	});

	// Issue 75: a unit's displayed cost includes its per-item MFM wargear costs
	// summed over the final loadout. A Terminator Assault Squad's storm shields
	// (10 pts each since the 2026-12-09 MFM) are priced, so five of them add 50 to the base.
	it('charges wargear_costs over the loadout (Terminator Assault Squad storm shields)', () => {
		const fac = 'adeptus-astartes';
		const raw = unitRaw('terminator-assault-squad', undefined, fac)!;
		expect(raw.wargear_costs).toContainEqual({ item_id: 'storm-shield', cost: 10 });
		const bu: BuilderUnit = {
			key: 'tas',
			datasheetId: 'terminator-assault-squad',
			modelCount: 5,
			loadout: new Map(defaultLoadout(raw, 5)).set('storm-shield', 5),
			enhancementId: null,
			isWarlord: false,
		};
		const base = baseUnitPoints(raw, 5);
		expect(unitPoints(bu, fac)).toBe(base + 50);
		// Dropping the shields drops the surcharge.
		const noShields: BuilderUnit = { ...bu, loadout: new Map(bu.loadout).set('storm-shield', 0) };
		expect(unitPoints(noShields, fac)).toBe(base);
	});

	it('sums unit points across the draft', () => {
		const u = sampleUnit();
		const minModels = u.model_count?.min ?? 1;
		const state: BuilderState = {
			...emptyBuilderState(),
			factionId: 'adeptus-astartes',
			units: [makeUnit(u.id, minModels), makeUnit(u.id, minModels)],
		};
		expect(totalPoints(state)).toBe(2 * baseUnitPoints(u, minModels));
	});

	it('prices repeated ordinal-banded units by army copy', () => {
		// World Eaters Chaos Terminators: 175 for your 1st–2nd copy, 185 for the 3rd+.
		const we = 'world-eaters';
		const raw = unitRaw('chaos-terminators', undefined, we)!;
		const mk = (key: string): BuilderUnit => ({
			key,
			datasheetId: 'chaos-terminators',
			modelCount: 5,
			loadout: defaultLoadout(raw, 5),
			enhancementId: null,
			isWarlord: false,
		});
		const state: BuilderState = {
			...emptyBuilderState(),
			factionId: we,
			units: [mk('a'), mk('b'), mk('c')],
		};
		expect(baseUnitPoints(raw, 5, 1)).toBe(175);
		expect(baseUnitPoints(raw, 5, 3)).toBe(185);
		expect(totalPoints(state)).toBe(175 + 175 + 185);
	});

	// Regression guard (the original World Eaters export bug): the *exported*
	// roster — not just the in-memory total — must carry ordinal-aware per-unit
	// points. A single Chaos Terminators unit exports at 175 (band #1–2), never
	// 185 (band #3+), and the 3rd identical copy steps up to 185.
	it('threads ordinal pricing all the way through builderToRoster', () => {
		const we = 'world-eaters';
		const raw = unitRaw('chaos-terminators', undefined, we)!;
		const mk = (key: string): BuilderUnit => ({
			key,
			datasheetId: 'chaos-terminators',
			modelCount: 5,
			loadout: defaultLoadout(raw, 5),
			enhancementId: null,
			isWarlord: false,
		});

		// A lone unit: 175, not 185.
		const solo = builderToRoster({ ...emptyBuilderState(), factionId: we, units: [mk('a')] });
		expect(solo.units[0].points).toBe(175);
		expect(solo.points.total_computed).toBe(175);

		// Three copies: the 3rd crosses into the higher band.
		const three = builderToRoster({
			...emptyBuilderState(),
			factionId: we,
			units: [mk('a'), mk('b'), mk('c')],
		});
		expect(three.units.map((u) => u.points)).toEqual([175, 175, 185]);
		expect(three.points.total_computed).toBe(535);
	});

	it('carries the selected/forced disposition onto the roster (force_disposition)', () => {
		// The builder auto-locks a detachment's sole disposition into state.disposition;
		// builderToRoster must thread it onto the roster so exports (e.g. ATC) print it
		// instead of an em dash. Regression for the live list-builder ATC export.
		const we = 'world-eaters';
		const withDisp = builderToRoster({ ...emptyBuilderState(), factionId: we, disposition: 'take-and-hold' });
		expect(withDisp.force_disposition).toBe('take-and-hold');
		expect(builderToRoster({ ...emptyBuilderState(), factionId: we }).force_disposition).toBeNull();
	});
});

describe('builder validity: attachment roles + Force Disposition', () => {
	const fac = 'adepta-sororitas';
	const mkUnit = (key: string, id: string, extra: Partial<BuilderUnit> = {}): BuilderUnit => {
		const raw = unitRaw(id, undefined, fac)!;
		const mc = raw.model_count?.min ?? 1;
		return {
			key,
			datasheetId: id,
			modelCount: mc,
			loadout: defaultLoadout(raw, mc),
			enhancementId: null,
			isWarlord: false,
			...extra,
		};
	};

	it('emits attachment_role "support" for a Support character, not "leader"', () => {
		// Imagifier is a Support unit (attachment_role: "support") — it joins a
		// host but does not lead it, so its exported row must say "support".
		const host = mkUnit('h', 'battle-sisters-squad', { isWarlord: true });
		const support = mkUnit('s', 'imagifier', { attachedToKey: 'h' });
		const roster = builderToRoster({
			...emptyBuilderState(),
			factionId: fac,
			disposition: 'take-and-hold',
			units: [host, support],
		});
		expect(roster.units.find((u) => u.ref.id === 'imagifier')?.leader_attachment?.role).toBe(
			'support',
		);
	});

	it('flags a Support unit taken solo (cannot lead — must attach to a host)', () => {
		const solo = mkUnit('s', 'imagifier', { isWarlord: true });
		const state = { ...emptyBuilderState(), factionId: fac, disposition: 'take-and-hold', units: [solo] };
		expect(
			builderViolations(state).some(
				(v) => v.unitKey === 's' && /Support unit cannot be taken solo/.test(v.message),
			),
		).toBe(true);
	});

	it('flags a missing Force Disposition and clears once one is set', () => {
		const u = mkUnit('a', 'palatine', { isWarlord: true });
		const noDisp = { ...emptyBuilderState(), factionId: fac, disposition: null, units: [u] };
		expect(builderViolations(noDisp).some((v) => /Force Disposition/.test(v.message))).toBe(true);
		const withDisp = { ...noDisp, disposition: 'take-and-hold' };
		expect(builderViolations(withDisp).some((v) => /Force Disposition/.test(v.message))).toBe(false);
	});
});

describe('builder default loadout', () => {
	// Regression guard (the other half of the World Eaters export bug): a
	// freshly-added unit must default to the legal base (no-swap) loadout, NOT the
	// take-every-swap maximal set, which stacked 11×combi / 7×chainfist on 5
	// models. validateLoadout does NOT catch that (messy multi-choice options
	// back off the swap-conflict check), so we assert the defining symptom
	// directly: no weapon is carried by more models than the unit has.
	it('defaults a freshly-added unit to the legal base loadout', () => {
		const we = 'world-eaters';
		const raw = unitRaw('chaos-terminators', undefined, we)!;
		const loadout = defaultLoadout(raw, 5);

		for (const [id, count] of loadout) {
			expect(count, `${id} exceeds the 5-model count`).toBeLessThanOrEqual(5);
		}
		// The legal default is each model's recorded datasheet loadout: combi-bolter
		// + accursed weapon, no swaps — NOT the orphan heavy weapons (heavy-flamer /
		// reaper-autocannon) the old weapon_ids inference wrongly promoted to base.
		expect(Object.fromEntries(loadout)).toEqual({
			'combi-bolter': 5,
			'accursed-weapon': 5,
		});
		// Total ≈ modelCount × weapons-per-model (2): no model over- or under-equipped.
		const total = [...loadout.values()].reduce((a, b) => a + b, 0);
		expect(total).toBe(5 * 2);
	});
});

describe('builder enhancements', () => {
	it('only offers enhancements scoped to the detachment, and only for characters', () => {
		const dets = detachmentsForFaction('adeptus-astartes');
		const det = dets.find((d) => (d.enhancement_ids?.length ?? 0) > 0);
		if (!det) return; // dataset may not carry enhancements yet
		// A non-character unit gets none.
		const squad = unitsForFaction('adeptus-astartes').find(
			(u) => !(u.keywords ?? []).some((k) => k.toLowerCase() === 'character'),
		);
		if (squad) {
			expect(eligibleEnhancements([det.id], squad)).toHaveLength(0);
		}
	});
});

describe('builder export round-trips', () => {
	it('emits roster-json that re-imports with the same units and ids', () => {
		const u = sampleUnit();
		const minModels = u.model_count?.min ?? 1;
		const state: BuilderState = {
			...emptyBuilderState(),
			name: 'Round Trip',
			factionId: 'adeptus-astartes',
			units: [makeUnit(u.id, minModels)],
		};

		const json = builderToRosterJson(state);
		const result = tryImportRoster(json);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.format).toBe('roster-json');
		expect(result.roster.units).toHaveLength(1);
		expect(result.roster.units[0].ref.id).toBe(u.id);
		expect(result.roster.units[0].model_count).toBe(minModels);
	});

	it('seeds a builder state back from its own export', () => {
		const u = sampleUnit();
		const minModels = u.model_count?.min ?? 1;
		const state: BuilderState = {
			...emptyBuilderState(),
			name: 'Seed Me',
			factionId: 'adeptus-astartes',
			disposition: 'take-and-hold',
			units: [makeUnit(u.id, minModels)],
		};

		const json = builderToRosterJson(state);
		const seeded = rosterTextToBuilderState(json, 'Seed Me', 'take-and-hold');
		expect(seeded).not.toBeNull();
		expect(seeded!.units).toHaveLength(1);
		expect(seeded!.units[0].datasheetId).toBe(u.id);
		expect(seeded!.units[0].modelCount).toBe(minModels);
		// Disposition isn't list-encoded; it's carried through the arg.
		expect(seeded!.disposition).toBe('take-and-hold');
	});

	it('returns null when the text is not importable', () => {
		expect(rosterTextToBuilderState('not a list', 'x', null)).toBeNull();
	});
});

describe('builder violations are advisory', () => {
	it('reports a points overrun without throwing', () => {
		const u = sampleUnit();
		const state: BuilderState = {
			...emptyBuilderState(),
			battleSize: 'incursion',
			factionId: 'adeptus-astartes',
			// Enough copies to blow the 1000pt incursion ceiling.
			units: Array.from({ length: 40 }, (_, i) => ({
				...makeUnit(u.id, u.model_count?.min ?? 1),
				key: `k${i}`,
			})),
		};
		const issues = builderViolations(state);
		expect(issues.some((v) => v.unitKey === null && /over the/.test(v.message))).toBe(true);
	});

	it('flags more than one warlord', () => {
		const u = sampleUnit();
		const mc = u.model_count?.min ?? 1;
		const state: BuilderState = {
			...emptyBuilderState(),
			factionId: 'adeptus-astartes',
			units: [
				{ ...makeUnit(u.id, mc), key: 'a', isWarlord: true },
				{ ...makeUnit(u.id, mc), key: 'b', isWarlord: true },
			],
		};
		expect(builderViolations(state).some((v) => /warlord/.test(v.message))).toBe(true);
	});
});

describe('detachment tag conflicts', () => {
	it('flags two detachments that share a tag (only one of that type)', () => {
		// Necrons Awakened Dynasty + Hand of the Dynasty both carry the `dynasty` tag.
		const a = ds.detachments.getAny('awakened-dynasty');
		const b = ds.detachments.getAny('hand-of-the-dynasty');
		expect((a?.tags ?? []).includes('dynasty')).toBe(true);
		expect((b?.tags ?? []).includes('dynasty')).toBe(true);
		const state: BuilderState = {
			...emptyBuilderState(),
			factionId: 'necrons',
			detachmentIds: ['awakened-dynasty', 'hand-of-the-dynasty'],
		};
		const conflicts = detachmentTagConflicts(state);
		expect(conflicts).toHaveLength(1);
		expect(conflicts[0].tag).toBe('dynasty');
		// Named in selection order.
		expect(conflicts[0].detachmentNames).toEqual([a!.name, b!.name]);
		// Surfaces as an army-level advisory chip (never blocks save).
		expect(
			builderViolations(state).some((v) => v.unitKey === null && /dynasty/.test(v.message)),
		).toBe(true);
	});

	it('does not flag a single detachment, or two with no shared tag', () => {
		const single: BuilderState = {
			...emptyBuilderState(),
			factionId: 'necrons',
			detachmentIds: ['awakened-dynasty'],
		};
		expect(detachmentTagConflicts(single)).toHaveLength(0);
		// awakened-dynasty (dynasty) + cryptek-conclave (no tag) → no shared tag.
		const mixed: BuilderState = {
			...emptyBuilderState(),
			factionId: 'necrons',
			detachmentIds: ['awakened-dynasty', 'cryptek-conclave'],
		};
		expect(detachmentTagConflicts(mixed)).toHaveLength(0);
	});

	it('names every detachment carrying a conflicting tag in one entry', () => {
		// Synthetic 3-way share isn't in the dataset; verify the grouping collapses
		// repeated ids of a tagged detachment into a single entry naming each pick.
		const state: BuilderState = {
			...emptyBuilderState(),
			factionId: 'necrons',
			detachmentIds: ['awakened-dynasty', 'hand-of-the-dynasty', 'the-phaerons-armoury'],
		};
		// dynasty: awakened-dynasty + hand-of-the-dynasty; hypercrypt: only phaeron → not a conflict.
		const conflicts = detachmentTagConflicts(state);
		expect(conflicts.map((c) => c.tag)).toEqual(['dynasty']);
		expect(conflicts[0].detachmentNames).toHaveLength(2);
	});
});

describe('builder role grouping', () => {
	it('buckets every picker unit into exactly one section, names sorted', () => {
		const units = unitsForFaction('adeptus-astartes');
		const groups = groupUnitsByRole(units);
		// Partition: total covered == total input, no dupes.
		const covered = groups.reduce((n, g) => n + g.units.length, 0);
		expect(covered).toBe(units.length);
		// Each group's section matches every unit in it, and names are sorted.
		for (const g of groups) {
			for (const u of g.units) expect(sectionOf(u).key).toBe(g.key);
			const names = g.units.map((u) => u.name);
			expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
		}
		// Sections are emitted in ascending display order.
		const orders = groups.map((g) => g.order);
		expect(orders).toEqual([...orders].sort((a, b) => a - b));
	});

	it('splits the un-roled bucket by unit type (Infantry/Beast/Vehicle/…)', () => {
		// A faction with non-battlefield-role units exercises the type split.
		const units = unitsForFaction('tau-empire');
		const groups = groupUnitsByRole(units);
		const otherKeys = groups.map((g) => g.key).filter((k) => k.startsWith('other'));
		// Any un-roled units should land in type-suffixed sections, not one lump.
		for (const g of groups) {
			if (!g.key.startsWith('other:')) continue;
			const type = g.label; // e.g. "Vehicle"
			for (const u of g.units) {
				expect(unitTypeKeywords(u)[0]).toBe(type);
			}
		}
		// If there are un-roled units at all, at least one typed section exists.
		const hasUnroled = units.some((u) => roleOf(u) === 'other' && unitTypeKeywords(u).length > 0);
		if (hasUnroled) {
			expect(otherKeys.some((k) => k.includes(':'))).toBe(true);
		}
	});

	it('roster subtotals sum to the grand total and preserve insertion order', () => {
		const u = sampleUnit();
		const mc = u.model_count?.min ?? 1;
		const state: BuilderState = {
			...emptyBuilderState(),
			factionId: 'adeptus-astartes',
			units: [
				{ ...makeUnit(u.id, mc), key: 'a' },
				{ ...makeUnit(u.id, mc), key: 'b' },
			],
		};
		const groups = groupDraftByRole(state);
		const subtotal = groups.reduce((n, g) => n + g.points, 0);
		expect(subtotal).toBe(totalPoints(state));
		// Same datasheet ⇒ one section, insertion order intact.
		const section = groups.find((g) => g.units.length === 2);
		expect(section).toBeDefined();
		expect(section!.units.map((x) => x.key)).toEqual(['a', 'b']);
	});
});

describe('builder unit clone + display', () => {
	it('clones a configured unit with a fresh key and an independent loadout', () => {
		const u = sampleUnit();
		const original = makeUnit(u.id, u.model_count?.min ?? 1);
		original.isWarlord = true;
		const clone = cloneBuilderUnit(original, 'k1');
		expect(clone.key).toBe('k1');
		expect(clone.isWarlord).toBe(false); // exactly one warlord
		// Mutating the clone's loadout must not touch the original's Map.
		const firstId = [...original.loadout.keys()][0];
		if (firstId) {
			clone.loadout.set(firstId, (original.loadout.get(firstId) ?? 0) + 5);
			expect(clone.loadout.get(firstId)).not.toBe(original.loadout.get(firstId));
		}
	});

	it('summarises the equipped weapons (count> 0) and never throws', () => {
		const units = unitsForFaction('adeptus-astartes');
		for (const u of units.slice(0, 25)) {
			const bu = makeUnit(u.id, u.model_count?.min ?? 1);
			const summary = loadoutSummary(bu);
			expect(typeof summary).toBe('string');
			// Every equipped item's display name appears in the summary.
			for (const [id, count] of bu.loadout) {
				if (count > 0) expect(summary).toContain(itemName(id));
			}
			// Type keywords are a subset of the recognised family.
			expect(unitTypeKeywords(u).length).toBeLessThanOrEqual(10);
		}
	});
});

describe('builder loadout reconciliation', () => {
	it('forces a fixed base weapon to its required count (under-recorded base weapon)', () => {
		const u = unitRaw('kroot-carnivores');
		if (!u) return; // dataset may not carry T'au
		const mc = u.model_count?.min ?? 10;
		// The recorded default loadout is kroot-rifle + close combat weapon on every
		// model. The close combat weapon is a *fixed* base weapon — in the default
		// loadout and swapped by no option (the kroot-rifle, by contrast, is
		// swappable for a tanglebomb launcher / carbine). Simulate an import that
		// under-records that always-on weapon.
		const seeded = new Map<string, number>([['close-combat-weapon', 3]]);
		const fixed = reconcileLoadout('kroot-carnivores', mc, seeded);
		// A fixed base weapon → must be forced back to the model count, no violation.
		expect(fixed.get('close-combat-weapon')).toBe(mc);
		const bu: BuilderUnit = {
			key: 'k',
			datasheetId: 'kroot-carnivores',
			modelCount: mc,
			loadout: fixed,
			enhancementId: null,
			isWarlord: false,
		};
		const issues = builderViolations({
			...emptyBuilderState(),
			factionId: 'tau-empire',
			units: [bu],
		}).filter((v) => v.unitKey === 'k' && /close-combat-weapon/.test(v.message));
		expect(issues).toHaveLength(0);
	});

	it('preserves wargear when the model count changes, and clamps to the datasheet range', () => {
		// Regression: the model-count stepper used to rebuild the loadout from the
		// datasheet default, wiping every wargear swap the player had made (reported
		// on Custodian Guard 4→5; Custodian Wardens keep a count range and a swap
		// since data version 995). withModelCount must reconcile, not reset.
		const raw = unitRaw('custodian-wardens');
		if (!raw?.model_count) return; // dataset may not carry Custodes
		const { min, max } = raw.model_count;
		expect(max, 'need a real count range to exercise the change').toBeGreaterThan(min);

		const bu: BuilderUnit = {
			key: 'k',
			datasheetId: 'custodian-wardens',
			modelCount: min,
			loadout: defaultLoadout(raw, min),
			enhancementId: null,
			isWarlord: false,
		};

		// Pick an optional weapon (min<max) and choose a non-default count for it.
		const bounds = loadoutBounds(bu);
		const swap = [...bounds.entries()].find(([, b]) => b.max > b.min && b.max >= 1);
		expect(swap, 'custodian-wardens should expose a swappable wargear option').toBeTruthy();
		const [swapId, swapBound] = swap!;
		const chosen = clampCount(bounds, swapId, swapBound.min + 1);
		bu.loadout.set(swapId, chosen);

		// The bug: growing the unit must keep the swap, not reset it to default.
		const grown = withModelCount(bu, min + 1);
		expect(grown.modelCount).toBe(min + 1);
		expect(grown.loadout.get(swapId), 'wargear swap survives a model-count change').toBe(chosen);

		// Always-on base weapons (min===max) top up to the new count.
		for (const [id, b] of loadoutBounds(grown)) {
			if (b.min === b.max && b.max > 0) expect(grown.loadout.get(id)).toBe(b.max);
		}

		// Requests outside the datasheet range clamp to it.
		expect(withModelCount(bu, max + 5).modelCount).toBe(max);
		expect(withModelCount(bu, 0).modelCount).toBe(min);
	});
});

describe('valid allies (soup)', () => {
	it('alliesForState offers Daemonic Pact for Chaos Knights with a non-empty pool', () => {
		const groups = alliesForState({ ...emptyBuilderState(), factionId: 'chaos-knights' });
		const pact = groups.find((g) => g.rule.id === 'daemonic-pact');
		expect(pact).toBeDefined();
		expect(pact!.label).toBe('Daemons');
		expect(pact!.units.length).toBeGreaterThan(0);
	});

	it('alliesForState gates detachment-scoped rules on the selected detachment', () => {
		const base = { ...emptyBuilderState(), factionId: 'chaos-knights' };
		const without = alliesForState(base).map((g) => g.rule.id);
		expect(without).not.toContain('iconoclast-fiefdom-damned');
		const withDet = alliesForState({ ...base, detachmentIds: ['iconoclast-fiefdom'] }).map(
			(g) => g.rule.id,
		);
		expect(withDet).toContain('iconoclast-fiefdom-damned');
	});

	it('allyPointsLimit reads the per-battle-size cap', () => {
		const pact = ds.alliedRules.get('daemonic-pact')!;
		expect(allyPointsLimit(pact, 'incursion')).toBe(250);
		expect(allyPointsLimit(pact, 'strike-force')).toBe(500);
	});

	it('unitMatchesQuery matches on name substring and exact keyword', () => {
		const bloodletters = unitRaw('bloodletters', 'chaos-daemons')!;
		expect(unitMatchesQuery(bloodletters, 'blood')).toBe(true); // name
		expect(unitMatchesQuery(bloodletters, 'Khorne')).toBe(true); // keyword
		expect(unitMatchesQuery(bloodletters, 'tyranids')).toBe(false);
		expect(unitMatchesQuery(bloodletters, '')).toBe(true);
	});

	it('flags an allied unit marked Warlord or given an Enhancement', () => {
		const ally: BuilderUnit = {
			key: 'a',
			datasheetId: 'bloodletters',
			factionId: 'chaos-daemons',
			allyRuleId: 'daemonic-pact',
			modelCount: 10,
			loadout: new Map(),
			enhancementId: null,
			isWarlord: true,
		};
		const issues = builderViolations({
			...emptyBuilderState(),
			factionId: 'chaos-knights',
			units: [ally],
		});
		expect(issues.some((v) => /cannot be Warlord/.test(v.message))).toBe(true);
	});

	it('flags more than three of a non-Battleline datasheet', () => {
		const wl = unitsForFaction('adeptus-astartes').find(
			(u) =>
				(u.points?.length ?? 0) > 0 &&
				!(u.keywords ?? []).map((k) => k.toLowerCase()).includes('battleline') &&
				u.role !== 'dedicated-transport' &&
				u.role !== 'epic-hero',
		)!;
		const mk = (i: number): BuilderUnit => ({
			key: `c${i}`,
			datasheetId: wl.id,
			modelCount: wl.model_count?.min ?? 1,
			loadout: new Map(),
			enhancementId: null,
			isWarlord: false,
		});
		const issues = builderViolations({
			...emptyBuilderState(),
			factionId: 'adeptus-astartes',
			units: [mk(0), mk(1), mk(2), mk(3)],
		});
		expect(issues.some((v) => /max \d+ of a datasheet/.test(v.message))).toBe(true);
	});
});

describe('daemon-detachment sibling pools', () => {
	// World Eaters' Blood Legions daemons are printed in Codex: World Eaters but
	// may be taken only under Khorne Daemonkin, through the exclusive ally pool.
	const DAEMONS = ['bloodcrushers', 'bloodletters', 'bloodthirster', 'flesh-hounds', 'skarbrand'];

	it('keeps the views out of the faction picker', () => {
		const ids = unitsForFaction('world-eaters').map((u) => u.id);
		for (const id of DAEMONS) expect(ids).not.toContain(id);
		expect(ids).toContain('chaos-spawn'); // ordinary World Eaters units stay
	});

	it('offers them only under Khorne Daemonkin, as the World Eaters views', () => {
		const base = { ...emptyBuilderState(), factionId: 'world-eaters' };
		expect(alliesForState(base).map((g) => g.rule.id)).not.toContain('world-eaters-khorne-daemons');
		const pool = alliesForState({ ...base, detachmentIds: ['khorne-daemonkin'] }).find(
			(g) => g.rule.id === 'world-eaters-khorne-daemons',
		);
		expect(pool?.units.map((u) => u.id).sort()).toEqual(DAEMONS);
		for (const u of pool!.units) {
			expect(u.faction_id).toBe('world-eaters');
			expect(u.faction_keywords).toEqual(['Blood Legions']);
		}
		expect(allyPointsLimit(pool!.rule, 'strike-force')).toBe(1000);
		expect(pool!.rule.cannot_be_warlord).toBe(true);
	});

	it('leaves non-exclusive sibling pools (Harlequins) as ordinary picks', () => {
		expect(unitsForFaction('aeldari').map((u) => u.id)).toContain('troupe');
	});
});

describe('detachment pricing, keyword caps and unavailable pools', () => {
	const unit = (datasheetId: string, extra: Partial<BuilderUnit> = {}): BuilderUnit => ({
		key: `${datasheetId}-${Math.random()}`,
		datasheetId,
		modelCount: 1,
		loadout: new Map(),
		enhancementId: null,
		isWarlord: false,
		...extra,
	});

	it("prices a C'tan Shard from Pantheon of Woe's detachment_pricing only while it is selected", () => {
		const ctan = unit('ctan-shard-of-the-deceiver');
		expect(unitPoints(ctan, 'necrons')).toBe(330);
		expect(unitPoints(ctan, 'necrons', 1, ['pantheon-of-woe'])).toBe(375);
		const state = { ...emptyBuilderState(), factionId: 'necrons', units: [ctan] };
		expect(totalPoints({ ...state, detachmentIds: ['pantheon-of-woe'] })).toBe(375);
		expect(totalPoints(state)).toBe(330);
	});

	it('flags a second Patriarch', () => {
		const issues = builderViolations({
			...emptyBuilderState(),
			factionId: 'genestealer-cults',
			units: [unit('patriarch', { isWarlord: true }), unit('patriarch')],
		});
		expect(issues.some((v) => v.message === 'Patriarch: 2 included (max 1)')).toBe(true);
	});

	it("applies Ghosts of the Webway's raised Troupe Master cap", () => {
		const tms = [unit('farseer', { isWarlord: true }), unit('troupe-master'), unit('troupe-master')];
		const base = { ...emptyBuilderState(), factionId: 'aeldari', units: tms };
		const capMsg = (v: { message: string }) => v.message.startsWith('Troupe Master:');
		expect(builderViolations(base).some(capMsg)).toBe(true);
		expect(builderViolations({ ...base, detachmentIds: ['ghosts-of-the-webway'] }).some(capMsg)).toBe(false);
	});

	it('treats Commander Farsight and Ethereals as alternatives: either, never both', () => {
		const army = (ids: string[]) =>
			builderViolations({
				...emptyBuilderState(),
				factionId: 'tau-empire',
				units: ids.map((id, i) => unit(id, { isWarlord: i === 0 })),
			});
		const clash = (v: { message: string }) => /cannot be taken together/.test(v.message);
		expect(army(['commander-farsight', 'ethereal']).some(clash)).toBe(true);
		expect(army(['ethereal', 'ethereal']).some(clash)).toBe(false);
		expect(army(['commander-farsight']).some(clash)).toBe(false);
	});

	it('scales the per-datasheet unit limit with battle size (Incursion 2, Strike Force 3)', () => {
		const army = (battleSize: 'incursion' | 'strike-force') =>
			builderViolations({
				...emptyBuilderState(),
				factionId: 'world-eaters',
				battleSize,
				units: [0, 1, 2].map((i) => unit('daemon-prince-of-khorne', { isWarlord: i === 0 })),
			});
		const over = (v: { message: string }) => /max 2 of a datasheet/.test(v.message);
		expect(army('incursion').some(over)).toBe(true);
		expect(army('strike-force').some((v) => /of a datasheet/.test(v.message))).toBe(false);
	});

	it('flags Enhancements over the battle-size limit (Incursion 2)', () => {
		const enh = (id: string, e: string | null, w = false) => unit(id, { enhancementId: e, isWarlord: w });
		const units = [
			enh('daemon-prince-of-khorne', 'berzerker-glaive-berzerker-warband-world-eaters', true),
			enh('master-of-executions', 'helm-of-brazen-ire-berzerker-warband-world-eaters'),
			enh('lord-on-juggernaut', 'favoured-of-khorne-berzerker-warband-world-eaters'),
		];
		const state = { ...emptyBuilderState(), factionId: 'world-eaters', detachmentIds: ['berzerker-warband'], units };
		const over = (v: { message: string }) => v.message === '3 Enhancements (max 2)';
		expect(builderViolations({ ...state, battleSize: 'incursion' }).some(over)).toBe(true);
		expect(builderViolations({ ...state, battleSize: 'strike-force' }).some((v) => /Enhancements \(max/.test(v.message))).toBe(false);
	});

	it('treats a unit whose models are all excluded_from_enhancements as unable to take one', () => {
		const ogryn = unitRaw('ogryn-bodyguard', undefined, 'astra-militarum')!;
		expect(eligibleEnhancements(['recon-element'], ogryn, [], 'astra-militarum')).toEqual([]);
		const castellan = unitRaw('cadian-castellan', undefined, 'astra-militarum')!;
		expect(eligibleEnhancements(['recon-element'], castellan, [], 'astra-militarum').length).toBeGreaterThan(0);
		const issues = builderViolations({
			...emptyBuilderState(),
			factionId: 'astra-militarum',
			detachmentIds: ['recon-element'],
			units: [
				unit('cadian-castellan', { isWarlord: true }),
				unit('ogryn-bodyguard', { enhancementId: 'survival-gear-recon-element-astra-militarum' }),
			],
		});
		expect(issues.some((v) => v.message === 'Ogryn Bodyguard cannot take Enhancements')).toBe(true);
	});

	it('flags an allied unit whose rule is no longer offered', () => {
		const bloodletters = unit('bloodletters', {
			factionId: 'world-eaters',
			allyRuleId: 'world-eaters-khorne-daemons',
			modelCount: 10,
		});
		const state = { ...emptyBuilderState(), factionId: 'world-eaters', units: [bloodletters] };
		const unavailable = (v: { message: string }) => /is not available to this army/.test(v.message);
		expect(builderViolations({ ...state, detachmentIds: ['khorne-daemonkin'] }).some(unavailable)).toBe(false);
		expect(builderViolations(state).some(unavailable)).toBe(true);
	});
});

describe('detachment Warlord rules and exclusions', () => {
	const ally = (datasheetId: string, factionId: string, allyRuleId: string, isWarlord: boolean): BuilderUnit => ({
		key: datasheetId,
		datasheetId,
		factionId,
		allyRuleId,
		modelCount: 1,
		loadout: new Map(),
		enhancementId: null,
		isWarlord,
	});
	const own = (datasheetId: string, isWarlord: boolean): BuilderUnit => ({
		key: datasheetId,
		datasheetId,
		modelCount: 1,
		loadout: new Map(),
		enhancementId: null,
		isWarlord,
	});

	it('offers Ynnari only under Devoted of Ynnead, never as ordinary Aeldari picks', () => {
		expect(unitsForFaction('aeldari').map((u) => u.id)).not.toContain('yvraine');
		const base = { ...emptyBuilderState(), factionId: 'aeldari' };
		expect(alliesForState(base).map((g) => g.rule.id)).not.toContain('aeldari-ynnari');
		const pool = alliesForState({ ...base, detachmentIds: ['devoted-of-ynnead'] }).find(
			(g) => g.rule.id === 'aeldari-ynnari',
		);
		expect(pool?.units.map((u) => u.id)).toContain('yvraine');
	});

	it("lets Devoted of Ynnead's mandated Warlord override the Ynnari pool's Warlord lock", () => {
		const yvraine = ally('yvraine', 'aeldari', 'aeldari-ynnari', true);
		expect(canBeWarlord(yvraine, ['devoted-of-ynnead'], 'aeldari')).toBe(true);
		expect(canBeWarlord(yvraine, [], 'aeldari')).toBe(false);
		const issues = builderViolations({
			...emptyBuilderState(),
			factionId: 'aeldari',
			detachmentIds: ['devoted-of-ynnead'],
			units: [yvraine],
		});
		expect(issues.some((v) => /cannot be Warlord|Warlord must be/.test(v.message))).toBe(false);
	});

	it('flags a Devoted of Ynnead army whose Warlord is not Yvraine or the Yncarne', () => {
		const issues = builderViolations({
			...emptyBuilderState(),
			factionId: 'aeldari',
			detachmentIds: ['devoted-of-ynnead'],
			units: [own('farseer', true), ally('yvraine', 'aeldari', 'aeldari-ynnari', false)],
		});
		expect(issues.some((v) => /Devoted of Ynnead: Warlord must be/.test(v.message))).toBe(true);
	});

	it('flags a datasheet the selected detachment excludes', () => {
		const issues = builderViolations({
			...emptyBuilderState(),
			factionId: 'chaos-daemons',
			detachmentIds: ['shadow-legion'],
			units: [own('bloodthirster', true), own('skarbrand', false)],
		});
		expect(issues.some((v) => /Shadow Legion: Skarbrand cannot be included/.test(v.message))).toBe(true);
	});
});

describe('shared Chaos datasheets resolve to the army faction', () => {
	// Chaos Spawn / Master of Executions / Rhino share one datasheet id across
	// several Chaos faction files with different faction_keywords. Own-army units
	// carry no factionId (kept out of the share encoding), so resolution must fall
	// back to the army faction or they pick the first-registered copy (Heretic
	// Astartes) and trip keyword checks that expect the army's own keyword.
	it('picks the army-faction copy for a shared own-army datasheet id', () => {
		const we = unitRaw('chaos-spawn', undefined, 'world-eaters');
		expect(we?.faction_keywords).toContain('World Eaters');
		const moe = unitRaw('master-of-executions', undefined, 'world-eaters');
		expect(moe?.faction_keywords).toContain('World Eaters');
		// An ally's explicit faction still wins over the army fallback.
		const csm = unitRaw('chaos-spawn', 'chaos-space-marines', 'world-eaters');
		expect(csm?.faction_keywords).toContain('Heretic Astartes');
	});

	it('resolves the World Eaters Chaos Terminators, not the Emperor’s Children copy', () => {
		// Regression for the reported bug: chaos-terminators exists only under
		// world-eaters + emperors-children; emperors-children sorts first, so a
		// faction-blind lookup returned the wrong (Slaanesh, 5-model) datasheet.
		const we = unitRaw('chaos-terminators', undefined, 'world-eaters');
		expect(we?.faction_id).toBe('world-eaters');
		expect(we?.profiles[0]?.name).toBe('World Eaters Terminator');
		expect(we?.keywords).toContain('Khorne');
		expect(we?.keywords).not.toContain('Slaanesh');
		// Data regression: WE fields 5–10 models (its points table has a 10-model
		// tier); the view-split had swapped the cap with the EC copy.
		expect(we?.model_count).toEqual({ min: 5, max: 10 });
		const ec = unitRaw('chaos-terminators', undefined, 'emperors-children');
		expect(ec?.keywords).toContain('Slaanesh');
		expect(ec?.model_count).toEqual({ min: 5, max: 5 });
	});

	it('resolves a shared vehicle chassis to the army faction’s keywords only', () => {
		// The generic chaos-space-marines Land Raider legitimately carries all
		// four god marks; a WE list must see the Khorne-only WE copy, not that one.
		const lr = unitRaw('chaos-land-raider', undefined, 'world-eaters');
		expect(lr?.faction_id).toBe('world-eaters');
		expect(lr?.keywords).toContain('Khorne');
		for (const god of ['Slaanesh', 'Nurgle', 'Tzeentch']) {
			expect(lr?.keywords).not.toContain(god);
		}
		// FRAME is an 11th-edition keyword the MFM dump gives every Chaos Land
		// Raider copy; it is not a god mark and survives the faction resolution.
		expect(lr?.keywords).toContain('Frame');
	});

	it('stamps faction onto the datacard and scopes wargear for a shared chassis', () => {
		const bu: BuilderUnit = {
			key: 't',
			datasheetId: 'chaos-terminators',
			modelCount: 5,
			loadout: new Map(),
			enhancementId: null,
			isWarlord: false,
		};
		// builderUnitToDatacardData resolves via the army faction and records it,
		// so the (id-only) Datacard re-resolves the right copy instead of first-wins.
		expect(builderUnitToDatacardData(bu, 'world-eaters').faction_id).toBe('world-eaters');
		// Faction-scoped wargear/loadout lookups resolve (and never trip the
		// units guard) for a shared id.
		expect(wargearOptionsFor('chaos-terminators', undefined, 'world-eaters')).toBeDefined();
		// The World Eaters copy's default build is legal, and an empty one is not.
		const stock = defaultLoadout(unitRaw('chaos-terminators', undefined, 'world-eaters')!, 5);
		expect(loadoutViolations({ ...bu, loadout: stock }, 'world-eaters')).toEqual([]);
		expect(loadoutViolations(bu, 'world-eaters')).not.toEqual([]);
	});

	it('does not flag own World Eaters units when a Chaos Knights ally is present', () => {
		const ckRule = alliesForState({ ...emptyBuilderState(), factionId: 'world-eaters' }).find(
			(g) => g.rule.id === 'chaos-knights-allies',
		);
		expect(ckRule).toBeDefined();
		expect(ckRule!.units.length).toBeGreaterThan(0);

		const own = (id: string, key: string): BuilderUnit => ({
			key,
			datasheetId: id,
			modelCount: unitRaw(id, undefined, 'world-eaters')?.model_count?.min ?? 1,
			loadout: new Map(),
			enhancementId: null,
			isWarlord: false,
		});
		const ally: BuilderUnit = {
			key: 'ck',
			datasheetId: ckRule!.units[0].id,
			factionId: 'chaos-knights',
			allyRuleId: 'chaos-knights-allies',
			modelCount: 1,
			loadout: new Map(),
			enhancementId: null,
			isWarlord: false,
		};
		const issues = builderViolations({
			...emptyBuilderState(),
			factionId: 'world-eaters',
			units: [own('chaos-spawn', 's'), own('master-of-executions', 'm'), ally],
		});
		expect(issues.some((v) => /every army model must have/.test(v.message))).toBe(false);
	});
});

describe('generated ally caps: keyword_limits and warlord allowlist', () => {
	it('flags more War Dogs than the Chaos Knights pool allows', () => {
		const warDogs = ['war-dog-huntsman', 'war-dog-brigand', 'war-dog-executioner', 'war-dog-stalker'];
		const units: BuilderUnit[] = warDogs.map((id, i) => ({
			key: `wd${i}`,
			datasheetId: id,
			factionId: 'chaos-knights',
			allyRuleId: 'chaos-knights-allies',
			modelCount: 1,
			loadout: new Map(),
			enhancementId: null,
			isWarlord: false,
		}));
		const issues = builderViolations({ ...emptyBuilderState(), factionId: 'world-eaters', units });
		// strike-force cap for War Dog is 3; a 4th trips the advisory.
		expect(issues.some((v) => /4 War Dog over the 3 allowed/.test(v.message))).toBe(true);
	});

	it('flags any Imperial Agents ally as Warlord now that the pool has no allowlist', () => {
		// Since MFM 963 the Imperial Agents pool bars every allied Warlord instead of listing
		// the few that may be one.
		const ally: BuilderUnit = {
			key: 'cal',
			datasheetId: 'callidus-assassin',
			factionId: 'agents-of-the-imperium',
			allyRuleId: 'agents-of-the-imperium-allies',
			modelCount: 1,
			loadout: new Map(),
			enhancementId: null,
			isWarlord: true,
		};
		const issues = builderViolations({
			...emptyBuilderState(),
			factionId: 'astra-militarum',
			units: [ally],
		});
		expect(issues.some((v) => v.unitKey === 'cal' && /allied units cannot be Warlord/.test(v.message))).toBe(true);
		expect(issues.some((v) => /only specific units may be Warlord/.test(v.message))).toBe(false);
	});
});

describe('daemon allies grouped by Chaos god', () => {
	it("splits Daemonic Pact's pool into the four gods plus Undivided, losing no units", () => {
		const pact = alliesForState({ ...emptyBuilderState(), factionId: 'chaos-knights' }).find(
			(g) => g.rule.id === 'daemonic-pact',
		)!;
		const buckets = groupAlliesByGod(pact.units);
		const gods = buckets.map((b) => b.god);
		expect(gods).toEqual(['Khorne', 'Tzeentch', 'Nurgle', 'Slaanesh', 'Undivided']);
		for (const b of buckets) expect(b.units.length).toBeGreaterThan(0);
		// Grouping is a pure partition — every unit lands in exactly one bucket.
		const total = buckets.reduce((n, b) => n + b.units.length, 0);
		expect(total).toBe(pact.units.length);
	});

	it('returns a single null bucket for a pool with no god dimension', () => {
		const damned = alliesForState({
			...emptyBuilderState(),
			factionId: 'chaos-knights',
			detachmentIds: ['iconoclast-fiefdom'],
		}).find((g) => g.rule.id === 'iconoclast-fiefdom-damned')!;
		const buckets = groupAlliesByGod(damned.units);
		expect(buckets).toHaveLength(1);
		expect(buckets[0].god).toBeNull();
		expect(buckets[0].units.length).toBe(damned.units.length);
	});
});

describe('leader attachment (11e)', () => {
	// Pick any Space Marine leader with at least one eligible bodyguard.
	function leaderAndBodyguard() {
		const leader = ds.units
			.byFaction('adeptus-astartes')
			.find((u) => ds.bodyguardsAttachableFrom(u.id).length > 0);
		if (!leader) throw new Error('no SM leader with a bodyguard in the dataset');
		const bodyguardId = ds.bodyguardsAttachableFrom(leader.id)[0].id;
		return { leaderId: leader.id, bodyguardId };
	}

	it('offers eligible bodyguards and emits + round-trips the attachment', () => {
		const { leaderId, bodyguardId } = leaderAndBodyguard();
		expect(isLeader(ds.units.getAny(leaderId)!.raw)).toBe(true);

		const lead: BuilderUnit = { ...makeUnit(leaderId, 1), key: 'L' };
		const body: BuilderUnit = { ...makeUnit(bodyguardId, ds.units.getAny(bodyguardId)!.raw.model_count?.min ?? 1), key: 'B' };
		const state: BuilderState = { ...emptyBuilderState(), factionId: 'adeptus-astartes', units: [lead, body] };

		// The bodyguard is offered to the leader.
		expect(attachableBodyguards(state, lead).map((u) => u.key)).toContain('B');

		// Attach, export — leader_attachment lands on the leader's row.
		lead.attachedToKey = 'B';
		const roster = builderToRosterJson(state);
		const result = tryImportRoster(roster);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		const leaderRow = result.roster.units.find((u) => u.ref.id === leaderId);
		expect(leaderRow?.leader_attachment?.bodyguard_ref.id).toBe(bodyguardId);

		// Re-seed a draft from the export — attachment is restored onto the leader.
		const seeded = rosterTextToBuilderState(roster, 'x', null)!;
		const seededLeader = seeded.units.find((u) => u.datasheetId === leaderId)!;
		const seededBody = seeded.units.find((u) => u.datasheetId === bodyguardId)!;
		expect(seededLeader.attachedToKey).toBe(seededBody.key);
	});
});

describe('unit configuration suggestions', () => {
	const factionId = 'necrons';

	function necronUnit(datasheetId: string, key: string): BuilderUnit {
		const raw = unitRaw(datasheetId, undefined, factionId);
		if (!raw) throw new Error(`missing Necron datasheet ${datasheetId}`);
		const modelCount = raw.model_count?.min ?? 1;
		return {
			key,
			datasheetId,
			modelCount,
			loadout: defaultLoadout(raw, modelCount),
			enhancementId: null,
			isWarlord: false,
		};
	}

	function suggestionFor(
		state: BuilderState,
		target: BuilderUnit,
		abilityId: string,
	) {
		const suggestion = configurationSuggestionsFor(state, target).find(
			(candidate) => candidate.abilityId === abilityId,
		);
		if (!suggestion) throw new Error(`missing ${abilityId} suggestion`);
		return suggestion;
	}

	it('discovers Necron leader and positional configurations from structured data', () => {
		const warriors = necronUnit('necron-warriors', 'warriors');
		const warriorState = { ...emptyBuilderState(), factionId, units: [warriors] };
		const plasmancer = suggestionFor(warriorState, warriors, 'harbinger-of-destruction-necrons');
		const szeras = suggestionFor(warriorState, warriors, 'mechanical-augmentation-necrons');

		expect(plasmancer).toMatchObject({
			kind: 'leader-attachment',
			providerUnitId: 'plasmancer',
			state: 'available',
		});
		expect(szeras).toMatchObject({
			kind: 'aura-position',
			providerUnitId: 'illuminor-szeras',
			state: 'add-source',
		});

		const destroyers = necronUnit('lokhust-destroyers', 'destroyers');
		const destroyerState = { ...emptyBuilderState(), factionId, units: [destroyers] };
		expect(suggestionFor(destroyerState, destroyers, 'destroyer-cult-necrons')).toMatchObject({
			kind: 'leader-attachment',
			providerUnitId: 'lokhust-lord',
			state: 'available',
		});
	});

	it('reuses an unattached leader and makes stale configuration clicks no-ops', () => {
		const warriors = necronUnit('necron-warriors', 'warriors');
		const plasmancer = necronUnit('plasmancer', 'plasmancer');
		const state = { ...emptyBuilderState(), factionId, units: [warriors, plasmancer] };
		const suggestion = suggestionFor(state, warriors, 'harbinger-of-destruction-necrons');
		expect(suggestion).toMatchObject({
			state: 'available',
			attachExistingLeaderKey: 'plasmancer',
		});

		const configured = applyConfigurationSuggestion(state, suggestion, () => 'unexpected');
		expect(configured.units).toHaveLength(2);
		expect(configured.units.find((unit) => unit.key === 'plasmancer')?.attachedToKey).toBe('warriors');
		expect(applyConfigurationSuggestion(configured, suggestion, () => 'duplicate')).toBe(configured);
		expect(suggestionFor(configured, warriors, 'harbinger-of-destruction-necrons').state).toBe('attached');
	});

	it('adds an aura source without claiming placement or attachment state', () => {
		const warriors = necronUnit('necron-warriors', 'warriors');
		const state = { ...emptyBuilderState(), factionId, units: [warriors] };
		const suggestion = suggestionFor(state, warriors, 'mechanical-augmentation-necrons');
		const configured = applyConfigurationSuggestion(state, suggestion, () => 'szeras');
		const szeras = configured.units.find((unit) => unit.key === 'szeras');

		expect(szeras).toMatchObject({ datasheetId: 'illuminor-szeras' });
		expect(szeras?.attachedToKey).toBeUndefined();
		expect(configured.units.find((unit) => unit.key === 'warriors')?.attachedToKey).toBeUndefined();
		expect(suggestionFor(configured, warriors, 'mechanical-augmentation-necrons').state).toBe('source-present');
	});

	it('suppresses ability audiences and attachment conditions that cannot prove a bodyguard benefit', () => {
		const warriors = necronUnit('necron-warriors', 'warriors');
		const state = { ...emptyBuilderState(), factionId, units: [warriors] };
		const suggestions = configurationSuggestionsFor(state, warriors);

		expect(suggestions.some((candidate) => candidate.abilityId === 'illuminor')).toBe(false);
		expect(suggestions.some((candidate) => candidate.abilityId === 'vanguard-protocols-necrons')).toBe(false);
		expect(
			configurationSuggestionsFor(
				{ ...state, factionId: null },
				warriors,
			),
		).toEqual([]);
		expect(
			configurationSuggestionsFor(
				{ ...state, units: [{ ...warriors, factionId: 'chaos-daemons' }] },
				{ ...warriors, factionId: 'chaos-daemons' },
			),
		).toEqual([]);
	});
});

describe('warlord eligibility', () => {
	it('is false for an ally unit barred by its rule, and for non-characters', () => {
		// A Daemon CHARACTER included via Daemonic Pact (cannot_be_warlord) is barred.
		const daemon: BuilderUnit = {
			key: 'd',
			datasheetId: 'bloodmaster',
			factionId: 'chaos-daemons',
			allyRuleId: 'daemonic-pact',
			modelCount: 1,
			loadout: new Map(),
			enhancementId: null,
			isWarlord: false,
		};
		expect(canBeWarlord(daemon)).toBe(false);
		// The same datasheet as a native daemon (no ally rule) is a character → eligible.
		expect(canBeWarlord({ ...daemon, factionId: 'chaos-daemons', allyRuleId: undefined })).toBe(true);
		// A non-character (War Dog) is never eligible.
		expect(canBeWarlord(makeUnit('war-dog-karnivore', 1))).toBe(false);
	});
});

describe('detachment-granted Battleline + reconcile-on-add', () => {
	it('grants Battleline to War Dogs under Houndpack Lance, raising the datasheet cap to 6', () => {
		const wd = unitRaw('war-dog-karnivore')!;
		expect(effectiveKeywords(wd, []).has('battleline')).toBe(false);
		expect(effectiveKeywords(wd, ['houndpack-lance']).has('battleline')).toBe(true);

		const mk = (i: number): BuilderUnit => ({ ...makeUnit('war-dog-karnivore', 1), key: `k${i}` });
		const five = [mk(0), mk(1), mk(2), mk(3), mk(4)];
		// Without Houndpack: cap 3 → flagged.
		expect(
			builderViolations({ ...emptyBuilderState(), factionId: 'chaos-knights', units: five }).some((v) =>
				/max 3 of a datasheet/.test(v.message),
			),
		).toBe(true);
		// With Houndpack: Battleline → cap 6 → no datasheet-cap violation.
		expect(
			builderViolations({
				...emptyBuilderState(),
				factionId: 'chaos-knights',
				detachmentIds: ['houndpack-lance'],
				units: five,
			}).some((v) => /max \d+ of a datasheet/.test(v.message)),
		).toBe(false);
	});

	it('reconcile-on-add yields no phantom "below min" loadout violation for Cultist Mob', () => {
		const raw = unitRaw('cultist-mob', 'chaos-space-marines')!;
		const mc = raw.model_count?.min ?? 10;
		const bu: BuilderUnit = {
			key: 'c',
			datasheetId: 'cultist-mob',
			factionId: 'chaos-space-marines',
			modelCount: mc,
			loadout: reconcileLoadout('cultist-mob', mc, defaultLoadout(raw, mc), 'chaos-space-marines'),
			enhancementId: null,
			isWarlord: false,
		};
		const issues = builderViolations({ ...emptyBuilderState(), factionId: 'chaos-knights', units: [bu] });
		expect(issues.some((v) => v.unitKey === 'c' && /below min/.test(v.message))).toBe(false);
	});
});

describe('Houndpack Lance: select War Dogs as CHARACTER', () => {
	const houndpack = ['houndpack-lance'];
	const warDog = (key: string, selected?: string[]): BuilderUnit => ({
		...makeUnit('war-dog-karnivore', 1),
		key,
		...(selected ? { selectedGrants: selected } : {}),
	});

	it('offers the CHARACTER grant to War Dogs under Houndpack, capped at 3', () => {
		const grants = selectableGrantsFor(unitRaw('war-dog-karnivore')!, houndpack);
		expect(grants).toHaveLength(1);
		expect(grants[0]).toMatchObject({ keyword: 'Character', maxSelected: 3 });
		// No such grant without the detachment.
		expect(selectableGrantsFor(unitRaw('war-dog-karnivore')!, [])).toHaveLength(0);
	});

	it('grants CHARACTER only to selected units, enabling Warlord', () => {
		const wd = unitRaw('war-dog-karnivore')!;
		// Blanket Battleline always; CHARACTER only when selected.
		expect(effectiveKeywords(wd, houndpack).has('battleline')).toBe(true);
		expect(effectiveKeywords(wd, houndpack).has('character')).toBe(false);
		expect(effectiveKeywords(wd, houndpack, ['Character']).has('character')).toBe(true);

		expect(canBeWarlord(warDog('a'), houndpack)).toBe(false);
		expect(canBeWarlord(warDog('a', ['Character']), houndpack)).toBe(true);
	});

	it('flags selecting more than three CHARACTER War Dogs', () => {
		const four = ['a', 'b', 'c', 'd'].map((k) => warDog(k, ['Character']));
		const issues = builderViolations({
			...emptyBuilderState(),
			factionId: 'chaos-knights',
			detachmentIds: houndpack,
			units: four,
		});
		expect(issues.some((v) => /Character selected \(max 3\)/.test(v.message))).toBe(true);
		// Three is fine.
		const three = ['a', 'b', 'c'].map((k) => warDog(k, ['Character']));
		expect(
			builderViolations({
				...emptyBuilderState(),
				factionId: 'chaos-knights',
				detachmentIds: houndpack,
				units: three,
			}).some((v) => /Character selected/.test(v.message)),
		).toBe(false);
	});
});

describe('Houndpack Lance: minimum War Dog units', () => {
	const houndpack = ['houndpack-lance'];
	const warDog = (key: string): BuilderUnit => ({ ...makeUnit('war-dog-karnivore', 1), key });

	it('flags fewer than three War Dogs, and clears at three', () => {
		const two = builderViolations({
			...emptyBuilderState(),
			factionId: 'chaos-knights',
			detachmentIds: houndpack,
			units: [warDog('a'), warDog('b')],
		});
		expect(two.some((v) => /requires 3\+ War Dog units/.test(v.message))).toBe(true);

		const three = builderViolations({
			...emptyBuilderState(),
			factionId: 'chaos-knights',
			detachmentIds: houndpack,
			units: [warDog('a'), warDog('b'), warDog('c')],
		});
		expect(three.some((v) => /requires .* War Dog units/.test(v.message))).toBe(false);
	});
});

describe('affordability (nextCopyCost / canAfford)', () => {
	const we = 'world-eaters';
	// Resolve the World Eaters copy explicitly — chaos-terminators is a shared
	// chassis, so a faction-less lookup is ambiguous.
	const raw = unitRaw('chaos-terminators', undefined, we)!;
	const mk = (key: string): BuilderUnit => ({
		key,
		datasheetId: 'chaos-terminators',
		modelCount: 5,
		loadout: defaultLoadout(raw, 5),
		enhancementId: null,
		isWarlord: false,
	});

	it('prices the next copy ordinal-aware (Chaos Terminators 175 → 185 on the 3rd)', () => {
		const empty: BuilderState = { ...emptyBuilderState(), factionId: we };
		expect(nextCopyCost(empty, raw)).toBe(175);

		const twoTaken: BuilderState = { ...emptyBuilderState(), factionId: we, units: [mk('a'), mk('b')] };
		expect(nextCopyCost(twoTaken, raw)).toBe(185);
	});

	it('canAfford flips false once the running total leaves no room', () => {
		// Override the limit to just above one 5-man squad (175): a second copy
		// (another 175) won't fit.
		const tight: BuilderState = {
			...emptyBuilderState(),
			factionId: we,
			pointsLimitOverride: 200,
			units: [mk('a')],
		};
		expect(totalPoints(tight)).toBe(175);
		expect(pointsLimit(tight)).toBe(200);
		expect(canAfford(tight, raw)).toBe(false);

		const roomy: BuilderState = { ...emptyBuilderState(), factionId: we, pointsLimitOverride: 400 };
		expect(canAfford(roomy, raw)).toBe(true);
	});
});

describe('chapter cohesion (package rules)', () => {
	const army = (factionId: string, ids: string[], detachmentIds: string[] = []): BuilderState => ({
		...emptyBuilderState(),
		factionId,
		detachmentIds,
		units: ids.map((id, i) => ({ ...makeUnit(id, 1), key: `c${i}` })),
	});
	const restrictionIssues = (s: BuilderState) =>
		builderViolations(s).filter((v) => v.rule === 'chapters' || /Detachment requires/.test(v.message));

	it("flags another Chapter's units in a chapter army, not its own or generic ones", () => {
		const issues = restrictionIssues(army('blood-angels', ['commander-dante', 'marneus-calgar', 'captain']));
		expect(issues.map((v) => v.unitKey)).toEqual(['c1']);
	});

	it('keeps chapter units out of the generic Space Marines army', () => {
		expect(restrictionIssues(army('adeptus-astartes', ['captain', 'commander-dante'])).map((v) => v.unitKey)).toEqual(
			['c1'],
		);
	});

	it("enforces a Detachment's required keywords", () => {
		const issues = restrictionIssues(army('adeptus-astartes', ['chaplain'], ['blade-of-ultramar']));
		expect(issues.map((v) => v.unitKey)).toEqual(['c0']);
	});

	it('lists the shared roster for a chapter army and bars only other Chapters', () => {
		const pool = unitsForFaction('blood-angels');
		expect(pool.map((u) => u.id)).toEqual(expect.arrayContaining(['captain', 'commander-dante', 'marneus-calgar']));
		const barred = chapterBarredIds(army('blood-angels', []), pool);
		expect(barred.has('marneus-calgar')).toBe(true);
		expect(barred.has('commander-dante') || barred.has('captain')).toBe(false);
	});
});

describe('custom rules', () => {
	const twoDantes = (): BuilderState => ({
		...emptyBuilderState(),
		factionId: 'adeptus-astartes',
		units: [
			{ ...makeUnit('commander-dante', 1), key: 'a' },
			{ ...makeUnit('commander-dante', 1), key: 'b' },
			{ ...makeUnit('marneus-calgar', 1), key: 'c' },
		],
	});

	it('drops only the issues of the rule groups switched off', () => {
		const all = builderViolations(twoDantes()).map((v) => v.message);
		expect(all.some((m) => /Epic Heroes are unique/.test(m))).toBe(true);
		expect(all.some((m) => /another Chapter/.test(m))).toBe(true);
		expect(all.some((m) => /Warlord/.test(m))).toBe(true);

		const custom = builderViolations({ ...twoDantes(), disabledRules: ['datasheet-limits', 'chapters'] }).map(
			(v) => v.message,
		);
		expect(custom.some((m) => /Epic Heroes are unique|another Chapter/.test(m))).toBe(false);
		expect(custom.some((m) => /Warlord/.test(m))).toBe(true);
	});

	it('offers other factions only for units the army does not already list', () => {
		const groups = otherFactionUnits('adeptus-custodes');
		expect(groups.some((g) => g.factionId === 'adeptus-custodes')).toBe(false);
		const marines = groups.find((g) => g.factionId === 'adeptus-astartes');
		expect(marines?.units.map((u) => u.id)).toContain('marneus-calgar');
		expect(otherFactionUnits('blood-angels').find((g) => g.factionId === 'adeptus-astartes')).toBeUndefined();
	});

	it('flags an out-of-faction unit until the faction rule is switched off', () => {
		const state: BuilderState = {
			...emptyBuilderState(),
			factionId: 'adeptus-custodes',
			units: [{ ...makeUnit('marneus-calgar', 1), key: 'x', factionId: 'adeptus-astartes' }],
		};
		expect(builderViolations(state).some((v) => v.unitKey === 'x' && /not from this army/.test(v.message))).toBe(true);
		expect(
			builderViolations({ ...state, disabledRules: ['faction'] }).some((v) => /not from this army/.test(v.message)),
		).toBe(false);
	});

	it('stops greying units over the points limit when the points rule is off', () => {
		const tight = { ...twoDantes(), pointsLimitOverride: 1 };
		const calgar = unitRaw('marneus-calgar')!;
		expect(canAfford(tight, calgar)).toBe(false);
		expect(canAfford({ ...tight, disabledRules: ['points'] }, calgar)).toBe(true);
	});
});

describe('package restrictions in the builder', () => {
	it('flags an ally pool that mixes exclusive keyword lines (Armigers and a Titanic Knight)', () => {
		const ally = (id: string, key: string): BuilderUnit => ({
			...makeUnit(id, 1),
			key,
			factionId: 'imperial-knights',
			allyRuleId: 'imperial-knights-allies',
		});
		const base: BuilderState = {
			...emptyBuilderState(),
			factionId: 'adeptus-astartes',
			units: [{ ...makeUnit('captain', 1), key: 'cap', isWarlord: true }, ally('armiger-helverin', 'a1')],
		};
		const exclusive = (s: BuilderState) => builderViolations(s).filter((v) => /take only one of/.test(v.message));
		expect(exclusive(base)).toEqual([]);
		const mixed = { ...base, units: [...base.units, ally('knight-paladin', 'k1')] };
		expect(exclusive(mixed)).toHaveLength(1);
		expect(exclusive({ ...mixed, disabledRules: ['allies'] })).toEqual([]);
	});

	it('lets an Upgrade Enhancement go on up to its max_targets units', () => {
		const enh = 'gunnery-honours-upgrade-ironstorm-spearhead-adeptus-astartes';
		const tanks = (n: number): BuilderState => ({
			...emptyBuilderState(),
			factionId: 'adeptus-astartes',
			detachmentIds: ['ironstorm-spearhead'],
			units: Array.from({ length: n }, (_, i) => ({
				...makeUnit(i % 2 ? 'gladiator-lancer' : 'gladiator-reaper', 1),
				key: `t${i}`,
				enhancementId: enh,
			})),
		});
		const repeats = (s: BuilderState) => builderViolations(s).filter((v) => /given to \d+ units|more than once/.test(v.message));
		expect(repeats(tanks(3))).toEqual([]);
		expect(repeats(tanks(4))).toHaveLength(1);
	});
});

describe('Brood Brothers admits only its allied datasheets', () => {
	const army = (extra: string): BuilderState => ({
		...emptyBuilderState(),
		factionId: 'genestealer-cults',
		detachmentIds: ['brood-brothers-auxilia'],
		units: [
			{ ...makeUnit('primus', 1), key: 'p', isWarlord: true },
			{ ...makeUnit(extra, 1), key: 'x', factionId: 'astra-militarum', allyRuleId: 'brood-brothers' },
		],
	});
	const flagged = (s: BuilderState) => builderViolations(s).some((v) => v.unitKey === 'x' && v.rule === 'faction');

	it('takes Cadian Shock Troops but flags a Commissar', () => {
		expect(flagged(army('cadian-shock-troops'))).toBe(false);
		expect(flagged(army('commissar'))).toBe(true);
		expect(flagged({ ...army('commissar'), disabledRules: ['faction'] })).toBe(false);
	});
});
