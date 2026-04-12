/**
 * Knight L-path geometry (shared by client UI and server visibility).
 * Two valid ways to trace the same knight jump; route0 vs route1 match server indexing.
 */

function fr(sq) {
  return { file: sq.charCodeAt(0) - 97, rank: parseInt(sq[1], 10) - 1 };
}

function sqFromFR(f, r) {
  if (f < 0 || f > 7 || r < 0 || r > 7) return null;
  return String.fromCharCode(97 + f) + (r + 1);
}

/**
 * @returns {{ route0: string[]; route1: string[] } | null}
 */
export function knightRoutesFromTo(from, to) {
  const a = fr(from);
  const b = fr(to);
  const df = b.file - a.file;
  const dr = b.rank - a.rank;
  const adf = Math.abs(df);
  const adr = Math.abs(dr);
  const sf = Math.sign(df);
  const sr = Math.sign(dr);
  if (adf + adr !== 3 || adf === 0 || adr === 0) return null;

  if (adf === 2 && adr === 1) {
    return {
      route0: [from, sqFromFR(a.file + sf, a.rank), sqFromFR(a.file + 2 * sf, a.rank), to].filter(Boolean),
      route1: [from, sqFromFR(a.file, a.rank + sr), sqFromFR(a.file + sf, a.rank + sr), to].filter(Boolean),
    };
  }
  return {
    route0: [from, sqFromFR(a.file, a.rank + sr), sqFromFR(a.file, a.rank + 2 * sr), to].filter(Boolean),
    route1: [from, sqFromFR(a.file + sf, a.rank), sqFromFR(a.file + sf, a.rank + sr), to].filter(Boolean),
  };
}

/**
 * All distinct squares along one L-path (for fog / pathVis).
 * @param {0|1} routeIndex
 */
export function knightPathSquaresForRoute(from, to, routeIndex) {
  const r = knightRoutesFromTo(from, to);
  if (!r) return [];
  const seq = routeIndex === 0 ? r.route0 : r.route1;
  return [...new Set(seq)];
}
