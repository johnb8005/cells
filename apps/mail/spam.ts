// Naive Bayes spam filter, ported from Postbox (crates/postbox/src/spam.rs).
// It learns only from the person's own "Spam" / "Not spam" marks, and runs
// on this device: the model is rebuilt from the marked messages kept in the
// mailbox, so it travels with the vault and never needs merging.
//
// Until both classes have MIN_TRAINED_PER_CLASS examples every message is
// scored but nothing is filed automatically.

export const MIN_TRAINED_PER_CLASS = 5;
/** At or above this, a new message is filed under Spam. */
export const SPAM_THRESHOLD = 0.9;
/** Combine at most this many of the most decisive tokens. */
const MAX_TOKENS = 32;
/** Pull of the prior on rare tokens toward 0.5 (Robinson's s). */
const PRIOR_STRENGTH = 1;

export interface SpamFeatures {
  from: { name: string | null; address: string };
  subject: string | null;
  text: string;
  htmlOnly: boolean;
  hasAttachments: boolean;
}

export interface SpamModel {
  spam: number;
  ham: number;
  /** token → [ham count, spam count] */
  tokens: Map<string, [number, number]>;
}

export interface SpamStats {
  spamTrained: number;
  hamTrained: number;
  tokens: number;
  active: boolean;
}

function words(text: string, prefix: string, out: Set<string>) {
  for (const raw of text.split(/[^\p{L}\p{N}'$%]+/u)) {
    const w = raw.replace(/^'+|'+$/g, "").toLowerCase();
    if (w.length < 3 || w.length > 40 || /^\d+$/.test(w)) continue;
    out.add(prefix + w);
  }
}

/**
 * Field-prefixed tokens, so "free" in a subject and in a body count apart.
 * The sender address and domain are tokens of their own: in practice they
 * are the strongest signals.
 */
export function tokenize(m: SpamFeatures): Set<string> {
  const out = new Set<string>();
  const addr = m.from.address.toLowerCase();
  out.add(`from:${addr}`);
  const domain = addr.split("@").pop();
  if (domain) out.add(`dom:${domain}`);
  if (m.from.name) words(m.from.name, "fn:", out);
  if (m.subject) words(m.subject, "s:", out);
  words(m.text, "", out);
  if (m.hasAttachments) out.add("meta:attachments");
  if (m.htmlOnly) out.add("meta:html-only");
  return out;
}

export function emptyModel(): SpamModel {
  return { spam: 0, ham: 0, tokens: new Map() };
}

export function train(model: SpamModel, tokens: Set<string>, isSpam: boolean) {
  if (isSpam) model.spam++;
  else model.ham++;
  for (const t of tokens) {
    const counts = model.tokens.get(t) ?? [0, 0];
    counts[isSpam ? 1 : 0]++;
    model.tokens.set(t, counts);
  }
}

export function buildModel(
  examples: Iterable<{ features: SpamFeatures; spam: boolean }>,
): SpamModel {
  const model = emptyModel();
  for (const e of examples) train(model, tokenize(e.features), e.spam);
  return model;
}

export function stats(model: SpamModel): SpamStats {
  return {
    spamTrained: model.spam,
    hamTrained: model.ham,
    tokens: model.tokens.size,
    active:
      model.spam >= MIN_TRAINED_PER_CLASS && model.ham >= MIN_TRAINED_PER_CLASS,
  };
}

/** Spam probability in [0, 1]; 0.5 when the model knows nothing. */
export function score(model: SpamModel, tokens: Set<string>): number {
  if (!model.spam || !model.ham || !tokens.size) return 0.5;
  const probs: number[] = [];
  for (const t of tokens) {
    const counts = model.tokens.get(t);
    if (!counts) continue;
    const [hamN, spamN] = counts;
    if (hamN + spamN === 0) continue;
    const pSpam = spamN / model.spam;
    const pHam = hamN / model.ham;
    const raw = pSpam / (pSpam + pHam);
    const seen = hamN + spamN;
    const adjusted =
      (PRIOR_STRENGTH * 0.5 + seen * raw) / (PRIOR_STRENGTH + seen);
    probs.push(Math.min(0.99, Math.max(0.01, adjusted)));
  }
  if (!probs.length) return 0.5;
  probs.sort((a, b) => Math.abs(b - 0.5) - Math.abs(a - 0.5));
  let ls = 0;
  let lh = 0;
  for (const p of probs.slice(0, MAX_TOKENS)) {
    ls += Math.log(p);
    lh += Math.log(1 - p);
  }
  const max = Math.max(ls, lh);
  const s = Math.exp(ls - max);
  const h = Math.exp(lh - max);
  return s / (s + h);
}
