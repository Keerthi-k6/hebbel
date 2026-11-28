import { normalise } from "../normalise";

/** The part of an accepted answer that matching needs. The contracts' AcceptedAnswer fits. */
export interface MatchableAnswer {
  id: string;
  display: string;
  aliases: readonly string[];
}

export type MatchKind = "exact" | "alias";

export interface MatchForm {
  norm: string;
  kind: MatchKind;
}

/** Every normalised form of an answer. Display is `exact`, the rest are `alias`. Unusable aliases are skipped. */
export function answerForms(answer: MatchableAnswer): MatchForm[] {
  const forms: MatchForm[] = [];
  const seen = new Set<string>();
  const add = (raw: string, kind: MatchKind) => {
    const r = normalise(raw);
    if (!r.ok || seen.has(r.norm)) return;
    seen.add(r.norm);
    forms.push({ norm: r.norm, kind });
  };
  add(answer.display, "exact");
  for (const alias of answer.aliases) add(alias, "alias");
  return forms;
}

export interface Collision {
  norm: string;
  answerIds: string[];
}

/**
 * Forms that two different answers share after the real normaliser. The matchers refuse to match
 * these. content:verify should report them: the contracts' own check uses a simpler normaliser.
 */
export function findCollisions(
  answers: readonly MatchableAnswer[],
): Collision[] {
  const owners = new Map<string, Set<string>>();
  for (const a of answers) {
    for (const f of answerForms(a)) {
      const set = owners.get(f.norm) ?? new Set<string>();
      set.add(a.id);
      owners.set(f.norm, set);
    }
  }
  const out: Collision[] = [];
  for (const [norm, ids] of owners) {
    if (ids.size > 1) out.push({ norm, answerIds: [...ids].sort() });
  }
  return out;
}

export interface ExactMatch<A extends MatchableAnswer> {
  kind: MatchKind;
  answer: A;
}

/**
 * ADR-006 step 2. `norm` must already be normalised. Returns null when nothing matches, or when
 * the form belongs to two different answers.
 */
export function matchExact<A extends MatchableAnswer>(
  norm: string,
  answers: readonly A[],
): ExactMatch<A> | null {
  let found: ExactMatch<A> | null = null;
  for (const answer of answers) {
    const hit = answerForms(answer).find((f) => f.norm === norm);
    if (!hit) continue;
    if (found) return null;
    found = { kind: hit.kind, answer };
  }
  return found;
}
