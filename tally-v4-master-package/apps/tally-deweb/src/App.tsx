import { useEffect, useState } from 'preact/hooks';
import type { Address } from 'viem';
import { APP_CONFIG, xLayerMainnet } from './lib/config';
import {
  connectXLayerWallet,
  ensureUsdtAllowance,
  ERC20_ABI,
  fmtUsdt,
  isConfiguredContract,
  parseUsdt,
  publicClient,
  TALLY_PROTOCOL_ABI,
} from './lib/xlayer';
import {
  buildDewebInvoiceUrl,
  decryptInvoiceBlob,
  docCommitmentOf,
  encryptInvoiceFile,
  parseHashFragment,
} from './lib/crypto';
import { loadEncryptedBlob, storageLabel, storeEncryptedBlob } from './lib/storage';

const STATUS_LABELS = ['NONE', 'CREATED', 'ACCEPTED', 'FUNDED', 'SETTLED', 'DISPUTED', 'DEFAULTED'];
const VERDICT_META: Record<number, { name: string; bin: string; cls: 'ok' | 'wait' | 'deny' }> = {
  0: { name: 'INVALID_UNKNOWN', bin: '#000', cls: 'wait' },
  1: { name: 'WAIT_CLIENT_ACCEPTANCE', bin: '#001', cls: 'wait' },
  2: { name: 'REJECT_CREDIT_POLICY', bin: '#010', cls: 'deny' },
  3: { name: 'APPROVE_ADVANCE', bin: '#011', cls: 'ok' },
  4: { name: 'REJECT_ALREADY_FUNDED', bin: '#100', cls: 'deny' },
  5: { name: 'REJECT_INSUFFICIENT_LIQ', bin: '#101', cls: 'deny' },
  6: { name: 'REJECT_TENOR_RISK', bin: '#110', cls: 'deny' },
  7: { name: 'HOLD_DISPUTED_OR_OVERDUE', bin: '#111', cls: 'deny' },
};
const TIER_LABEL = ['—', '70%', '80%', '90%'];
const BIT_LABELS = [
  'b0 · Invoice exists (E)',
  'b1 · Not disputed / not overdue (D)',
  'b2 · Not yet funded (F)',
  'b3 · Client accepted with doc proof (A)',
  'b4 · Tenor ≤ 60 days (T)',
  'b5 · Liquidity & 85% util cap at 90% ceiling (L)',
  'b6 · History bucket bit 0 (H0)',
  'b7 · History bucket bit 1 (H1)',
  'b8 · Client has defaulted (K)',
  'b9 · Last settlement was late (Lt)',
  'b10 · Client > 25% of vault (C)',
];
const BUCKET_LABEL = ['0 on-time', '1–2 on-time', '3–9 on-time', '10+ on-time'];

type Metrics = {
  tvl: bigint;
  availLiq: bigint;
  deployed: bigint;
  utilBps: bigint;
  sharePrice: bigint;
  yieldDist: bigint;
  latePenalties: bigint;
  protoFees: bigint;
  badDebt: bigint;
  invoiceCount: bigint;
  overdue: bigint;
  recovered: bigint;
};

const EMPTY_METRICS: Metrics = {
  tvl: 0n,
  availLiq: 0n,
  deployed: 0n,
  utilBps: 0n,
  sharePrice: 1_000_000n,
  yieldDist: 0n,
  latePenalties: 0n,
  protoFees: 0n,
  badDebt: 0n,
  invoiceCount: 0n,
  overdue: 0n,
  recovered: 0n,
};

function errText(err: any): string {
  return err?.shortMessage || err?.message || String(err);
}

export function App() {
  const [tab, setTab] = useState<1 | 2 | 3>(1);
  const [account, setAccount] = useState<Address | null>(null);
  const [walletClient, setWalletClient] = useState<any>(null);
  const [usdtBal, setUsdtBal] = useState<bigint>(0n);
  const [lpShares, setLpShares] = useState<bigint>(0n);
  const [lpAssetVal, setLpAssetVal] = useState<bigint>(0n);
  const [metrics, setMetrics] = useState<Metrics>(EMPTY_METRICS);

  const [invoices, setInvoices] = useState<any[]>([]);
  const [selectedId, setSelectedId] = useState<number>(1);
  const [circuitState, setCircuitState] = useState({
    verdict: 0,
    tier: 0,
    inputBits: 0,
    advanceIfApproved: 0n,
    processor: '',
    circuitId: 0,
    live: false,
  });
  const [clientProfile, setClientProfile] = useState<null | {
    creditLimit: bigint;
    activeExposure: bigint;
    onTimeCount: number;
    lateCount: number;
    defaultCount: number;
    lastWasLate: boolean;
    bucket: number;
  }>(null);

  // Supplier form
  const [clientAddr, setClientAddr] = useState('');
  const [faceValStr, setFaceValStr] = useState('1000');
  const [tenorDays, setTenorDays] = useState('30');
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [generatedLink, setGeneratedLink] = useState('');
  const [generatedRef, setGeneratedRef] = useState('');

  // Client side
  const [keyFragInput, setKeyFragInput] = useState('');
  const [blobFile, setBlobFile] = useState<File | null>(null);
  const [decryptedProof, setDecryptedProof] = useState<{
    sha256: `0x${string}`;
    blobUrl: string;
    fileName: string;
    matchesOnChain: boolean;
  } | null>(null);

  const [lpInput, setLpInput] = useState('1000');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ cls: 'ok' | 'wait' | 'deny'; text: string }>({
    cls: 'wait',
    text: isConfiguredContract()
      ? 'Reading X Layer directly (no backend). Connect OKX Wallet or MetaMask to send transactions.'
      : 'Set VITE_TALLY_PROTOCOL in .env after running DeployXLayer.s.sol.',
  });

  useEffect(() => {
    const parsed = parseHashFragment();
    if (parsed.invoiceId) {
      setSelectedId(parsed.invoiceId);
      setTab(2);
    }
    if (parsed.keyFragment) setKeyFragInput(parsed.keyFragment);
  }, []);

  async function refreshOnChain(activeAccount?: Address | null, focusId?: number) {
    if (!isConfiguredContract()) return;
    try {
      const m = (await publicClient.readContract({
        address: APP_CONFIG.tallyProtocol,
        abi: TALLY_PROTOCOL_ABI,
        functionName: 'getVaultMetrics',
      })) as Metrics;
      setMetrics(m);

      const list = await publicClient.readContract({
        address: APP_CONFIG.tallyProtocol,
        abi: TALLY_PROTOCOL_ABI,
        functionName: 'getInvoicesRange',
        args: [1n, 50n],
      });
      setInvoices([...list]);

      const targetId = focusId ?? selectedId;
      if (targetId > 0 && BigInt(targetId) <= m.invoiceCount) {
        const det = await publicClient.readContract({
          address: APP_CONFIG.tallyProtocol,
          abi: TALLY_PROTOCOL_ABI,
          functionName: 'evaluateInvoiceDetailed',
          args: [BigInt(targetId)],
        });
        setCircuitState({
          verdict: Number(det[0]),
          tier: Number(det[1]),
          inputBits: Number(det[2]),
          advanceIfApproved: det[3],
          processor: det[4],
          circuitId: Number(det[5]),
          live: det[6],
        });
        const inv = list.find((x: any) => Number(x.id) === targetId);
        if (inv) {
          const p = await publicClient.readContract({
            address: APP_CONFIG.tallyProtocol,
            abi: TALLY_PROTOCOL_ABI,
            functionName: 'getClientProfile',
            args: [inv.client],
          });
          setClientProfile({
            creditLimit: p[0],
            activeExposure: p[1],
            onTimeCount: Number(p[2]),
            lateCount: Number(p[3]),
            defaultCount: Number(p[4]),
            lastWasLate: p[5],
            bucket: Number(p[6]),
          });
        }
      }

      const who = activeAccount !== undefined ? activeAccount : account;
      if (who) {
        // sequential reads: the public X Layer RPC rejects bursts of parallel calls
        const bal = await publicClient.readContract({ address: APP_CONFIG.usdtToken, abi: ERC20_ABI, functionName: 'balanceOf', args: [who] });
        const sh = await publicClient.readContract({ address: APP_CONFIG.tallyProtocol, abi: TALLY_PROTOCOL_ABI, functionName: 'shareBalance', args: [who] });
        setUsdtBal(bal);
        setLpShares(sh);
        setLpAssetVal(
          sh > 0n
            ? await publicClient.readContract({ address: APP_CONFIG.tallyProtocol, abi: TALLY_PROTOCOL_ABI, functionName: 'convertToAssets', args: [sh] })
            : 0n
        );
      }
    } catch (err: any) {
      setNotice({ cls: 'deny', text: `RPC read error: ${errText(err)}` });
    }
  }

  useEffect(() => {
    refreshOnChain();
  }, [selectedId]);

  async function send(functionName: any, args: any[], okText: (hash: string) => string, failPrefix = '') {
    if (!walletClient || !account) return onConnect();
    setBusy(true);
    try {
      const hash = await walletClient.writeContract({
        account,
        chain: xLayerMainnet,
        address: APP_CONFIG.tallyProtocol,
        abi: TALLY_PROTOCOL_ABI,
        functionName,
        args,
      });
      await publicClient.waitForTransactionReceipt({ hash });
      setNotice({ cls: 'ok', text: okText(hash) });
      await refreshOnChain();
    } catch (err: any) {
      setNotice({ cls: 'deny', text: `${failPrefix}${errText(err)}` });
    } finally {
      setBusy(false);
    }
  }

  async function onConnect() {
    try {
      const { account: acc, walletClient: wc } = await connectXLayerWallet();
      setAccount(acc);
      setWalletClient(wc);
      setNotice({ cls: 'ok', text: `Wallet connected on X Layer: ${acc}` });
      await refreshOnChain(acc);
    } catch (err: any) {
      setNotice({ cls: 'deny', text: errText(err) || 'Wallet connection failed.' });
    }
  }

  async function onFaucet() {
    if (!walletClient || !account) return onConnect();
    setBusy(true);
    try {
      const hash = await walletClient.writeContract({
        account,
        chain: xLayerMainnet,
        address: APP_CONFIG.usdtToken,
        abi: ERC20_ABI,
        functionName: 'faucet',
        args: [parseUsdt('10000')],
      });
      await publicClient.waitForTransactionReceipt({ hash });
      setNotice({ cls: 'ok', text: `Minted 10,000 demo USDT (tx ${hash.slice(0, 12)}…)` });
      await refreshOnChain();
    } catch (err: any) {
      setNotice({ cls: 'deny', text: errText(err) });
    } finally {
      setBusy(false);
    }
  }

  async function onCreateInvoice() {
    if (!walletClient || !account) return onConnect();
    if (!pdfFile) return setNotice({ cls: 'deny', text: 'Select an invoice PDF first.' });
    if (!/^0x[a-fA-F0-9]{40}$/.test(clientAddr.trim())) {
      return setNotice({ cls: 'deny', text: 'Enter a valid 0x client wallet address.' });
    }
    setBusy(true);
    try {
      setNotice({ cls: 'wait', text: 'Encrypting the PDF in this browser (AES-256-GCM)…' });
      const { blob, docCommitment, keyFragment } = await encryptInvoiceFile(pdfFile);
      const stored = await storeEncryptedBlob(blob);

      const faceAtomic = parseUsdt(faceValStr);
      const dueDate = BigInt(Math.floor(Date.now() / 1000) + Number(tenorDays) * 86400);
      const hash = await walletClient.writeContract({
        account,
        chain: xLayerMainnet,
        address: APP_CONFIG.tallyProtocol,
        abi: TALLY_PROTOCOL_ABI,
        functionName: 'createInvoice',
        args: [clientAddr.trim() as Address, faceAtomic, dueDate, docCommitment, stored.ref],
      });
      await publicClient.waitForTransactionReceipt({ hash });

      const newId = Number(metrics.invoiceCount) + 1;
      setGeneratedLink(buildDewebInvoiceUrl(APP_CONFIG.dewebBaseUrl, newId, keyFragment));
      setGeneratedRef(stored.ref);
      setSelectedId(newId);
      setKeyFragInput(keyFragment);
      setNotice({
        cls: 'ok',
        text:
          stored.mode === 'file'
            ? `Invoice #${newId} registered on X Layer. Send the client BOTH the link below and the downloaded ${stored.ref.replace(':', '-')}.tally.json file.`
            : `Invoice #${newId} registered (local rehearsal mode: only this browser can open the PDF).`,
      });
      await refreshOnChain(account, newId);
    } catch (err: any) {
      setNotice({ cls: 'deny', text: errText(err) });
    } finally {
      setBusy(false);
    }
  }

  async function onRequestAdvance() {
    await send(
      'requestAdvance',
      [BigInt(selectedId)],
      (h) => `CreditPolicyGate approved: ${TIER_LABEL[circuitState.tier] || ''} advance paid (tx ${h.slice(0, 12)}…).`,
      'Circuit said no: '
    );
  }

  async function onDecryptClientPdf() {
    const inv = invoices.find((x) => Number(x.id) === selectedId);
    if (!inv) return setNotice({ cls: 'deny', text: `Invoice #${selectedId} not found on X Layer.` });
    if (!keyFragInput.trim()) return setNotice({ cls: 'deny', text: 'Paste the #k= key from the supplier link.' });
    setBusy(true);
    try {
      const blob = await loadEncryptedBlob(String(inv.storageRef), blobFile);
      const { computedSha256, blobUrl } = await decryptInvoiceBlob(blob, keyFragInput.trim());
      const matchesOnChain = docCommitmentOf(computedSha256).toLowerCase() === String(inv.docCommitment).toLowerCase();
      setDecryptedProof({ sha256: computedSha256, blobUrl, fileName: blob.originalName, matchesOnChain });
      setNotice({
        cls: matchesOnChain ? 'ok' : 'deny',
        text: matchesOnChain
          ? 'PDF decrypted in this browser and matches the commitment on X Layer. You can now accept with the document proof.'
          : 'WARNING: this PDF does not match the invoice registered on X Layer.',
      });
    } catch (err: any) {
      setNotice({ cls: 'deny', text: errText(err) || 'Decryption failed. Check the key.' });
    } finally {
      setBusy(false);
    }
  }

  async function onAcceptInvoice() {
    if (!decryptedProof?.matchesOnChain) {
      return setNotice({ cls: 'deny', text: 'Decrypt and check the PDF first.' });
    }
    await send(
      'acceptInvoice',
      [BigInt(selectedId), decryptedProof.sha256],
      (h) => `Accepted with document proof. Bit b3 is now 1 (tx ${h.slice(0, 12)}…).`
    );
  }

  async function onDisputeInvoice() {
    await send(
      'disputeInvoice',
      [BigInt(selectedId), 'CLIENT_DISPUTED_TERMS'],
      () => `Invoice #${selectedId} disputed: circuit now answers #111 HOLD.`
    );
  }

  async function onSettleInvoice() {
    if (!walletClient || !account) return onConnect();
    const inv = invoices.find((x) => Number(x.id) === selectedId);
    if (!inv) return;
    setBusy(true);
    try {
      await ensureUsdtAllowance(walletClient, account, inv.faceValue);
    } catch (err: any) {
      setBusy(false);
      return setNotice({ cls: 'deny', text: errText(err) });
    }
    setBusy(false);
    await send('settleInvoice', [BigInt(selectedId)], (h) => `Settled. Waterfall paid out (tx ${h.slice(0, 12)}…).`);
  }

  async function onFlagOverdue() {
    await send('flagOverdue', [BigInt(selectedId)], () => `Invoice #${selectedId} flagged overdue: its principal left the share price.`);
  }

  async function onWriteOff() {
    await send('writeOffDefault', [BigInt(selectedId)], () => `Invoice #${selectedId} written off. The client now carries K = 1 in the circuit.`);
  }

  async function onLpDeposit() {
    if (!walletClient || !account) return onConnect();
    const atomic = parseUsdt(lpInput);
    setBusy(true);
    try {
      await ensureUsdtAllowance(walletClient, account, atomic);
    } catch (err: any) {
      setBusy(false);
      return setNotice({ cls: 'deny', text: errText(err) });
    }
    setBusy(false);
    await send('deposit', [atomic], (h) => `Deposited ${lpInput} USDT (tx ${h.slice(0, 12)}…).`);
  }

  async function onLpWithdraw() {
    if (lpShares === 0n) return setNotice({ cls: 'deny', text: 'No vault shares to withdraw.' });
    await send('withdraw', [lpShares], (h) => `Withdrew the full LP position (tx ${h.slice(0, 12)}…).`);
  }

  const vMeta = VERDICT_META[circuitState.verdict] || VERDICT_META[0];
  const selectedInv = invoices.find((x) => Number(x.id) === selectedId);

  return (
    <div>
      <header class="topbar">
        <div class="brand-group">
          <span class="wordmark">TALLY</span>
          <nav class="nav-tabs">
            <button class={`nav-tab ${tab === 1 ? 'active' : ''}`} onClick={() => setTab(1)}>01 · Supplier Desk</button>
            <button class={`nav-tab ${tab === 2 ? 'active' : ''}`} onClick={() => setTab(2)}>02 · Client Pay</button>
            <button class={`nav-tab ${tab === 3 ? 'active' : ''}`} onClick={() => setTab(3)}>03 · LP Vault</button>
          </nav>
        </div>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          {APP_CONFIG.enableFaucet && account && (
            <button class="wallet-btn connected" onClick={onFaucet} disabled={busy}>+ 10k Demo USDT</button>
          )}
          <button class={`wallet-btn ${account ? 'connected' : ''}`} onClick={onConnect}>
            {account ? `${account.slice(0, 6)}...${account.slice(-4)} · ${fmtUsdt(usdtBal)} USDT` : 'Connect Wallet'}
          </button>
        </div>
      </header>

      <section class="kpi-strip">
        <div class="kpi-grid">
          <div class="kpi-cell">
            <div class="kpi-k">Vault assets (overdue excluded)</div>
            <div class="kpi-v">{fmtUsdt(metrics.tvl)} USDT</div>
          </div>
          <div class="kpi-cell">
            <div class="kpi-k">Available liquidity</div>
            <div class="kpi-v">{fmtUsdt(metrics.availLiq)} USDT</div>
          </div>
          <div class="kpi-cell">
            <div class="kpi-k">Share price</div>
            <div class="kpi-v ok">{(Number(metrics.sharePrice) / 1e6).toFixed(6)}</div>
          </div>
          <div class="kpi-cell">
            <div class="kpi-k">LP yield / overdue / bad debt</div>
            <div class="kpi-v">{fmtUsdt(metrics.yieldDist)} / {fmtUsdt(metrics.overdue)} / {fmtUsdt(metrics.badDebt)}</div>
          </div>
        </div>
      </section>

      <main class="workspace">
        <div class="panel">
          {tab === 1 && (
            <div>
              <div class="panel-head">
                <div>
                  <div class="mono-k">ENCRYPTED IN YOUR BROWSER · ADVANCE RATE SET BY A TAPEOUT CIRCUIT</div>
                  <h1 class="panel-title">Supplier Factoring Desk</h1>
                </div>
                <span class="mono-k">SELECTED: INV #{selectedId}</span>
              </div>

              <div class="form-grid">
                <div class="span-2">
                  <label>Invoice PDF (encrypted locally; only ciphertext leaves this browser)</label>
                  <input type="file" accept="application/pdf,*/*" onChange={(e: any) => setPdfFile(e.target.files?.[0] || null)} />
                </div>
                <div>
                  <label>Client wallet (needs a credit line set by the vault owner)</label>
                  <input class="mono" value={clientAddr} onInput={(e: any) => setClientAddr(e.target.value)} placeholder="0x..." />
                </div>
                <div>
                  <label>Face value (USDT)</label>
                  <input class="mono" type="number" value={faceValStr} onInput={(e: any) => setFaceValStr(e.target.value)} />
                </div>
                <div>
                  <label>Tenor (days · ≤30 = 1.5% LP fee · 31–60 = 2.8%)</label>
                  <input class="mono" type="number" value={tenorDays} onInput={(e: any) => setTenorDays(e.target.value)} />
                </div>
                <div>
                  <label>Invoice ID to draw against</label>
                  <input class="mono" type="number" value={selectedId} onInput={(e: any) => setSelectedId(Number(e.target.value))} />
                </div>
              </div>

              <div class="btn-row">
                <button class="btn btn-primary" disabled={busy} onClick={onCreateInvoice}>1. Encrypt PDF &amp; register invoice</button>
                <button class="btn btn-outline" disabled={busy} onClick={onRequestAdvance}>
                  2. Draw advance (circuit says {circuitState.verdict === 3 ? TIER_LABEL[circuitState.tier] : 'no'})
                </button>
              </div>

              {generatedLink && (
                <div class="banner ok">
                  <strong>SEND TO THE CLIENT:</strong> this link{generatedRef.startsWith('file:') ? ' + the downloaded .tally.json file' : ''}<br />
                  <code>{generatedLink}</code>
                </div>
              )}
            </div>
          )}

          {tab === 2 && (
            <div>
              <div class="panel-head">
                <div>
                  <div class="mono-k">DEWEB PAYMENT PAGE · PROOF OF DOCUMENT ACCESS</div>
                  <h1 class="panel-title">Client Review &amp; Settlement</h1>
                </div>
                <span class="mono-k">INV #{selectedId}</span>
              </div>

              <div class="form-grid">
                <div>
                  <label>Invoice ID</label>
                  <input class="mono" type="number" value={selectedId} onInput={(e: any) => setSelectedId(Number(e.target.value))} />
                </div>
                <div>
                  <label>Decryption key (#k= part of the link, never sent anywhere)</label>
                  <input class="mono" value={keyFragInput} onInput={(e: any) => setKeyFragInput(e.target.value)} placeholder="Paste key from supplier link" />
                </div>
                {selectedInv && !String(selectedInv.storageRef).startsWith('local:') && (
                  <div class="span-2">
                    <label>Encrypted invoice file from the supplier (.tally.json)</label>
                    <input type="file" accept=".json,application/json" onChange={(e: any) => setBlobFile(e.target.files?.[0] || null)} />
                  </div>
                )}
              </div>

              <div class="btn-row">
                <button class="btn btn-outline" disabled={busy} onClick={onDecryptClientPdf}>1. Decrypt &amp; check against X Layer</button>
              </div>
              <div class="btn-row">
                <button class="btn btn-primary" disabled={busy || !decryptedProof?.matchesOnChain} onClick={onAcceptInvoice}>2. Accept with document proof</button>
                <button class="btn btn-danger" disabled={busy} onClick={onDisputeInvoice}>Dispute (#111)</button>
              </div>
              <div class="btn-row">
                <button class="btn btn-ok" disabled={busy} onClick={onSettleInvoice}>3. Pay 100% (settle)</button>
              </div>

              {decryptedProof && (
                <div class={`banner ${decryptedProof.matchesOnChain ? 'ok' : 'deny'}`}>
                  <strong>{decryptedProof.matchesOnChain ? 'DOCUMENT MATCHES X LAYER' : 'DOCUMENT MISMATCH'}</strong> · {decryptedProof.fileName} ·{' '}
                  <a href={decryptedProof.blobUrl} target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>Open PDF</a>
                </div>
              )}
            </div>
          )}

          {tab === 3 && (
            <div>
              <div class="panel-head">
                <div>
                  <div class="mono-k">VAULT · 85% UTILIZATION CAP · OVERDUE MARKED DOWN AT ONCE</div>
                  <h1 class="panel-title">Liquidity Provider Vault</h1>
                </div>
                <span class="mono-k">UTIL: {(Number(metrics.utilBps) / 100).toFixed(2)}% / 85.00%</span>
              </div>

              <div class="form-grid">
                <div>
                  <label>Your LP position value</label>
                  <input class="mono" value={`${fmtUsdt(lpAssetVal)} USDT`} readOnly />
                </div>
                <div>
                  <label>Deposit amount (USDT)</label>
                  <input class="mono" type="number" value={lpInput} onInput={(e: any) => setLpInput(e.target.value)} />
                </div>
              </div>

              <div class="btn-row">
                <button class="btn btn-primary" disabled={busy} onClick={onLpDeposit}>Deposit USDT</button>
                <button class="btn btn-outline" disabled={busy} onClick={onLpWithdraw}>Withdraw full position</button>
              </div>
              <div class="btn-row">
                <button class="btn btn-outline" disabled={busy} onClick={onFlagOverdue}>Flag INV #{selectedId} overdue (anyone)</button>
                <button class="btn btn-danger" disabled={busy} onClick={onWriteOff}>Write off INV #{selectedId} (after 30-day grace)</button>
              </div>
            </div>
          )}

          <div class={`banner ${notice.cls}`}>{notice.text}</div>

          {invoices.length > 0 && (
            <table class="inv-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Face value</th>
                  <th>Advance</th>
                  <th>Status</th>
                  <th>Client</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((inv) => (
                  <tr key={String(inv.id)} class={Number(inv.id) === selectedId ? 'selected' : ''} onClick={() => setSelectedId(Number(inv.id))}>
                    <td>#{String(inv.id)}</td>
                    <td>{fmtUsdt(inv.faceValue)} USDT</td>
                    <td>{Number(inv.advanceTier) ? `${TIER_LABEL[Number(inv.advanceTier)]} · ${fmtUsdt(inv.advanceAmount)}` : '—'}</td>
                    <td>{STATUS_LABELS[Number(inv.status)] || 'UNKNOWN'}{inv.overdueMarked ? ' · OVERDUE' : ''}</td>
                    <td>{String(inv.client).slice(0, 6)}...{String(inv.client).slice(-4)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <aside class="circuit-panel">
          <div class="circuit-top">
            <strong>CREDITPOLICYGATE · {circuitState.live ? `CIRCUIT #${circuitState.circuitId}` : 'STAND-IN (NOT TAPED OUT YET)'}</strong>
            <span>BITS {circuitState.inputBits.toString(2).padStart(11, '0')}</span>
          </div>
          <div class={`verdict-band ${vMeta.cls}`}>
            <div class="verdict-row">
              <span>{vMeta.name}</span>
              <span>{vMeta.bin}</span>
            </div>
            <div class="verdict-row">
              <span>ADVANCE TIER</span>
              <span>{circuitState.verdict === 3 ? `${TIER_LABEL[circuitState.tier]} = ${fmtUsdt(circuitState.advanceIfApproved)} USDT` : '—'}</span>
            </div>
          </div>
          <table class="bit-table">
            <tbody>
              {BIT_LABELS.map((lbl, idx) => {
                const bit = (circuitState.inputBits >> idx) & 1;
                return (
                  <tr key={idx}>
                    <td>{lbl}</td>
                    <td class={`bit-flag ${bit ? 'bit-1' : 'bit-0'}`}>[{bit}]</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {selectedInv && (
            <div style={{ padding: '14px 16px', background: '#F7F5F0', fontFamily: 'var(--font-mono)', fontSize: '11px' }}>
              <div><strong>INVOICE #{String(selectedInv.id)}</strong></div>
              <div>LP fee: {fmtUsdt(selectedInv.lpYieldFee)} USDT (tenor tier {Number(selectedInv.pricingTier)})</div>
              <div>Protocol fee: {fmtUsdt(selectedInv.protocolFee)} USDT</div>
              <div>Document: {storageLabel(String(selectedInv.storageRef))}</div>
              {clientProfile && (
                <div style={{ marginTop: '8px' }}>
                  <div><strong>CLIENT RECORD (circuit inputs)</strong></div>
                  <div>History: {clientProfile.onTimeCount} on time ({BUCKET_LABEL[clientProfile.bucket]}), {clientProfile.lateCount} late, {clientProfile.defaultCount} default</div>
                  <div>Last payment late: {clientProfile.lastWasLate ? 'yes' : 'no'}</div>
                  <div>Credit line: {fmtUsdt(clientProfile.activeExposure)} / {fmtUsdt(clientProfile.creditLimit)} USDT used</div>
                </div>
              )}
              {circuitState.live && circuitState.processor && (
                <div style={{ marginTop: '8px' }}>
                  <a href={`${APP_CONFIG.explorerBaseUrl}/address/${circuitState.processor}`} target="_blank" rel="noreferrer">Processor on explorer</a>
                </div>
              )}
            </div>
          )}
        </aside>
      </main>
    </div>
  );
}
