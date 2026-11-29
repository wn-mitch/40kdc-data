package wh40kdc

import (
	"encoding/json"
	"math"
	"strconv"
	"testing"
)

// Mirrors tools/test/cruncher-allocation.test.ts, plus the allocation corpus.

// allocModel is an attack model that always hits, wounds and goes unsaved
// unless edit overrides it.
func allocModel(edit func(*AttackModel)) *AttackModel {
	m := &AttackModel{
		ModelsFiring: 1, AttacksStat: 1.0, HitPass: 1, WoundPass: 1, Unsaved: 1,
		Damage: []DamageOutcome{{1, 1}}, WoundLost: 1, MortalWoundLost: 1, Wounds: 1, ModelCount: 1,
	}
	if edit != nil {
		edit(m)
	}
	return m
}

func mustAllocate(t *testing.T, m *AttackModel) AllocationOutput {
	t.Helper()
	out, err := AllocateModel(m)
	if err != nil {
		t.Fatalf("AllocateModel: %v", err)
	}
	return out
}

func near(t *testing.T, what string, got, want, tol float64) {
	t.Helper()
	if math.Abs(got-want) > tol {
		t.Errorf("%s = %v, want %v (±%g)", what, got, want, tol)
	}
}

func TestAllocateLosesOverkillAndCarriesDamagedModel(t *testing.T) {
	// Two D2 attacks into 3-wound models: 2, then 1 more kills one and 1 is lost.
	out := mustAllocate(t, allocModel(func(m *AttackModel) {
		m.AttacksStat, m.Damage, m.Wounds, m.ModelCount = 2.0, []DamageOutcome{{2, 1}}, 3, 2
	}))
	near(t, "damageDealt", out.DamageDealt, 3, 1e-12)
	near(t, "modelsDestroyed", out.ModelsDestroyed, 1, 1e-12)
	want := []float64{0, 1, 0}
	if len(out.ModelsDestroyedDistribution) != len(want) {
		t.Fatalf("distribution = %v, want %v", out.ModelsDestroyedDistribution, want)
	}
	for i, p := range want {
		if out.ModelsDestroyedDistribution[i] != p {
			t.Errorf("distribution = %v, want %v", out.ModelsDestroyedDistribution, want)
			break
		}
	}
}

func TestAllocateCapsAtUnitAndMatchesExpectedValueWhenNothingIsLost(t *testing.T) {
	open := allocModel(func(m *AttackModel) {
		m.AttacksStat, m.HitPass, m.HitCrit = "2D6", 2.0/3, 1.0/6
		m.WoundPass, m.WoundCrit, m.Unsaved, m.ModelCount = 0.5, 1.0/6, 2.0/3, 40
	})
	// E[attacks] * P(hit) * P(wound) * P(unsaved), with no model ever close to running out.
	near(t, "uncapped damageDealt", mustAllocate(t, open).DamageDealt, 7*(2.0/3)*0.5*(2.0/3), 1e-9)
	capped := *open
	capped.ModelCount = 1
	out := mustAllocate(t, &capped)
	if out.DamageDealt > 1 {
		t.Errorf("capped damageDealt = %v, want <= 1", out.DamageDealt)
	}
	mass := 0.0
	for _, p := range out.ModelsDestroyedDistribution {
		mass += p
	}
	near(t, "distribution mass", mass, 1, 1e-12)
}

func TestAllocateInflictsDevastatingWoundsAfterNormalDamage(t *testing.T) {
	// A normal wound always lands before a mortal one, so a 1-model unit dies to
	// the normal wound and the mortal wound is lost; mortal-only Feel No Pain
	// cannot change that. Only both attacks critting leaves the model to two
	// mortal wounds: 1 - 0.25 * (0.5 * 0.5).
	out := mustAllocate(t, allocModel(func(m *AttackModel) {
		m.AttacksStat, m.WoundCrit, m.Devastating, m.MortalWoundLost = 2.0, 0.5, true, 0.5
	}))
	near(t, "modelsDestroyed", out.ModelsDestroyed, 1-0.25*0.25, 1e-12)
}

func TestAllocateRejectsFractionalQuantities(t *testing.T) {
	for name, edit := range map[string]func(*AttackModel){
		"Damage":        func(m *AttackModel) { m.Damage = []DamageOutcome{{1.5, 1}} },
		"Attacks":       func(m *AttackModel) { m.AttacksBonus = 0.5 },
		"models firing": func(m *AttackModel) { m.ModelsFiring = 2.5 },
		"target Wounds": func(m *AttackModel) { m.Wounds = 2.5 },
	} {
		if _, err := AllocateModel(allocModel(edit)); err == nil {
			t.Errorf("%s: fractional value allocated without an error", name)
		}
	}
}

// mulberry32 is a seeded PRNG so the cross-check is deterministic.
func mulberry32(seed uint32) func() float64 {
	state := seed
	return func() float64 {
		state += 0x6d2b79f5
		z := state
		z = (z ^ (z >> 15)) * (z | 1)
		z ^= z + (z^(z>>7))*(z|61)
		return float64(z^(z>>14)) / 4294967296
	}
}

func drawOutcome(random func() float64, distribution []DamageOutcome) float64 {
	roll := random()
	for _, o := range distribution {
		if roll -= o.Probability; roll < 0 {
			return o.Value
		}
	}
	return distribution[len(distribution)-1].Value
}

// simulateAllocation independently simulates the same attack sequence: every
// attack rolls in turn, normal damage allocates as it lands, and Devastating
// Wounds mortal wounds wait until all normal damage is done.
func simulateAllocation(t *testing.T, a *AttackModel, trials int, seed uint32) (float64, float64) {
	t.Helper()
	random := mulberry32(seed)
	rapid, err := optionalQuantity(a.RapidFireStat)
	if err != nil {
		t.Fatal(err)
	}
	sustained, err := optionalQuantity(a.SustainedStat)
	if err != nil {
		t.Fatal(err)
	}
	attacksDist, err := quantityDistribution(a.AttacksStat)
	if err != nil {
		t.Fatal(err)
	}
	dealt, destroyed := 0, 0
	for trial := 0; trial < trials; trial++ {
		alive, left, removed, mortal := int(a.ModelCount), int(a.Wounds), 0, 0
		land := func(lost float64) {
			if alive == 0 {
				return
			}
			wounds := 0
			for point := int(drawOutcome(random, a.Damage)); point > 0; point-- {
				if random() < lost {
					wounds++
				}
			}
			taken := min(wounds, left)
			removed += taken
			left -= taken
			if left == 0 {
				alive--
				left = int(a.Wounds)
			}
		}
		woundRoll := func() {
			roll := random()
			normal := a.WoundPass - a.WoundCrit
			if roll < a.WoundCrit {
				if a.Devastating {
					mortal++
				} else if random() < a.Unsaved {
					land(a.WoundLost)
				}
			} else if roll < a.WoundCrit+normal && random() < a.Unsaved {
				land(a.WoundLost)
			}
		}
		for shooter := 0; shooter < int(a.ModelsFiring); shooter++ {
			attacks := max(0, int(drawOutcome(random, attacksDist)+drawOutcome(random, rapid)+a.AttacksBonus))
			for i := 0; i < attacks; i++ {
				roll := random()
				critHit := !a.Torrent && roll < a.HitCrit
				normalHit := a.Torrent || (!critHit && roll < a.HitPass)
				if normalHit {
					woundRoll()
				}
				if critHit {
					if a.Lethal {
						if random() < a.Unsaved {
							land(a.WoundLost)
						}
					} else {
						woundRoll()
					}
					for extra := int(drawOutcome(random, sustained)); extra > 0; extra-- {
						woundRoll()
					}
				}
			}
		}
		for ; mortal > 0; mortal-- {
			land(a.MortalWoundLost)
		}
		dealt += removed
		destroyed += int(a.ModelCount) - alive
	}
	return float64(dealt) / float64(trials), float64(destroyed) / float64(trials)
}

func TestAllocateAgreesWithSeededSimulation(t *testing.T) {
	d3, err := quantityDistribution("D3")
	if err != nil {
		t.Fatal(err)
	}
	cases := map[string]func(*AttackModel){
		"multi-damage overkill across a squad": func(m *AttackModel) {
			m.ModelsFiring, m.AttacksStat, m.HitPass, m.HitCrit = 3, "D3", 2.0/3, 1.0/6
			m.WoundPass, m.WoundCrit, m.Unsaved, m.Damage, m.Wounds, m.ModelCount = 2.0/3, 1.0/6, 0.5, d3, 2, 5
		},
		"sustained and lethal hits with Feel No Pain": func(m *AttackModel) {
			m.ModelsFiring, m.AttacksStat, m.HitPass, m.HitCrit, m.SustainedStat, m.Lethal = 4, 2.0, 0.5, 1.0/6, "D3", true
			m.WoundPass, m.WoundCrit, m.Unsaved, m.Damage = 1.0/3, 1.0/6, 2.0/3, []DamageOutcome{{2, 1}}
			m.WoundLost, m.MortalWoundLost, m.Wounds, m.ModelCount = 2.0/3, 2.0/3, 3, 4
		},
		"devastating wounds with mortal-only Feel No Pain": func(m *AttackModel) {
			m.ModelsFiring, m.AttacksStat, m.RapidFireStat, m.HitPass, m.HitCrit = 2, 3.0, 1.0, 2.0/3, 1.0/6
			m.WoundPass, m.WoundCrit, m.Devastating, m.Unsaved = 0.5, 1.0/6, true, 1.0/3
			m.Damage = []DamageOutcome{{1, 0.5}, {3, 0.5}}
			m.WoundLost, m.MortalWoundLost, m.Wounds, m.ModelCount = 1, 0.5, 2, 6
		},
		"torrent into a single big model": func(m *AttackModel) {
			m.ModelsFiring, m.AttacksStat, m.AttacksBonus, m.Torrent = 2, "D6", 1, true
			m.WoundPass, m.WoundCrit, m.Unsaved, m.Damage, m.Wounds, m.ModelCount = 1.0/3, 1.0/6, 0.5, []DamageOutcome{{3, 1}}, 12, 1
		},
	}
	const trials = 40_000
	for name, edit := range cases {
		t.Run(name, func(t *testing.T) {
			attack := allocModel(edit)
			exact := mustAllocate(t, attack)
			dealt, destroyed := simulateAllocation(t, attack, trials, 0x5eed)
			// Each trial's damage is bounded by the unit's wounds, so 4 bounded
			// standard errors is a safe band.
			near(t, "damageDealt", dealt, exact.DamageDealt, attack.ModelCount*attack.Wounds*4/math.Sqrt(trials))
			near(t, "modelsDestroyed", destroyed, exact.ModelsDestroyed, attack.ModelCount*4/math.Sqrt(trials))
		})
	}
}

func TestAllocationCorpus(t *testing.T) {
	var cases []struct {
		Name         string           `json:"name"`
		CruncherCase string           `json:"cruncher_case"`
		Zeroing      map[string]any   `json:"zeroing"`
		Buffs        []any            `json:"buffs"`
		Expected     AllocationOutput `json:"expected"`
	}
	if err := json.Unmarshal(loadCorpus(t, "allocation", "cases.json"), &cases); err != nil {
		t.Fatal(err)
	}
	if len(cases) == 0 {
		t.Fatal("allocation corpus is empty")
	}
	state := NewRunnerState()
	if r := state.Dispatch(map[string]any{"op": "init", "args": map[string]any{
		"spec_version": float64(SpecVersion), "locale": "C", "tz": "UTC", "seed": 0.0,
	}}); r["ok"] != true {
		t.Fatalf("init: %v", r)
	}
	for _, c := range cases {
		var input map[string]any
		if err := json.Unmarshal(loadCorpus(t, "cruncher", c.CruncherCase), &input); err != nil {
			t.Fatalf("%s: %v", c.Name, err)
		}
		args := map[string]any{}
		for _, key := range []string{"attacker", "modelsFiring", "target", "context", "buffs"} {
			if v, ok := input[key]; ok {
				args[key] = v
			}
		}
		if c.Zeroing != nil {
			args["zeroing"] = c.Zeroing
		}
		// A case's buffs are appended to the cruncher case's own.
		if c.Buffs != nil {
			own, _ := args["buffs"].([]any)
			args["buffs"] = append(append([]any{}, own...), c.Buffs...)
		}
		resp := state.Dispatch(map[string]any{"op": "allocate", "args": args})
		if resp["ok"] != true {
			t.Errorf("%s: %v", c.Name, resp)
			continue
		}
		value := resp["value"].(map[string]any)
		near(t, c.Name+" damageDealt", value["damageDealt"].(float64), c.Expected.DamageDealt, 5e-4)
		near(t, c.Name+" modelsDestroyed", value["modelsDestroyed"].(float64), c.Expected.ModelsDestroyed, 5e-4)
		got := value["modelsDestroyedDistribution"].([]any)
		if len(got) != len(c.Expected.ModelsDestroyedDistribution) {
			t.Errorf("%s: distribution length %d, want %d", c.Name, len(got), len(c.Expected.ModelsDestroyedDistribution))
			continue
		}
		for i, want := range c.Expected.ModelsDestroyedDistribution {
			near(t, c.Name+" distribution", got[i].(float64), want, 5e-4)
		}
	}
}

func mustAllocateWith(t *testing.T, m *AttackModel, uses int, per string) AllocationOutput {
	t.Helper()
	out, err := AllocateModelWith(m, AllocationDefences{Zeroing: &DamageZeroing{Uses: uses, Per: per}})
	if err != nil {
		t.Fatalf("AllocateModelWith: %v", err)
	}
	return out
}

func sameDistribution(t *testing.T, what string, got, want []float64) {
	t.Helper()
	if len(got) != len(want) {
		t.Fatalf("%s = %v, want %v", what, got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("%s = %v, want %v", what, got, want)
		}
	}
}

func TestAllocateZeroesTheFirstAttacksAUnitWideDefenceCanTake(t *testing.T) {
	// Three D3 attacks into one 3-wound model with one use: only the last two roll Damage.
	d3 := []DamageOutcome{{1, 1.0 / 3}, {2, 1.0 / 3}, {3, 1.0 / 3}}
	attack := allocModel(func(m *AttackModel) { m.AttacksStat, m.Damage, m.Wounds = 3.0, d3, 3 })
	zeroed := mustAllocateWith(t, attack, 1, "unit")
	fewer := mustAllocate(t, allocModel(func(m *AttackModel) { m.AttacksStat, m.Damage, m.Wounds = 2.0, d3, 3 }))
	if zeroed.DamageDealt != fewer.DamageDealt || zeroed.ModelsDestroyed != fewer.ModelsDestroyed {
		t.Errorf("zeroed = %+v, want %+v", zeroed, fewer)
	}
	// Two D3 rolls fall short of 3 only as 1 and 1.
	near(t, "modelsDestroyed", zeroed.ModelsDestroyed, 8.0/9, 1e-12)
	if all := mustAllocateWith(t, attack, 3, "unit"); all.DamageDealt != 0 {
		t.Errorf("three uses: damageDealt = %v, want 0", all.DamageDealt)
	}
}

func TestAllocateRefillsAPerModelDefenceButNeverZeroesMortalWounds(t *testing.T) {
	attack := allocModel(func(m *AttackModel) {
		m.AttacksStat, m.Damage, m.Wounds, m.ModelCount = 3.0, []DamageOutcome{{2, 1}}, 2, 2
	})
	sameDistribution(t, "per model", mustAllocateWith(t, attack, 1, "model").ModelsDestroyedDistribution, []float64{0, 1, 0})
	sameDistribution(t, "per unit", mustAllocateWith(t, attack, 1, "unit").ModelsDestroyedDistribution, []float64{0, 0, 1})
	mortal := allocModel(func(m *AttackModel) {
		m.AttacksStat, m.WoundCrit, m.Devastating, m.ModelCount = 2.0, 1, true, 2
	})
	if out := mustAllocateWith(t, mortal, 2, "unit"); out.ModelsDestroyed != 2 {
		t.Errorf("mortal wounds: modelsDestroyed = %v, want 2", out.ModelsDestroyed)
	}
}

// Three D1 attacks into two 2-wound models with a use each: the defender zeroes the first on one
// model and puts the second, while no model has lost a wound, on the other, which zeroes it too.
func TestAllocateMovesASpentPerModelDefencesAttacksToAnUntouchedModel(t *testing.T) {
	attack := allocModel(func(m *AttackModel) {
		m.AttacksStat, m.Damage, m.Wounds, m.ModelCount = 3.0, []DamageOutcome{{1, 1}}, 2, 2
	})
	sameDistribution(t, "per model", mustAllocateWith(t, attack, 1, "model").ModelsDestroyedDistribution, []float64{1, 0, 0})
	sameDistribution(t, "per unit", mustAllocateWith(t, attack, 1, "unit").ModelsDestroyedDistribution, []float64{0, 1, 0})
}

func TestAllocateRejectsMalformedZeroingAndTablesPastTheBound(t *testing.T) {
	if _, err := ParseDamageZeroing(map[string]any{"uses": 1.5, "per": "unit"}); err == nil {
		t.Error("fractional uses accepted")
	}
	if _, err := ParseDamageZeroing(map[string]any{"uses": 1.0, "per": "army"}); err == nil {
		t.Error("unknown per accepted")
	}
	huge := allocModel(func(m *AttackModel) {
		m.ModelsFiring, m.AttacksStat, m.HitPass, m.HitCrit, m.SustainedStat = 20, 4.0, 2.0/3, 1.0/6, 2.0
		m.WoundPass, m.WoundCrit, m.Devastating, m.Wounds, m.ModelCount = 0.5, 1.0/6, true, 3, 20
	})
	if _, err := AllocateModel(huge); err == nil {
		t.Error("event table past the bound accepted")
	}
	huge.Devastating = false
	if out := mustAllocate(t, huge); len(out.ModelsDestroyedDistribution) != 21 {
		t.Errorf("distribution length = %d, want 21", len(out.ModelsDestroyedDistribution))
	}
}

func TestAllocateCriticalWoundsWithTheirOwnSaveAndDamage(t *testing.T) {
	base := func(m *AttackModel) {
		m.ModelsFiring, m.AttacksStat, m.HitPass, m.HitCrit, m.SustainedStat = 3, 2.0, 2.0/3, 1.0/6, 1.0
		m.WoundPass, m.WoundCrit, m.Unsaved, m.Wounds, m.ModelCount = 0.5, 1.0/6, 0.5, 2, 5
	}
	plain := mustAllocate(t, allocModel(base))
	same := mustAllocate(t, allocModel(func(m *AttackModel) {
		base(m)
		m.CriticalWound = &CriticalWound{Unsaved: 0.5, Damage: m.Damage}
	}))
	near(t, "same damageDealt", same.DamageDealt, plain.DamageDealt, 1e-12)
	harder := mustAllocate(t, allocModel(func(m *AttackModel) {
		base(m)
		m.CriticalWound = &CriticalWound{Unsaved: 1, Damage: []DamageOutcome{{2, 1}}}
	}))
	if harder.DamageDealt <= plain.DamageDealt+0.05 {
		t.Errorf("critical-wound AP and Damage: damageDealt %v, plain %v", harder.DamageDealt, plain.DamageDealt)
	}
}

// A single re-rolled die changes the expected stages; exact allocation refuses
// it rather than returning the result without it. Ability mortal wounds it
// allocates.
func TestAllocateRefusesWhatItDoesNotModel(t *testing.T) {
	ds := EmbeddedDataset()
	weapon, _ := ds.Weapons.GetAny("bolt-rifle")
	unit, _ := ds.Units.GetAny("intercessor-squad")
	input := func(buffs ...any) map[string]any {
		return map[string]any{
			"attacker":     map[string]any{"weapon": weapon.Raw, "profileIndex": 0.0},
			"target":       map[string]any{"unit": unit.Raw, "profileIndex": 0.0},
			"modelsFiring": 1.0,
			"buffs":        buffs,
			"context":      shootingCtx(),
		}
	}
	manual := map[string]any{"kind": "manual", "label": "test"}
	one := func(roll string) any {
		return map[string]any{"source": manual, "contribution": map[string]any{"type": "reroll-one", "roll": roll}}
	}
	plain, err := Allocate(input(), ds)
	if err != nil {
		t.Fatal(err)
	}
	for roll, label := range map[string]string{"hit": "Hit roll", "wound": "Wound roll", "save": "saving throw"} {
		_, err := Allocate(input(one(roll)), ds)
		if want := "allocate: re-roll one " + label + " not modelled by exact allocation"; err == nil || err.Error() != want {
			t.Errorf("re-roll one %s: got %v, want %q", roll, err, want)
		}
	}
	// A fixed Damage leaves one Damage re-roll nothing to change.
	fixed, err := Allocate(input(one("damage")), ds)
	if err != nil || fixed.DamageDealt != plain.DamageDealt {
		t.Errorf("re-roll one Damage roll on a fixed Damage: got %v, %v", fixed, err)
	}
	mortal := map[string]any{"source": manual, "contribution": map[string]any{"type": "mortal-wounds-on-roll", "roll": "wound", "outcome": "success", "count": 1.0}}
	out, err := Allocate(input(mortal), ds)
	if err != nil {
		t.Fatalf("mortal wounds on a roll: %v", err)
	}
	// Every wound deals 1 damage and the squad cannot run out, so no damage is ever lost.
	stages, _, err := crunch(input(mortal), ds)
	if err != nil {
		t.Fatal(err)
	}
	near(t, "damage dealt", out.DamageDealt, stages[len(stages)-2]["expected"].(float64), 1e-12)
	if out.DamageDealt <= plain.DamageDealt {
		t.Errorf("mortal wounds on a roll dealt %v, no more than %v without them", out.DamageDealt, plain.DamageDealt)
	}
}

func TestAllocateCarriesAbilityMortalWoundsOver(t *testing.T) {
	// A D1 wound kills the first 1-wound model; its mortal wound kills the second.
	out := mustAllocate(t, allocModel(func(m *AttackModel) { m.RollMortals.Wound = 1; m.ModelCount = 2 }))
	near(t, "P(2 destroyed)", out.ModelsDestroyedDistribution[2], 1, 1e-12)
	// Two mortal wounds per hit finish a 3-wound model a D1 wound started.
	hit := mustAllocate(t, allocModel(func(m *AttackModel) { m.RollMortals.Hit = 2; m.Wounds = 3 }))
	near(t, "models destroyed", hit.ModelsDestroyed, 1, 1e-12)
}

func TestAllocateInflictsAbilityMortalWoundsBeforeDevastatingWounds(t *testing.T) {
	// The ability's mortal wound damages the first 2-wound model, then the D2
	// Devastating Wounds event kills it and loses its excess: 2 wounds removed
	// (3 if it came after).
	ordered := mustAllocate(t, allocModel(func(m *AttackModel) {
		m.WoundCrit, m.Devastating, m.Damage = 1, true, []DamageOutcome{{2, 1}}
		m.RollMortals.CriticalWound, m.Wounds, m.ModelCount = 1, 2, 2
	}))
	near(t, "damage dealt", ordered.DamageDealt, 2, 1e-12)
	near(t, "models destroyed", ordered.ModelsDestroyed, 1, 1e-12)
	// Mortal-only Feel No Pain removes each with probability 1/2.
	shielded := mustAllocate(t, allocModel(func(m *AttackModel) { m.RollMortals.Wound, m.MortalWoundLost, m.Wounds = 2, 0.5, 5 }))
	near(t, "damage dealt", shielded.DamageDealt, 2, 1e-12)
	if _, err := AllocateModel(allocModel(func(m *AttackModel) { m.RollMortals.Wound = 0.5 })); err == nil {
		t.Error("a fractional mortal-wound count allocated")
	}
}

func TestAllocationAttachedCorpus(t *testing.T) {
	var cases []struct {
		Name   string `json:"name"`
		Groups []struct {
			Character    bool    `json:"character"`
			UnitID       string  `json:"unitId"`
			ProfileIndex float64 `json:"profileIndex"`
			ModelCount   float64 `json:"modelCount"`
			Buffs        []any   `json:"buffs"`
		} `json:"groups"`
		Lines []struct {
			Attacker     map[string]any `json:"attacker"`
			ModelsFiring float64        `json:"modelsFiring"`
			Context      map[string]any `json:"context"`
			Buffs        []any          `json:"buffs"`
		} `json:"lines"`
		Expected AttachedAllocationOutput `json:"expected"`
	}
	if err := json.Unmarshal(loadCorpus(t, "allocation", "attached.json"), &cases); err != nil {
		t.Fatal(err)
	}
	if len(cases) == 0 {
		t.Fatal("attached allocation corpus is empty")
	}
	state := NewRunnerState()
	distribution := func(what string, got, want []float64) {
		if len(got) != len(want) {
			t.Errorf("%s length %d, want %d", what, len(got), len(want))
			return
		}
		for i := range want {
			near(t, what+"["+strconv.Itoa(i)+"]", got[i], want[i], 5e-4)
		}
	}
	for _, c := range cases {
		groups := make([]TargetGroup, len(c.Groups))
		for g, group := range c.Groups {
			groups[g] = TargetGroup{Character: group.Character}
		}
		lines := make([][]map[string]any, len(c.Lines))
		for l, line := range c.Lines {
			for _, group := range c.Groups {
				// A group's input: the line's buffs, then the group's.
				input, errR := state.buildEngineInput(map[string]any{
					"attacker":     line.Attacker,
					"modelsFiring": line.ModelsFiring,
					"target":       map[string]any{"unitId": group.UnitID, "profileIndex": group.ProfileIndex, "modelCount": group.ModelCount},
					"context":      line.Context,
					"buffs":        append(append([]any{}, line.Buffs...), group.Buffs...),
				}, "allocate")
				if errR != nil {
					t.Fatalf("%s: %v", c.Name, errR)
				}
				lines[l] = append(lines[l], input)
			}
		}
		out, err := AllocateAttached(lines, groups, state.dataset(), AllocationDefences{})
		if err != nil {
			t.Errorf("%s: %v", c.Name, err)
			continue
		}
		near(t, c.Name+" damageDealt", out.DamageDealt, c.Expected.DamageDealt, 5e-4)
		near(t, c.Name+" modelsDestroyed", out.ModelsDestroyed, c.Expected.ModelsDestroyed, 5e-4)
		distribution(c.Name+" modelsDestroyedDistribution", out.ModelsDestroyedDistribution, c.Expected.ModelsDestroyedDistribution)
		distribution(c.Name+" woundsDealtDistribution", out.WoundsDealtDistribution, c.Expected.WoundsDealtDistribution)
		if len(out.Groups) != len(c.Expected.Groups) {
			t.Errorf("%s: %d groups, want %d", c.Name, len(out.Groups), len(c.Expected.Groups))
			continue
		}
		for g, want := range c.Expected.Groups {
			distribution(c.Name+" groups["+strconv.Itoa(g)+"].modelsDestroyedDistribution", out.Groups[g].ModelsDestroyedDistribution, want.ModelsDestroyedDistribution)
		}
	}
}
