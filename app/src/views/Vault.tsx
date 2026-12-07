import { useEffect, useRef, useState } from 'preact/hooks';
import { formatUnits } from 'viem';
import type { Actions, Shell } from '../App';
import { Field, inputValue } from '../components';
import { daysLate, fmtDate, fmtPct, fmtSharePrice, fmtUsdt, parseUsdt, plural } from '../lib/format';
import { ST, type Invoice, type Snapshot } from '../lib/tally';

export function Vault({ shell, snap, actions }: { shell: Shell; snap: Snapshot; actions: Actions }) {
  const { account, busy } = shell;
  const m = snap.metrics;
  const w = snap.wallet;
  const [depositText, setDepositText] = useState('');
  const [withdrawText, setWithdrawText] = useState('');
  const [tried, setTried] = useState<'deposit' | 'withdraw' | null>(null);

  const deposit = parseUsdt(depositText);
  // TallyProtocol refuses deposits while flagged overdue principal is out of the share price (no buying in cheap)
  const paused = m.overdue > 0n;
  const depositError =
    paused ? 'Deposits are paused while an overdue advance is marked down. They reopen once it is paid or written off.' :
    deposit === null || deposit === 0n ? 'Enter an amount in USDT.' : w && deposit > w.usdt ? `Your wallet holds ${fmtUsdt(w.usdt)} USDT.` : '';

  const withdraw = parseUsdt(withdrawText);
  const withdrawable = w ? (w.shareValue < m.availLiq ? w.shareValue : m.availLiq) : 0n;
  const withdrawError =
    withdraw === null || withdraw === 0n
      ? 'Enter an amount in USDT.'
      : w && withdraw > w.shareValue
        ? `Your position is worth ${fmtUsdt(w.shareValue)} USDT.`
        : withdraw > m.availLiq
          ? `Only ${fmtUsdt(m.availLiq)} USDT is liquid right now. The rest is out in advances and returns as invoices are paid.`
          : '';

  const overdue = snap.invoices.filter((i) => i.status === ST.FUNDED && snap.now > i.dueDate);
  // the advances repaid so far, in the order they were repaid: each paid its LP fee into the vault
  const repaid = snap.invoices.filter((i) => i.status === ST.SETTLED && i.fundedAt > 0n).sort((a, b) => Number(a.settledAt - b.settledAt));

  return (
    <>
      <div class="page-head">
        <h1>
          Vault
        </h1>
      </div>
      <div class="cols">
        <div class="stack">
          <div class="panel strong">
            <div class="sec">
              <h2>Your position</h2>
              {!account ? (
                <>
                  <p class="prose">Liquidity providers deposit USDT and earn the fee on every advanced invoice. Connect a wallet to deposit or withdraw.</p>
                  <dl class="rows" style={{ marginTop: '14px' }}>
                    <dt>Fee per advanced invoice</dt>
                    <dd class="num">
                      1.5% / 2.8%
                      <small>of face value, for up to 30 / 31 to 60 days</small>
                    </dd>
                    <dt>Paid to liquidity providers so far</dt>
                    <dd class="num">
                      {fmtUsdt(m.yieldDist)} USDT
                      <small>from {plural(repaid.length, 'repaid advance')}</small>
                    </dd>
                    <dt>One vault share is worth</dt>
                    <dd class="num">{fmtSharePrice(m.sharePrice)} USDT</dd>
                  </dl>
                  <div class="actions">
                    <button class="btn primary" onClick={shell.connect}>
                      Connect wallet
                    </button>
                  </div>
                </>
              ) : !w ? (
                <div class="skeleton" style={{ width: '40%' }} />
              ) : (
                <dl class="rows">
                  <dt>Worth now</dt>
                  <dd class="num">{fmtUsdt(w.shareValue)} USDT</dd>
                  <dt>Vault shares</dt>
                  <dd class="num">{fmtUsdt(w.shares)}</dd>
                  <dt>USDT in your wallet</dt>
                  <dd class="num">{fmtUsdt(w.usdt)}</dd>
                </dl>
              )}
            </div>

            {account && w && (
              <>
                <form
                  class="sec"
                  noValidate
                  onSubmit={(e) => {
                    e.preventDefault();
                    setTried('deposit');
                    if (!depositError && deposit) actions.deposit(deposit).then((ok) => ok && (setDepositText(''), setTried(null)));
                  }}
                >
                  <Field id="v-deposit" label="Deposit" error={tried === 'deposit' ? depositError : ''} hint={paused ? 'Paused while an overdue advance is marked down in the share price.' : 'You approve the exact amount, then deposit. Shares are minted at the current share price.'}>
                    <div class="with-unit">
                      <input id="v-deposit" type="text" inputMode="decimal" class="num" value={depositText} onInput={(e) => setDepositText(inputValue(e))} placeholder="0.00" />
                      <button type="button" onClick={() => setDepositText(formatUnits(w.usdt, 6))}>
                        Max
                      </button>
                      <span>USDT</span>
                    </div>
                  </Field>
                  <div class="actions">
                    <button class="btn primary" type="submit" disabled={!!busy || paused}>
                      Deposit
                    </button>
                  </div>
                </form>

                <form
                  class="sec"
                  noValidate
                  onSubmit={(e) => {
                    e.preventDefault();
                    setTried('withdraw');
                    if (!withdrawError && withdraw) actions.withdraw(withdraw >= w.shareValue ? 'all' : withdraw).then((ok) => ok && (setWithdrawText(''), setTried(null)));
                  }}
                >
                  <Field
                    id="v-withdraw"
                    label="Withdraw"
                    error={tried === 'withdraw' ? withdrawError : ''}
                    hint={w.shares === 0n ? 'You have no position yet.' : `Up to ${fmtUsdt(withdrawable)} USDT can leave right now.`}
                  >
                    <div class="with-unit">
                      <input id="v-withdraw" type="text" inputMode="decimal" class="num" value={withdrawText} onInput={(e) => setWithdrawText(inputValue(e))} placeholder="0.00" />
                      <button type="button" onClick={() => setWithdrawText(formatUnits(withdrawable, 6))}>
                        Max
                      </button>
                      <span>USDT</span>
                    </div>
                  </Field>
                  <div class="actions">
                    <button class="btn" type="submit" disabled={!!busy || w.shares === 0n}>
                      Withdraw
                    </button>
                  </div>
                </form>
              </>
            )}
          </div>

          <FeeChart repaid={repaid} />

          {overdue.length > 0 && (
            <div class="panel">
              <div class="sec">
                <h2>Overdue advances</h2>
                <p class="prose" style={{ marginBottom: '10px' }}>
                  Any wallet can flag a late invoice, which marks its principal down in the share price at once, and write it off 30 days after the due date.
                </p>
                <div class="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Invoice</th>
                        <th class="r">Principal</th>
                        <th>Late by</th>
                        <th>Share price</th>
                      </tr>
                    </thead>
                    <tbody>
                      {overdue.map((i) => (
                        <tr key={String(i.id)} class="link" tabIndex={0} onClick={() => shell.open(Number(i.id))} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), shell.open(Number(i.id)))}>
                          <td class="num">#{String(i.id)}</td>
                          <td class="r num">{fmtUsdt(i.advanceAmount)}</td>
                          <td>{plural(daysLate(i.dueDate, snap.now), 'day')}</td>
                          <td>{i.overdueMarked ? 'Marked down' : 'Not flagged yet'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>

        <aside class="panel">
          <div class="sec">
            <h2>Vault ledger</h2>
            <dl class="rows">
              <dt>Liquid USDT</dt>
              <dd class="num">{fmtUsdt(m.availLiq)}</dd>
              <dt>Out in advances</dt>
              <dd class="num">{fmtUsdt(m.deployed)}</dd>
              <dt>Flagged overdue, left out</dt>
              <dd class="num">{m.overdue > 0n ? `-${fmtUsdt(m.overdue)}` : fmtUsdt(0n)}</dd>
              <dt class="total">Vault assets</dt>
              <dd class="num total">{fmtUsdt(m.tvl)}</dd>
            </dl>
          </div>
          <div class="sec">
            <dl class="rows">
              <dt>Share price</dt>
              <dd class="num">{fmtSharePrice(m.sharePrice)}</dd>
              <dt>Utilization</dt>
              <dd class="num">
                {fmtPct(m.utilBps)}
                <small>New advances stop at 85%</small>
              </dd>
            </dl>
          </div>
          <div class="sec">
            <h3>Since launch</h3>
            <dl class="rows">
              <dt>Fees earned by liquidity providers</dt>
              <dd class="num">
                {fmtUsdt(m.yieldDist)}
                {m.latePenalties > 0n && <small>includes {fmtUsdt(m.latePenalties)} in late penalties</small>}
              </dd>
              <dt>Written off as defaults</dt>
              <dd class="num">{fmtUsdt(m.badDebt)}</dd>
              <dt>Recovered after write-off</dt>
              <dd class="num">{fmtUsdt(m.recovered)}</dd>
              <dt>Protocol fees to treasury</dt>
              <dd class="num">{fmtUsdt(m.protoFees)}</dd>
            </dl>
          </div>
        </aside>
      </div>
    </>
  );
}

/** What one repaid advance paid the LPs, as TallyProtocol.previewSettlement worked it out when it was paid: the fee,
 *  plus 0.20% of face value per started day late, out of the supplier's reserve.
 *  ponytail: a written-off invoice paid later (recovered) pays no fee, but nothing in the invoice record tells it from a
 *  late payment; it would be counted here. Telling them apart needs the InvoiceRecovered log. */
function lpPaid(inv: Invoice): bigint {
  const late = inv.settledAt > inv.dueDate ? (inv.settledAt - inv.dueDate + 86_399n) / 86_400n : 0n;
  const reserve = inv.faceValue - inv.advanceAmount - inv.lpYieldFee - inv.protocolFee;
  const penalty = (inv.faceValue * 20n * late) / 10_000n;
  return inv.lpYieldFee + (penalty > reserve ? reserve : penalty);
}

/** The running total of LP fees, one point per repaid advance, in the order they were repaid (not on a time axis: a
 *  burst of repayments would pile up into one cliff). One series, so no legend: the heading names it. */
function FeeChart({ repaid }: { repaid: Invoice[] }) {
  const [active, setActive] = useState<number | null>(null);
  // drawn at the panel's own width, so its labels stay at their real size on a phone
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(640);
  useEffect(() => {
    if (!box.current) return;
    const watch = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    watch.observe(box.current);
    return () => watch.disconnect();
  }, [repaid.length > 0]);
  let total = 0n;
  const points = [
    { inv: null as Invoice | null, fee: 0n, total: 0n },
    ...repaid.map((inv) => {
      const fee = lpPaid(inv);
      return { inv, fee, total: (total += fee) };
    }),
  ];
  const H = 220, L = 40, R = W < 420 ? 64 : 84, T = 18, B = 34;
  const top = total > 0n ? niceCeil(Number(total) / 1e6) : 1;
  const x = (i: number) => L + ((W - L - R) * i) / Math.max(1, points.length - 1);
  const y = (v: number) => T + (H - T - B) * (1 - v / top);
  const yOf = (v: bigint) => y(Number(v) / 1e6);
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${yOf(p.total)}`).join('');
  const area = `${line}L${x(points.length - 1)},${y(0)}L${x(0)},${y(0)}Z`;
  const ticks = [0, top / 2, top];
  const last = points.length - 1;
  const step = (W - L - R) / Math.max(1, last);
  const hot = active === null ? undefined : points[active]; // the list can change under a hover

  return (
    <section class="panel" aria-labelledby="fees-h">
      <div class="sec">
        <div class="sec-head">
          <h2 id="fees-h">Fees paid to liquidity providers</h2>
          <span class="quiet">running total, USDT</span>
        </div>
        {repaid.length === 0 ? (
          <p class="prose">No advance has been repaid yet. Each one adds its fee here when the client pays.</p>
        ) : (
          <div class="chart" ref={box} onPointerLeave={() => setActive(null)}>
            <svg viewBox={`0 0 ${W} ${H}`} role="group" aria-label={`Fees paid to liquidity providers: ${fmtUsdt(total)} USDT after ${plural(repaid.length, 'repaid advance')}.`}>
              <g aria-hidden="true">
                {ticks.map((t) => (
                  <g key={t}>
                    <line class="grid" x1={L} x2={W - R} y1={y(t)} y2={y(t)} />
                    <text class="axis" x={L - 10} y={y(t) + 4} text-anchor="end">
                      {String(+t.toFixed(2))}
                    </text>
                  </g>
                ))}
                <path class="area" d={area} />
                <path class="line" d={line} />
                {hot && <line class="cross" x1={x(active!)} x2={x(active!)} y1={T} y2={H - B} />}
                {points.map((p, i) => (
                  <g key={i}>
                    <circle class={`dot ${active === i ? 'on' : ''}`} cx={x(i)} cy={yOf(p.total)} r={4.5} />
                    <text class="axis" x={x(i)} y={H - B + 20} text-anchor="middle">
                      {p.inv ? `#${p.inv.id}` : 'start'}
                    </text>
                  </g>
                ))}
                <text class="end" x={x(last) + 12} y={yOf(points[last].total) + 5}>
                  {fmtUsdt(points[last].total)}
                </text>
              </g>
              {points.map((p, i) => {
                // each point's hover band, kept inside the plot so it never reaches the column beside the chart
                const x0 = Math.max(L - 12, x(i) - step / 2);
                const x1 = Math.min(W - R + 12, x(i) + step / 2);
                return (
                  <rect
                    key={`hit-${i}`}
                    class="hit"
                    role="img"
                    x={x0}
                    y={T}
                    width={x1 - x0}
                    height={H - T - B + 24}
                    tabIndex={0}
                    aria-label={p.inv ? `After invoice ${p.inv.id}: ${fmtUsdt(p.total)} USDT, of which ${fmtUsdt(p.fee)} from it` : 'Start: 0 USDT'}
                    onPointerEnter={() => setActive(i)}
                    onFocus={() => setActive(i)}
                    onBlur={() => setActive(null)}
                  />
                );
              })}
            </svg>
            {hot && (
              // beside its point, on the side with room, and never up over the heading; the focused band's label already
              // says the same to a screen reader
              <div class={`tip ${x(active!) > W / 2 ? 'flip' : ''}`} style={{ left: `${(x(active!) / W) * 100}%`, top: `max(26px, ${(yOf(hot.total) / H) * 100}%)` }} aria-hidden="true">
                <strong class="num">{fmtUsdt(hot.total)} USDT</strong>
                <span>{hot.inv ? `+${fmtUsdt(hot.fee)} when #${hot.inv.id} was paid, ${fmtDate(hot.inv.settledAt)}` : 'before the first repayment'}</span>
              </div>
            )}
            <table class="sr-only">
              <caption>Fees paid to liquidity providers, by repaid invoice</caption>
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>Paid</th>
                  <th>Fee, USDT</th>
                  <th>Running total, USDT</th>
                </tr>
              </thead>
              <tbody>
                {points.slice(1).map((p) => (
                  <tr key={String(p.inv!.id)}>
                    <td>#{String(p.inv!.id)}</td>
                    <td>{fmtDate(p.inv!.settledAt)}</td>
                    <td>{fmtUsdt(p.fee)}</td>
                    <td>{fmtUsdt(p.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}

/** 1, 2 or 5 times a power of ten, at or above `v`, so the axis reads in round figures. */
function niceCeil(v: number): number {
  const p = 10 ** Math.floor(Math.log10(v));
  return ([1, 2, 5, 10].find((m) => m * p >= v) ?? 10) * p;
}
