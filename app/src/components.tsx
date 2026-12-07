import type { ComponentChildren } from 'preact';
import { explorerUrl } from './lib/config';
import { fmtUsdt, sameAddr, shortAddr } from './lib/format';
import { ST, type Invoice } from './lib/tally';

export type Tone = 'ok' | 'wait' | 'deny' | 'plain' | 'done';

// CreditPolicyGate verdict codes (docs/05)
export const VERDICTS = [
  { code: '000', name: 'Unknown invoice' },
  { code: '001', name: 'Waiting for client acceptance' },
  { code: '010', name: 'Rejected by credit policy' },
  { code: '011', name: 'Advance approved' },
  { code: '100', name: 'Already advanced' },
  { code: '101', name: 'Not enough vault liquidity' },
  { code: '110', name: 'Due date more than 60 days away' },
  { code: '111', name: 'Disputed, written off or past due' },
];
export const TIER_PCT = [0, 70, 80, 90];
export const HISTORY_BUCKETS = ['No on-time payments', '1–2 on time', '3–9 on time', '10 or more on time'];
const HISTORY_SHORT = ['none', '1–2', '3–9', '10 or more'];

/** The circuit's 11 inputs, bit 0 first. `good` is the value that favours an advance. */
export const BITS = [
  { key: 'E', label: 'Invoice exists', good: 1 },
  { key: 'D', label: 'Not disputed, written off or past due', good: 1 },
  { key: 'F', label: 'Not advanced yet', good: 1 },
  { key: 'A', label: 'Client accepted with document proof', good: 1 },
  { key: 'T', label: 'Due within 60 days', good: 1 },
  { key: 'L', label: 'Liquidity and the 85% cap hold at the 90% ceiling', good: 1 },
  { key: 'H0', label: 'On-time history, low bit', good: null },
  { key: 'H1', label: 'On-time history, high bit', good: null },
  { key: 'K', label: 'Client has defaulted before', good: 0 },
  { key: 'Lt', label: 'Client’s last payment was late', good: 0 },
  { key: 'C', label: 'Client would exceed 25% of the vault', good: 0 },
] as const;

const bitOf = (bits: number, i: number) => (bits >> i) & 1;

/** Docs/07 paints 100 crimson; on an invoice that is already advanced it is the expected answer, so it stays plain. */
export function verdictTone(verdict: number, status?: number): Tone {
  if (verdict === 3) return 'ok';
  if (verdict <= 1) return 'wait';
  if (verdict === 4 && status === ST.FUNDED) return 'plain';
  return 'deny';
}

export function VerdictBand(p: { verdict: number; tier: number; tone: Tone; advance?: bigint }) {
  const v = VERDICTS[p.verdict] ?? VERDICTS[0];
  return (
    <div class={`verdict tone-${p.tone}`} key={`${p.verdict}-${p.tier}`} role="status">
      <span class="code">{v.code}</span>
      <div>
        <div class="name">{v.name}</div>
        {p.verdict === 3 && (
          <div class="sub">
            Tier {p.tier}: <span class="num">{TIER_PCT[p.tier]}%</span> of face value
            {p.advance !== undefined && (
              <>
                {' '}
                = <span class="num">{fmtUsdt(p.advance)} USDT</span>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** `neutral`: bit indexes that should not be marked as blocking (e.g. F and A on an invoice already advanced). */
export function BitStrip({ bits, neutral = [] }: { bits: number; neutral?: number[] }) {
  return (
    <div class="bits" role="img" aria-label={`Circuit input, bit 0 first: ${BITS.map((_, i) => bitOf(bits, i)).join(' ')}`}>
      {BITS.map((b, i) => {
        const on = bitOf(bits, i);
        const bad = b.good !== null && on !== b.good && !neutral.includes(i);
        return (
          <div key={b.key} class={`${on ? 'on' : ''} ${bad ? 'bad' : ''} ${i === 6 || i === 8 ? 'gap' : ''}`} title={`${b.label}: ${on}`}>
            <i />
            <span>{b.key}</span>
          </div>
        );
      })}
    </div>
  );
}

export function BitTable({ bits, neutral = [] }: { bits: number; neutral?: number[] }) {
  const bucket = (bits >> 6) & 3;
  const row = (i: number) => {
    const b = BITS[i];
    const on = bitOf(bits, i);
    const bad = b.good !== null && on !== b.good && !neutral.includes(i);
    return (
      <tr key={b.key} class={bad ? 'bad' : ''}>
        <td>{b.key}</td>
        <td>{b.label}</td>
        <td>
          {on ? 'yes' : 'no'} <span class="num quiet">{on}</span>
        </td>
      </tr>
    );
  };
  return (
    <table class="bit-table">
      <tbody>
        {[0, 1, 2, 3, 4, 5].map(row)}
        <tr>
          <td>H</td>
          <td>Client’s on-time history</td>
          <td>
            {HISTORY_SHORT[bucket]} <span class="num quiet">{bucket.toString(2).padStart(2, '0')}</span>
          </td>
        </tr>
        {[8, 9, 10].map(row)}
      </tbody>
    </table>
  );
}

export function Addr({ value, account }: { value: string; account?: string | null }) {
  const url = explorerUrl('address', value);
  return (
    <span>
      {url ? (
        <a class="num" href={url} target="_blank" rel="noreferrer" title={value} onClick={(e) => e.stopPropagation()}>
          {shortAddr(value)}
        </a>
      ) : (
        <span class="num" title={value}>
          {shortAddr(value)}
        </span>
      )}
      {sameAddr(value, account) && <span class="you">you</span>}
    </span>
  );
}

export function invoiceState(inv: Invoice, now: bigint): { label: string; tone: Tone } {
  const pastDue = now > inv.dueDate;
  switch (inv.status) {
    case ST.CREATED:
      return pastDue ? { label: 'Expired unaccepted', tone: 'done' } : { label: 'Awaiting client', tone: 'wait' };
    case ST.ACCEPTED:
      return pastDue ? { label: 'Accepted, past due', tone: 'wait' } : { label: 'Accepted', tone: 'plain' };
    case ST.FUNDED:
      return pastDue ? { label: inv.overdueMarked ? 'Overdue, marked down' : 'Overdue', tone: 'deny' } : { label: 'Advanced', tone: 'ok' };
    case ST.SETTLED:
      return { label: 'Paid', tone: 'done' };
    case ST.DISPUTED:
      return { label: 'Disputed', tone: 'deny' };
    case ST.DEFAULTED:
      return { label: 'Written off', tone: 'deny' };
    default:
      return { label: 'Unknown', tone: 'done' };
  }
}

export function State({ label, tone }: { label: string; tone: Tone }) {
  return (
    <span class={`state tone-${tone}`}>
      <i />
      {label}
    </span>
  );
}

export function Field(p: { label: string; hint?: ComponentChildren; error?: string; children: ComponentChildren; id: string }) {
  return (
    <div class="field">
      <label for={p.id}>{p.label}</label>
      {p.children}
      {p.error ? <span class="err">{p.error}</span> : p.hint ? <span class="hint">{p.hint}</span> : null}
    </div>
  );
}

/** Five-stroke tally: four notches and the strike through them. */
export function TallyMark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" aria-hidden="true">
      <path d="M5 4v16M9.7 4v16M14.3 4v16M19 4v16M2 16.5L22 7.5" />
    </svg>
  );
}

export function Chevron() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
      <path d="M8.5 3L4.5 7l4 4" />
    </svg>
  );
}

export const inputValue = (e: Event) => (e.currentTarget as HTMLInputElement).value;
