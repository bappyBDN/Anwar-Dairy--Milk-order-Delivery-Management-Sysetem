// Floors as people write them. Guests pick one from a list ("5th Floor"), but the Employee
// Database keeps whatever was typed ("5", "5th", "Ground", "3A"), so the same floor arrives in
// several spellings. floorKey() folds them together; floorLabel() names the floor one way.

/** 1 → "1st", 2 → "2nd", 11 → "11th", 22 → "22nd". */
export function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const suffix = teen
    ? "th"
    : (({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th");
  return `${n}${suffix}`;
}

/**
 * "5", "5th", "5th Floor", "5th fl" and "5th Floor (Pubali Bank)" → "5"; "G", "Ground Floor" → "0";
 * "" → "". A note in brackets (the guest form names a floor's tenant) doesn't change the floor.
 */
export function floorKey(raw: string | undefined): string {
  const s = (raw ?? "")
    .toLowerCase()
    .replace(/\(.*?\)/g, "")
    .replace(/\b(floor|fl)\b\.?/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!s) return "";
  if (/^(g|gf|ground)$/.test(s)) return "0";
  const n = s.match(/^(\d+)\s*(st|nd|rd|th)?$/);
  return n ? String(Number(n[1])) : s;
}

/** The name shown for a key; anything that isn't a plain floor number keeps its own spelling. */
export function floorLabel(key: string, original = key): string {
  if (!key) return "No floor";
  if (key === "0") return "Ground Floor";
  return /^\d+$/.test(key) ? `${ordinal(Number(key))} Floor` : original.trim();
}

/** Ground first, then floors in order, then anything else by name, and no floor last. */
export function compareFloorKeys(a: string, b: string): number {
  const rank = (k: string) => (!k ? 2 : /^\d+$/.test(k) ? 0 : 1);
  return rank(a) - rank(b) || (rank(a) === 0 ? Number(a) - Number(b) : a.localeCompare(b));
}
