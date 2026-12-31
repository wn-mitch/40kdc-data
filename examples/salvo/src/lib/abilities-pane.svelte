<script lang="ts">
  import {
    salvo,
    ds,
    MANUAL_BUFF_TOGGLES,
    CONTEXT_FLAG_TOGGLES,
  } from "./store.svelte.js";
  import { isLegalLeverSelection, summarizeBuffs } from "@alpaca-software/40kdc-data";
  import type {
    AbilityNeed,
    EngineContext,
    StackableBuff,
    StackableBuffGroup,
  } from "@alpaca-software/40kdc-data";
  import EmptyState from "./EmptyState.svelte";
  import { scenarioContext } from "./scenario.js";
  import { coveringLever, leverRows, memberLevers, memberMortalSources, unionLevers, type LeverRow } from "./output-model.js";
  import { defenderNeeds } from "./defender.js";
  import { needToggles, unansweredContext } from "./scenario.js";
  import NeedsList from "./needs-list.svelte";
  import MortalSourcesList from "./mortal-sources-list.svelte";
  import ScenarioPane from "./scenario-pane.svelte";

  // EngineContext for the DSL→Buff translator. Without this the translator
  // defaults to `{ phase: "shooting" }`, so phase-gated branches misfire when
  // the fight tab is open.
  const attackerKeywords = $derived.by<string[]>(() => {
    if (!salvo.selectedUnitId) return [];
    const u =
      (salvo.selectedFactionId &&
        ds.units.getInFaction(salvo.selectedUnitId, salvo.selectedFactionId)) ||
      ds.units.getAny(salvo.selectedUnitId);
    if (!u) return [];
    return [
      ...((u.raw.keywords ?? []) as string[]),
      ...((u.raw.faction_keywords ?? []) as string[]),
    ].map((k) => k.toLowerCase());
  });

  const engineContext = $derived<EngineContext>({
    phase: salvo.phase,
    attackerStationary: salvo.contextFlags.attackerStationary,
    withinHalfRange: salvo.contextFlags.withinHalfRange,
    attackerCharged: salvo.contextFlags.attackerCharged,
    attackerKeywords,
    targetKeywords: salvo.manualTarget.keywords.map((k) => k.toLowerCase()),
    attackerAttached: salvo.attachedUnitIds.length > 0,
    ...(salvo.targetDistance !== null ? { distanceInches: salvo.targetDistance } : {}),
    ...scenarioContext(salvo.scenario),
  });

  const member = $derived({
    unitId: salvo.selectedUnitId,
    factionId: salvo.selectedFactionId,
    detachmentIds: salvo.selectedDetachmentIds,
    attachedUnitIds: salvo.attachedUnitIds,
    supportUnitIds: salvo.supportUnitIds,
    modelCounts: salvo.memberModelCounts,
    keywordOverrides: salvo.memberKeywordOverrides,
  });

  // Every buff the attacker could stack, as toggleable levers. The package
  // does the DSL walk once and hands back (buff, enabled) pairs plus the
  // activation groups (dice-pool / choice) that cap how many fire at once.
  // No weapon profiles: each line's crunch carries its own weapon's keywords, so a keyword row here
  // would only list keywords of a weapon that may not even fire.
  const leversIn = (context: EngineContext) => unionLevers(memberLevers(ds, member, context));
  const perMember = $derived(memberLevers(ds, member, engineContext));
  const stackable = $derived.by<{ buffs: StackableBuff[]; groups: StackableBuffGroup[]; needs: AbilityNeed[]; error?: string }>(() => unionLevers(perMember));
  // One row per ability across the combined unit's members, switched on and off together.
  const rows = $derived(leverRows(perMember));

  // The defending unit's undecided conditions, read with the same build the projection uses.
  function targetNeedsIn(context: EngineContext): AbilityNeed[] {
    const unit = salvo.targetUnitId ? ds.units.getAny(salvo.targetUnitId) : undefined;
    if (!unit) return [];
    try {
      return defenderNeeds(ds, unit, {
        detachmentId: salvo.defenderDetachmentId,
        stratagemIds: salvo.defenderStratagemIds,
        enhancementId: salvo.defenderEnhancementId,
        wargear: salvo.targetWargear,
        modelCount: salvo.manualTarget.modelCount,
        keywordOverrides: salvo.targetKeywordOverrides,
      }, context);
    } catch {
      // The projection pane reports a defender build that fails; here it only hides its needs.
      return [];
    }
  }
  // Mortal wounds the combined unit's abilities inflict outside its attacks.
  const mortalIn = (context: EngineContext) => memberMortalSources(ds, member, { ...context, targetModelCount: salvo.manualTarget.modelCount });
  const mortal = $derived(mortalIn(engineContext));
  // One toggle per condition across the attacker's levers, its mortal-wound sources and the
  // defender's rules, read with no condition answered so an answered toggle stays listed.
  const needs = $derived.by(() => {
    const context = unansweredContext(engineContext);
    const answered = context !== engineContext;
    return needToggles([
      ...(answered ? leversIn(context) : stackable).needs,
      ...(answered ? mortalIn(context) : mortal).needs,
      ...targetNeedsIn(context),
    ]);
  });

  // Free-standing levers (always-on abilities, stratagems, weapon keywords).
  const ungrouped = $derived(rows.filter((row) => !row.lever.group));

  // Levers that belong to a capped activation pool (e.g. Blessings of Khorne).
  const pools = $derived.by(() => {
    const byGroup = new Map<string, LeverRow[]>();
    for (const row of rows) {
      if (!row.lever.group) continue;
      const list = byGroup.get(row.lever.group) ?? [];
      list.push(row);
      byGroup.set(row.lever.group, list);
    }
    return stackable.groups
      .map((g) => ({ group: g, levers: byGroup.get(g.id) ?? [] }))
      .filter((p) => p.levers.length > 0);
  });

  function enabled(b: StackableBuff): boolean {
    return salvo.isBuffEnabled(b.id, b.enabled);
  }

  function activeInGroup(groupId: string): number {
    return stackable.buffs.filter(
      (b) => (b.group === groupId || b.groups?.includes(groupId)) && enabled(b),
    ).length;
  }

  const byId = $derived(new Map(stackable.buffs.map((lever) => [lever.id, lever])));

  /** A row is on when any member's copy is on. */
  function rowEnabled(row: LeverRow): boolean {
    return row.ids.some((id) => {
      const lever = byId.get(id);
      return lever !== undefined && enabled(lever);
    });
  }

  function canToggle(row: LeverRow): boolean {
    // Removing a selection is always available, including recovery from stale state.
    if (rowEnabled(row)) return true;
    const selected = new Set(stackable.buffs.filter(enabled).map((lever) => lever.id));
    for (const id of row.ids) selected.add(id);
    return isLegalLeverSelection(stackable.buffs, stackable.groups, selected);
  }

  /** Whether picking `row` as a one-choice pool's option, dropping the pool's other options, is legal. */
  function canChoose(levers: LeverRow[], row: LeverRow): boolean {
    const others = new Set(levers.flatMap((r) => r.ids));
    const selected = new Set(stackable.buffs.filter((lever) => enabled(lever) && !others.has(lever.id)).map((lever) => lever.id));
    for (const id of row.ids) selected.add(id);
    return isLegalLeverSelection(stackable.buffs, stackable.groups, selected);
  }

  /** Pick one option of a one-choice pool, or none. */
  function choose(levers: LeverRow[], row: LeverRow | null) {
    for (const other of levers) if (other !== row) for (const id of other.ids) salvo.setBuffEnabled(id, false);
    if (row) for (const id of row.ids) salvo.setBuffEnabled(id, true);
  }

  /** An option's name within its pool: "Rendax" for "Martial Ka’tah — Rendax". */
  function optionName(label: string, group: string): string {
    return label.startsWith(`${group} — `) ? label.slice(group.length + 3) : label;
  }

  const manualOn = $derived(MANUAL_BUFF_TOGGLES.filter((t) => salvo.manualBuffsActive.has(t.id) && !coveredBy(t)).length);
  const conditionsSet = $derived(Object.keys(salvo.scenario).filter((key) => key !== "conditionFacts").length);

  function toggle(row: LeverRow) {
    if (!canToggle(row)) return;
    const next = !rowEnabled(row);
    for (const id of row.ids) salvo.setBuffEnabled(id, next);
  }

  /** The enabled lever that already grants a manual toggle's effect, which disables the toggle. */
  function coveredBy(t: (typeof MANUAL_BUFF_TOGGLES)[number]): StackableBuff | undefined {
    return coveringLever(t.build(), stackable.buffs, enabled);
  }

  function toggleManual(id: string) {
    const next = new Set(salvo.manualBuffsActive);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    salvo.manualBuffsActive = next;
  }


  function sourceChip(b: StackableBuff): string {
    if (b.source.kind === "weapon-keyword") return "weapon";
    if (b.source.kind === "manual") return "manual";
    if (b.source.abilityKind === "attached") {
      return "attached";
    }
    return b.source.abilityKind === "detachment-stratagem" ? "stratagem" : b.source.abilityKind;
  }

  function summary(b: StackableBuff): string {
    const effects = summarizeBuffs(b.buffs) || "no effect";
    // Name the combined-unit member an attached buff came from.
    if (
      b.source.kind === "ability" &&
      b.source.abilityKind === "attached" &&
      b.source.sourceUnitId
    ) {
      const name = ds.units.getAny(b.source.sourceUnitId)?.name ?? b.source.sourceUnitId;
      return `from ${name} · ${effects}`;
    }
    return effects;
  }
</script>

<div class="section-label">Situation</div>
<div class="situation">
  {#each CONTEXT_FLAG_TOGGLES as t (t.id)}
    <button
      class="flag"
      class:on={salvo.contextFlags[t.id]}
      aria-pressed={salvo.contextFlags[t.id]}
      onclick={() => (salvo.contextFlags = { ...salvo.contextFlags, [t.id]: !salvo.contextFlags[t.id] })}
    >{t.label}</button>
  {/each}
  <label class="distance">
    <span>Distance</span>
    <input
      type="number"
      min="0"
      max="72"
      value={salvo.targetDistance ?? ""}
      placeholder="—"
      oninput={(e) => {
        const v = (e.currentTarget as HTMLInputElement).value;
        salvo.targetDistance = v === "" ? null : Number(v);
      }}
    />
    <span class="dim">"</span>
  </label>
</div>

{#if !salvo.selectedUnitId}
  <EmptyState>Pick an attacker unit to see eligible buffs.</EmptyState>
{:else if stackable.error}
  <p class="error" role="alert">Abilities could not be read: {stackable.error}</p>
{:else if stackable.buffs.length === 0}
  <EmptyState>No buffs available in the {salvo.phase} phase.</EmptyState>
{:else}
  {#if ungrouped.length > 0}
    <div class="section-label">Abilities</div>
    <div class="ability-list">
      {#each ungrouped as row (row.key)}
        <label class="ability-row" class:active={rowEnabled(row)}>
          <input type="checkbox" checked={rowEnabled(row)} disabled={!canToggle(row)} onchange={() => toggle(row)} />
          <span class="name">
            {row.lever.label}
            <small>· {summary(row.lever)}</small>
          </span>
          <span class="chip {sourceChip(row.lever)}">{sourceChip(row.lever)}</span>
        </label>
      {/each}
    </div>
  {/if}

  {#each pools as p (p.group.id)}
    {#if p.group.maxActivations === 1}
      <div class="section-label">{p.group.label} · choose one</div>
      <div class="ability-list" role="radiogroup" aria-label={p.group.label}>
        <label class="ability-row" class:active={!p.levers.some(rowEnabled)}>
          <input type="radio" name={p.group.id} checked={!p.levers.some(rowEnabled)} onchange={() => choose(p.levers, null)} />
          <span class="name">None</span>
        </label>
        {#each p.levers as row (row.key)}
          {@const blocked = !rowEnabled(row) && !canChoose(p.levers, row)}
          <label class="ability-row" class:active={rowEnabled(row)} class:dim={blocked}>
            <input type="radio" name={p.group.id} checked={rowEnabled(row)} disabled={blocked} onchange={() => choose(p.levers, row)} />
            <span class="name">
              {optionName(row.lever.label, p.group.label)}
              {#if summary(row.lever).toLowerCase() !== optionName(row.lever.label, p.group.label).toLowerCase()}<small>· {summary(row.lever)}</small>{/if}
            </span>
          </label>
        {/each}
      </div>
    {:else}
      <div class="section-label">
        {p.group.label} · choose up to {p.group.maxActivations} ({activeInGroup(p.group.id)} chosen)
      </div>
      <div class="ability-list">
        {#each p.levers as row (row.key)}
          {@const atCap = !canToggle(row)}
          <label class="ability-row" class:active={rowEnabled(row)} class:dim={atCap}>
            <input type="checkbox" checked={rowEnabled(row)} disabled={atCap} onchange={() => toggle(row)} />
            <span class="name">
              {optionName(row.lever.label, p.group.label)}
              {#if summary(row.lever).toLowerCase() !== optionName(row.lever.label, p.group.label).toLowerCase()}<small>· {summary(row.lever)}</small>{/if}
            </span>
          </label>
        {/each}
      </div>
    {/if}
  {/each}
{/if}

<MortalSourcesList sources={mortal.sources} unverified={mortal.unverified} error={mortal.error} />

<NeedsList toggles={needs} />

<details class="fold" open={conditionsSet > 0}>
  <summary>More conditions{conditionsSet > 0 ? ` (${conditionsSet} set)` : ""}: battle round, objectives, unit states</summary>
  <ScenarioPane />
</details>

<details class="fold" open={manualOn > 0}>
  <summary>Extra modifiers{manualOn > 0 ? ` (${manualOn} on)` : ""}</summary>
  <div class="ability-list">
    {#each MANUAL_BUFF_TOGGLES as t (t.id)}
      {@const cover = coveredBy(t)}
      <label class="ability-row" class:active={!cover && salvo.manualBuffsActive.has(t.id)} class:dim={cover !== undefined}>
        <input
          type="checkbox"
          checked={!cover && salvo.manualBuffsActive.has(t.id)}
          disabled={cover !== undefined}
          onchange={() => toggleManual(t.id)}
        />
        <span class="name">
          {t.label}
          {#if cover}<small>· already from {cover.label}</small>{/if}
        </span>
      </label>
    {/each}
  </div>
</details>

<style>
  .situation {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1);
    margin-bottom: var(--space-2);
  }
  .flag { border-radius: 999px; }
  .flag.on {
    background: var(--accent-dim);
    border-color: var(--accent);
    color: var(--text);
  }
  .distance {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    font-size: var(--text-xs);
    color: var(--muted);
    margin-left: var(--space-1);
  }
  .distance input { width: 56px; }
  .fold { margin-top: var(--space-3); }
  .fold > summary { margin-bottom: var(--space-2); }
</style>
