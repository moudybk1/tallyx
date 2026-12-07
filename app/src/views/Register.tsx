import { useEffect, useState } from 'preact/hooks';
import { getAddress, type Address } from 'viem';
import type { Actions, Shell } from '../App';
import { Chevron, Field, HISTORY_SHORT, inputValue } from '../components';
import { fmtDate, fmtUsdt, isAddress40, parseUsdt, sameAddr } from '../lib/format';
import { historyBucket, readClientProfile, type ClientProfile, type Snapshot } from '../lib/tally';
import { APP_CONFIG } from '../lib/config';

// localStorage holds about 5M characters, so the one-browser rehearsal takes a smaller document (base64 adds a third)
const MAX_MB = APP_CONFIG.storageMode === 'local' ? 3 : 10;
const MAX_FILE_BYTES = MAX_MB * 1024 * 1024;
const MIN_FACE = 10_000_000n; // TallyProtocol: TALLY_MIN_FACE_VALUE_10_USDT

export function Register({ shell, snap, onSubmit }: { shell: Shell; snap: Snapshot; onSubmit: Actions['register'] }) {
  const { account, busy } = shell;
  const [file, setFile] = useState<File | null>(null);
  const [client, setClient] = useState('');
  const [faceText, setFaceText] = useState('');
  const [daysText, setDaysText] = useState('30');
  const [tried, setTried] = useState(false);
  const [profile, setProfile] = useState<ClientProfile | 'failed' | null>(null);

  const clientOk = isAddress40(client);
  const face = parseUsdt(faceText);
  const days = /^\d+$/.test(daysText.trim()) ? Number(daysText) : NaN;

  const errors = {
    file: !file ? 'Choose the invoice document.' : file.size > MAX_FILE_BYTES ? `The document is larger than ${MAX_MB} MB.` : file.size === 0 ? 'That file is empty.' : '',
    client: !clientOk ? 'Enter the client’s wallet address: 0x followed by 40 hex characters, copied exactly (its capital letters are a checksum).' : sameAddr(client, account) ? 'The client has to be a different wallet from yours.' : '',
    face: face === null ? 'Enter the amount in USDT, for example 400 or 1250.50.' : face < MIN_FACE ? 'The smallest invoice the vault registers is 10 USDT.' : '',
    days: !Number.isInteger(days) || days < 1 || days > 365 ? 'Enter a whole number of days between 1 and 365.' : '',
  };
  const valid = !errors.file && !errors.client && !errors.face && !errors.days;
  const show = (e: string) => (tried ? e : '');

  // Look the client up as soon as the address is complete, so the supplier sees its credit line before registering.
  useEffect(() => {
    setProfile(null);
    if (!clientOk) return;
    let stale = false;
    readClientProfile(client.trim() as Address)
      .then((p) => !stale && setProfile(p))
      .catch(() => !stale && setProfile('failed'));
    return () => {
      stale = true;
    };
  }, [client]);

  function submit(e: Event) {
    e.preventDefault();
    setTried(true);
    if (!account) return shell.connect();
    if (!valid || !file || face === null) return;
    onSubmit({ file, client: getAddress(client.trim()), face, days });
  }

  const daysOk = !errors.days;
  const tier2 = daysOk && days > 30;
  const lpBps = tier2 ? 280n : 150n;
  const amount = face !== null && face >= MIN_FACE ? face : null;
  const pct = (bps: bigint) => (amount !== null ? fmtUsdt((amount * bps) / 10_000n) : '—');

  return (
    <>
      <button class="back" onClick={() => shell.go('ledger')}>
        <Chevron />
        All invoices
      </button>
      <div class="page-head">
        <h1>
          Register an invoice
        </h1>
      </div>

      <div class="cols">
        <form class="panel strong" onSubmit={submit} noValidate>
          <div class="sec">
            <Field
              id="f-file"
              label="Invoice document"
              error={show(errors.file)}
              hint={`PDF or image, up to ${MAX_MB} MB. It is encrypted in this browser with a fresh AES-256 key before anything leaves your computer.`}
            >
              <input
                id="f-file"
                type="file"
                accept="application/pdf,image/png,image/jpeg"
                aria-invalid={!!show(errors.file)}
                onChange={(e) => setFile((e.currentTarget as HTMLInputElement).files?.[0] ?? null)}
              />
            </Field>

            <Field id="f-client" label="Client wallet" error={show(errors.client)} hint="The wallet that will accept and pay this invoice.">
              <input
                id="f-client"
                type="text"
                class="num"
                value={client}
                onInput={(e) => setClient(inputValue(e))}
                placeholder="0x…"
                autocomplete="off"
                spellcheck={false}
                aria-invalid={!!show(errors.client)}
              />
            </Field>

            <div class="pair" style={{ marginTop: '16px' }}>
              <Field id="f-face" label="Face value" error={show(errors.face)}>
                <div class="with-unit">
                  <input id="f-face" type="text" inputMode="decimal" class="num" value={faceText} onInput={(e) => setFaceText(inputValue(e))} placeholder="400.00" aria-invalid={!!show(errors.face)} />
                  <span>USDT</span>
                </div>
              </Field>
              <Field id="f-days" label="Payment due in" error={show(errors.days)}>
                <div class="with-unit">
                  <input id="f-days" type="text" inputMode="numeric" class="num" value={daysText} onInput={(e) => setDaysText(inputValue(e))} aria-invalid={!!show(errors.days)} />
                  <span>days</span>
                </div>
              </Field>
            </div>
          </div>

          <div class="sec">
            <p class="prose">
              Registering publishes your wallet, the client’s wallet, the amount and the due date. The document itself stays private: the chain only gets a
              commitment to it.
              {APP_CONFIG.storageMode === 'file'
                ? ' Your browser will download the encrypted file to send to the client.'
                : ' This build runs in one-browser rehearsal mode: the encrypted document stays in this browser.'}
            </p>
            <div class="actions">
              <button class="btn primary" type="submit" disabled={!!busy}>
                {account ? 'Encrypt and register' : 'Connect wallet to register'}
              </button>
            </div>
          </div>
        </form>

        <aside class="panel">
          <div class="sec">
            <h2>What it will cost</h2>
            <dl class="rows">
              <dt>Due date</dt>
              <dd>{daysOk ? fmtDate(snap.now + BigInt(days) * 86_400n) : '—'}</dd>
              <dt>Fee to liquidity providers ({tier2 ? '2.8%, over 30 days' : '1.5%, 30 days or less'})</dt>
              <dd class="num">{pct(lpBps)}</dd>
              <dt>Protocol fee (0.5%)</dt>
              <dd class="num">{pct(50n)}</dd>
              <dt class="total">Total cost if you draw an advance</dt>
              <dd class="num total">{pct(lpBps + 50n)}</dd>
            </dl>
            <p class="quiet" style={{ marginTop: '10px', fontSize: '13px' }}>
              Fees apply only when you draw an advance. If you never draw, the client’s payment reaches you in full.
            </p>
            {daysOk && days > 60 && (
              <div class="note tone-wait" style={{ marginTop: '12px' }}>
                The circuit refuses advances on invoices due more than 60 days out. You can register now and draw once the due date is within 60 days.
              </div>
            )}
          </div>

          <div class="sec">
            <h3>What the circuit can advance</h3>
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th class="wrap">Client’s record</th>
                    <th class="r wrap">Advance</th>
                    <th class="r wrap">Back to you at payment</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    ['New, or repaid under ½× this advance', 7_000n],
                    ['Repaid ½–2× this advance on time', 8_000n],
                    ['Repaid 2× or more on time', 9_000n],
                  ].map(([label, bps]) => (
                    <tr key={String(bps)}>
                      <td class="wrap">
                        {label} <small>{Number(bps) / 100}%</small>
                      </td>
                      <td class="r num">{pct(bps as bigint)}</td>
                      <td class="r num">{pct(10_000n - (bps as bigint) - lpBps - 50n)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p class="quiet" style={{ marginTop: '10px', fontSize: '13px' }}>
              The record is USDT the client repaid on time on advanced invoices, measured against this invoice’s 90% advance. A late last
              payment or a large share of the vault lowers the tier by one each. A client that has defaulted gets nothing.
            </p>
          </div>

          <div class="sec">
            <h3>This client on the vault</h3>
            {!clientOk ? (
              <p class="quiet">Enter the client wallet to see its credit line and payment record.</p>
            ) : !profile ? (
              <div class="skeleton" style={{ width: '60%' }} />
            ) : profile === 'failed' ? (
              <p class="quiet">The network did not answer, so this client’s credit line cannot be shown right now.</p>
            ) : profile.creditLimit === 0n ? (
              <div class="note tone-wait">
                This wallet has no credit line. You can register the invoice and be paid through it, but the vault will not advance against this client until the
                vault owner sets a line.
              </div>
            ) : (
              <dl class="rows">
                <dt>Credit line in use</dt>
                <dd class="num">
                  {fmtUsdt(profile.activeExposure)} / {fmtUsdt(profile.creditLimit)}
                </dd>
                <dt>Record</dt>
                <dd>
                  <span class="num">{fmtUsdt(profile.onTimeVolume)} USDT</span>
                  <small>
                    repaid on time
                    {amount !== null && `, ${HISTORY_SHORT[historyBucket(profile.onTimeVolume, (amount * 9_000n) / 10_000n)]} this advance`}
                    {profile.late > 0 && `, ${profile.late} late`}
                    {profile.defaults > 0 && `, ${profile.defaults} default${profile.defaults === 1 ? '' : 's'}`}
                  </small>
                </dd>
              </dl>
            )}
          </div>
        </aside>
      </div>
    </>
  );
}
