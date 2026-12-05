/**
 * Shared tokenized search & precision relevance scoring helpers.
 */

/**
 * Normalize text for resilient token and prefix matching:
 * - lowercases text
 * - removes apostrophes so "St.Ann's" -> "st ann s" / "st anns"
 * - turns punctuation into spaces so "Dr.B.Mahesh" -> "dr b mahesh"
 */
function normalizeSearchText(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9@+]+/g, ' ')
    .trim();
}

function compactSearchText(normalized) {
  return String(normalized || '').replace(/\s+/g, '');
}

function tokenizeSearchQuery(query) {
  const norm = normalizeSearchText(query);
  if (!norm) return [];
  return norm.split(/\s+/).filter(Boolean);
}

function prepareFields(values = []) {
  return values
    .map((raw) => {
      const norm = normalizeSearchText(raw);
      if (!norm) return null;
      return {
        rawLower: String(raw || '').trim().toLowerCase(),
        norm,
        compact: compactSearchText(norm),
        words: norm.split(/\s+/).filter(Boolean)
      };
    })
    .filter(Boolean);
}

function scoreTokenInFields(token, tokenCompact, fields, weights) {
  let best = 0;
  for (const f of fields) {
    if (f.rawLower === token || f.norm === token || (tokenCompact && f.compact === tokenCompact)) {
      best = Math.max(best, weights.exact);
    } else if (f.norm.startsWith(token) || (tokenCompact && f.compact.startsWith(tokenCompact))) {
      best = Math.max(best, weights.prefix);
    } else if (f.words.some((w) => w.startsWith(token))) {
      best = Math.max(best, weights.wordPrefix);
    } else if (
      f.rawLower.includes(token) ||
      f.norm.includes(token) ||
      (tokenCompact && f.compact.includes(tokenCompact))
    ) {
      best = Math.max(best, weights.substring);
    }
  }
  return best;
}

const PRIMARY_WEIGHTS = { exact: 140, prefix: 100, wordPrefix: 75, substring: 35 };
const SECONDARY_WEIGHTS = { exact: 65, prefix: 45, wordPrefix: 32, substring: 15 };

/**
 * Score how well a record matches a search query.
 * Returns 0 when any query token is missing; otherwise returns a positive relevance score.
 *
 * @param {string} query
 * @param {Array<string>} primaryFields - Highest-priority fields (code, shortName, collegeName, email, fullName)
 * @param {Array<string>} secondaryFields - Secondary fields (district, city, state, role, phone, id)
 * @returns {number}
 */
function scoreSearchMatch(query, primaryFields = [], secondaryFields = []) {
  const rawQuery = String(query || '').trim().toLowerCase();
  if (!rawQuery) return 1;

  const queryNorm = normalizeSearchText(rawQuery);
  const queryCompact = compactSearchText(queryNorm);
  const tokens = tokenizeSearchQuery(rawQuery);

  const primary = prepareFields(primaryFields);
  const secondary = prepareFields(secondaryFields);

  // Fallback for symbol-only queries if tokens is empty
  if (tokens.length === 0) {
    const matched = [...primary, ...secondary].some((f) => f.rawLower.includes(rawQuery));
    return matched ? 10 : 0;
  }

  let totalScore = 0;
  for (const token of tokens) {
    const tokenCompact = compactSearchText(token);
    const pScore = scoreTokenInFields(token, tokenCompact, primary, PRIMARY_WEIGHTS);
    const sScore = scoreTokenInFields(token, tokenCompact, secondary, SECONDARY_WEIGHTS);
    const bestTokenScore = Math.max(pScore, sScore);

    // Also allow exact raw substring match (e.g. partial email with '@' or '.')
    const rawMatched =
      bestTokenScore > 0 ||
      primary.some((f) => f.rawLower.includes(token)) ||
      secondary.some((f) => f.rawLower.includes(token));

    if (!rawMatched) return 0;
    totalScore += bestTokenScore || 15;
  }

  // Full-phrase / whole-query precision boosts
  for (const f of primary) {
    if (f.rawLower === rawQuery || f.norm === queryNorm || (queryCompact && f.compact === queryCompact)) {
      totalScore += 400;
      break;
    }
    if (f.norm.startsWith(queryNorm) || (queryCompact && f.compact.startsWith(queryCompact))) {
      totalScore += 200;
    } else if (f.norm.includes(queryNorm)) {
      totalScore += 90;
    }
  }

  for (const f of secondary) {
    if (f.rawLower === rawQuery || f.norm === queryNorm) {
      totalScore += 80;
    } else if (f.norm.startsWith(queryNorm)) {
      totalScore += 45;
    }
  }

  return totalScore;
}

module.exports = {
  normalizeSearchText,
  tokenizeSearchQuery,
  scoreSearchMatch
};
