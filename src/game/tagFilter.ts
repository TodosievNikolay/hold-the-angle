/**
 * Player tags go up on the booth's big screen, so a short list of obviously offensive
 * three-character tags is refused. The list is stored ROT13 so the source does not read as a list
 * of slurs. Digits that stand in for letters (A55, F4G) are expanded before the check.
 */
const BLOCKED_ROT13 = [
  'NFF', 'OPU', 'PAG', 'PBX', 'PHZ', 'QPX', 'QVP', 'QVX', 'SNT', 'SNC', 'SPX', 'SXH', 'SHP', 'SHX',
  'SHK', 'UBR', 'WVM', 'XXX', 'XLF', 'ATN', 'ATE', 'AVT', 'CVF', 'FRK', 'FUG', 'GVG', 'INT', 'JGS',
];

const rot13 = (s: string): string =>
  s.replace(/[A-Z]/g, (c) => String.fromCharCode(((c.charCodeAt(0) - 65 + 13) % 26) + 65));

const BLOCKED = new Set(BLOCKED_ROT13.map(rot13));

/** Letters a digit is commonly used for. */
const LOOKALIKE: Record<string, string[]> = {
  '0': ['O'],
  '1': ['I', 'L'],
  '3': ['E'],
  '4': ['A'],
  '5': ['S'],
  '6': ['G'],
  '7': ['T'],
  '8': ['B'],
  '9': ['G'],
};

/** Every reading of the tag with digits swapped for the letters they could stand for. */
function readings(tag: string): string[] {
  let out = [''];
  for (const ch of tag.toUpperCase()) {
    const options = [ch, ...(LOOKALIKE[ch] ?? [])];
    out = out.flatMap((prefix) => options.map((o) => prefix + o));
  }
  return out;
}

export function isBlockedTag(tag: string): boolean {
  return readings(tag).some((r) => BLOCKED.has(r));
}
