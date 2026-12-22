/** An i128 has 39 digits. A token may still claim billions of decimals. */
const MAX_DECIMALS = 38;

export type Locale = "tr" | "en";

/** Formats a raw integer without ever converting it to a JavaScript number. */
export function formatAmount(
  raw: string,
  decimals: number,
  locale: Locale,
  options: { sign?: boolean } = {},
): string {
  const value = BigInt(raw);
  const negative = value < 0n;
  const sign = negative ? "−" : options.sign && value > 0n ? "+" : "";
  if (decimals > MAX_DECIMALS) return `${sign}${negative ? -value : value}e-${decimals}`;
  const digits = (negative ? -value : value).toString().padStart(decimals + 1, "0");
  const whole = digits.slice(0, digits.length - decimals);
  const fraction = digits.slice(digits.length - decimals).replace(/0+$/, "");
  const [group, point] = locale === "tr" ? [".", ","] : [",", "."];
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, group);
  return sign + grouped + (fraction ? point + fraction : "");
}

export function formatLedger(ledger: number, locale: Locale): string {
  return formatAmount(String(ledger), 0, locale);
}

/** First and last six characters, for display only. */
export function shortId(id: string): string {
  return id.length <= 14 ? id : `${id.slice(0, 6)}…${id.slice(-6)}`;
}
