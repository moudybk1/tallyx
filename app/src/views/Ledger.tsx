import { useState } from 'preact/hooks';
import type { Shell } from '../App';
import { Addr, invoiceState, State, TIER_PCT } from '../components';
import { fmtDate, fmtUsdt, relativeDue, sameAddr } from '../lib/format';
import { ST, type Snapshot } from '../lib/tally';
import { Pixel } from '../art';

export function Ledger({ shell, snap }: { shell: Shell; snap: Snapshot }) {
  const [mineOnly, setMineOnly] = useState(false);
  const { account } = shell;
  const all = [...snap.invoices].reverse(); // newest first
  const rows = mineOnly && account ? all.filter((i) => sameAddr(i.supplier, account) || sameAddr(i.client, account)) : all;

  return (
    <>
      <div class="page-head">
        <h1>
          <Pixel text="Invoices" />
        </h1>
        <div class="actions" style={{ marginTop: 0 }}>
          {account && all.length > 0 && (
            <div class="seg" role="group" aria-label="Which invoices to list">
              <button aria-pressed={!mineOnly} onClick={() => setMineOnly(false)}>
                All
              </button>
              <button aria-pressed={mineOnly} onClick={() => setMineOnly(true)}>
                Mine
              </button>
            </div>
          )}
        </div>
      </div>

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
              <button class="btn" onClick={() => setMineOnly(false)}>
                Show all invoices
              </button>
            )}
          </div>
        ) : (
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>State</th>
                  <th class="r">Face value</th>
                  <th class="r">Advance</th>
                  <th>Due</th>
                  <th class="hide-narrow">Supplier</th>
                  <th class="hide-narrow">Client</th>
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
                      onKeyDown={(e) => e.key === 'Enter' && shell.open(id)}
                      aria-label={`Open invoice ${id}`}
                    >
                      <td class="num">#{id}</td>
                      <td>
                        <State {...invoiceState(inv, snap.now)} />
                      </td>
                      <td class="r num">{fmtUsdt(inv.faceValue)}</td>
                      <td class="r num">
                        {inv.advanceTier ? (
                          <>
                            {fmtUsdt(inv.advanceAmount)} <small>{TIER_PCT[inv.advanceTier]}%</small>
                          </>
                        ) : (
                          <span class="quiet">none</span>
                        )}
                      </td>
                      <td>
                        {fmtDate(inv.dueDate)} {open && <small>{relativeDue(inv.dueDate, snap.now)}</small>}
                      </td>
                      <td class="hide-narrow">
                        <Addr value={inv.supplier} account={account} />
                      </td>
                      <td class="hide-narrow">
                        <Addr value={inv.client} account={account} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
