import { useState } from 'preact/hooks';
import { formatUnits } from 'viem';
import type { Actions, Shell } from '../App';
import { Field, inputValue } from '../components';
import { daysLate, fmtPct, fmtSharePrice, fmtUsdt, parseUsdt, plural } from '../lib/format';
import { ST, type Snapshot } from '../lib/tally';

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
