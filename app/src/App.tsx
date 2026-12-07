import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { getAddress, parseEventLogs, type Address, type Hex } from 'viem';
import { APP_CONFIG, chain, explorerUrl, isConfigured } from './lib/config';
import { connectedAccount, connectWallet, ensureAllowance, injectedProvider, okxAppLink, publicClient, sendTx, type Stage } from './lib/chain';
import { readDetail, readPolicy, readSnapshot, ST, tally, usdt, type Detail, type Invoice, type Policy, type Snapshot } from './lib/tally';
import { buildDewebInvoiceUrl, encryptInvoiceFile, parseHashFragment } from './lib/crypto';
import { deliverHandoff, packHandoff, rememberKey, type Handoff } from './lib/storage';
import { explain, rejectedInWallet } from './lib/errors';
import { fmtDate, fmtPct, fmtSharePrice, fmtUsdt, sameAddr, shortAddr } from './lib/format';
import { TALLY_ABI } from './lib/abi';
import { Board, Star, type Sheet } from './art';
import { Arrow, invoiceState, PageIcon, TallyLogo, TallyMark, TIER_PCT, type Tone } from './components';
import { Ledger } from './views/Ledger';
import { InvoiceView } from './views/InvoiceView';
import { Register } from './views/Register';
import { Vault } from './views/Vault';
import { PolicyView } from './views/PolicyView';
import { Guide } from './views/Guide';

/** 'home' is the landing page; every other view is inside the app. */
export type View = 'home' | 'ledger' | 'invoice' | 'new' | 'vault' | 'policy' | 'guide';

/** Every action resolves to true once its transaction is confirmed, false if it failed or was cancelled. */
export type Actions = {
  register(f: { file: File; client: Address; face: bigint; days: number }): Promise<boolean>;
  accept(id: bigint, docSha256: Hex): Promise<boolean>;
  dispute(id: bigint, reason: string): Promise<boolean>;
  cancel(id: bigint): Promise<boolean>;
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

type Notice = { tone: Tone; text: string; tx?: Hex; link?: { href: string; label: string } };

const REFRESH_MS = 12_000;
const IN_APP = 'tally.inApp'; // sessionStorage: a reload inside the app stays in the app
const FOLDED = 'tally.sideFolded'; // localStorage: the sidebar stays folded across visits

/** The sidebar's pages, in groups. */
const SIDE_GROUPS: [string, [Exclude<View, 'home' | 'invoice'>, string][]][] = [
  ['Factoring', [['ledger', 'Invoices'], ['new', 'New invoice']]],
  ['Protocol', [['vault', 'Vault'], ['policy', 'Credit policy']]],
  ['Help', [['guide', 'Guide']]],
];

function resumed(): boolean {
  try {
    return !!sessionStorage.getItem(IN_APP);
  } catch {
    return false; // storage can be unavailable in a sandboxed frame
  }
}

export function App() {
  const start = useRef(parseHashFragment()).current;
  const [view, setView] = useState<View>(start.invoiceId ? 'invoice' : resumed() ? 'ledger' : 'home');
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

  /** Re-reads the chain; false when a newer refresh superseded this one and its result was dropped. */
  const refresh = useCallback(async (): Promise<boolean> => {
    if (!isConfigured()) return true;
    const mine = ++generation.current;
    try {
      const { account, selectedId, view } = current.current;
      const s = await readSnapshot(account, view === 'invoice' ? selectedId : null);
      if (mine !== generation.current) return false; // a newer refresh superseded this one
      // the detail first, so a new status never shows beside the old status's circuit panel
      const inv = view === 'invoice' ? s.invoices.find((i) => Number(i.id) === selectedId) : undefined;
      const d = inv ? await readDetail(inv) : null;
      if (mine !== generation.current) return false;
      setSnap(s);
      setRpcError('');
      if (d) setDetail(d);
      return true;
    } catch (err) {
      if (mine !== generation.current) return false;
      setRpcError(explain(err));
      return true;
    }
  }, []);

  const refreshPolicy = useCallback(async () => {
    if (!isConfigured()) return;
    try {
      setPolicy(await readPolicy());
    } catch {
      // the snapshot refresh reports RPC trouble; without the policy the owner's credit lines and the circuit
      // explorer cannot show, so keep asking
      setTimeout(refreshPolicy, REFRESH_MS);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [account, selectedId, view]);

  useEffect(() => {
    try {
      sessionStorage.setItem(IN_APP, view === 'home' ? '' : '1');
    } catch {
      /* see resumed() */
    }
  }, [view]);

  useEffect(() => {
    refreshPolicy();
    connectedAccount()
      .then((a) => a && setAccount(a))
      .finally(() => setWalletKnown(true)); // until then the wallet button stays plain, not lit as "connect"

    const tick = () => document.visibilityState === 'visible' && refresh();
    const timer = setInterval(tick, REFRESH_MS);
    window.addEventListener('focus', tick);

    // A payment link's key is held in memory (linkKey) once read: take it out of the address bar and history, so a
    // copied page address or a later visitor of this browser does not carry it.
    const dropKey = () => {
      const { invoiceId, keyFragment } = parseHashFragment();
      if (invoiceId && keyFragment) history.replaceState(null, '', `${location.pathname}${location.search}#inv=${invoiceId}`);
    };
    dropKey();
    const onHash = () => {
      const parsed = parseHashFragment();
      if (!parsed.invoiceId) return;
      setLinkKey(parsed);
      setSelectedId(parsed.invoiceId);
      go('invoice');
      dropKey();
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
  /** Changes page and lands at its top. */
  const go = (v: View) => {
    setMenu(false);
    // A reload follows the address bar, so a payment link's #inv= must not outlive the invoice page.
    if (v !== 'invoice' && location.hash) history.replaceState(null, '', location.pathname + location.search);
    setView(v);
    requestAnimationFrame(() => {
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      document.querySelector<HTMLElement>('main.page')?.focus({ preventScroll: true }); // keyboard and screen reader land on the new page
    });
  };
  const open = (id: number) => {
    if (id !== selectedId) setDetail(null);
    setSelectedId(id);
    history.replaceState(null, '', `${location.pathname}${location.search}#inv=${id}`);
    go('invoice');
  };

  // the scene in view on the landing page, for the index down the right edge
  const home = view === 'home';
  const [scene, setScene] = useState(0);
  const [menu, setMenu] = useState(false); // a phone's page menu, under its top bar
  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menu]);
  const [folded, setFolded] = useState(() => {
    try {
      return localStorage.getItem(FOLDED) === '1';
    } catch {
      return false;
    }
  });
  const fold = () => {
    setFolded(!folded);
    try {
      localStorage.setItem(FOLDED, folded ? '' : '1');
    } catch {
      /* see resumed() */
    }
  };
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
  /** An in-page link that scrolls to its section without touching the hash, which payment links use. */
  const jump = (id: string) => (e: MouseEvent) => {
    e.preventDefault();
    document.getElementById(id)?.scrollIntoView();
  };

  // ------------------------------------------------------------------ writes
  async function connect() {
    if (!injectedProvider()) {
      const text = 'No wallet in this browser. Install OKX Wallet or MetaMask and reload, or on a phone open this page in the OKX app.';
      const page = linkKey.invoiceId && linkKey.keyFragment ? buildDewebInvoiceUrl('', linkKey.invoiceId, linkKey.keyFragment) : location.href;
      setNotice({ tone: 'deny', text, link: { href: okxAppLink(page), label: 'Open in OKX Wallet' } });
      return;
    }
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
      setBusy('Reading the result from the chain');
      // until the new state is on screen, the old status's buttons would offer the same action again; a timer or page
      // change can start a newer read that drops this one, so read until one lands
      for (let i = 0; i < 4 && !(await refresh()); i++);
      setNotice(typeof result === 'string' ? { tone: 'ok', text: result } : result);
      return true;
    } catch (err) {
      setNotice({ tone: 'deny', text: explain(err) });
      refresh();
      return false;
    } finally {
      setBusy(null);
      refreshPolicy(); // owner, adapter, freeze and first deposit all show on the policy page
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
        let delivered = false;
        const receipt = await sendTx(me, call('createInvoice', [f.client, f.face, due, docCommitment, handoff.ref]), stage, () => {
          rememberKey(docCommitment, keyFragment);
          rememberKey(handoff.ref, keyFragment); // by its own file too: a retried registration reuses the commitment
          deliverHandoff(handoff);
          delivered = true;
        }).catch((err) => {
          // Refused in the wallet means nothing was sent, so the file just saved belongs to no invoice.
          if (delivered && handoff.mode === 'file' && rejectedInWallet(err)) {
            throw new Error(`Cancelled in the wallet, so nothing was registered. Delete ${handoff.fileName} from your downloads.`);
          }
          throw err;
        });
        const [created] = parseEventLogs({ abi: TALLY_ABI, eventName: 'InvoiceCreated', logs: receipt.logs });
        const id = Number(created.args.id);
        handoffs.set(id, handoff);
        stage('Reading the new invoice');
        await refresh();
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

    dispute: (id, reason) =>
      run(async (stage, me) => {
        const r = await sendTx(me, call('disputeInvoice', [id, reason]), stage);
        return { tone: 'ok', tx: r.transactionHash, text: `Invoice #${id} is disputed. No advance can be drawn against it.` };
      }),

    cancel: (id) =>
      run(async (stage, me) => {
        const r = await sendTx(me, call('cancelInvoice', [id]), stage);
        return { tone: 'ok', tx: r.transactionHash, text: `Invoice #${id} is cancelled. Its document can be registered again.` };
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
  const txUrl = notice?.tx ? explorerUrl('tx', notice.tx) : null;
  const live = policy?.live !== false;

  /** The wallet button: in full at the sidebar's foot, compact in a phone's top bar. */
  const walletButton = (compact: boolean) =>
    account ? (
      <button class="account" onClick={connect} title={account}>
        {/* the address's own colour, so a switched account is plain at a glance */}
        <span class="avatar" style={{ '--h': parseInt(account.slice(2, 5), 16) % 360 }} />
        <span class="wallet-text">
          <span class="num">{shortAddr(account)}</span>
          {!compact && snap?.wallet && <span class="num quiet">{fmtUsdt(snap.wallet.usdt)} USDT</span>}
        </span>
      </button>
    ) : (
      // plain until the wallet has said whether it is already connected, so it does not flash blue first
      <button class={`connect ${walletKnown ? '' : 'wait'}`} onClick={connect} aria-label="Connect wallet" title={folded && !compact ? 'Connect wallet' : undefined}>
        <PageIcon page="wallet" />
        <span class="wallet-text">{compact ? 'Connect' : 'Connect wallet'}</span>
      </button>
    );

  return (
    <>
      <Board home={home} sheet={snap ? sheetOf(snap) : null} />

      {home ? (
        <>
          <header class="bar">
            <button class="brand" onClick={() => go('home')} aria-label="Tally, home">
              <TallyLogo />
            </button>
            <button class="cta ghost" onClick={() => go('ledger')}>
              Launch app
              <Arrow />
            </button>
          </header>

          <nav class="chapters" aria-label="Scenes on this page">
            {CHAPTERS.map(([id, name], i) => (
              <a key={id} href={`#${id}`} onClick={jump(id)} aria-current={scene === i ? 'step' : undefined}>
                {name}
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
                <button class="cta" onClick={() => go('ledger')}>
                  Launch app
                  <Arrow />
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
              <p>
                The supplier registers the invoice. Its document is encrypted in this browser and only its fingerprint goes on chain; the client gets a payment link that
                carries the key.
              </p>
              <p>
                The client accepts with proof of the same document, or disputes it. The circuit then reads eleven facts about the invoice and the client, and answers: no
                advance, or 70, 80 or 90% of the face value, paid from the vault at once. When the client pays, the vault takes back its advance and fee, and the supplier
                gets the rest.
              </p>
              <h3>
                Runs on <Star />
              </h3>
              <ul class="marks">
                <li>X Layer</li>
                {live && <li>TapeOut</li>}
                <li>USDT</li>
              </ul>
              <button class="more" onClick={() => go('guide')}>
                Read the guide, step by step…
              </button>
            </div>
          </section>

          <section class="scene" id="policy" data-scene>
            <div class="copy at-right">
              <h2>Who sets the rate</h2>
              <p>
                Not a person: the client's record. Paying on time lifts its advance from 70 to 80 to 90%; a late payment lowers it, a default refuses it. The vault owner only
                sets each client's credit line.
              </p>
              <h3>
                Ask it yourself <Star />
              </h3>
              <p>All 2,048 input combinations are open: the same free call the vault makes before every advance.</p>
              <button class="more" onClick={() => go('policy')}>
                Open the credit policy…
              </button>
            </div>
          </section>

          <section class="scene" id="the-vault" data-scene>
            <div class="copy at-right">
              <h2>The vault</h2>
              <p>
                Depositors fund the advances and earn a fee on every one: 1.5% of the face value for an invoice due within 30 days, 2.8% within 60. No more than 85% of the
                vault is out in advances, and deposits pause while an overdue advance is marked down.
              </p>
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
                <div>
                  <dt>Fees to depositors, USDT</dt>
                  <dd>{snap ? fmtUsdt(snap.metrics.yieldDist) : '–'}</dd>
                </div>
                <div>
                  <dt>Invoices registered</dt>
                  <dd>{snap ? String(snap.metrics.invoiceCount) : '–'}</dd>
                </div>
              </dl>
              <button class="more" onClick={() => go('vault')}>
                Deposit or withdraw…
              </button>
            </div>
          </section>
        </>
      ) : (
        <div class={`app ${folded ? 'side-folded' : ''}`}>
          <aside class={`side ${folded ? 'folded' : ''} ${menu ? 'menu-open' : ''}`}>
            <div class="side-head">
              <button class="brand" onClick={() => go('home')} aria-label="Tally, home">
                {/* both drawn: the folded rail shows the mark, a phone always the full logo (styles.css) */}
                <span class="logo-full">
                  <TallyLogo />
                </span>
                <span class="logo-mark">
                  <TallyMark size={30} />
                </span>
              </button>
              {/* a phone's top bar: the wallet, and the button that opens the pages */}
              <div class="bar-end">
                {walletButton(true)}
                <button class="burger" onClick={() => setMenu(!menu)} aria-expanded={menu} aria-controls="app-menu" aria-label={menu ? 'Close the menu' : 'Open the menu'}>
                  <PageIcon page={menu ? 'close' : 'menu'} />
                </button>
              </div>
            </div>
            {/* beside the content on a wide screen; on a phone, the sheet the menu button opens */}
            <div class="side-body" id="app-menu">
              <nav class="side-nav" aria-label="Pages">
                {SIDE_GROUPS.map(([group, items]) => (
                  <div class="side-group" key={group}>
                    <p class="side-label">{group}</p>
                    {items.map(([v, label]) => (
                      <button
                        key={v}
                        onClick={() => go(v)}
                        title={folded ? label : undefined}
                        aria-label={label}
                        aria-current={view === v || (v === 'ledger' && view === 'invoice') ? 'page' : undefined}
                      >
                        <PageIcon page={v} />
                        <span class="side-text">{label}</span>
                        {v === 'ledger' && snap && <span class="num count">{snap.invoices.length}</span>}
                      </button>
                    ))}
                  </div>
                ))}
              </nav>
              {snap && (
                <section class="side-vault" aria-label="The vault right now">
                  <p class="side-label">Vault now</p>
                  <dl>
                    <div>
                      <dt>Liquid</dt>
                      <dd class="num">{fmtUsdt(snap.metrics.availLiq)}</dd>
                    </div>
                    <div>
                      <dt>In advances</dt>
                      <dd class="num">{fmtPct(snap.metrics.utilBps)}</dd>
                    </div>
                  </dl>
                  <div
                    class="meter"
                    role="meter"
                    aria-label="Share of the vault out in advances, against the 85% cap"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Number(snap.metrics.utilBps) / 100}
                  >
                    <i style={{ width: `${Math.min(100, Number(snap.metrics.utilBps) / 100)}%` }} />
                    <b title="New advances stop at 85%" />
                  </div>
                  <dl>
                    <div>
                      <dt>Share price</dt>
                      <dd class="num">{fmtSharePrice(snap.metrics.sharePrice)}</dd>
                    </div>
                  </dl>
                </section>
              )}
              <div class="side-foot">
                <button class="side-fold" onClick={fold} aria-expanded={!folded} aria-label={folded ? 'Expand the sidebar' : 'Collapse the sidebar'} title={folded ? 'Expand the sidebar' : undefined}>
                  <PageIcon page="fold" />
                  <span class="side-text">Collapse</span>
                </button>
                {walletButton(false)}
                {APP_CONFIG.enableFaucet && account && (
                  <button class="tag faucet" disabled={!!busy} onClick={() => actions.faucet()} title="10,000 demo USDT to your wallet">
                    Get demo USDT
                  </button>
                )}
              </div>
            </div>
          </aside>

          <div class="app-main">
            <main class="page" tabIndex={-1}>
              <div class="card">
                {isConfigured() && snap && (
                  <div class="doc-head">
                    <span>
                      <TallyMark />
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
                ) : view === 'guide' ? (
                  <Guide shell={shell} />
                ) : view === 'invoice' ? (
                  <InvoiceView
                    key={`${selectedId ?? 0}:${linkKey.invoiceId === selectedId ? linkKey.keyFragment : ''}`}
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
          </div>
        </div>
      )}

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
              {notice.link && <a href={notice.link.href}>{notice.link.label}</a>}
            </span>
            <button onClick={() => setNotice(null)}>Dismiss</button>
          </div>
        )}
        {rpcError && (
          <div class="note tone-deny banner" role="alert">
            <span>{rpcError}</span>
          </div>
        )}
        {policy && !sameAddr(policy.usdt, APP_CONFIG.usdtToken) && (
          <div class="note tone-deny banner" role="alert">
            <span>
              This page was built for token {shortAddr(APP_CONFIG.usdtToken)}, but the vault takes {shortAddr(policy.usdt)}: payments and deposits would
              fail. Rebuild with VITE_USDT_ADDRESS={policy.usdt}.
            </span>
          </div>
        )}
      </div>

    </>
  );
}

/** The card is set like a document; its header line names what kind, on chain time. */
function docRef(view: View, id: number | null, snap: Snapshot): string {
  if (view === 'invoice') return `Invoice no. ${String(id ?? 0).padStart(6, '0')}`;
  if (view === 'new') return 'New invoice, draft';
  if (view === 'vault') return 'Vault statement';
  if (view === 'policy') return 'Credit policy';
  if (view === 'guide') return 'Guide';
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
  ['start', 'Intro'],
  ['how', 'How it works'],
  ['policy', 'Credit policy'],
  ['the-vault', 'Vault'],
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
