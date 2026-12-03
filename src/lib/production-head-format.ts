// Number formatting for the Production Head screens (Bangladeshi grouping: 1,23,456).

/** ৳1,23,456 (− for negatives). */
export const tk = (n: number | null | undefined): string =>
  `${(n ?? 0) < 0 ? "−" : ""}৳${Math.round(Math.abs(n ?? 0)).toLocaleString("en-IN")}`;

/** ৳ with two decimals, for per-unit costs. */
export const tk2 = (n: number): string =>
  `${n < 0 ? "−" : ""}৳${Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Short taka for chart axes: ৳4.5k, ৳3.2 L (lakh), ৳1.1 Cr (crore). */
export function tkShort(n: number): string {
  const a = Math.abs(n);
  const s = n < 0 ? "−" : "";
  const t = (v: number, d: number) => v.toFixed(d).replace(/\.0$/, "");
  if (a >= 1e7) return `${s}৳${t(a / 1e7, 1)} Cr`;
  if (a >= 1e5) return `${s}৳${t(a / 1e5, 1)} L`;
  if (a >= 1e3) return `${s}৳${t(a / 1e3, a >= 1e4 ? 0 : 1)}k`;
  return `${s}৳${Math.round(a)}`;
}

/** 1,234.5 with up to `digits` decimals. */
export const num = (n: number | null | undefined, digits = 0): string =>
  (Number(n) || 0).toLocaleString("en-IN", { maximumFractionDigits: digits });

/** 12.5% (— when not a finite number). */
export const pct = (n: number, digits = 0): string =>
  Number.isFinite(n) ? `${num(n, digits)}%` : "—";
