<script lang="ts">
  import {
    salvo,
    ds,
    MANUAL_BUFF_TOGGLES,
    weaponTypeForPhase,
  } from "./store.svelte.js";
  import { SvelteMap } from "svelte/reactivity";
  import { untrack } from "svelte";
  import {
    crunch,
    resolveBuffs,
    isLegalLeverSelection,
    type AttributedStage,
    type Buff,
    type BuffSource,
    type StackableBuff,
    type EngineContext,
    type EngineInput,
    type Unit,
  } from "@alpaca-software/40kdc-data";
  import EmptyState from "./EmptyState.svelte";
  import WeaponCards from "./weapon-cards.svelte";
  import ResultDock from "./result-dock.svelte";
  import KillOddsPanel from "./kill-odds.svelte";
  import StageSpreadPanel from "./stage-spread.svelte";
  import { killOdds, stageSpread, type LineResult, type StageSpread } from "./line-results.js";
  import { bearerGroups, bodyguardOnlyDefences, leaderOwnDefences, type BearerGroup, type DefenderBuild } from "./defender.js";
  import {
    defaultWeaponCount,
    editedCounts,
    memberCounts,
    selectLines,
    weaponLines as buildWeaponLines,
    type LineSelection,
    type WeaponLine,
  } from "./weapon-lines.js";
  import { buildDebugSnapshot } from "./debug-export.js";
  import {
    memberLevers,
    memberMortalSources,
    mortalSourceLine,
    mortalSourceStages,
    crunchLines,
    lineGroupLabel,
    type LineGroup,
    enabledLeverBuffs,
    grantedCopies,
    memberUnits as resolveMembers,
    memberWargear,
    unionLevers,
    coveringLever,
    synthTarget,
    leaderTarget,
    targetFeelNoPain,
    targetDefences,
  } from "./output-model.js";
  import {
    targetWounds,
    STAGE_COLUMNS,
    aggregateStages,
    withExactKills,
    fmt,
    fmtSigned,
    labelForSource as labelForSourceIn,
    srcKey,
    stageOf,
  } from "./projection-model.js";

  const context = $derived<EngineContext>(salvo.projectionContext);

  // Each member's levers, read as that member under its own context (as the damage matrix reads
  // them); the toggles and the selection check read their union.
  const perMember = $derived(memberLevers(ds, {
    unitId: salvo.selectedUnitId,
    factionId: salvo.selectedFactionId,
    detachmentId: salvo.selectedDetachmentId,
    attachedUnitIds: salvo.attachedUnitIds,
    supportUnitIds: salvo.supportUnitIds,
    modelCounts: salvo.memberModelCounts,
  }, context));
  const leverSelection = $derived(unionLevers(perMember));

  const stackable = $derived(leverSelection.buffs);
  const selectionValid = $derived(isLegalLeverSelection(
    stackable,
    leverSelection.groups,
    new Set(stackable.filter((b) => salvo.isBuffEnabled(b.id, b.enabled)).map((b) => b.id)),
  ));


  const manualBuffs = $derived<Buff[]>(
    MANUAL_BUFF_TOGGLES.filter((t) => salvo.manualBuffsActive.has(t.id)).map((t) =>
      t.build(),
    ),
  );

  const defenderBuild = $derived<DefenderBuild>({
    detachmentId: salvo.defenderDetachmentId,
    stratagemIds: salvo.defenderStratagemIds,
    enhancementId: salvo.defenderEnhancementId,
    wargear: salvo.targetWargear,
    modelCount: salvo.manualTarget.modelCount,
    leverOverrides: salvo.targetLeverOverrides,
    attachedUnitIds: salvo.targetMode !== "manual" && salvo.targetLeaderId ? [salvo.targetLeaderId] : [],
    leaderEnhancementId: salvo.defenderLeaderEnhancementId,
  });
  const defensive = $derived(targetDefences(ds, salvo.targetUnitId, defenderBuild, context));
  // The target's models whose wargear's bearer-only rules the rest lack: allocation groups of their own.
  const bearers = $derived.by<BearerGroup[]>(() => {
    const unit = salvo.targetUnitId ? ds.units.getAny(salvo.targetUnitId) : undefined;
    try {
      return unit ? bearerGroups(ds, unit, defenderBuild, context) : [];
    } catch {
      return [];
    }
  });
  // The target's defences: its build's, and the Feel No Pain entered on its profile.
  const defences = $derived<Buff[]>([...defensive.buffs, ...targetFeelNoPain(salvo.manualTarget)]);

  const target = $derived(synthTarget(salvo.manualTarget));
  // A CHARACTER leading the target is one more model: for the exact volley to destroy, and
  // for Blast and Cleave, which count the whole attached unit.
  const leader = $derived(salvo.targetMode !== "manual" ? leaderTarget(ds, salvo.targetLeaderId, salvo.manualTarget) : null);
  const targetModels = $derived(salvo.manualTarget.modelCount + (leader ? 1 : 0));
  // An attached unit has every keyword of its models (05.02.01), so a line's rolls, and the loadout
  // scoring that picks the lines, read the leader's keywords too, as the exact kills do.
  const lineTarget = $derived<Unit>(leader ? { ...target, keywords: leader.keywords } : target);

  // The ticked mortal-wound sources, after the target's Feel No Pain: a line of the combined total.
  const mortalSources = $derived(memberMortalSources(ds, {
    unitId: salvo.selectedUnitId,
    factionId: salvo.selectedFactionId,
    detachmentId: salvo.selectedDetachmentId,
    attachedUnitIds: salvo.attachedUnitIds,
    supportUnitIds: salvo.supportUnitIds,
    modelCounts: salvo.memberModelCounts,
  }, { ...context, targetModelCount: targetModels }));
  const mortalLine = $derived(mortalSourceLine(mortalSources.sources, new Set(salvo.mortalSourcesActive), defences, context));

  /** The buffs one member attacks with: its enabled levers, the manual toggles and the target's defences. */
  function buffsOf(memberId: string): Buff[] {
    const levers = perMember.find((member) => member.memberId === memberId)?.levers.buffs ?? [];
    const isEnabled = (b: StackableBuff) => salvo.isBuffEnabled(b.id, b.enabled);
    // A manual toggle an enabled lever already grants would count the same effect twice.
    const manual = manualBuffs.filter((buff) => !coveringLever(buff, levers, isEnabled));
    return [...enabledLeverBuffs(levers, isEnabled), ...manual, ...defences];
  }
  const contextOf = (memberId: string) => perMember.find((member) => member.memberId === memberId)?.context ?? context;
  // The selected unit's buffs, for the single-weapon projection and the debug snapshot.
  const allBuffs = $derived<Buff[]>(salvo.selectedUnitId ? buffsOf(salvo.selectedUnitId) : [...manualBuffs, ...defences]);

  // The selected unit and its attached members.
  const memberUnits = $derived(resolveMembers(ds, salvo.selectedFactionId, [salvo.selectedUnitId, ...salvo.attachedUnitIds], salvo.memberModelCounts));

  // Each member's equipment counts once the player edits one, by member id; a member absent here
  // carries its base loadout. Read with a fallback rather than seeded by an $effect, so members
  // appearing after a unit change fall through to their loadout without a write that would trip
  // Svelte's update-depth guard.
  const countOverrides = $state(new SvelteMap<string, Map<string, number>>());
  function carriedBy(memberId: string, weaponId: string): number {
    const override = countOverrides.get(memberId);
    if (override) return override.get(weaponId) ?? 0;
    const loadout = memberUnits.find((member) => member.memberId === memberId)?.loadout;
    return loadout ? defaultWeaponCount(loadout, weaponId) : 0;
  }

  // Each member's equipment counts and what its wargear changes: the weapons it grants (a
  // drone's carbine) and the printed rules of wargear the loadout leaves out, as the matrix
  // scores them.
  const counts = $derived(memberUnits.map(({ memberId, unit, loadout }) =>
    countOverrides.get(memberId) ??
      memberCounts(loadout, unit.weapons.map((w) => w.id), (weaponId) => defaultWeaponCount(loadout, weaponId))));
  const wargear = $derived(memberUnits.map((member, index) =>
    memberWargear({ ds, factionId: salvo.selectedFactionId, member, counts: counts[index], buffs: buffsOf(member.memberId), context: contextOf(member.memberId) })));
  const wargearOf = (memberId: string) => {
    const index = memberUnits.findIndex((member) => member.memberId === memberId);
    return index < 0 ? undefined : { counts: counts[index], wargear: wargear[index] };
  };

  // The combined unit declares all its attacks at once: one line per profile of every
  // phase-eligible weapon across the selected unit, its attached members and their granted
  // weapons.
  const weaponLines = $derived<WeaponLine[]>(
    buildWeaponLines(
      memberUnits.map(({ memberId, unit }, index) => ({
        memberId,
        name: unit.name,
        weapons: [...unit.weapons.map((w) => w.raw), ...wargear[index].granted],
      })),
      weaponTypeForPhase(salvo.phase),
    ),
  );

  /** Models carrying a weapon: its granted copies for a granted weapon, else the carried count. */
  function shownCount(memberId: string, weaponId: string): number {
    const member = wargearOf(memberId);
    if (member?.wargear.granted.some((weapon) => weapon.id === weaponId)) {
      return grantedCopies(member.wargear.grants, member.counts, weaponId);
    }
    return carriedBy(memberId, weaponId);
  }
  const carried = (line: WeaponLine) => shownCount(line.ownerMemberId, line.weaponId);
  // Setting one weapon's count moves the member to the nearest legal loadout carrying that many
  // (see editedCounts), so swapping spears for axes is one edit. A granted weapon's count follows
  // its wargear, so it is not edited.
  function setCarried(line: WeaponLine, n: number): void {
    const index = memberUnits.findIndex((member) => member.memberId === line.ownerMemberId);
    if (index < 0 || wargear[index].granted.some((weapon) => weapon.id === line.weaponId)) return;
    countOverrides.set(line.ownerMemberId, editedCounts(memberUnits[index].loadout, counts[index], line.weaponId, n));
  }

  // A line's context counts the leader among the target's models.
  const lineContextOf = (memberId: string): EngineContext => (leader ? { ...contextOf(memberId), targetModelCount: targetModels } : contextOf(memberId));
  // The leader's personal defences (a -1 Damage, an invulnerable save of its own) only its group takes.
  const leaderBuffs = $derived.by<Buff[]>(() => {
    const unit = salvo.targetUnitId ? ds.units.getAny(salvo.targetUnitId) : undefined;
    const own = leader && salvo.targetLeaderId ? ds.units.getAny(salvo.targetLeaderId) : undefined;
    if (!unit || !own) return [];
    try {
      return leaderOwnDefences(ds, unit, own, { detachmentId: salvo.defenderDetachmentId, stratagemIds: [], enhancementId: null, leaderEnhancementId: salvo.defenderLeaderEnhancementId, leverOverrides: salvo.targetLeverOverrides }, context);
    } catch {
      return [];
    }
  });
  // The Bodyguard's rules for its own wargear's bearers, which the leader's group leaves out.
  const bodyguardOnly = $derived.by<Buff[]>(() => {
    const unit = leader && salvo.targetUnitId ? ds.units.getAny(salvo.targetUnitId) : undefined;
    return unit ? bodyguardOnlyDefences(ds, unit, defensive.buffs) : [];
  });
  const attachedLeader = $derived(leader ? { unit: leader, buffs: leaderBuffs, bodyguardOnly } : null);
  // Which lines the models actually use, and with how many models: the
  // package's loadout scoring (Pistols or other ranged weapons per model, one
  // ordinary melee weapon per model), the same the damage matrix applies.
  const selection = $derived.by<{ value: LineSelection | null; error?: string }>(() => {
    if (!selectionValid) return { value: null };
    try {
      return {
        value: selectLines({
          ds,
          members: memberUnits.map(({ memberId, loadout }, index) => ({
            memberId,
            loadout,
            counts: counts[index],
            grants: wargear[index].grants,
            buffs: wargear[index].buffs,
            context: lineContextOf(memberId),
          })),
          target: { unit: lineTarget, modelCount: salvo.manualTarget.modelCount },
          buffs: allBuffs,
          context,
        }),
      };
    } catch (err) {
      return { value: null, error: (err as Error).message };
    }
  });

  // Manual include/exclude per line; without one, a line is in play exactly
  // when the loadout scoring uses it.
  const inclusion = $state(new SvelteMap<string, boolean>());
  // A new faction, unit or size starts from the loadout defaults again.
  $effect(() => {
    void salvo.attackerEpoch;
    untrack(() => {
      countOverrides.clear();
      inclusion.clear();
    });
  });
  function included(id: string): boolean {
    return inclusion.get(id) ?? (selection.value?.firing.has(id) ?? false);
  }
  function toggleLine(id: string): void {
    inclusion.set(id, !included(id));
  }

  // Crunch every line with the member's buff stack and the models firing it
  // (see crunchLines). attributeStages runs the leave-one-out decomposition so
  // each cell can show which toggleable buffs lifted it.
  const lineResults = $derived(selectionValid
    ? crunchLines({
        ds,
        lines: weaponLines,
        members: memberUnits,
        selection: selection.value,
        carried,
        target: { unit: lineTarget, modelCount: salvo.manualTarget.modelCount },
        leader: attachedLeader,
        bearers,
        buffsOf: (memberId) => wargearOf(memberId)?.wargear.buffs ?? buffsOf(memberId),
        contextOf: lineContextOf,
      })
    : []);

  /** Human label for a buff source, bound to this app's dataset. */
  function labelForSource(s: BuffSource): string {
    return labelForSourceIn(ds, s);
  }

  // The Combined row's lines as one exact distribution of kills.
  const odds = $derived(killOdds(ds, lineResults.filter((r) => included(r.id) && !r.error), attachedLeader, bearers));

  // The "Combined" row, decomposed the same way per-line cells are (see
  // aggregateStages for the additive vs models-killed math). Its damage dealt and kills are the
  // exact volley's when the allocation takes every source: it leaves out mortal wounds from
  // outside the attacks.
  const aggregate = $derived.by<AttributedStage[]>(() => {
    const stages = aggregateStages(
      [
        ...lineResults.filter((r) => included(r.id) && !r.error),
        ...(mortalLine.damage > 0 ? [{ attributed: mortalSourceStages(mortalLine) }] : []),
      ],
      targetWounds(salvo.manualTarget.W, defences, context),
      targetModels,
    );
    return odds && !("error" in odds) && mortalLine.damage === 0
      ? withExactKills(stages, { damageDealt: odds.expectedDealt, modelsKilled: odds.expectedKilled })
      : stages;
  });

  const projection = $derived.by(() => {
    if (!selectionValid) return { error: "Selected abilities exceed an allowance or lack a required provider." };
    if (!salvo.selectedUnitId || !salvo.selectedWeaponId) return null;
    const weapon =
      (salvo.selectedFactionId
        ? ds.weapons.getInFaction(salvo.selectedWeaponId, salvo.selectedFactionId)
        : undefined) ?? ds.weapons.getAny(salvo.selectedWeaponId);
    if (!weapon) return null;
    try {
      const input: EngineInput = {
        attacker: {
          weapon: weapon.raw,
          profileIndex: salvo.selectedProfileIndex,
        },
        target: {
          unit: lineTarget,
          profileIndex: 0,
          modelCount: salvo.manualTarget.modelCount,
        },
        modelsFiring: salvo.modelsFiring,
        buffs: allBuffs,
        context,
      };
      return crunch(input, ds);
    } catch (err) {
      return { error: (err as Error).message };
    }
  });

  const resolved = $derived.by<{ value: ReturnType<typeof resolveBuffs> | null; error?: string }>(() => {
    if (!projection || "error" in projection) return { value: null };
    try {
      return { value: resolveBuffs(allBuffs, context) };
    } catch (err) {
      return { value: null, error: (err as Error).message };
    }
  });

  // The cell whose exact spread is open, `rowId:stage`; one at a time.
  let openSpread = $state<string | null>(null);
  function toggleSpread(key: string, e: Event): void {
    // A click inside the open popover leaves it open.
    if ((e.target as Element | null)?.closest?.(".spread-pop")) return;
    e.stopPropagation();
    openSpread = openSpread === key ? null : key;
  }
  const COMBINED_ROW = "__combined__";
  /** The spread of one stage over `lines`; the Combined row's leaves out mortal wounds from abilities. */
  function spreadOf(rowId: string, s: AttributedStage): StageSpread {
    const combined = rowId === COMBINED_ROW;
    if (combined && mortalLine.damage > 0 && ["damage", "after-fnp", "damage-dealt", "models-killed"].includes(s.name)) {
      return { error: "mortal wounds from abilities are not in the exact spread" };
    }
    const lines: LineResult[] = combined
      ? lineResults.filter((r) => included(r.id) && !r.error)
      : lineResults.filter((r) => r.id === rowId && !r.error);
    const exactStage = s.name === "damage-dealt" || s.name === "models-killed";
    return stageSpread(ds, lines, s.name, exactStage ? undefined : s.expected, attachedLeader, bearers);
  }

  let showDebug = $state(false);
  let copied = $state(false);

  async function copySnapshot(): Promise<void> {
    const snapshot = buildDebugSnapshot({
      salvo,
      ds,
      context,
      stackable,
      allBuffs,
      projection,
      resolved: resolved.value,
    });
    try {
      await navigator.clipboard.writeText(JSON.stringify(snapshot, null, 2));
      copied = true;
      setTimeout(() => (copied = false), 1500);
    } catch {
      // Clipboard blocked (insecure context / permissions) — fall back to a
      // prompt so the snapshot is still recoverable by hand.
      window.prompt("Copy the debug snapshot:", JSON.stringify(snapshot));
    }
  }
</script>

{#snippet numCell(s: AttributedStage | undefined, dimmed: boolean, openLeft: boolean, headline = false, rowId: string | null = null)}
  {@const key = rowId !== null && s ? `${rowId}:${s.name}` : null}
  {@const open = key !== null && openSpread === key}
  <td
    class="value numcell"
    class:dim-cell={dimmed}
    class:headline
    class:spreadable={key !== null && !dimmed}
    class:open
    tabindex={s && !dimmed ? 0 : -1}
    aria-expanded={key !== null && !dimmed ? open : undefined}
    onclick={key !== null && !dimmed ? (e) => toggleSpread(key, e) : undefined}
    onkeydown={key !== null && !dimmed ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleSpread(key, e); } } : undefined}
  >
    {s ? fmt(s.expected) : "—"}
    {#if s && open}
      <span class="lift-pop spread-pop" class:left={openLeft} class:up={rowId === COMBINED_ROW} {@attach (node) => node.scrollIntoView({ block: "nearest" })}>
        <StageSpreadPanel spread={spreadOf(rowId!, s)} label={STAGE_COLUMNS.find((col) => col.name === s.name)?.full ?? s.name} />
        {#if s.name === "damage-dealt" && rowId !== COMBINED_ROW}
          <span class="pop-intrinsics">Exact, with damage past a model's last wound lost; the cell is the expected-value estimate the loadout ranks by.</span>
        {/if}
      </span>
    {:else if s && !dimmed}
      <span class="lift-pop" class:left={openLeft}>
        <span class="pop-head">{s.name}</span>
        {#if s.detail}<span class="pop-detail">{s.detail}</span>{/if}
        <span class="pop-row pop-baseline"><span>baseline</span><span class="num">{fmt(s.baseline)}</span></span>
        {#each s.lifts as l (srcKey(l.source))}
          <span class="pop-row"><span>{labelForSource(l.source)}</span><span class="num delta">{fmtSigned(l.delta)}</span></span>
        {/each}
        {#if s.residual}
          <span class="pop-row overlap"><span>overlap (capped)</span><span class="num delta">{fmtSigned(s.residual)}</span></span>
        {/if}
        {#if s.intrinsics.length}
          <span class="pop-intrinsics">weapon: {s.intrinsics.join(", ")}</span>
        {/if}
        {#if key !== null}<span class="pop-intrinsics">Click for the exact spread.</span>{/if}
      </span>
    {/if}
  </td>
{/snippet}

<svelte:window onclick={() => (openSpread = null)} onkeydown={(e) => { if (e.key === "Escape") openSpread = null; }} />

{#snippet usage(r: { id: string; models: number; ownerMemberId: string; weaponId: string; groups?: LineGroup[] })}
  {#if !selection.value?.firing.has(r.id)}
    <span class="usage dim" title="The loadout scoring uses another profile or weapon for these models">not used</span>
  {:else if r.models !== shownCount(r.ownerMemberId, r.weaponId)}
    <span class="usage dim" title="Models that use this line; the rest use another weapon">{r.models} fire</span>
  {/if}
  {#if r.groups}
    <span class="usage dim" title="Models whose wargear rules or re-rolls differ, each scored with its own buffs">
      {r.groups.map((group) => `${group.models} ${lineGroupLabel(ds, group)}`).join(" · ")}
    </span>
  {/if}
{/snippet}

{#if !selectionValid}
  <EmptyState>Selected abilities exceed an allowance or lack a required provider. Adjust the ability toggles to see a projection.</EmptyState>
{:else if weaponLines.length === 0}
  {#if salvo.selectedUnitId}
    <EmptyState>This unit has no {salvo.phase}-phase weapons. Switch the phase in the Attacker pane.</EmptyState>
  {:else}
    <EmptyState>Pick an attacking unit and a target to see expected hits, wounds, damage and models killed.</EmptyState>
  {/if}
{:else}
  {#if leverSelection.error}
    <p class="error" role="alert">Abilities could not be read: {leverSelection.error}</p>
  {/if}
  {#if defensive.error}
    <p class="error" role="alert">Target abilities could not be read: {defensive.error}</p>
  {/if}
  {#each wargear.filter((item) => item.error) as item, index (index)}
    <p class="error" role="alert">Wargear could not be read: {item.error}</p>
  {/each}
  {#if projection && "error" in projection}
    <p class="error" role="alert">Projection failed: {projection.error}</p>
  {/if}
  {#if selection.error}
    <p class="error" role="alert">Loadout scoring failed: {selection.error}</p>
  {/if}
  {#each [...(selection.value?.violations ?? [])] as [memberId, messages] (memberId)}
    <p class="error" role="alert">Illegal wargear: {messages.join("; ")}</p>
  {/each}
  <!-- Below 640px the table becomes stacked weapon cards. -->
  <WeaponCards
    lines={lineResults}
    {aggregate}
    {included}
    {toggleLine}
    {carried}
    {setCarried}
    {labelForSource}
    {usage}
    {spreadOf}
  />

  <div class="proj-table-wrap">
  <p class="hint dim">Hover or focus a value to see which abilities changed it.</p>
  <table class="stages proj">
    <thead>
      <tr>
        <th></th>
        <th>Weapon</th>
        <th class="r">Models</th>
        {#each STAGE_COLUMNS as col (col.name)}
          <th class="r" title={col.full}>{col.short}</th>
        {/each}
      </tr>
    </thead>
    <tbody>
      {#each lineResults as r (r.id)}
        <tr class:excluded={!included(r.id)}>
          <td>
            <input
              type="checkbox"
              checked={included(r.id)}
              onchange={() => toggleLine(r.id)}
              aria-label={`Include ${r.label} in combined total`}
            />
          </td>
          <td class="wname">
            {r.label}
            <!-- A line no model carries is dimmed, not an error. -->
            {#if r.error && r.models > 0}<span class="usage line-error" role="alert">{r.error}</span>{/if}
          </td>
          <td class="value">
            <input
              type="number"
              min="0"
              class="models-input"
              value={shownCount(r.ownerMemberId, r.weaponId)}
              oninput={(e) => setCarried(r, Number((e.currentTarget as HTMLInputElement).value))}
              aria-label={`Models carrying ${r.label}`}
            />
            {@render usage(r)}
          </td>
          {#each STAGE_COLUMNS as col, idx (col.name)}
            {@render numCell(
              r.error ? undefined : stageOf(r.attributed, col.name),
              !included(r.id) || !!r.error,
              idx >= 4,
              false,
              r.id,
            )}
          {/each}
        </tr>
      {/each}
      {#if mortalLine.damage > 0}
        <tr>
          <td></td>
          <td class="wname">Mortal wounds from abilities</td>
          <td></td>
          {#each STAGE_COLUMNS as col, idx (col.name)}
            {@render numCell(
              col.name === "damage" || col.name === "after-fnp" || col.name === "damage-dealt" ? stageOf(mortalSourceStages(mortalLine), col.name) : undefined,
              false,
              idx >= 4,
            )}
          {/each}
        </tr>
      {/if}
      <tr class="total">
        <td></td>
        <td>Combined</td>
        <td></td>
        {#each STAGE_COLUMNS as col, idx (col.name)}
          {@render numCell(stageOf(aggregate, col.name), false, idx >= 4, col.name === "damage-dealt" || col.name === "models-killed", COMBINED_ROW)}
        {/each}
      </tr>
    </tbody>
  </table>
  </div>

  <KillOddsPanel {odds} modelCount={targetModels} leaderName={leader?.name ?? null} mortalsLeftOut={mortalLine.damage > 0} />

  <div class="row debug-row">
    <button aria-expanded={showDebug} onclick={() => (showDebug = !showDebug)}>
      {showDebug ? "Hide" : "Show"} resolved modifiers
    </button>
    <button onclick={copySnapshot}>
      {copied ? "Copied" : "Copy debug snapshot"}
    </button>
    <span class="visually-hidden" role="status">{copied ? "Debug snapshot copied" : ""}</span>
    <span class="dim">{allBuffs.length} {allBuffs.length === 1 ? "modifier" : "modifiers"} in play</span>
  </div>

  <ResultDock {aggregate} modelCount={targetModels} {odds} />

  {#if showDebug && resolved.error}
    <p class="error" role="alert">Resolving modifiers failed: {resolved.error}</p>
  {:else if showDebug && resolved.value}
    <pre class="debug-dump">{JSON.stringify(resolved.value, null, 2)}</pre>
  {/if}
{/if}

<style>
  .hint {
    margin: 0 0 var(--space-2);
    font-size: var(--text-xs);
  }

  /* Below the width its nine stage columns need, the table gives way to the weapon cards. */
  @container projection (max-width: 800px) {
    .proj-table-wrap { display: none; }
  }

  .num {
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
  }
  .proj { margin-bottom: var(--space-3); width: 100%; }
  .proj th.r,
  .proj td.numcell { text-align: right; }
  .proj th.r { cursor: help; }
  /* Names wrap so a long combined-unit label can't push the stage columns past the card. */
  .proj .wname { min-width: 10em; overflow-wrap: anywhere; }
  .proj tr.excluded td { opacity: 0.45; }
  .proj input[type="checkbox"] { cursor: pointer; }
  .proj tr.total td { font-weight: 600; }
  .models-input {
    width: 52px;
    text-align: right;
    font-family: var(--font-mono);
  }
  .line-error { color: var(--danger); white-space: normal; }
  .usage {
    display: block;
    font-size: var(--text-xs);
  }

  /* Per-cell buff-lift popover. The cell is the positioning context; the
     popover is revealed purely on hover / keyboard focus, content precomputed. */
  .numcell { position: relative; }
  .numcell[tabindex="0"] { cursor: help; }
  .numcell.dim-cell { opacity: 0.45; }
  .lift-pop {
    display: none;
    position: absolute;
    top: 100%;
    left: 0;
    z-index: 50;
    min-width: 180px;
    max-width: 280px;
    margin-top: 2px;
    padding: var(--space-2);
    text-align: left;
    background: var(--panel-2);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-md);
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35);
    font-size: var(--text-2xs);
    white-space: normal;
  }
  .lift-pop.left { left: auto; right: 0; }
  .numcell:hover .lift-pop,
  .numcell:focus-within .lift-pop,
  .numcell.open .spread-pop { display: block; }
  .numcell.spreadable { cursor: pointer; }
  .numcell.spreadable:hover,
  .numcell.open { text-decoration: underline dotted; text-underline-offset: 3px; }
  .spread-pop {
    min-width: 240px;
    max-width: 320px;
    max-height: 320px;
    overflow-y: auto;
    cursor: default;
    color: var(--text);
    font-weight: 400;
    text-decoration: none;
  }
  /* The Combined row is the table's last: its spread opens above it. */
  .spread-pop.up { top: auto; bottom: 100%; margin: 0 0 2px; }
  .pop-head {
    display: block;
    font-weight: 600;
    text-transform: capitalize;
    margin-bottom: 2px;
  }
  .pop-detail {
    display: block;
    color: var(--dim);
    margin-bottom: var(--space-1);
    font-family: var(--font-mono);
  }
  .pop-row {
    display: flex;
    justify-content: space-between;
    gap: var(--space-2);
  }
  .pop-baseline { color: var(--dim); }
  .pop-row.overlap { color: var(--dim); font-style: italic; }
  .pop-row .num { font-family: var(--font-mono); }
  .pop-row .delta { color: var(--accent, inherit); }
  .pop-intrinsics {
    display: block;
    margin-top: var(--space-1);
    color: var(--dim);
  }
  .debug-row { margin-top: var(--space-3); }
  .debug-dump {
    background: var(--panel-2);
    padding: var(--space-2);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-md);
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    color: var(--dim);
    overflow-x: auto;
    max-height: 240px;
  }
</style>
