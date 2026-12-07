export interface ParsedNumberSelection {
  valid: boolean;
  numbers: number[];
  error: string | null;
}

/**
 * Parses flexible number expressions such as:
 * - "45"
 * - "1-10" (or "1–10")
 * - "1/11/42/45"
 * - "1, 11, 42, 45" (or Ethiopic comma "፣")
 * - Mixed: "1-5, 11/42/45"
 */
export function parseNumberExpression(
  input: string,
  minAllowed: number,
  maxAllowed: number,
  maxCount = 400
): ParsedNumberSelection {
  const trimmed = input.trim();
  if (!trimmed) {
    return { valid: false, numbers: [], error: null };
  }

  // Split by comma, Ethiopic comma, slash, semicolon, or whitespace
  // Preserve hyphens inside ranges like "1 - 10" by normalizing spaces around '-'
  const normalized = trimmed
    .replace(/[–—]/g, '-')
    .replace(/\s*-\s*/g, '-');

  const tokens = normalized
    .split(/[,/፣;\s]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  if (tokens.length === 0) {
    return { valid: false, numbers: [], error: null };
  }

  const resultSet = new Set<number>();

  for (const token of tokens) {
    if (token.includes('-')) {
      const parts = token.split('-');
      if (parts.length !== 2 || !/^\d+$/.test(parts[0]) || !/^\d+$/.test(parts[1])) {
        return {
          valid: false,
          numbers: [],
          error: `ትክክለኛ ያልሆነ ክልል "${token}" — ለምሳሌ 1-10 ይጻፉ።`,
        };
      }
      const from = Number.parseInt(parts[0], 10);
      const to = Number.parseInt(parts[1], 10);
      if (from > to) {
        return {
          valid: false,
          numbers: [],
          error: `ክልሉ "${token}" ከትንሽ ወደ ትልቅ (ለምሳሌ ${to}-${from}) መሆን አለበት።`,
        };
      }
      if (from < minAllowed || to > maxAllowed) {
        return {
          valid: false,
          numbers: [],
          error: `ቁጥሮቹ ከ ${minAllowed} እስከ ${maxAllowed} መሆን አለባቸው ("${token}")።`,
        };
      }
      if (to - from + 1 > maxCount) {
        return {
          valid: false,
          numbers: [],
          error: `በአንድ ጊዜ እስከ ${maxCount} ቁጥሮች ብቻ መምረጥ ይቻላል።`,
        };
      }
      for (let n = from; n <= to; n++) {
        resultSet.add(n);
        if (resultSet.size > maxCount) {
          return {
            valid: false,
            numbers: [],
            error: `በአንድ ጊዜ እስከ ${maxCount} ቁጥሮች ብቻ መምረጥ ይቻላል።`,
          };
        }
      }
    } else {
      if (!/^\d+$/.test(token)) {
        return {
          valid: false,
          numbers: [],
          error: `ትክክለኛ ያልሆነ ቁጥር "${token}" — ቁጥር፣ 1-10፣ 1/11/42 ወይም 1,11,42 ይጠቀሙ።`,
        };
      }
      const num = Number.parseInt(token, 10);
      if (num < minAllowed || num > maxAllowed) {
        return {
          valid: false,
          numbers: [],
          error: `ቁጥር #${num} ከተወሰነው ክልል (${minAllowed}–${maxAllowed}) ውጪ ነው።`,
        };
      }
      resultSet.add(num);
      if (resultSet.size > maxCount) {
        return {
          valid: false,
          numbers: [],
          error: `በአንድ ጊዜ እስከ ${maxCount} ቁጥሮች ብቻ መምረጥ ይቻላል።`,
        };
      }
    }
  }

  return {
    valid: resultSet.size > 0,
    numbers: Array.from(resultSet).sort((a, b) => a - b),
    error: null,
  };
}
