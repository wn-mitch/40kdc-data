<script lang="ts">
  import { salvo, ds, PHASE_CHOICES, weaponTypeForPhase } from "./store.svelte.js";
  import { isMeleeProfile, resolveAttachmentPartners } from "@alpaca-software/40kdc-data";
  import type { UnitView } from "@alpaca-software/40kdc-data";
  import EmptyState from "./EmptyState.svelte";
  import { supportProviders } from "./defender.js";
  import { memberLevers } from "./output-model.js";
  import { describeListUnit, listUnits } from "./list-grid.js";

  type AttachmentPartner = { unit: UnitView; role: "leader" | "bodyguard" };

  // The attacker list's units as they fight, one per unit (two copies of a datasheet are two options).
  const listedUnits = $derived(salvo.attackerRoster ? listUnits(ds, salvo.attackerRoster) : []);

  // Quick-pick: every unit in the dataset, filtered by faction if one is set.
  const datasetUnits = $derived.by(() => {
    const allUnits = ds.units.all;
    const filtered = salvo.selectedFactionId
      ? allUnits.filter((u) => u.raw.faction_id === salvo.selectedFactionId)
      : allUnits;
    return filtered
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name));
  });

  const factions = $derived(
    ds.factions.all.slice().sort((a, b) => a.name.localeCompare(b.name)),
  );

  const sharedDatasetNames = $derived.by(() => {
    const counts = new Map<string, number>();
    for (const u of datasetUnits) {
      counts.set(u.name, (counts.get(u.name) ?? 0) + 1);
    }
    return new Set(
      Array.from(counts.entries())
        .filter(([, n]) => n > 1)
        .map(([name]) => name),
    );
  });

  const detachments = $derived(
    salvo.selectedFactionId
      ? ds.detachments.all.filter((d) => d.faction_id === salvo.selectedFactionId)
      : [],
  );

  // Resolve the selected unit *within the selected faction* — shared chassis
  // (e.g. `chaos-land-raider`) live under several factions, and a faction-blind
  // `get` returns whichever copy was registered first (the wrong faction's).
  const selectedUnit = $derived.by(() => {
    if (!salvo.selectedUnitId) return undefined;
    if (salvo.selectedFactionId) {
      const scoped = ds.units.getInFaction(salvo.selectedUnitId, salvo.selectedFactionId);
      if (scoped) return scoped;
    }
    return ds.units.getAny(salvo.selectedUnitId);
  });

  // Bidirectional attachment partners for the selected unit: a leader+bodyguard
  // are one combined unit, so we offer the partner from either end. If the
  // selected unit is a bodyguard, partners are the leaders that can join it; if
  // it's a leader, partners are the bodyguards it can join. Empty for a unit
  // that takes part in no attachment.
  const attachmentPartners = $derived.by<AttachmentPartner[]>(() => {
    if (!selectedUnit) return [];
    return [
      ...ds.leadersAttachableTo(selectedUnit.id).map((u) => ({ unit: u, role: "leader" as const })),
      ...ds
        .bodyguardsAttachableFrom(selectedUnit.id)
        .map((u) => ({ unit: u, role: "bodyguard" as const })),
    ];
  });

  const partnerLeaders = $derived(attachmentPartners.filter((p) => p.role === "leader"));
  const partnerBodyguards = $derived(attachmentPartners.filter((p) => p.role === "bodyguard"));

  // Same shared-chassis disambiguation as the unit dropdowns: suffix ` ·
  // <faction>` only for partner names that appear more than once across both
  // role groups.
  const sharedPartnerNames = $derived.by(() => {
    const counts = new Map<string, number>();
    for (const { unit } of attachmentPartners) {
      counts.set(unit.name, (counts.get(unit.name) ?? 0) + 1);
    }
    return new Set(
      Array.from(counts.entries())
        .filter(([, n]) => n > 1)
        .map(([name]) => name),
    );
  });

  // Reset the attachment when the unit changes. Keep a still-eligible
  // selection; otherwise pre-fill from the imported roster's inferred
  // attachment (either direction) when present, else clear. The guard means a
  // manual dropdown pick is never clobbered (mirrors the weapon-reset effect).
  $effect(() => {
    if (!selectedUnit) return;
    // A unit picked from the list brings its own attachment; another copy of its datasheet may be
    // led by a different character, or by none.
    if (salvo.attackerListKey !== null) return;
    const eligible = new Set(attachmentPartners.map((p) => p.unit.id));
    const current = salvo.attachedUnitIds;
    // Desired selection: keep the current one if still eligible, else hydrate
    // from the imported roster's attachment (either direction), else none.
    const next =
      current.length > 0 && current.every((id) => eligible.has(id))
        ? current
        : salvo.attackerRoster
          ? resolveAttachmentPartners(salvo.attackerRoster, selectedUnit.id)
              .map((u) => u.ref.id)
              .filter((id): id is string => id !== null && eligible.has(id))
          : [];
    // Assign only on a real content change. This effect reads
    // `attachedUnitIds`, so writing a fresh array reference every run (even an
    // unchanged `[]`) would re-trigger it until Svelte's update-depth guard
    // fires — an infinite reactivity loop that hangs the tab.
    if (next === current) return;
    if (next.length === current.length && next.every((id, i) => id === current[i])) return;
    salvo.attachedUnitIds = next;
  });

  // Units whose abilities could reach the combined unit if the player places them nearby.
  // Units whose abilities reach the combined unit when the player places them nearby: every
  // provider is offered to the resolver at once, in each phase, and only those it returns a
  // support lever for are listed. A provider whose auras never touch this unit is left out.
  const providers = $derived.by(() => {
    if (!selectedUnit) return [];
    const memberIds = [selectedUnit.id, ...salvo.attachedUnitIds];
    const candidates = supportProviders(ds, selectedUnit.factionId, memberIds);
    if (candidates.length === 0) return [];
    const attacker = {
      unitId: selectedUnit.id,
      factionId: salvo.selectedFactionId,
      detachmentIds: salvo.selectedDetachmentIds,
      attachedUnitIds: salvo.attachedUnitIds,
      supportUnitIds: candidates.map((u) => u.id),
      modelCounts: salvo.memberModelCounts,
      keywordOverrides: salvo.memberKeywordOverrides,
    };
    const contributing = new Set<string>();
    for (const phase of PHASE_CHOICES) {
      for (const member of memberLevers(ds, attacker, { ...salvo.projectionContext, phase })) {
        for (const lever of member.levers.buffs) {
          if (lever.source.kind === "ability" && lever.source.abilityKind === "support" && lever.source.sourceUnitId) {
            contributing.add(lever.source.sourceUnitId);
          }
        }
      }
    }
    return candidates.filter((u) => contributing.has(u.id));
  });
  function toggleSupport(id: string, on: boolean): void {
    const rest = salvo.supportUnitIds.filter((item) => item !== id);
    salvo.supportUnitIds = on ? [...rest, id] : rest;
  }

  // Only weapons usable in the current phase: ranged in shooting, melee in fight.
  const weapons = $derived(
    (selectedUnit?.weapons ?? []).filter((w) =>
      w.raw.profiles.some((p) => (isMeleeProfile(p) ? "melee" : "ranged") === weaponTypeForPhase(salvo.phase)),
    ),
  );

  // Reset weapon selection when the unit changes.
  $effect(() => {
    if (!selectedUnit) return;
    if (salvo.selectedWeaponId && weapons.find((w) => w.id === salvo.selectedWeaponId)) return;
    salvo.selectedWeaponId = weapons[0]?.id ?? null;
    salvo.selectedProfileIndex = 0;
  });

  function pickUnit(unitId: string, factionId?: string) {
    const id = unitId || null;
    // Keep the current faction when it owns this unit id — a shared chassis
    // (e.g. `chaos-land-raider`) exists under several factions, and resolving
    // it faction-blind would yank the faction over to whichever copy happens
    // to be registered first.
    let faction = factionId ?? salvo.selectedFactionId;
    if (id && !(faction && ds.units.getInFaction(id, faction))) {
      faction = ds.units.getAny(id)?.raw.faction_id ?? faction;
    }
    if (faction !== salvo.selectedFactionId) salvo.selectFaction(faction);
    salvo.selectUnit(id);
  }

  // Each member of the combined unit whose datasheet allows more than one size.
  const sizedMembers = $derived(
    [salvo.selectedUnitId, ...salvo.attachedUnitIds].flatMap((id) => {
      if (!id) return [];
      const unit =
        (salvo.selectedFactionId && ds.units.getInFaction(id, salvo.selectedFactionId)) || ds.units.getAny(id);
      const min = unit?.raw.model_count?.min ?? 1;
      const max = unit?.raw.model_count?.max ?? min;
      return unit && max > min ? [{ id, name: unit.name, min, max }] : [];
    }),
  );
</script>

{#if listedUnits.length > 0}
  <div class="row">
    <label for="atk-roster-unit">From roster</label>
    <select
      id="atk-roster-unit"
      class="grow"
      value={salvo.attackerListKey ?? ""}
      onchange={(e) => {
        // The list's unit as it fights: its attached characters, sizes, wargear, Enhancements and detachment.
        const unit = listedUnits.find((item) => item.key === (e.currentTarget as HTMLSelectElement).value);
        if (unit) salvo.useListAttacker(unit);
      }}
    >
      <option value="">Pick a unit</option>
      {#each listedUnits as unit (unit.key)}
        <option value={unit.key}>{describeListUnit(ds, unit)}</option>
      {/each}
    </select>
  </div>
{/if}

<div class="row">
  <label for="atk-faction">Faction</label>
  <select
    id="atk-faction"
    class="grow"
    value={salvo.selectedFactionId ?? ""}
    onchange={(e) => {
      salvo.selectFaction((e.currentTarget as HTMLSelectElement).value || null);
    }}
  >
    <option value="">— any —</option>
    {#each factions as f (f.id)}
      <option value={f.id}>{f.name}</option>
    {/each}
  </select>
</div>

{#if detachments.length > 0}
  {@const chosen = salvo.selectedDetachmentIds.flatMap((id) => detachments.filter((d) => d.id === id))}
  <div class="row detachments">
    <span class="label" id="atk-detachment-label">
      Detachments
      <span class="dp-budget" class:over={salvo.detachmentPointsSpent > salvo.detachmentCap}>{salvo.detachmentPointsSpent}/{salvo.detachmentCap} DP</span>
    </span>
    <div class="grow det-list" role="group" aria-labelledby="atk-detachment-label">
      {#each chosen as d (d.id)}
        <span class="det-chip">
          {d.name}
          <span class="dp">{salvo.detachmentPoints(d.id)} DP</span>
          <button class="remove" aria-label={`Remove ${d.name}`} onclick={() => salvo.setDetachment(d.id, false)}>×</button>
        </span>
      {/each}
      {#if detachments.some((d) => salvo.canAddDetachment(d.id))}
      <select
        id="atk-detachment"
        aria-label="Add a detachment"
        value=""
        onchange={(e) => {
          const select = e.currentTarget as HTMLSelectElement;
          if (select.value) salvo.setDetachment(select.value, true);
          select.value = "";
        }}
      >
        <option value="">{chosen.length === 0 ? "Add a detachment…" : "Add another…"}</option>
        {#each detachments.filter((d) => !salvo.selectedDetachmentIds.includes(d.id)) as d (d.id)}
          <option value={d.id} disabled={!salvo.canAddDetachment(d.id)}>{d.name} · {salvo.detachmentPoints(d.id)} DP</option>
        {/each}
      </select>
      {/if}
    </div>
  </div>
{/if}

<div class="row">
  <label for="atk-unit">Unit</label>
  <select
    id="atk-unit"
    class="grow"
    value={salvo.selectedUnitId ?? ""}
    onchange={(e) => pickUnit((e.currentTarget as HTMLSelectElement).value)}
  >
    <option value="">Pick a unit</option>
    {#each datasetUnits as u (`${u.raw.faction_id}/${u.id}`)}
      <option value={u.id}>
        {u.name}{sharedDatasetNames.has(u.name)
          ? ` · ${u.faction?.name ?? u.raw.faction_id}`
          : ""}
      </option>
    {/each}
  </select>
</div>

{#if attachmentPartners.length > 0}
  <div class="row">
    <label for="atk-attached">Attached to</label>
    <select
      id="atk-attached"
      class="grow"
      value={salvo.attachedUnitIds[0] ?? ""}
      onchange={(e) => {
        const v = (e.currentTarget as HTMLSelectElement).value;
        salvo.attachedUnitIds = v ? [v] : [];
      }}
    >
      <option value="">— none —</option>
      {#if partnerLeaders.length > 0}
        <optgroup label="Leaders">
          {#each partnerLeaders as { unit } (`${unit.raw.faction_id}/${unit.id}`)}
            <option value={unit.id}>
              {unit.name}{sharedPartnerNames.has(unit.name)
                ? ` · ${unit.faction?.name ?? unit.raw.faction_id}`
                : ""}
            </option>
          {/each}
        </optgroup>
      {/if}
      {#if partnerBodyguards.length > 0}
        <optgroup label="Bodyguards">
          {#each partnerBodyguards as { unit } (`${unit.raw.faction_id}/${unit.id}`)}
            <option value={unit.id}>
              {unit.name}{sharedPartnerNames.has(unit.name)
                ? ` · ${unit.faction?.name ?? unit.raw.faction_id}`
                : ""}
            </option>
          {/each}
        </optgroup>
      {/if}
    </select>
  </div>
{/if}

{#each sizedMembers as m (m.id)}
  {@const label = salvo.attachedUnitIds.length > 0 ? `${m.name} models` : "Models"}
  {@const current = Math.min(m.max, Math.max(m.min, salvo.memberModelCounts[m.id] ?? m.min))}
  <div class="row">
    {#if m.max - m.min < 6}
      <span class="label" id={`atk-size-${m.id}`}>{label}</span>
      <div class="tabs grow" role="group" aria-labelledby={`atk-size-${m.id}`}>
        {#each Array.from({ length: m.max - m.min + 1 }, (_, i) => m.min + i) as n (n)}
          <button class:active={current === n} aria-pressed={current === n} onclick={() => salvo.setMemberModels(m.id, n)}>{n}</button>
        {/each}
      </div>
    {:else}
      <label for={`atk-size-${m.id}`}>{label}</label>
      <input
        id={`atk-size-${m.id}`}
        type="number"
        min={m.min}
        max={m.max}
        value={current}
        onchange={(e) => salvo.setMemberModels(m.id, Number((e.currentTarget as HTMLInputElement).value))}
      />
      <span class="dim">{m.min}–{m.max}</span>
    {/if}
  </div>
{/each}

{#if providers.length > 0}
  <details class="support">
    <summary>
      Nearby support
      ({providers.filter((u) => salvo.supportUnitIds.includes(u.id)).length} of {providers.length} chosen)
    </summary>
    <p class="dim">Tick the units close enough for their auras and unit selections to reach this one.</p>
    <div class="ability-list">
      {#each providers as u (u.id)}
        <label class="ability-row" class:active={salvo.supportUnitIds.includes(u.id)}>
          <input
            type="checkbox"
            checked={salvo.supportUnitIds.includes(u.id)}
            onchange={(e) => toggleSupport(u.id, (e.currentTarget as HTMLInputElement).checked)}
          />
          <span class="name">{u.name}</span>
        </label>
      {/each}
    </div>
  </details>
{/if}


{#if selectedUnit}
  {#if weapons.length === 0}
    <EmptyState>No {salvo.phase}-phase weapons for {selectedUnit.name}.</EmptyState>
  {/if}
{:else}
  <EmptyState>Pick a faction and unit, or import a roster above.</EmptyState>
{/if}

<style>
  .det-list {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1);
  }
  .det-chip {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    padding: 2px 2px 2px var(--space-2);
    border: 1px solid var(--accent-dim);
    border-radius: var(--radius-md);
    background: var(--panel-2);
    font-size: var(--text-xs);
  }
  .det-chip .dp {
    color: var(--muted);
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
  }
  .det-chip .remove {
    border: 0;
    background: transparent;
    padding: 0 var(--space-1);
    line-height: 1;
    font-size: var(--text-sm, 14px);
  }
  .det-list select { flex: 1; min-width: 10em; }
  .dp-budget { display: block; font-family: var(--font-mono); font-size: var(--text-2xs); color: var(--dim); }
  .dp-budget.over { color: var(--danger); }
</style>
