import { useEffect, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { Hex } from 'viem';
import type { Actions, Shell } from '../App';
import { Addr, BitStrip, BitTable, Chevron, Field, inputValue, invoiceState, State, TIER_PCT, useBoot, VerdictBand, verdictTone } from '../components';
import { APP_CONFIG, chain, explorerUrl } from '../lib/config';
import { buildDewebInvoiceUrl, decryptInvoiceBlob, docCommitmentOf } from '../lib/crypto';
import { daysLate, fmtDate, fmtUsdt, plural, relativeDue, sameAddr } from '../lib/format';
import { deliverHandoff, loadEncryptedBlob, needsFile, recallKey, storageLabel, type Handoff } from '../lib/storage';
import { ST, type Detail, type Invoice, type Policy, type Snapshot } from '../lib/tally';

const GRACE_SECONDS = 30n * 86_400n; // TallyProtocol.DEFAULT_GRACE_PERIOD

type Proof = { sha256: Hex; url: string; name: string; canOpenInline: boolean; matches: boolean };

type Props = {
  shell: Shell;
  snap: Snapshot;
  invoice: Invoice | undefined;
  invoiceId: number | null;
  detail: Detail | null;
  policy: Policy | null;
  linkKey: string;
  handoff: Handoff | undefined;
  actions: Actions;
};

export function InvoiceView(p: Props) {
  const { shell, snap, invoice: inv, detail, actions } = p;
  const [proof, setProof] = useState<Proof | null>(null);
  // the decrypted document stays in memory until its blob: URL is released
  useEffect(() => () => proof && URL.revokeObjectURL(proof.url), [proof]);

  if (!inv) {
    return (
      <>
        <BackLink shell={shell} />
        <div class="panel">
          <div class="empty">
            <h2>Invoice #{p.invoiceId} is not on this vault</h2>
            <p class="prose">
              The vault has {String(snap.metrics.invoiceCount)} invoice{snap.metrics.invoiceCount === 1n ? '' : 's'}. Check that the link is complete and
              was made for this vault.
            </p>
            <button class="btn" onClick={() => shell.go('ledger')}>
              See all invoices
            </button>
          </div>
        </div>
      </>
    );
  }

  const { account, busy } = shell;
  const isSupplier = sameAddr(account, inv.supplier);
  const isClient = sameAddr(account, inv.client);
  const pastDue = snap.now > inv.dueDate;
  const open = inv.status === ST.CREATED || inv.status === ST.ACCEPTED || inv.status === ST.FUNDED;
  const awaitingClient = inv.status === ST.CREATED && !pastDue;

  return (
    <>
      <BackLink shell={shell} />
      <div class="page-head">
        <div>
          <h1>
            Invoice #{String(inv.id)}
          </h1>
          <p class="sub">
            <State {...invoiceState(inv, snap.now)} />
            <span class="quiet">
              {' '}
              · due {fmtDate(inv.dueDate)}
              {open && `, ${relativeDue(inv.dueDate, snap.now)}`}
            </span>
          </p>
        </div>
        <div class="kv-big">
          <span class="num">
            {fmtUsdt(inv.faceValue)} <small>USDT face value</small>
          </span>
        </div>
      </div>

      {/* DOM order is action, circuit, money: in one column the circuit's answer stays next to the action it gates. */}
      <div class="cols invoice">
          <div class="panel strong">
            <div class="sec">
              <NextStep {...p} inv={inv} isSupplier={isSupplier} isClient={isClient} pastDue={pastDue} proof={proof} />
            </div>

            {inv.status === ST.FUNDED && pastDue && (
              <div class="sec">
                <h3>Keeper actions, open to any wallet</h3>
                {inv.overdueMarked ? (
                  <p class="prose">This invoice is flagged overdue: its {fmtUsdt(inv.advanceAmount)} USDT principal is left out of the share price until it is paid.</p>
                ) : (
                  <p class="prose">
                    Flagging removes the {fmtUsdt(inv.advanceAmount)} USDT principal from the share price at once, so nobody can leave the vault at a
                    stale price.
                  </p>
                )}
                <p class="prose">
                  {snap.now > inv.dueDate + GRACE_SECONDS
                    ? 'The 30-day grace period has ended. Writing the invoice off books the loss and makes the circuit refuse this client from now on.'
                    : `It can be written off after ${fmtDate(inv.dueDate + GRACE_SECONDS)}, when the 30-day grace period ends.`}
                </p>
                <div class="actions">
                  {!inv.overdueMarked && (
                    <button class="btn" disabled={!!busy} onClick={() => (account ? actions.flagOverdue(inv.id) : shell.connect())}>
                      Flag overdue
                    </button>
                  )}
                  {snap.now > inv.dueDate + GRACE_SECONDS && (
                    <button class="btn danger" disabled={!!busy} onClick={() => (account ? actions.writeOff(inv.id) : shell.connect())}>
                      Write off as default
                    </button>
                  )}
                </div>
              </div>
            )}

            {isSupplier && awaitingClient && <ShareBox inv={inv} handoff={p.handoff} />}

            {awaitingClient && !isSupplier ? (
              <>
                <div class="sec">
                  <h3>Check the document</h3>
                  <DocumentCheck inv={inv} initialKey={p.linkKey} proof={proof} onProof={setProof} />
                </div>
                {isClient && (
                  <div class="sec">
                    <div class="actions" style={{ marginTop: 0 }}>
                      <button class="btn primary" disabled={!!busy || !proof?.matches} onClick={() => proof && actions.accept(inv.id, proof.sha256)}>
                        Accept {fmtUsdt(inv.faceValue)} USDT, due {fmtDate(inv.dueDate)}
                      </button>
                      {!proof?.matches && <span class="quiet">Accepting unlocks once the document matches.</span>}
                      <DisputeButton id={inv.id} busy={!!busy} actions={actions} />
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div class="sec">
                <details>
                  <summary>Open the encrypted document</summary>
                  <DocumentCheck inv={inv} initialKey={p.linkKey || recallKey(inv.storageRef) || recallKey(inv.docCommitment) || ''} proof={proof} onProof={setProof} />
                </details>
              </div>
            )}
          </div>

          <aside class="panel strong rail" aria-label="Credit-policy circuit">
            <CircuitRail inv={inv} detail={detail} policy={p.policy} open={open} shell={shell} />
          </aside>

          <div class="panel below">
            {inv.status !== ST.DISPUTED && inv.status !== ST.CANCELLED && (
              <div class="sec">
                <h2>Where the money goes</h2>
                <Money inv={inv} detail={detail} />
              </div>
            )}
            <div class="sec">
              <h2>Terms on chain</h2>
              <dl class="rows">
                <dt>Supplier</dt>
                <dd>
                  <Addr value={inv.supplier} account={account} />
                </dd>
                <dt>Client</dt>
                <dd>
                  <Addr value={inv.client} account={account} />
                </dd>
                <dt>Registered</dt>
                <dd>{fmtDate(inv.createdAt)}</dd>
                <dt>Due</dt>
                <dd>{fmtDate(inv.dueDate)}</dd>
                {inv.fundedAt > 0n && (
                  <>
                    <dt>Advanced</dt>
                    <dd>{fmtDate(inv.fundedAt)}</dd>
                  </>
                )}
                {inv.settledAt > 0n && (
                  <>
                    <dt>Paid</dt>
                    <dd>{fmtDate(inv.settledAt)}</dd>
                  </>
                )}
                <dt>Document</dt>
                <dd>{storageLabel(inv.storageRef)}</dd>
                <dt>Document commitment</dt>
                <dd class="num" title={inv.docCommitment}>
                  {inv.docCommitment.slice(0, 14)}…{inv.docCommitment.slice(-8)}
                  <small>keccak256 of the document’s SHA-256. The SHA-256 itself is only revealed by the client on acceptance.</small>
                </dd>
              </dl>
            </div>
          </div>
      </div>
    </>
  );
}

function BackLink({ shell }: { shell: Shell }) {
  return (
    <button class="back" onClick={() => shell.go('ledger')}>
      <Chevron />
      All invoices
    </button>
  );
}

// ---------------------------------------------------------------------------------------------- next step
function NextStep(p: Props & { inv: Invoice; isSupplier: boolean; isClient: boolean; pastDue: boolean; proof: Proof | null }) {
  const { inv, shell, snap, detail, actions, isSupplier, isClient, pastDue, proof } = p;
  const { account, busy } = shell;
  const face = fmtUsdt(inv.faceValue);
  const payButton = (label = `Pay ${face} USDT`) => (
    <button class="btn primary" disabled={!!busy} onClick={() => actions.pay(inv)}>
      {label}
    </button>
  );
  const cancelButton = isSupplier && <CancelButton id={inv.id} busy={!!busy} actions={actions} />;
  const step = (title: string, body: ComponentChildren, buttons?: ComponentChildren) => (
    <>
      <h2>{title}</h2>
      {typeof body === 'string' ? <p class="prose">{body}</p> : body}
      {buttons && <div class="actions">{buttons}</div>}
      {!account && (inv.status === ST.CREATED || inv.status === ST.ACCEPTED || inv.status === ST.FUNDED || inv.status === ST.DEFAULTED) && (
        <div class="actions">
          <button class="btn" onClick={shell.connect}>
            Connect the supplier or client wallet to act
          </button>
        </div>
      )}
      {account && !isSupplier && !isClient && <p class="prose quiet">The connected wallet is neither the supplier nor the client of this invoice.</p>}
    </>
  );

  switch (inv.status) {
    case ST.CREATED:
      if (pastDue) {
        return step(
          'Expired before the client accepted',
          `The due date passed without an acceptance, so this invoice can no longer be accepted or advanced.${isSupplier ? ' Cancel it to register the same document again.' : ''}`,
          cancelButton,
        );
      }
      if (isSupplier) {
        return step(
          'Waiting for the client to accept',
          'Send the client the payment link and the encrypted file below. Once they accept with proof of the document, the circuit can price your advance. Until then you can cancel it, for example to fix the amount.',
          cancelButton,
        );
      }
      if (isClient) {
        return step(
          'Review the document, then accept or dispute',
          'Decrypt the invoice below. Accepting publishes the document’s SHA-256, which only someone holding the decrypted file can produce, and commits you to pay at maturity.',
        );
      }
      return step('Waiting for the client to accept', 'Only the client wallet named on the invoice can accept it. Anyone holding the link and file can check the document below.');

    case ST.ACCEPTED:
      if (isSupplier) return <SupplierDraw {...p} />;
      if (isClient) {
        return step(
          pastDue ? 'Payment is past due' : `Accepted. Payment is due ${fmtDate(inv.dueDate)}`,
          'You can pay now or at maturity. If the supplier draws an advance first, your payment repays the vault and the rest goes to the supplier.',
          <>
            {payButton()}
            <DisputeButton id={inv.id} busy={!!busy} actions={actions} />
          </>,
        );
      }
      return step('Accepted by the client', 'The supplier can now ask the circuit for an advance.');

    case ST.FUNDED: {
      const late = daysLate(inv.dueDate, snap.now);
      if (isClient) {
        return step(
          late ? `Payment is ${late} day${late === 1 ? '' : 's'} late` : `Payment is due ${fmtDate(inv.dueDate)}`,
          late
            ? 'The vault advanced this invoice to the supplier. A late payment is recorded against your wallet and lowers the advance your suppliers get next time.'
            : 'The vault advanced this invoice to the supplier. Your payment repays the vault and releases the rest to the supplier. Paying on time builds the record that raises your suppliers’ advance rate.',
          payButton(),
        );
      }
      if (isSupplier) {
        const payout = detail?.settlement?.supplierPayout;
        return step(
          `Advance drawn: ${fmtUsdt(inv.advanceAmount)} USDT`,
          <p class="prose">
            Paid to your wallet on {fmtDate(inv.fundedAt)}.{' '}
            {payout !== undefined &&
              (late
                ? `The client is ${late} day${late === 1 ? '' : 's'} late. If it paid today you would receive ${fmtUsdt(payout)} USDT of your reserve, after the late penalty.`
                : `When the client pays, you receive the rest of your reserve: ${fmtUsdt(payout)} USDT.`)}
          </p>,
        );
      }
      return step(late ? 'Advanced, and now past due' : 'Advanced by the vault', `The vault paid the supplier ${fmtUsdt(inv.advanceAmount)} USDT. The client pays the full ${face} USDT at maturity.`);
    }

    case ST.SETTLED:
      return step(
        `Paid on ${fmtDate(inv.settledAt)}`,
        inv.advanceTier
          ? `The client paid the full ${face} USDT against an invoice the vault had advanced.`
          : 'The client paid the supplier in full. No advance was drawn, so no fees applied and it does not count toward the client’s record.',
      );

    case ST.DISPUTED:
      return step(
        'Disputed by the client',
        <>
          {detail?.disputeReason && <p class="prose">The client’s reason: “{detail.disputeReason}”</p>}
          <p class="prose">
            A disputed invoice cannot be advanced or paid through the vault. The supplier and client settle it between themselves
            {isSupplier ? '; you can cancel it to register a corrected document.' : '.'}
          </p>
        </>,
        cancelButton,
      );

    case ST.CANCELLED:
      return step('Cancelled by the supplier', 'The supplier withdrew this invoice before the client accepted it. Nothing is owed through it, and its document can be registered again.');

    case ST.DEFAULTED:
      return step(
        'Written off as a default',
        `The vault booked a loss of ${fmtUsdt(inv.advanceAmount)} USDT. The debt can still be paid: the full ${face} USDT then goes to the vault’s liquidity providers as a recovery.`,
        isClient && payButton(`Pay ${face} USDT as recovery`),
      );

    default:
      return null;
  }
}

function SupplierDraw({ inv, detail, snap, shell, actions }: Props & { inv: Invoice }) {
  if (!detail) {
    return (
      <>
        <h2>Asking the circuit</h2>
        <div class="skeleton" style={{ width: '60%' }} />
      </>
    );
  }
  const { verdict, tier, advanceIfApproved: advance, profile, bits } = detail;
  if (verdict === 3) {
    const room = profile.creditLimit > profile.activeExposure ? profile.creditLimit - profile.activeExposure : 0n;
    if (advance > room) {
      return (
        <>
          <h2>Approved by the circuit, but over the client’s credit line</h2>
          <p class="prose">
            {profile.creditLimit === 0n
              ? 'The vault owner has not given this client a credit line. The vault advances nothing against a wallet without one, so a supplier cannot invoice a wallet it controls.'
              : `This advance needs ${fmtUsdt(advance)} USDT of credit; the client has ${fmtUsdt(room)} USDT left of its ${fmtUsdt(profile.creditLimit)} USDT line.`}
          </p>
        </>
      );
    }
    return (
      <>
        <h2>Draw your advance</h2>
        <p class="prose">
          The circuit approves tier {tier}: {TIER_PCT[tier]}% of face value, paid to your wallet now. The rest, less the fees below, returns to you when the
          client pays.
        </p>
        <div class="actions">
          <button class="btn primary" disabled={!!shell.busy} onClick={() => actions.draw(inv.id)}>
            Draw {fmtUsdt(advance)} USDT
          </button>
        </div>
      </>
    );
  }
  // Words for a 010. The verdict itself is the circuit's; this only names which of its inputs caused it.
  const bucket = (bits >> 6) & 3;
  const lowered = [
    (bits >> 9) & 1 ? 'its last payment was late' : '',
    (bits >> 10) & 1 && bucket !== 3 ? 'this invoice would put it above 25% of the vault' : '',
  ].filter(Boolean);
  const why: Record<number, string> = {
    2:
      (bits >> 8) & 1
        ? 'The credit policy refuses this client because it has defaulted before.'
        : `The credit policy starts this client at tier ${bucket === 0 ? 1 : bucket === 1 ? 2 : 3} and lowers it ${lowered.length === 2 ? 'two tiers' : 'one tier'} because ${lowered.join(' and ')}. That leaves nothing to advance.`,
    5: `The vault cannot cover a 90% advance on this invoice inside its 85% utilization cap. It holds ${fmtUsdt(snap.metrics.availLiq)} USDT liquid right now.`,
    6: 'The due date is more than 60 days away. The circuit approves once it is within 60 days.',
    7: 'The invoice is past its due date, so the circuit holds it.',
  };
  return (
    <>
      <h2>No advance right now</h2>
      <p class="prose">{why[verdict] ?? 'The circuit does not approve an advance for this invoice.'}</p>
      <p class="prose">The client can still pay you directly through this page, in full and without fees.</p>
    </>
  );
}

// ---------------------------------------------------------------------------------------------- two-step buttons
// Both actions are final, so each asks once more in place (a native confirm() can be blocked in a sandboxed frame).
const REASON_BYTES = 280; // TallyProtocol.MAX_REASON_BYTES

function DisputeButton({ id, busy, actions }: { id: bigint; busy: boolean; actions: Actions }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const tooLong = new TextEncoder().encode(reason.trim()).length > REASON_BYTES;
  if (!open) {
    return (
      <button class="btn danger" disabled={busy} onClick={() => setOpen(true)}>
        Dispute
      </button>
    );
  }
  return (
    <div style={{ flexBasis: '100%' }}>
      <Field id={`reason-${id}`} label="Why are you disputing it?" hint="Optional. It is public on chain, so the supplier can read it." error={tooLong ? `Keep it under ${REASON_BYTES} bytes.` : ''}>
        <input id={`reason-${id}`} type="text" autoFocus value={reason} onInput={(e) => setReason(inputValue(e))} placeholder="For example: wrong amount" />
      </Field>
      <div class="actions">
        <button class="btn danger" disabled={busy || tooLong} onClick={() => actions.dispute(id, reason.trim())}>
          Dispute invoice #{String(id)}
        </button>
        <button class="btn" onClick={() => setOpen(false)}>
          Keep it
        </button>
      </div>
    </div>
  );
}

function CancelButton({ id, busy, actions }: { id: bigint; busy: boolean; actions: Actions }) {
  const [sure, setSure] = useState(false);
  return sure ? (
    <>
      <button class="btn danger" disabled={busy} autoFocus onClick={() => actions.cancel(id)}>
        Yes, cancel invoice #{String(id)}
      </button>
      <button class="btn" onClick={() => setSure(false)}>
        Keep it
      </button>
    </>
  ) : (
    <button class="btn" disabled={busy} onClick={() => setSure(true)}>
      Cancel invoice
    </button>
  );
}

// ---------------------------------------------------------------------------------------------- share (supplier)
function ShareBox({ inv, handoff }: { inv: Invoice; handoff: Handoff | undefined }) {
  const [copied, setCopied] = useState(false);
  const key = recallKey(inv.storageRef) ?? recallKey(inv.docCommitment);
  const link = key ? buildDewebInvoiceUrl(APP_CONFIG.dewebBaseUrl, inv.id, key) : '';
  const file = needsFile(inv.storageRef);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      const input = document.getElementById('share-link') as HTMLInputElement;
      input.select(); // selected either way, so a blocked copy leaves the link ready for the user's own copy
      if (!document.execCommand('copy')) return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2_000);
  }

  return (
    <div class="sec inset">
      <h3>Send to the client</h3>
      {!link ? (
        <p class="prose">
          The payment link holds the document key, and this browser does not have it. Open this page in the browser you registered the invoice with, or use
          the link you saved then.
        </p>
      ) : (
        <>
          <Field id="share-link" label={file ? '1. The payment link' : 'The payment link'} hint="The part after #k= is the document key. It is never sent to a server; treat the link like the document itself.">
            <div class="copyline">
              <input id="share-link" type="text" readOnly value={link} onFocus={(e) => (e.currentTarget as HTMLInputElement).select()} />
              <button class="btn" onClick={copy}>
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          </Field>
          {file ? (
            <div class="field">
              <span class="label">2. The encrypted file</span>
              <span class="hint">
                {handoff ? (
                  <>
                    <span class="num">{handoff.fileName}</span> was saved to your downloads when you registered.
                  </>
                ) : (
                  'The .tally.json file saved to your downloads when you registered this invoice. If you cannot find it (some in-app browsers do not save downloads), cancel this invoice and register the document again.'
                )}{' '}
                It is ciphertext: safe to send by email or chat.
              </span>
              {handoff && (
                <div>
                  <button class="btn small" onClick={() => deliverHandoff(handoff)}>
                    Download it again
                  </button>
                </div>
              )}
            </div>
          ) : (
            <p class="prose" style={{ marginTop: '12px' }}>
              One-browser rehearsal mode: the encrypted document is stored in this browser only, so the link works here and nowhere else.
            </p>
          )}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------- document check
function DocumentCheck({ inv, initialKey, proof, onProof }: { inv: Invoice; initialKey: string; proof: Proof | null; onProof: (p: Proof | null) => void }) {
  const [key, setKey] = useState(initialKey);
  const [file, setFile] = useState<File | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const wantsFile = needsFile(inv.storageRef);

  async function decrypt() {
    setError('');
    onProof(null);
    if (!key.trim()) return setError('Paste the document key: the part of the payment link after #k=.');
    setWorking(true);
    try {
      const blob = await loadEncryptedBlob(inv.storageRef, file);
      let opened;
      try {
        opened = await decryptInvoiceBlob(blob, key);
      } catch {
        throw new Error('This key does not open this file. Check that the whole payment link was copied.');
      }
      onProof({
        sha256: opened.computedSha256,
        url: opened.blobUrl,
        // the app names the file from its checked type: a supplier cannot make "invoice.pdf.exe" look like a match
        name: `invoice-${inv.id}.${({ 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg' } as Record<string, string>)[blob.originalMime] ?? 'bin'}`,
        canOpenInline: opened.canOpenInline,
        matches: docCommitmentOf(opened.computedSha256).toLowerCase() === inv.docCommitment.toLowerCase(),
      });
    } catch (err: any) {
      setError(err?.message || 'The document could not be opened.');
    } finally {
      setWorking(false);
    }
  }

  return (
    <>
      <div class={wantsFile ? 'pair' : ''}>
        {wantsFile && (
          <Field id="doc-file" label="Encrypted file" hint="The .tally.json file. It is read in this browser and never uploaded.">
            <input id="doc-file" type="file" accept=".json,application/json" onChange={(e) => setFile((e.currentTarget as HTMLInputElement).files?.[0] ?? null)} />
          </Field>
        )}
        <Field id="doc-key" label="Document key" hint="Filled in from the payment link. It stays in this browser.">
          <input id="doc-key" type="text" class="num" value={key} onInput={(e) => setKey(inputValue(e))} placeholder="From the link, after #k=" autocomplete="off" spellcheck={false} />
        </Field>
      </div>
      <div class="actions">
        <button class="btn" onClick={decrypt} disabled={working}>
          {working ? 'Decrypting…' : 'Decrypt and compare with the chain'}
        </button>
      </div>
      {error && (
        <div class="note tone-deny" style={{ marginTop: '14px' }} role="alert">
          {error}
        </div>
      )}
      {proof && (
        <div class={`note tone-${proof.matches ? 'ok' : 'deny'}`} style={{ marginTop: '14px' }} role="status">
          <strong>{proof.matches ? 'This document matches the invoice registered on chain.' : 'This document is not the one registered for this invoice. Do not accept.'}</strong>{' '}
          {proof.canOpenInline && (
            <>
              <a href={proof.url} target="_blank" rel="noreferrer">
                Open {proof.name}
              </a>{' '}
              or{' '}
            </>
          )}
          <a href={proof.url} download={proof.name}>
            {proof.canOpenInline ? 'save a copy' : `Save ${proof.name}`}
          </a>
          .
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------------------------- money
function Money({ inv, detail }: { inv: Invoice; detail: Detail | null }) {
  const feePct = inv.pricingTier === 1 ? '1.5%' : '2.8%';
  const tenor = inv.pricingTier === 1 ? '30 days or less' : 'over 30 days';
  const line = (label: ComponentChildren, amount: bigint, cls = '') => (
    <>
      <dt class={cls}>{label}</dt>
      <dd class={`num ${cls}`}>{fmtUsdt(amount)}</dd>
    </>
  );

  if (inv.advanceTier && inv.status === ST.SETTLED) {
    return (
      <>
        <dl class="rows">
          {line(`Advance the supplier had drawn (tier ${inv.advanceTier}, ${TIER_PCT[inv.advanceTier]}%)`, inv.advanceAmount)}
          {line('Client paid', inv.faceValue, 'total')}
        </dl>
        <p class="prose quiet" style={{ marginTop: '10px', fontSize: '13px' }}>
          From a regular payment the vault keeps its {fmtUsdt(inv.lpYieldFee)} USDT fee plus any late penalty, {fmtUsdt(inv.protocolFee)} USDT goes to the protocol and
          the supplier gets the rest of its reserve. A payment made after a write-off goes to liquidity providers in full.
        </p>
      </>
    );
  }
  if (inv.status === ST.DEFAULTED) {
    return (
      <dl class="rows">
        {line(`Advance written off as a loss (tier ${inv.advanceTier}, ${TIER_PCT[inv.advanceTier]}%)`, inv.advanceAmount)}
        {line('Still owed by the client, all of it to liquidity providers', inv.faceValue, 'total')}
      </dl>
    );
  }
  if (inv.advanceTier) {
    const s = detail?.settlement;
    const penalty = s?.latePenalty ?? 0n;
    const reserve = s ? s.supplierPayout : inv.faceValue - inv.advanceAmount - inv.lpYieldFee - inv.protocolFee;
    return (
      <dl class="rows">
        {line(`Advance to the supplier (tier ${inv.advanceTier}, ${TIER_PCT[inv.advanceTier]}%)`, inv.advanceAmount)}
        {line(`Fee to liquidity providers (${feePct}, ${tenor})`, inv.lpYieldFee)}
        {line('Protocol fee (0.5%)', inv.protocolFee)}
        {penalty > 0n && line(`Late penalty to liquidity providers (0.2% a day, ${plural(Number(s!.daysLate), 'day')})`, penalty)}
        {inv.status === ST.FUNDED && line(penalty > 0n ? 'Reserve back to the supplier, if paid today' : 'Reserve back to the supplier at payment', reserve)}
        {line('Client pays', inv.faceValue, 'total')}
      </dl>
    );
  }
  if (inv.status === ST.SETTLED) {
    return <dl class="rows">{line('Client paid the supplier directly, no fees', inv.faceValue, 'total')}</dl>;
  }
  const approved = detail?.verdict === 3;
  return (
    <>
      <dl class="rows">
        {approved ? (
          line(`Advance to the supplier if drawn now (tier ${detail.tier}, ${TIER_PCT[detail.tier]}%)`, detail.advanceIfApproved)
        ) : (
          <>
            <dt>Advance to the supplier</dt>
            <dd>Set by the circuit</dd>
          </>
        )}
        {line(`Fee to liquidity providers (${feePct}, ${tenor})`, inv.lpYieldFee)}
        {line('Protocol fee (0.5%)', inv.protocolFee)}
        {approved && line('Reserve back to the supplier at payment', inv.faceValue - detail.advanceIfApproved - inv.lpYieldFee - inv.protocolFee)}
        {line('Client pays', inv.faceValue, 'total')}
      </dl>
      <p class="prose quiet" style={{ marginTop: '10px', fontSize: '13px' }}>
        Fees apply only if an advance is drawn. Otherwise the client’s payment goes to the supplier in full.
      </p>
    </>
  );
}

// ---------------------------------------------------------------------------------------------- circuit rail
function CircuitRail({ inv, detail, policy, open, shell }: { inv: Invoice; detail: Detail | null; policy: Policy | null; open: boolean; shell: Shell }) {
  const processorUrl = policy?.live ? explorerUrl('address', policy.processor) : null;
  // Once advanced, only E and D still say something about this invoice: the other inputs describe a second draw.
  const neutral = inv.status === ST.FUNDED ? [2, 3, 4, 5, 8, 9, 10] : [];
  return (
    <>
      <div class="sec">
        <h2>Credit-policy circuit</h2>
        {policy &&
          (policy.live ? (
            <p class="stone" style={{ fontSize: '13px' }}>
              Evaluated on {chain.name} by TapeOut circuit <span class="num">#{String(policy.circuitId)}</span>
              {processorUrl && (
                <>
                  {' '}
                  (
                  <a href={processorUrl} target="_blank" rel="noreferrer">
                    processor
                  </a>
                  )
                </>
              )}
              : 94 NAND gates, 11 inputs.
            </p>
          ) : (
            <div class="note tone-wait">Stand-in contract with the same rules. The decision is not coming from a TapeOut circuit yet.</div>
          ))}

        {!open ? (
          <p class="prose" style={{ marginTop: '12px' }}>
            This invoice is closed, so the circuit is no longer consulted for it.
          </p>
        ) : !detail ? (
          <div style={{ marginTop: '14px' }}>
            <div class="skeleton" style={{ height: '58px' }} />
            <div class="skeleton" style={{ marginTop: '12px', width: '70%' }} />
          </div>
        ) : (
          <Readout detail={detail} status={inv.status} neutral={neutral} />
        )}
      </div>

      <div class="sec">
        <h3>The client’s record on this vault</h3>
        {!detail ? (
          <div class="skeleton" style={{ width: '55%' }} />
        ) : (
          <dl class="rows">
            <dt>Advanced invoices paid on time</dt>
            <dd class="num">
              {detail.profile.onTime}
              <small>{fmtUsdt(detail.profile.onTimeVolume)} USDT of advances repaid on time: what the circuit measures</small>
            </dd>
            <dt>Paid late</dt>
            <dd class="num">{detail.profile.late}</dd>
            <dt>Defaults</dt>
            <dd class="num">{detail.profile.defaults}</dd>
            <dt>Credit line in use</dt>
            <dd class="num">
              {fmtUsdt(detail.profile.activeExposure)} / {fmtUsdt(detail.profile.creditLimit)}
              {detail.profile.creditLimit === 0n && <small>No credit line set by the vault owner</small>}
            </dd>
          </dl>
        )}
        <div class="actions">
          <button class="btn small" onClick={() => shell.go('policy')}>
            How the circuit scores a client
          </button>
        </div>
      </div>
    </>
  );
}

/** The circuit's answer as it arrives: the eleven input bits light one by one, then the verdict powers on. */
function Readout({ detail, status, neutral }: { detail: Detail; status: number; neutral: number[] }) {
  const boot = useBoot();
  return (
    <div style={{ marginTop: '14px' }}>
      <VerdictBand verdict={detail.verdict} tier={detail.tier} advance={detail.advanceIfApproved} tone={verdictTone(detail.verdict, status)} after={boot} />
      <BitStrip bits={detail.bits} neutral={neutral} boot={boot} />
      <BitTable bits={detail.bits} neutral={neutral} />
    </div>
  );
}
