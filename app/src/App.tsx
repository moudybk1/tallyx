import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { getAddress, parseEventLogs, type Address, type Hex } from 'viem';
import { APP_CONFIG, chain, explorerUrl, IS_XLAYER, isConfigured } from './lib/config';
import { connectedAccount, connectWallet, ensureAllowance, injectedProvider, publicClient, sendTx, type Stage } from './lib/chain';
import { readDetail, readPolicy, readSnapshot, ST, tally, usdt, type Detail, type Invoice, type Policy, type Snapshot } from './lib/tally';
import { encryptInvoiceFile, parseHashFragment } from './lib/crypto';
import { deliverHandoff, packHandoff, rememberKey, type Handoff } from './lib/storage';
import { explain } from './lib/errors';
import { fmtDate, fmtPct, fmtSharePrice, fmtUsdt, shortAddr } from './lib/format';
import { TALLY_ABI } from './lib/abi';
import { Board, Star, type Sheet } from './art';
import { invoiceState, TallyMark, TIER_PCT, type Tone } from './components';
import { Ledger } from './views/Ledger';
import { InvoiceView } from './views/InvoiceView';
import { Register } from './views/Register';
import { Vault } from './views/Vault';
import { PolicyView } from './views/PolicyView';

export type View = 'ledger' | 'invoice' | 'new' | 'vault' | 'policy';

/** Every action resolves to true once its transaction is confirmed, false if it failed or was cancelled. */
export type Actions = {
  register(f: { file: File; client: Address; face: bigint; days: number }): Promise<boolean>;
  accept(id: bigint, docSha256: Hex): Promise<boolean>;
  dispute(id: bigint): Promise<boolean>;
  draw(id: bigint): Promise<boolean>;
  pay(inv: Invoice): Promise<boolean>;
  flagOverdue(id: bigint): Promise<boolean>;
  writeOff(id: bigint): Promise<boolean>;
  deposit(amount: bigint): Promise<boolean>;
  withdraw(assets: bigint | 'all'): Promise<boolean>;
  faucet(): Promise<boolean>;
  setCreditLimit(client: Address, limit: bigint): Promise<boolean>;
};

export type Shell = {
  account: Address | null;
  busy: string | null;
  connect(): void;
  open(id: number): void;
  go(view: View): void;
};

type Notice = { tone: Tone; text: string; tx?: Hex };

const REFRESH_MS = 12_000;

export function App() {
  const start = useRef(parseHashFragment()).current;
  const [view, setView] = useState<View>(start.invoiceId ? 'invoice' : 'ledger');
  const [selectedId, setSelectedId] = useState<number | null>(start.invoiceId);
  const [linkKey, setLinkKey] = useState(start);
  const [account, setAccount] = useState<Address | null>(null);
  const [walletKnown, setWalletKnown] = useState(false);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [rpcError, setRpcError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const handoffs = useRef(new Map<number, Handoff>()).current; // ciphertext of invoices registered in this tab

  // ------------------------------------------------------------------ reads
  const current = useRef({ account, selectedId, view });
  current.current = { account, selectedId, view };
  const generation = useRef(0);

  const refresh = useCallback(async () => {
    if (!isConfigured()) return;
    const mine = ++generation.current;
    try {
      const { account, selectedId, view } = current.current;
      const s = await readSnapshot(account);
      if (mine !== generation.current) return; // a newer refresh superseded this one
      setSnap(s);
      setRpcError('');
      const inv = view === 'invoice' ? s.invoices.find((i) => Number(i.id) === selectedId) : undefined;
      if (inv) {
        const d = await readDetail(inv);
        if (mine === generation.current) setDetail(d);
      }
    } catch (err) {
      if (mine === generation.current) setRpcError(explain(err));
    }
  }, []);

  const refreshPolicy = useCallback(async () => {
    if (!isConfigured()) return;
    try {
      setPolicy(await readPolicy());
    } catch {
      /* the next snapshot refresh reports RPC trouble */
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [account, selectedId, view]);

  useEffect(() => {
    refreshPolicy();
    connectedAccount()
      .then((a) => a && setAccount(a))
      .finally(() => setWalletKnown(true)); // until then the wallet button stays plain, not lit as "connect"

    const tick = () => document.visibilityState === 'visible' && refresh();
    const timer = setInterval(tick, REFRESH_MS);
    window.addEventListener('focus', tick);

    const onHash = () => {
      const parsed = parseHashFragment();
      if (!parsed.invoiceId) return;
      setLinkKey(parsed);
      setSelectedId(parsed.invoiceId);
      show('invoice', 'top');
    };
    window.addEventListener('hashchange', onHash);

    const provider = injectedProvider();
    const onAccounts = (accounts: string[]) => setAccount(accounts?.length ? getAddress(accounts[0]) : null);
    provider?.on?.('accountsChanged', onAccounts);

    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', tick);
      window.removeEventListener('hashchange', onHash);
      provider?.removeListener?.('accountsChanged', onAccounts);
    };
  }, []);

  // ------------------------------------------------------------------ navigation
  /** Changes page, then lands at the top, or on the invoice card when going back to the list. */
  const show = (v: View, where: 'top' | 'card') => {
    setView(v);
    requestAnimationFrame(() => {
      if (where === 'card') document.getElementById('invoices')?.scrollIntoView({ behavior: 'instant' as ScrollBehavior });
      else window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    });
  };
  const go = (v: View) => show(v, v === 'ledger' && view !== 'ledger' ? 'card' : 'top');
  const open = (id: number) => {
    if (id !== selectedId) setDetail(null);
    setSelectedId(id);
    go('invoice');
  };

  // the scene in view on the home page, for the index down the right edge
  const home = view === 'ledger' && isConfigured();
  const [scene, setScene] = useState(0);
  useEffect(() => {
    if (!home) return;
    const onScroll = () => {
      let i = 0;
      document.querySelectorAll('[data-scene]').forEach((el, k) => {
        if (el.getBoundingClientRect().top <= window.innerHeight * 0.45) i = k;
      });
      setScene(i);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    // each scene's words rise in once, as it arrives (styles.css)
    const seen = new IntersectionObserver(
      (entries) => entries.forEach((e) => e.isIntersecting && (e.target.setAttribute('data-in', ''), seen.unobserve(e.target))),
      { threshold: 0.2 },
    );
    document.querySelectorAll('.scene').forEach((el) => seen.observe(el));
    return () => {
      window.removeEventListener('scroll', onScroll);
      seen.disconnect();
    };
  }, [home]);
  const menu = useRef<HTMLDialogElement>(null);
  /** An in-page link that scrolls to its section without touching the hash, which payment links use. */
  const jump = (id: string) => (e: MouseEvent) => {
    e.preventDefault();
    document.getElementById(id)?.scrollIntoView();
  };
  const menuGo = (v: View) => {
    menu.current?.close();
    show(v, v === 'ledger' ? 'card' : 'top');
  };

  // ------------------------------------------------------------------ writes
  async function connect() {
    try {
      setAccount(await connectWallet());
      setNotice(null);
    } catch (err) {
      setNotice({ tone: 'deny', text: explain(err) });
    }
  }

  /** Runs one user action: shows its stages, then its result, then re-reads the chain. */
  async function run(action: (stage: Stage, account: Address) => Promise<Notice | string>): Promise<boolean> {
    if (busy) return false;
    if (!account) {
      await connect();
      return false;
    }
    setNotice(null);
    setBusy('Preparing');
    try {
      const result = await action(setBusy, account);
      setNotice(typeof result === 'string' ? { tone: 'ok', text: result } : result);
      return true;
    } catch (err) {
      setNotice({ tone: 'deny', text: explain(err) });
      return false;
    } finally {
      setBusy(null);
      refresh();
    }
  }

  const call = (functionName: string, args: readonly unknown[]) => ({ ...tally, functionName, args });

  const actions: Actions = {
    register: (f) =>
      run(async (stage, me) => {
        stage('Encrypting the document in this browser');
        const { blob, docCommitment, keyFragment } = await encryptInvoiceFile(f.file);
        const handoff = await packHandoff(blob);
        // Due date from chain time, so "30 days" is priced as 30 days even if this computer's clock is off.
        const due = (await publicClient.getBlock()).timestamp + BigInt(f.days) * 86_400n;
        // Key and ciphertext are saved once the registration is known to be valid but before it is signed:
        // a registered invoice whose key or file was lost could never be accepted, and the same document
        // cannot be registered twice.
        const receipt = await sendTx(me, call('createInvoice', [f.client, f.face, due, docCommitment, handoff.ref]), stage, () => {
          rememberKey(docCommitment, keyFragment);
          deliverHandoff(handoff);
        });
        const [created] = parseEventLogs({ abi: TALLY_ABI, eventName: 'InvoiceCreated', logs: receipt.logs });
        const id = Number(created.args.id);
        handoffs.set(id, handoff);
        open(id);
        return {
          tone: 'ok',
          tx: receipt.transactionHash,
          text:
            handoff.mode === 'file'
              ? `Invoice #${id} is registered. Send the client the payment link and the file ${handoff.fileName} that was just downloaded.`
              : `Invoice #${id} is registered in one-browser rehearsal mode: only this browser can open the document.`,
        };
      }),

    accept: (id, docSha256) =>
      run(async (stage, me) => {
        const r = await sendTx(me, call('acceptInvoice', [id, docSha256]), stage);
        return { tone: 'ok', tx: r.transactionHash, text: `Invoice #${id} accepted with document proof. The supplier can now ask the circuit for an advance.` };
      }),

    dispute: (id) =>
      run(async (stage, me) => {
        const r = await sendTx(me, call('disputeInvoice', [id, 'CLIENT_DISPUTED']), stage);
        return { tone: 'ok', tx: r.transactionHash, text: `Invoice #${id} is disputed. No advance can be drawn against it.` };
      }),

    draw: (id) =>
      run(async (stage, me) => {
        const r = await sendTx(me, call('requestAdvance', [id]), stage);
        const [funded] = parseEventLogs({ abi: TALLY_ABI, eventName: 'AdvanceFunded', logs: r.logs });
        return {
          tone: 'ok',
          tx: r.transactionHash,
          text: `The circuit approved tier ${funded.args.tier}. ${fmtUsdt(funded.args.advanceAmount)} USDT was paid to your wallet.`,
        };
      }),

    pay: (inv) =>
      run(async (stage, me) => {
        const balance = await publicClient.readContract({ ...usdt, functionName: 'balanceOf', args: [me] });
        if (balance < inv.faceValue) {
          throw new Error(`This wallet holds ${fmtUsdt(balance)} USDT; the invoice is ${fmtUsdt(inv.faceValue)} USDT.`);
        }
        await ensureAllowance(me, inv.faceValue, stage);
        const r = await sendTx(me, call('settleInvoice', [inv.id]), stage);
        return { tone: 'ok', tx: r.transactionHash, text: `Invoice #${inv.id} is paid: ${fmtUsdt(inv.faceValue)} USDT settled.` };
      }),

    flagOverdue: (id) =>
      run(async (stage, me) => {
        const r = await sendTx(me, call('flagOverdue', [id]), stage);
        return { tone: 'ok', tx: r.transactionHash, text: `Invoice #${id} is flagged overdue. Its principal no longer counts in the share price.` };
      }),

    writeOff: (id) =>
      run(async (stage, me) => {
        const r = await sendTx(me, call('writeOffDefault', [id]), stage);
        return { tone: 'ok', tx: r.transactionHash, text: `Invoice #${id} is written off. The circuit will refuse this client from now on.` };
      }),

    deposit: (amount) =>
      run(async (stage, me) => {
        const balance = await publicClient.readContract({ ...usdt, functionName: 'balanceOf', args: [me] });
        if (balance < amount) throw new Error(`This wallet holds ${fmtUsdt(balance)} USDT.`);
        await ensureAllowance(me, amount, stage);
        const r = await sendTx(me, call('deposit', [amount]), stage);
        refreshPolicy(); // the first deposit starts the 7-day timelock on circuit swaps
        return { tone: 'ok', tx: r.transactionHash, text: `Deposited ${fmtUsdt(amount)} USDT into the vault.` };
      }),

    withdraw: (assets) =>
      run(async (stage, me) => {
        const held = await publicClient.readContract({ ...tally, functionName: 'shareBalance', args: [me] });
        let shares = held;
        if (assets !== 'all') {
          shares = await publicClient.readContract({ ...tally, functionName: 'convertToShares', args: [assets] });
          if (shares > held) shares = held;
        }
        if (shares === 0n) throw new Error('There is nothing to withdraw.');
        const r = await sendTx(me, call('withdraw', [shares]), stage);
        return { tone: 'ok', tx: r.transactionHash, text: assets === 'all' ? 'Your whole position was withdrawn.' : `Withdrew ${fmtUsdt(assets)} USDT.` };
      }),

    faucet: () =>
      run(async (stage, me) => {
        await sendTx(me, { ...usdt, functionName: 'faucet', args: [10_000_000_000n] }, stage);
        return 'Minted 10,000 demo USDT to your wallet.';
      }),

    setCreditLimit: (client, limit) =>
      run(async (stage, me) => {
        const r = await sendTx(me, call('setClientCreditLimit', [client, limit]), stage);
        return { tone: 'ok', tx: r.transactionHash, text: `Credit line for ${shortAddr(client)} set to ${fmtUsdt(limit)} USDT.` };
      }),
  };

  // ------------------------------------------------------------------ render
  const shell: Shell = { account, busy, connect, open, go };
  const selected = snap?.invoices.find((i) => Number(i.id) === selectedId);
  const pages: [View, string][] = [
    ['ledger', 'Invoices'],
    ['new', 'New invoice'],
    ['vault', 'Vault'],
    ['policy', 'Credit policy'],
  ];
  const txUrl = notice?.tx ? explorerUrl('tx', notice.tx) : null;
  const live = policy?.live !== false;
  const faucet = (inMenu: boolean) =>
    APP_CONFIG.enableFaucet &&
    account && (
      <button
        class="tag"
        disabled={!!busy}
        onClick={() => {
          if (inMenu) menu.current?.close(); // so its progress and result are seen
          actions.faucet();
        }}
      >
        Get demo USDT
      </button>
    );

  return (
    <>
      <header class="bar">
        <button class="brand" onClick={() => show('ledger', 'top')} aria-label="Tally, home">
          <TallyMark />
          Tally
        </button>
        <div class="bar-right">
          <span class="hide-narrow">{faucet(false)}</span>
          <button class={`tag wallet ${account || !walletKnown ? '' : 'lit'}`} onClick={connect} title={account ?? undefined}>
            {account ? (
              <>
                <span class="num">{shortAddr(account)}</span>
                {snap?.wallet && <span class="num quiet hide-narrow">{fmtUsdt(snap.wallet.usdt)} USDT</span>}
              </>
            ) : (
              'Connect wallet'
            )}
          </button>
          <button class="tag" onClick={() => menu.current?.showModal()} aria-haspopup="dialog">
            Menu
          </button>
        </div>
      </header>

      <dialog class="menu" ref={menu} aria-label="Menu">
        <div class="bar">
          <span class="brand">
            <TallyMark />
            Tally
          </span>
          <div class="bar-right">
            <button class="tag" onClick={() => menu.current?.close()}>
              Close
            </button>
          </div>
        </div>
        <nav aria-label="Pages">
          {pages.map(([v, label]) => (
            <button key={v} onClick={() => menuGo(v)} aria-current={view === v || (v === 'ledger' && view === 'invoice') ? 'page' : undefined}>
              {label}
            </button>
          ))}
        </nav>
        <div class="menu-foot">
          {policy && (
            <p>
              {chain.name}, {policy.live ? <>credit policy on TapeOut circuit <span class="num">#{String(policy.circuitId)}</span></> : 'credit policy on a stand-in contract'}
            </p>
          )}
          {faucet(true)}
        </div>
      </dialog>

      <Board home={home} sheet={snap ? sheetOf(snap) : null} />

      {home && (
        <>
          <nav class="chapters" aria-label="Scenes on this page">
            {CHAPTERS.map(([id, name], i) => (
              <a key={id} href={`#${id}`} onClick={jump(id)} aria-current={scene === i ? 'step' : undefined} aria-label={name}>
                {scene === i ? name : String(i + 1).padStart(2, '0')}
              </a>
            ))}
          </nav>

          <section class="scene hero" id="start" data-scene>
            <h1 class="headline">
              <span class="l1">
                <span class="thin">Advancing</span> invoices
              </span>{' '}
              <span class="l2">
                by a circuit
                <Star />
              </span>
            </h1>
            <div class="copy at-right">
              <h2>This is Tally</h2>
              <p>
                A supplier registers an invoice and the client accepts it on chain. A 94-gate circuit{live ? ' taped out on TapeOut' : ' policy'} then decides whether the
                vault advances 70, 80 or 90% of it.
              </p>
              <div class="actions">
                <button class="btn primary" onClick={() => go('new')}>
                  Register an invoice
                </button>
                <a class="more" href="#how" onClick={jump('how')}>
                  Scroll to learn more…
                </a>
              </div>
            </div>
          </section>

          <section class="scene" id="how" data-scene>
            <div class="copy at-right">
              <h2>How an advance is made</h2>
              <p>The supplier registers the invoice. Its document is encrypted in this browser, and only its fingerprint goes on chain.</p>
              <p>
                The client accepts with proof of the same document. The circuit then reads eleven facts about the invoice and the client, and answers: no advance, or 70, 80 or 90% of
                the face value, paid from the vault at once.
              </p>
              <h3>
                Runs on <Star />
              </h3>
              <ul class="marks">
                <li>X Layer</li>
                {live && <li>TapeOut</li>}
                <li>USDT</li>
              </ul>
            </div>
          </section>

          <section class="scene" id="the-vault" data-scene>
            <div class="copy at-right">
              <h2>The vault</h2>
              <p>Depositors fund the advances and earn the fee on every one. No more than 85% of the vault is out in advances at any time.</p>
              <h3>
                Right now <Star />
              </h3>
              <dl class="figures">
                <div>
                  <dt>Vault assets, USDT</dt>
                  <dd>{snap ? fmtUsdt(snap.metrics.tvl) : '–'}</dd>
                </div>
                <div>
                  <dt>Liquid now, USDT</dt>
                  <dd>{snap ? fmtUsdt(snap.metrics.availLiq) : '–'}</dd>
                </div>
                <div>
                  <dt>Out in advances</dt>
                  <dd>{snap ? fmtPct(snap.metrics.utilBps) : '–'}</dd>
                </div>
                <div>
                  <dt>Share price</dt>
                  <dd>{snap ? fmtSharePrice(snap.metrics.sharePrice) : '–'}</dd>
                </div>
              </dl>
              <button class="more" onClick={() => go('vault')}>
                Deposit or withdraw…
              </button>
            </div>
          </section>
        </>
      )}

      <main class="page" id="invoices" data-scene={home ? '' : undefined}>
        <div class="card">
          {isConfigured() && snap && (
            <div class="doc-head">
              <span>
                <TallyMark size={16} />
                Tally · {chain.name}
              </span>
              <span>
                {docRef(view, selectedId, snap)} · as of {fmtDate(snap.now)}
              </span>
            </div>
          )}
          {!isConfigured() ? (
            <Setup />
          ) : !snap ? (
            <Loading failed={!!rpcError} />
          ) : view === 'new' ? (
            <Register shell={shell} snap={snap} onSubmit={actions.register} />
          ) : view === 'vault' ? (
            <Vault shell={shell} snap={snap} actions={actions} />
          ) : view === 'policy' ? (
            <PolicyView shell={shell} snap={snap} policy={policy} actions={actions} />
          ) : view === 'invoice' ? (
            <InvoiceView
              key={selectedId ?? 0}
              shell={shell}
              snap={snap}
              invoice={selected}
              invoiceId={selectedId}
              detail={detail && selected && detail.id === selected.id ? detail : null}
              policy={policy}
              linkKey={linkKey.invoiceId === selectedId ? linkKey.keyFragment : ''}
              handoff={selectedId ? handoffs.get(selectedId) : undefined}
              actions={actions}
            />
          ) : (
            <Ledger shell={shell} snap={snap} />
          )}
        </div>
      </main>

      {/* progress and results stay in view wherever the visitor is on the page */}
      <div class="notices" aria-live="polite">
        {busy && (
          <div class="note tone-wait banner" role="status">
            <span class="progress">{busy}…</span>
          </div>
        )}
        {!busy && notice && (
          <div class={`note tone-${notice.tone} banner`} role={notice.tone === 'deny' ? 'alert' : 'status'}>
            <span>
              {notice.text}{' '}
              {txUrl && (
                <a href={txUrl} target="_blank" rel="noreferrer">
                  View transaction
                </a>
              )}
            </span>
            <button onClick={() => setNotice(null)}>Dismiss</button>
          </div>
        )}
        {rpcError && (
          <div class="note tone-deny banner" role="alert">
            <span>{rpcError}</span>
          </div>
        )}
      </div>

      <footer class="foot">
        <TallyMark />
        <p>
          Documents are encrypted in your browser and stay private. Wallets, amounts and due dates are public on {IS_XLAYER ? 'X Layer' : 'chain'}. Not audited.
        </p>
      </footer>
    </>
  );
}

/** The card is set like a document; its header line names what kind, on chain time. */
function docRef(view: View, id: number | null, snap: Snapshot): string {
  if (view === 'invoice') return `Invoice no. ${String(id ?? 0).padStart(6, '0')}`;
  if (view === 'new') return 'New invoice, draft';
  if (view === 'vault') return 'Vault statement';
  if (view === 'policy') return 'Credit policy';
  const n = snap.invoices.length;
  return `Ledger, ${n} invoice${n === 1 ? '' : 's'}`;
}

/** The newest invoice on the vault, as the sheet on the board prints it: everything on it is public on chain. */
function sheetOf(snap: Snapshot): Sheet | null {
  const inv = snap.invoices.at(-1);
  if (!inv) return null;
  const state = invoiceState(inv, snap.now);
  const advanced = inv.status === ST.FUNDED && state.tone === 'ok';
  return {
    no: String(inv.id).padStart(6, '0'),
    issued: fmtDate(inv.createdAt),
    due: fmtDate(inv.dueDate),
    from: shortAddr(inv.supplier),
    to: shortAddr(inv.client),
    total: fmtUsdt(inv.faceValue),
    print: `${inv.docCommitment.slice(0, 10)}…${inv.docCommitment.slice(-6)}`,
    stamp: advanced ? `${state.label} ${TIER_PCT[inv.advanceTier]}%` : state.label,
    tone: state.tone === 'ok' || state.tone === 'deny' ? state.tone : 'plain',
  };
}

const CHAPTERS: [string, string][] = [
  ['start', 'start'],
  ['how', 'how'],
  ['the-vault', 'vault'],
  ['invoices', 'invoices'],
];

function Loading({ failed }: { failed: boolean }) {
  return (
    <div class="panel">
      <div class="sec" aria-busy={!failed}>
        <p class="stone" style={{ marginBottom: '14px' }}>{failed ? 'Still trying to reach the network.' : `Reading the vault from ${chain.name}.`}</p>
        <div class="skeleton" style={{ width: '62%' }} />
        <div class="skeleton" style={{ width: '48%', marginTop: '10px' }} />
        <div class="skeleton" style={{ width: '55%', marginTop: '10px' }} />
      </div>
    </div>
  );
}

function Setup() {
  return (
    <div class="panel">
      <div class="sec">
        <h1>
          No vault address
        </h1>
        <p class="prose" style={{ marginTop: '10px' }}>
          This build does not know where TallyProtocol is deployed. Deploy the contracts, put the address in{' '}
          <span class="num">app/.env</span> as <span class="num">VITE_TALLY_PROTOCOL</span>, then rebuild.
        </p>
        <p class="prose">
          For a local rehearsal: run <span class="num">anvil</span>, then <span class="num">forge script script/DeployLocal.s.sol:DeployLocal --rpc-url http://127.0.0.1:8545 --broadcast</span> in{' '}
          <span class="num">contracts/</span>. The steps are in the README.
        </p>
      </div>
    </div>
  );
}
