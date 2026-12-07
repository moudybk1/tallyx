import { isAddress, parseUnits } from 'viem';

/** 6-decimal USDT amount as "1,234.56" (rounded half up), using integer math only. */
export function fmtUsdt(atomic: bigint): string {
  const neg = atomic < 0n;
  const cents = ((neg ? -atomic : atomic) + 5_000n) / 10_000n;
  const whole = (cents / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${neg ? '-' : ''}${whole}.${(cents % 100n).toString().padStart(2, '0')}`;
}

/** Parses a plain decimal USDT amount; null for anything else (empty, negative, exponent, > 6 decimals). */
export function parseUsdt(text: string): bigint | null {
  const t = text.trim();
  return /^\d+(\.\d{1,6})?$/.test(t) ? parseUnits(t, 6) : null;
}

export const fmtSharePrice = (e6: bigint) => (Number(e6) / 1e6).toFixed(6);
export const fmtPct = (bps: bigint | number) => `${(Number(bps) / 100).toFixed(2)}%`;
export const shortAddr = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
export const sameAddr = (a?: string | null, b?: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
/** 0x and 40 hex characters; a mixed-case address must also match its checksum, so a typo in a pasted one is caught. */
export const isAddress40 = (s: string) => isAddress(s.trim()) || /^0x[0-9A-F]{40}$/.test(s.trim());

export function fmtDate(ts: bigint | number): string {
  return new Date(Number(ts) * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;

/** Whole days late, counted the way TallyProtocol.previewSettlement does (any started day counts). */
export const daysLate = (due: bigint, now: bigint) => (now > due ? Math.ceil(Number(now - due) / 86_400) : 0);

/** How long ago a chain time was, against the chain's own clock. */
export function ago(at: bigint, now: bigint): string {
  const secs = Number(now > at ? now - at : 0n);
  if (secs < 60) return 'just now';
  if (secs < 3_600) return `${Math.floor(secs / 60)} min ago`;
  if (secs < 86_400) return `${Math.floor(secs / 3_600)} h ago`;
  return `${plural(Math.floor(secs / 86_400), 'day')} ago`;
}

export function relativeDue(due: bigint, now: bigint): string {
  if (now > due) return `${plural(daysLate(due, now), 'day')} late`;
  const secs = Number(due - now);
  return secs < 86_400 ? 'due within a day' : `in ${plural(Math.round(secs / 86_400), 'day')}`;
}
