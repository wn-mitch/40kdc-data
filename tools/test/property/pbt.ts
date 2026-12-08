/**
 * Minimal, zero-dependency seeded property-based testing harness with greedy
 * shrinking and deliberate-mutation checks.
 *
 * Set `PBT_SEED=<uint32>` to replay a specific seed.
 */

export interface Rng {
  /** Uniform float in [0, 1). */
  next(): number;
  /** Uniform integer in [min, max] inclusive. */
  int(min: number, max: number): number;
  /** Fair (or biased) boolean. */
  bool(probability?: number): boolean;
  /** Pick one element uniformly from a non-empty array. */
  pick<T>(items: readonly T[]): T;
  /** Pick `count` elements without replacement (Fisher-Yates prefix). */
  sample<T>(items: readonly T[], count: number): T[];
  /** Return a shuffled copy of `items`. */
  shuffle<T>(items: readonly T[]): T[];
}

/** Deterministic 32-bit mulberry32 PRNG. */
export function createRng(seed: number): Rng {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number): number => {
    if (max < min) throw new RangeError(`int(${min}, ${max}): max < min`);
    return min + Math.floor(next() * (max - min + 1));
  };
  const bool = (probability = 0.5): boolean => next() < probability;
  const pick = <T>(items: readonly T[]): T => {
    if (items.length === 0) throw new RangeError("pick() on empty array");
    return items[int(0, items.length - 1)]!;
  };
  const shuffle = <T>(items: readonly T[]): T[] => {
    const out = [...items];
    for (let i = out.length - 1; i > 0; i--) {
      const j = int(0, i);
      [out[i], out[j]] = [out[j]!, out[i]!];
    }
    return out;
  };
  const sample = <T>(items: readonly T[], count: number): T[] =>
    shuffle(items).slice(0, Math.max(0, Math.min(count, items.length)));
  return { next, int, bool, pick, sample, shuffle };
}

export interface ForallOptions<T> {
  trials?: number;
  seed?: number;
  /** Optional shrinker returning strictly smaller candidate inputs. */
  shrink?: (value: T) => Iterable<T>;
  /** Maximum shrinking steps (default 200). */
  maxShrinkSteps?: number;
}

/**
 * Run `property` on `trials` generated values. On the first failure, shrink
 * greedily using `shrink` (if provided) and re-throw with the seed, trial
 * index, shrink count, and minimized input attached.
 */
export function forall<T>(
  label: string,
  gen: (rng: Rng) => T,
  property: (value: T) => void,
  options: ForallOptions<T> = {},
): void {
  const envSeed = process.env.PBT_SEED ? Number.parseInt(process.env.PBT_SEED, 10) : undefined;
  const seed = Number.isFinite(envSeed) ? (envSeed as number) >>> 0 : (options.seed ?? 0x40dc0248) >>> 0;
  const trials = options.trials ?? 100;
  const maxShrinkSteps = options.maxShrinkSteps ?? 200;
  const rng = createRng(seed);

  for (let trial = 0; trial < trials; trial++) {
    const initial = gen(rng);
    let failure: unknown;
    try {
      property(initial);
      continue;
    } catch (err) {
      failure = err;
    }

    let smallest = initial;
    let smallestErr = failure;
    let shrinkSteps = 0;
    if (options.shrink) {
      let improved = true;
      while (improved && shrinkSteps < maxShrinkSteps) {
        improved = false;
        for (const candidate of options.shrink(smallest)) {
          shrinkSteps++;
          try {
            property(candidate);
          } catch (err) {
            smallest = candidate;
            smallestErr = err;
            improved = true;
            break;
          }
          if (shrinkSteps >= maxShrinkSteps) break;
        }
      }
    }

    const reason = smallestErr instanceof Error ? smallestErr.message : String(smallestErr);
    throw new Error(
      `Property "${label}" failed (seed=${seed}, trial=${trial}, shrinks=${shrinkSteps}): ${reason}\n` +
        `Counterexample: ${JSON.stringify(smallest, (_k, v) => (v instanceof Map ? Object.fromEntries(v) : v))}`,
    );
  }
}

/**
 * Assert that a deliberate mutation breaks the given property check.
 * Throws if the mutated check unexpectedly succeeds.
 */
export function expectMutationCaught(label: string, mutatedCheck: () => void): void {
  let failed = false;
  try {
    mutatedCheck();
  } catch {
    failed = true;
  }
  if (!failed) {
    throw new Error(`Mutation "${label}" was NOT caught by the property check`);
  }
}
