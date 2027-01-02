/**
 * transport-capacity.ts — reconcile each TRANSPORT unit's `transport_capacity` with the transport
 * rule its datasheet prints in the GW MFM dump (the `transport-capacity` subcommand).
 *
 * The dump has no structured transport field; the datasheet's `datasheet_rule` prints it as a
 * paragraph opening "This model has a transport capacity of N <keywords> models". This pass reads
 * that paragraph sentence by sentence against a closed set of shapes:
 *
 *   - "This model has a transport capacity of N <K> models[ (excluding <L> models)]."
 *   - "It cannot transport <L> models[ or the <datasheet name>]."
 *   - "Each <L> model takes [up] the space of N models."
 *
 * <K> must segment into dump keywords, all of which an embarking model needs
 * (`keyword_restrictions`); each <L> item ("A, B or C", "A/B", "A and B") must be one dump keyword,
 * any of which excludes a model (`exclusion_keywords`); a space-cost sentence's list, any of
 * which makes a model take up N spaces (`space_costs`). Any other sentence in the paragraph
 * (alternative capacities, Wounds-based costs, nested exceptions) leaves the unit's authored
 * value in place and is reported. Only numbers and keyword labels leave the dump; the
 * report names units and reasons, never rule text.
 *
 * Datasheet→repo-unit matching reuses {@link forEachDirDatasheet}. Mutations route through
 * {@link applyWrites}, which validates the projected dataset and persists only on --write.
 */
import * as fs from "fs";
import * as path from "path";
import type { MfmDump } from "./loader.js";
import { CORE_DIR, readJsonArray } from "./repo-files.js";
import { forEachDirDatasheet } from "./wargear.js";
import { decodeEntities } from "./dump-text.js";
import type { StagedWrite } from "./apply.js";

export interface TransportCapacity {
  capacity: number;
  keyword_restrictions?: string[];
  exclusion_keywords?: string[];
  space_costs?: Array<{ keywords: string[]; spaces: number }>;
}

export interface ParsedTransportRule {
  /** Null when some sentence fell outside the closed set (see `unparsed`). */
  capacity: TransportCapacity | null;
  /** Why the paragraph could not be read, one reason per unread sentence. */
  unparsed: string[];
}

/** A keyword phrase compared across the dump's rule text and its keyword tables. */
function keywordKey(s: string): string {
  return s.normalize("NFKC").toLowerCase().replace(/[’‘`]/gu, "'").replace(/\s+/gu, " ").trim();
}

/**
 * Every dump keyword, faction keyword and datasheet name (a datasheet's name is a keyword on it)
 * by its comparison key.
 */
export function keywordVocabulary(dump: MfmDump): Map<string, string> {
  const vocab = new Map<string, string>();
  for (const table of ["keyword", "faction_keyword", "datasheet"] as const) {
    for (const row of dump.table(table)) {
      const label = dump.enName(row);
      if (label && !vocab.has(keywordKey(label))) vocab.set(keywordKey(label), label);
    }
  }
  return vocab;
}

/** The label for a keyword phrase; rules print some keywords in the other number ("Beast Snaggas"). */
function lookupKeyword(vocab: ReadonlyMap<string, string>, key: string): string | undefined {
  return vocab.get(key) ?? (key.endsWith("s") ? vocab.get(key.slice(0, -1)) : vocab.get(`${key}s`));
}

/** Rule markup to plain text: `<b>`, `<k>` and `**` dropped, character references decoded. */
function plainRule(raw: string): string {
  return decodeEntities(raw).replace(/<[^>]+>/gu, "").replace(/\*\*/gu, "");
}

/** The words of `phrase` as consecutive dump keywords (longest match first), or null. */
function segmentKeywords(phrase: string, vocab: ReadonlyMap<string, string>): string[] | null {
  const words = keywordKey(phrase).split(" ");
  const out: string[] = [];
  let i = 0;
  while (i < words.length) {
    let matched = 0;
    for (let j = words.length; j > i; j--) {
      const label = lookupKeyword(vocab, words.slice(i, j).join(" "));
      if (label) { out.push(label); matched = j - i; break; }
    }
    if (matched === 0) return null;
    i += matched;
  }
  return out.length ? out : null;
}

/** "A, B or C" / "A/B" / "A and B" as one dump keyword per item, or null. */
function keywordList(phrase: string, vocab: ReadonlyMap<string, string>): string[] | null {
  const items = phrase.split(/\s*(?:,\s*(?:or\s+|and\s+)?|\/|\s+or\s+|\s+and\s+)\s*/u).filter(Boolean);
  const out: string[] = [];
  for (const item of items) {
    const label = lookupKeyword(vocab, keywordKey(item));
    if (!label) return null;
    if (!out.includes(label)) out.push(label);
  }
  return out.length ? out : null;
}

const CAPACITY = /^this model has a transport capacity of (\d+) (.+?) models?(?: \(excluding (.+?) models\))?\.$/iu;
const EXCLUSION = /^it cannot transport (.+?) models(?: or the (.+?))?\.$/iu;
const SPACE_COST = /^each (.+?) models? takes? (?:up )?the space of (\d+) models\.$/iu;
const OPENING = /^this model has a transport capacity of /iu;

/**
 * The transport paragraph of one datasheet rule, or null when the rule has none. A paragraph is a
 * run of non-blank lines; the transport paragraph is the one that opens with the capacity sentence.
 */
export function parseTransportRule(raw: string, vocab: ReadonlyMap<string, string>): ParsedTransportRule | null {
  const paragraphs = plainRule(raw)
    .split(/(?:\r\n|\r|\n)\s*(?:\r\n|\r|\n)/u)
    .map((p) => p.replace(/\s+/gu, " ").replace(/^['‘’]+|['‘’]+$/gu, "").trim());
  const paragraph = paragraphs.find((p) => OPENING.test(p));
  if (paragraph === undefined) return null;

  const unparsed: string[] = [];
  const spaceCosts: NonNullable<TransportCapacity["space_costs"]> = [];
  let capacity: number | null = null;
  let restrictions: string[] = [];
  const exclusions: string[] = [];
  const exclude = (labels: string[]) => { for (const l of labels) if (!exclusions.includes(l)) exclusions.push(l); };

  for (const sentence of paragraph.split(/(?<=\.)\s+/u)) {
    const cap = CAPACITY.exec(sentence);
    if (cap) {
      const kws = /,|\/|\bor\b|\band\b/iu.test(cap[2]!) ? null : segmentKeywords(cap[2]!, vocab);
      const excluded = cap[3] === undefined ? [] : keywordList(cap[3], vocab);
      if (capacity !== null) unparsed.push("second capacity sentence");
      else if (!kws) unparsed.push("capacity names keywords that are not one keyword group");
      else if (!excluded) unparsed.push("capacity exclusion is not a keyword list");
      else { capacity = Number(cap[1]); restrictions = kws; exclude(excluded); }
      continue;
    }
    const exc = EXCLUSION.exec(sentence);
    if (exc) {
      const labels = keywordList(exc[1]!, vocab);
      const named = exc[2] === undefined ? [] : keywordList(exc[2], vocab);
      if (labels && named) exclude([...labels, ...named]);
      else unparsed.push("exclusion is not a keyword list");
      continue;
    }
    const space = SPACE_COST.exec(sentence);
    if (space) {
      const labels = keywordList(space[1]!, vocab);
      if (labels) spaceCosts.push({ keywords: labels, spaces: Number(space[2]) });
      else unparsed.push("space cost does not name keywords");
      continue;
    }
    unparsed.push("sentence outside the transport shapes");
  }

  if (capacity === null || unparsed.length > 0) return { capacity: null, unparsed: unparsed.length ? unparsed : ["no capacity sentence"] };
  const out: TransportCapacity = { capacity };
  if (restrictions.length) out.keyword_restrictions = restrictions;
  if (exclusions.length) out.exclusion_keywords = exclusions;
  if (spaceCosts.length) out.space_costs = spaceCosts;
  return { capacity: out, unparsed };
}

interface UnitRecord {
  id: string;
  keywords?: string[];
  transport_capacity?: TransportCapacity | null;
  [k: string]: unknown;
}

export interface TransportCapacityReport {
  corrected: Array<{ dir: string; unit: string; from: TransportCapacity | null; to: TransportCapacity }>;
  confirmed: number;
  /** Units whose transport paragraph has a sentence outside the closed set; the authored value is kept. */
  unparsed: Array<{ dir: string; unit: string; reasons: string[] }>;
  /** TRANSPORT units whose datasheet prints no transport paragraph; the authored value is kept. */
  noRule: Array<{ dir: string; unit: string }>;
  staged: StagedWrite[];
}

export function runTransportCapacity(dump: MfmDump): TransportCapacityReport {
  const report: TransportCapacityReport = { corrected: [], confirmed: 0, unparsed: [], noRule: [], staged: [] };
  const vocab = keywordVocabulary(dump);
  const rulesBySheet = dump.groupBy("datasheet_rule", "datasheetId");
  // dir → unitId → the first matching datasheet's parsed transport paragraph (null: none printed).
  const byDir = new Map<string, Map<string, ParsedTransportRule | null>>();
  forEachDirDatasheet(dump, ({ dir, ds, unitId }) => {
    const units = byDir.get(dir) ?? byDir.set(dir, new Map()).get(dir)!;
    if (units.has(unitId)) return;
    const parsed = (rulesBySheet.get(ds.id!) ?? [])
      .slice()
      .sort((a, b) => a.displayOrder - b.displayOrder)
      .map((row) => parseTransportRule(row.localisations?.en?.rules ?? "", vocab))
      .filter((p): p is ParsedTransportRule => p !== null);
    units.set(unitId, parsed.length === 1 ? parsed[0]! : parsed.length === 0 ? null : { capacity: null, unparsed: ["more than one transport paragraph"] });
  });

  for (const [dir, sheets] of byDir) {
    const upath = path.join(CORE_DIR, dir, "units.json");
    if (!fs.existsSync(upath)) continue;
    const units = readJsonArray<UnitRecord>(upath);
    let dirty = false;
    for (const unit of units) {
      if (!sheets.has(unit.id)) continue;
      const parsed = sheets.get(unit.id)!;
      if (parsed === null) {
        if (unit.transport_capacity != null || (unit.keywords ?? []).some((k) => k.toUpperCase() === "TRANSPORT")) report.noRule.push({ dir, unit: unit.id });
        continue;
      }
      if (parsed.capacity === null) {
        report.unparsed.push({ dir, unit: unit.id, reasons: parsed.unparsed });
        continue;
      }
      const from = unit.transport_capacity ?? null;
      if (JSON.stringify(from) === JSON.stringify(parsed.capacity)) { report.confirmed += 1; continue; }
      report.corrected.push({ dir, unit: unit.id, from, to: parsed.capacity });
      unit.transport_capacity = parsed.capacity;
      dirty = true;
    }
    if (dirty) report.staged.push({ path: upath, value: units });
  }
  return report;
}

export function buildTransportCapacityReport(report: TransportCapacityReport, write: boolean): string {
  const fmt = (c: TransportCapacity | null) => (c ? JSON.stringify(c) : "null");
  const L: string[] = [];
  L.push(`# MFM transport capacity — ${write ? "APPLIED" : "DRY RUN"}`, "");
  L.push("Reconciles each unit's transport_capacity with the transport paragraph its datasheet prints:");
  L.push("capacity, the keywords an embarking model needs, the keywords that exclude it, and the models");
  L.push("that take up more than one space. A paragraph with a sentence outside the closed set keeps the");
  L.push("authored value.", "");
  L.push("| Metric | Count |", "|---|--:|");
  L.push(`| Corrected | ${report.corrected.length} |`);
  L.push(`| Confirmed | ${report.confirmed} |`);
  L.push(`| Unparsed (authored kept) | ${report.unparsed.length} |`);
  L.push(`| No transport paragraph (authored kept) | ${report.noRule.length} |`, "");
  const section = (title: string, lines: string[]): void => {
    if (lines.length === 0) return;
    L.push(`## ${title}`, "", ...lines, "");
  };
  section("Corrected (dump authoritative)", report.corrected.map((c) => `- ${c.dir}/${c.unit}: ${fmt(c.from)} → ${fmt(c.to)}`));
  section("Unparsed (authored kept)", report.unparsed.map((u) => `- ${u.dir}/${u.unit}: ${u.reasons.join("; ")}`));
  section("No transport paragraph (authored kept)", report.noRule.map((n) => `- ${n.dir}/${n.unit}`));
  return L.join("\n") + "\n";
}
