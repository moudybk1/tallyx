import { useEffect, useRef, useState } from 'preact/hooks';
import type { Shell } from '../App';
import { Addr, invoiceState, State, TIER_PCT } from '../components';
import { explorerUrl } from '../lib/config';
import { ago, fmtDate, fmtUsdt, plural, relativeDue, sameAddr, shortAddr } from '../lib/format';
import { invoiceTx, latestStep, ST, type Invoice, type InvoiceTx, type Snapshot } from '../lib/tally';

type Step = InvoiceTx['step'];
const txKey = (inv: Invoice, step: Step) => `${inv.id}:${step}`;

/** The ledger's filter: where an invoice is in its life, split the way the rows' state labels split it. */
const GROUPS = [
  ['awaiting', 'Awaiting client'],
  ['accepted', 'Accepted'],
  ['advanced', 'Advanced'],
  ['overdue', 'Overdue'],
  ['paid', 'Paid'],
  ['trouble', 'Disputed or written off'],
  ['closed', 'Cancelled or expired'],
] as const;
type Group = (typeof GROUPS)[number][0];
const groupOf = (inv: Invoice, now: bigint): Group =>
  inv.status === ST.CREATED ? (now > inv.dueDate ? 'closed' : 'awaiting')
  : inv.status === ST.ACCEPTED ? 'accepted'
  : inv.status === ST.FUNDED ? (now > inv.dueDate ? 'overdue' : 'advanced')
  : inv.status === ST.SETTLED ? 'paid'
  : inv.status === ST.DISPUTED || inv.status === ST.DEFAULTED ? 'trouble'
  : 'closed';

type Event = { inv: Invoice; step: Step; at: bigint };
const STEP_ORDER: Record<Step, number> = { registered: 0, advanced: 1, paid: 2 };
/** Every step the contract timed (registered, advanced, paid), newest first. */
function eventsOf(invoices: Invoice[]): Event[] {
  return invoices
    .flatMap((inv): Event[] => [
      { inv, step: 'registered', at: inv.createdAt },
      ...(inv.fundedAt > 0n ? [{ inv, step: 'advanced' as Step, at: inv.fundedAt }] : []),
      ...(inv.settledAt > 0n ? [{ inv, step: 'paid' as Step, at: inv.settledAt }] : []),
    ])
    .sort((a, b) => (a.at !== b.at ? (b.at > a.at ? 1 : -1) : STEP_ORDER[b.step] - STEP_ORDER[a.step] || Number(b.inv.id - a.inv.id)));
}
const ACTIVITY = 6;

export function Ledger({ shell, snap }: { shell: Shell; snap: Snapshot }) {
  const [mineOnly, setMineOnly] = useState(false);
  const [group, setGroup] = useState<Group | 'all'>('all');
  const { account } = shell;
  const all = [...snap.invoices].reverse(); // newest first
  const mine = mineOnly && account ? all.filter((i) => sameAddr(i.supplier, account) || sameAddr(i.client, account)) : all;
  const counts = new Map<Group, number>();
  for (const inv of mine) counts.set(groupOf(inv, snap.now), (counts.get(groupOf(inv, snap.now)) ?? 0) + 1);
  // a chosen state that no longer has an invoice in it (one moved on, or Mine hid it) falls back to all of them
  const shown = group !== 'all' && counts.get(group) ? group : 'all';
  const rows = shown === 'all' ? mine : mine.filter((i) => groupOf(i, snap.now) === shown);
  const events = eventsOf(all).slice(0, ACTIVITY);

  // transactions, one lookup at a time (the public RPC refuses bursts): every invoice's latest step, newest first, then
  // the activity's. The list does not follow the filter, and a lookup in flight holds the next one back.
  const [txs, setTxs] = useState<Record<string, InvoiceTx | null>>({});
  const inFlight = useRef(false);
  const next = [...all.map((inv) => ({ inv, step: latestStep(inv) })), ...events].find(({ inv, step }) => !(txKey(inv, step) in txs));
  const nextKey = next ? txKey(next.inv, next.step) : '';
  useEffect(() => {
    if (!next || inFlight.current) return;
    inFlight.current = true;
    invoiceTx(next.inv, snap.head, snap.now, next.step)
      .catch(() => null)
      .then((tx) => {
        inFlight.current = false;
        setTxs((t) => ({ ...t, [nextKey]: tx }));
      });
  }, [nextKey, Object.keys(txs).length]);

  return (
    <>
      <div class="page-head">
        <h1>Invoices</h1>
        <div class="actions" style={{ marginTop: 0 }}>
          {account && all.length > 0 && (
            <div class="seg" role="group" aria-label="Whose invoices to list">
              <button aria-pressed={!mineOnly} onClick={() => setMineOnly(false)}>
                All
              </button>
              <button aria-pressed={mineOnly} onClick={() => setMineOnly(true)}>
                Mine
              </button>
            </div>
          )}
          <button class="btn primary" onClick={() => shell.go('new')}>
            New invoice
          </button>
        </div>
      </div>

      {all.length > 0 && <Summary invoices={all} snap={snap} />}

      {mine.length > 0 && (
        <div class="filters" role="group" aria-label="Filter by state">
          <button aria-pressed={shown === 'all'} onClick={() => setGroup('all')}>
            All <span class="num">{mine.length}</span>
          </button>
          {GROUPS.filter(([g]) => counts.get(g)).map(([g, label]) => (
            <button key={g} aria-pressed={shown === g} onClick={() => setGroup(g)}>
              {label} <span class="num">{counts.get(g)}</span>
            </button>
          ))}
        </div>
      )}

      <div class="panel">
        {rows.length === 0 ? (
          <div class="empty">
            <h2>{all.length === 0 ? 'No invoices on this vault yet' : 'None of these invoices involve your wallet'}</h2>
            <p class="prose">
              A supplier registers an invoice with its encrypted document. The client accepts it with proof of the document. The
              credit-policy circuit then decides whether the vault advances 70, 80 or 90% of it.
            </p>
            {all.length === 0 ? (
              <button class="btn" onClick={() => shell.go('new')}>
                Register the first invoice
              </button>
            ) : (
              <button class="btn" onClick={() => (setMineOnly(false), setGroup('all'))}>
                Show all invoices
              </button>
            )}
          </div>
        ) : (
          <div class="table-wrap">
            <table class="ledger">
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>State</th>
                  <th class="r">Face value</th>
                  <th class="r">Advance</th>
                  <th>Due</th>
                  <th class="hide-narrow hide-mid">Supplier</th>
                  <th class="hide-narrow">Client</th>
                  <th>Transaction</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((inv) => {
                  const id = Number(inv.id);
                  const open = inv.status === ST.CREATED || inv.status === ST.ACCEPTED || inv.status === ST.FUNDED;
                  return (
                    <tr
                      key={id}
                      class="link"
                      tabIndex={0}
                      onClick={() => shell.open(id)}
                      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), shell.open(id))}
                    >
                      <td class="num">#{id}</td>
                      <td>
                        <State {...invoiceState(inv, snap.now)} />
                      </td>
                      <td class="r num">{fmtUsdt(inv.faceValue)}</td>
                      <td class="r num" data-label="Advance">
                        {inv.advanceTier ? (
                          <>
                            {fmtUsdt(inv.advanceAmount)} <small>{TIER_PCT[inv.advanceTier]}%</small>
                          </>
                        ) : (
                          <span class="quiet">none</span>
                        )}
                      </td>
                      <td data-label="Due">
                        {fmtDate(inv.dueDate)} {open && <small>{relativeDue(inv.dueDate, snap.now)}</small>}
                      </td>
                      <td class="hide-narrow hide-mid">
                        <Addr value={inv.supplier} account={account} />
                      </td>
                      <td class="hide-narrow">
                        <Addr value={inv.client} account={account} />
                      </td>
                      <td data-label="Transaction">
                        <TxCell tx={txs[txKey(inv, latestStep(inv))]} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {events.length > 0 && (
        <section class="panel activity" aria-labelledby="activity-h">
          <div class="sec">
            <h2 id="activity-h">Recent activity</h2>
            <ol>
              {events.map((e) => {
                const id = Number(e.inv.id);
                const tx = txs[txKey(e.inv, e.step)];
                return (
                  <li key={`${id}-${e.step}`} class={`step-${e.step}`}>
                    <i aria-hidden="true" />
                    <button class="what" onClick={() => shell.open(id)}>
                      <EventText e={e} />
                    </button>
                    <time title={new Date(Number(e.at) * 1000).toLocaleString()}>{ago(e.at, snap.now)}</time>
                    <span class="tx">
                      <TxCell tx={tx} bare />
                    </span>
                  </li>
                );
              })}
            </ol>
          </div>
        </section>
      )}
    </>
  );
}

/** One line per step: what happened, and the figure that matters for it. */
function EventText({ e }: { e: Event }) {
  const { inv } = e;
  const id = <strong class="num">#{String(inv.id)}</strong>;
  if (e.step === 'registered')
    return (
      <>
        {id} registered for <span class="num">{fmtUsdt(inv.faceValue)}</span> USDT
      </>
    );
  if (e.step === 'advanced')
    return (
      <>
        {id} advanced <span class="num">{fmtUsdt(inv.advanceAmount)}</span> USDT at {TIER_PCT[inv.advanceTier]}%
      </>
    );
  return (
    <>
      {id} paid <span class="num">{fmtUsdt(inv.faceValue)}</span> USDT, {inv.settledAt <= inv.dueDate ? 'on time' : 'late'}
    </>
  );
}

/** Four figures over every invoice on the vault, read straight from the ledger. */
function Summary({ invoices, snap }: { invoices: Invoice[]; snap: Snapshot }) {
  const advanced = invoices.filter((i) => i.advanceTier > 0);
  const out = invoices.filter((i) => i.status === ST.FUNDED);
  const paid = invoices.filter((i) => i.status === ST.SETTLED && i.fundedAt > 0n);
  const onTime = paid.filter((i) => i.settledAt <= i.dueDate).length;
  const lent = advanced.reduce((s, i) => s + i.advanceAmount, 0n);
  const face = advanced.reduce((s, i) => s + i.faceValue, 0n);
  const rate = face > 0n ? Number((lent * 1000n) / face) / 10 : null;
  return (
    <dl class="summary panel">
      <div>
        <dt>Advanced to suppliers</dt>
        <dd class="num">{fmtUsdt(lent)}</dd>
        <dd class="sub">USDT, on {plural(advanced.length, 'invoice')}</dd>
      </div>
      <div>
        <dt>Out now</dt>
        <dd class="num">{fmtUsdt(snap.metrics.deployed)}</dd>
        <dd class="sub">USDT, {out.length === 1 ? '1 invoice' : `${out.length} invoices`} awaiting payment</dd>
      </div>
      <div>
        <dt>Repaid on time</dt>
        <dd class="num">{paid.length ? `${onTime} of ${paid.length}` : '0'}</dd>
        <dd class="sub">advanced invoices paid by the due date</dd>
      </div>
      <div>
        <dt>Average advance</dt>
        <dd class="num">{rate === null ? 'none yet' : `${rate}%`}</dd>
        <dd class="sub">of face value, set by the circuit</dd>
      </div>
    </dl>
  );
}

/** A step's hash, linked to the explorer; in the table it also names the step. */
function TxCell({ tx, bare = false }: { tx: InvoiceTx | null | undefined; bare?: boolean }) {
  if (tx === undefined) return <span class="quiet">…</span>;
  if (tx === null) return <span class="quiet">not found</span>;
  const url = explorerUrl('tx', tx.hash);
  return (
    <span title={tx.hash}>
      {url ? (
        <a class="num" href={url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
          {shortAddr(tx.hash)}
        </a>
      ) : (
        <span class="num">{shortAddr(tx.hash)}</span>
      )}
      {!bare && (
        <>
          {' '}
          <small>{tx.step}</small>
        </>
      )}
    </span>
  );
}
