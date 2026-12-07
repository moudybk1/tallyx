import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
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
  { code: '111', name: 'Disputed, cancelled, written off or past due' },
];
export const TIER_PCT = [0, 70, 80, 90];
// The circuit's H bits: advance principal the client repaid on time, against this invoice's 90% advance (contract:
// historyBucket). Measured by volume, not count, so a run of tiny invoices cannot buy a tier.
export const HISTORY_BUCKETS = ['Repaid on time: under ½× this advance', 'Repaid on time: ½–2× this advance', 'Repaid on time: 2–10× this advance', 'Repaid on time: 10× this advance or more'];
export const HISTORY_SHORT = ['under ½×', '½–2×', '2–10×', '10× or more'];

/** The circuit's 11 inputs, bit 0 first. `good` is the value that favours an advance. */
export const BITS = [
  { key: 'E', label: 'Invoice exists', good: 1 },
  { key: 'D', label: 'Not disputed, cancelled, written off or past due', good: 1 },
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

/** True for the first moments after a readout mounts: its bits light one by one, then the verdict powers on. */
export function useBoot(ms = 1200): boolean {
  const [boot, setBoot] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setBoot(false), ms);
    return () => clearTimeout(t);
  }, []);
  return boot;
}

/** `after`: wait for the bit strip below to light before powering on. */
export function VerdictBand(p: { verdict: number; tier: number; tone: Tone; advance?: bigint; after?: boolean }) {
  const v = VERDICTS[p.verdict] ?? VERDICTS[0];
  return (
    <div class={`verdict tone-${p.tone} ${p.after ? 'after' : ''}`} key={`${p.verdict}-${p.tier}`} role="status">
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
export function BitStrip({ bits, neutral = [], boot }: { bits: number; neutral?: number[]; boot?: boolean }) {
  const own = useBoot();
  return (
    <div class={`bits ${boot ?? own ? 'boot' : ''}`} role="img" aria-label={`Circuit input, bit 0 first: ${BITS.map((_, i) => bitOf(bits, i)).join(' ')}`}>
      {BITS.map((b, i) => {
        const on = bitOf(bits, i);
        const bad = b.good !== null && on !== b.good && !neutral.includes(i);
        return (
          <div key={b.key} class={`${on ? 'on' : ''} ${bad ? 'bad' : ''} ${i === 6 || i === 8 ? 'gap' : ''}`} style={{ '--i': i }} title={`${b.label}: ${on}`}>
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
    case ST.CANCELLED:
      return { label: 'Cancelled', tone: 'done' };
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
      {p.error ? <span class="err" role="alert">{p.error}</span> : p.hint ? <span class="hint">{p.hint}</span> : null}
    </div>
  );
}

/** The Dual-Fold T (tally-brand-identity-kit/logos) on its 240-unit grid. The stem (null) takes the ground's ink:
 *  slate #0F172A on light, #F8FAFC on dark, which is exactly the kit's light and dark variants. */
export const FOLD_T: [number[][], string | null][] = [
  [[[102, 84], [160, 84], [120, 204], [62, 204]], null],
  [[[58, 36], [176, 36], [102, 84], [42, 84]], '#2563EB'],
  [[[176, 36], [160, 84], [102, 84]], '#1D4ED8'],
  [[[160, 84], [206, 66], [192, 108], [144, 132]], '#38BDF8'],
  [[[176, 36], [206, 66], [160, 84]], '#7DD3FC'],
];
const foldT = () => FOLD_T.map(([p, fill], i) => <polygon key={i} points={p.join(' ')} fill={fill ?? 'currentColor'} />);

/** The standalone mark. The brand's minimum is 24px. */
export function TallyMark({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="38 34 172 172" aria-hidden="true">
      {foldT()}
    </svg>
  );
}

/** The horizontal lockup (tally-lockup-horizontal-*.svg) cut to its outline: the mark and the TALLY wordmark. */
export function TallyLogo({ height = 38 }: { height?: number }) {
  return (
    <svg height={height} width={Math.round((height * 538) / 168)} viewBox="50 36 538 168" aria-hidden="true">
      <g transform="translate(8 0)">{foldT()}</g>
      <path
        transform="translate(248 88)"
        fill="currentColor"
        fill-rule="evenodd"
        d="M0 0H56V13H35V64H21V13H0ZM93 0H107L132 64H117L111 48H89L83 64H68ZM93 36H107L100 16ZM148 0H162V51H198V64H148ZM214 0H228V51H264V64H214ZM276 0H292L308 27L324 0H340L315 40V64H301V40Z"
      />
    </svg>
  );
}

// The sidebar's pages, drawn like the tally mark: 1.5 strokes, square ends, on a 20-unit grid.
const PAGE_ICONS = {
  ledger: 'M7 2.75h8.25v11M4.75 5.25H13v12H4.75ZM7 9.5h3.75M7 12.5h3.75', // a stack of invoices
  new: 'M10 17.25H4.75V2.75h6.75l3.75 3.5V10M11.5 2.75v3.5h3.75M15 12.25v5.5M12.25 15h5.5', // a sheet and a plus
  vault: 'M3.25 4.25h13.5v11.5H3.25ZM5.5 15.75v1.5M14.5 15.75v1.5M10 5.75v1M10 13.25v1M5.75 10h1M13.25 10h1', // a safe
  policy: 'M6 6h8v8H6ZM8.5 3v3M11.5 3v3M8.5 14v3M11.5 14v3M3 8.5h3M3 11.5h3M14 8.5h3M14 11.5h3', // the circuit's chip
  guide: 'M3 4.25h4.5c1.4 0 2.5 1.1 2.5 2.5v10c0-.95-.8-1.75-1.75-1.75H3ZM17 4.25h-4.5c-1.4 0-2.5 1.1-2.5 2.5v10c0-.95.8-1.75 1.75-1.75H17Z', // an open book
  wallet: 'M2.75 6.25h14.5v10H2.75ZM17.25 9.25h-3.5v3.5h3.5M4.75 6.25l8.5-3h1v3', // a wallet: its body, the clasp, a card in the top
  fold: 'M9.5 5.5 5 10l4.5 4.5M15 5.5 10.5 10l4.5 4.5', // folds the sidebar; turned around to unfold it
  menu: 'M3.25 5.75h13.5M3.25 10h13.5M3.25 14.25h13.5', // opens a phone's page menu
  close: 'M5 5l10 10M15 5 5 15', // and closes it
};

export function PageIcon({ page }: { page: keyof typeof PAGE_ICONS }) {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="square" aria-hidden="true">
      <path d={PAGE_ICONS[page]} />
      {page === 'vault' && <circle cx="10" cy="10" r="2.5" />}
    </svg>
  );
}

export function Arrow() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square" aria-hidden="true">
      <path d="M2.5 8h10M8.5 4l4 4-4 4" />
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
