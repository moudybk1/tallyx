import { useEffect, useState } from 'preact/hooks';
import type { Shell } from '../App';
import { Addr, invoiceState, State, TIER_PCT } from '../components';
import { explorerUrl } from '../lib/config';
import { fmtDate, fmtUsdt, relativeDue, sameAddr, shortAddr } from '../lib/format';
import { invoiceTx, ST, type Invoice, type InvoiceTx, type Snapshot } from '../lib/tally';

/** A row's transaction changes with its step, so it is looked up per step. */
const txKey = (inv: Invoice) => `${inv.id}:${inv.fundedAt}:${inv.settledAt}`;

export function Ledger({ shell, snap }: { shell: Shell; snap: Snapshot }) {
  const [mineOnly, setMineOnly] = useState(false);
  const { account } = shell;
  const all = [...snap.invoices].reverse(); // newest first
  const rows = mineOnly && account ? all.filter((i) => sameAddr(i.supplier, account) || sameAddr(i.client, account)) : all;

  // each row's latest transaction, looked up one row at a time (the public RPC refuses bursts), newest first
  const [txs, setTxs] = useState<Record<string, InvoiceTx | null>>({});
  const pending = rows.filter((inv) => !(txKey(inv) in txs)).map(txKey).join(',');
  useEffect(() => {
    let stale = false;
    (async () => {
      for (const inv of rows) {
        if (stale) return;
        if (txKey(inv) in txs) continue;
        const tx = await invoiceTx(inv, snap.head, snap.now).catch(() => null);
        if (!stale) setTxs((t) => ({ ...t, [txKey(inv)]: tx }));
      }
    })();
    return () => {
      stale = true;
    };
  }, [pending]);

  return (
    <>
      <div class="page-head">
        <h1>
          Invoices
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
                      <td class="hide-narrow hide-mid">
                        <Addr value={inv.supplier} account={account} />
                      </td>
                      <td class="hide-narrow">
                        <Addr value={inv.client} account={account} />
                      </td>
                      <td>
                        <TxCell tx={txs[txKey(inv)]} />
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

/** The hash of a row's latest step, linked to the explorer, with the step it records. */
function TxCell({ tx }: { tx: InvoiceTx | null | undefined }) {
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
      )}{' '}
      <small>{tx.step}</small>
    </span>
  );
}
