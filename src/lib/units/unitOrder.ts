interface UnitSortKey {
  floorRank: number;
  unitIndex: number;
  raw: string;
}

/**
 * Parses a unit number into a canonical floor rank so buildings like
 * B Square and Square A sort in architectural floor order:
 * GF -> UG -> FF -> SF -> TF -> 4th -> 5th -> ... -> Shop
 */
export function getUnitSortKey(unitNumber: string): UnitSortKey {
  const raw = (unitNumber || "").trim();
  const lower = raw.toLowerCase();

  // Shops go at the very bottom ("shop (if avail)")
  if (lower.startsWith("shop")) {
    const numMatch = lower.match(/(\d+)/);
    return {
      floorRank: 90,
      unitIndex: numMatch ? Number(numMatch[1]) : 0,
      raw: lower,
    };
  }

  // Named floor prefixes: GF, UG, FF, SF, TF
  const prefixMatch = lower.match(/^(gf|ug|ff|sf|tf)\s*[-/]?\s*(\d*)/);
  if (prefixMatch) {
    const code = prefixMatch[1];
    const num = prefixMatch[2] ? Number(prefixMatch[2]) : 0;
    const rankMap: Record<string, number> = {
      gf: 0,
      ug: 1,
      ff: 2,
      sf: 3,
      tf: 4,
    };
    return {
      floorRank: rankMap[code] ?? 50,
      unitIndex: num,
      raw: lower,
    };
  }

  // Ordinal floors: 1st, 2nd, 3rd, 4th, 5th, 6th... (including 4th1, 4th-2, 4th,4,5)
  const ordMatch = lower.match(/^(\d+)(?:st|nd|rd|th)[\s,-]*(\d*)/);
  if (ordMatch) {
    const floorNum = Number(ordMatch[1]); // 1st->2, 2nd->3, 3rd->4, 4th->5, 5th->6
    const unitIdx = ordMatch[2] ? Number(ordMatch[2]) : 0;
    return {
      floorRank: 1 + floorNum,
      unitIndex: unitIdx,
      raw: lower,
    };
  }

  // Numeric flats (e.g., 101, 203, 506)
  const pureNum = lower.match(/^(\d+)$/);
  if (pureNum) {
    return {
      floorRank: 50,
      unitIndex: Number(pureNum[1]),
      raw: lower,
    };
  }

  return {
    floorRank: 80,
    unitIndex: 0,
    raw: lower,
  };
}

export function compareUnitNumbers(a: string, b: string): number {
  const ka = getUnitSortKey(a);
  const kb = getUnitSortKey(b);
  if (ka.floorRank !== kb.floorRank) return ka.floorRank - kb.floorRank;
  if (ka.unitIndex !== kb.unitIndex) return ka.unitIndex - kb.unitIndex;
  return ka.raw.localeCompare(kb.raw);
}
