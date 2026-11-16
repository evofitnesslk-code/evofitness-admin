/** Parse a user-typed amount into integer cents. Empty is 0; invalid is NaN. */
export function parseCents(input: string): number {
  const t = input.replace(/,/g, '').trim();
  if (t === '') return 0;
  if (!/^\d+(\.\d{0,2})?$/.test(t)) return Number.NaN;
  const [whole, frac = ''] = t.split('.');
  return Number(whole) * 100 + Number((frac + '00').slice(0, 2));
}

export function centsToNumber(cents: number): number {
  return cents / 100;
}

export function toCents(amount: number): number {
  return Math.round(amount * 100);
}

export function formatCents(cents: number): string {
  return (cents / 100).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Today's date in Sri Lanka as YYYY-MM-DD. */
export function colomboToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' }).format(new Date());
}
