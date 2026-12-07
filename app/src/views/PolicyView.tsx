import { useEffect, useState } from 'preact/hooks';
import { getAddress, type Address } from 'viem';
import type { Actions, Shell } from '../App';
import { Addr, BITS, BitStrip, Field, HISTORY_BUCKETS, inputValue, VerdictBand, verdictTone } from '../components';
import { chain } from '../lib/config';
import { fmtDate, fmtUsdt, isAddress40, parseUsdt, sameAddr } from '../lib/format';
import { evaluatePolicy, readClientProfile, type ClientProfile, type Policy, type Snapshot } from '../lib/tally';

const ALL_SAFETY_BITS = 0b111111;
const CIRCUIT_TIMELOCK = 7n * 86_400n; // TallyProtocol.CIRCUIT_TIMELOCK: also how long a ready proposal stays executable

export function PolicyView({ shell, snap, policy, actions }: { shell: Shell; snap: Snapshot; policy: Policy | null; actions: Actions }) {
  if (!policy) {
    return (
      <>
        <div class="page-head">
          <h1>
            Credit policy
          </h1>
        </div>
        <div class="panel">
          <div class="sec">
            <div class="skeleton" style={{ width: '50%' }} />
          </div>
        </div>
      </>
    );
  }
  return (
    <>
      <div class="page-head">
        <div>
          <h1>
            Credit policy
          </h1>
          <p class="sub prose">
            The vault measures eleven facts about an invoice and its client. {policy.live ? 'A TapeOut circuit' : 'The policy contract'} turns them into a verdict and an
            advance rate, and the vault pays exactly that.
          </p>
        </div>
      </div>
      <div class="cols">
        <div class="stack">
          <Explorer policy={policy} />
          <div class="panel">
            <div class="sec">
              <h2>How a client is scored</h2>
              <p class="prose" style={{ marginBottom: '12px' }}>
                Only when all six safety checks pass does the circuit look at the client. Its record sets a starting tier, two things lower it by one each, and a
                past default ends it.
              </p>
              <div class="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Fact about the client</th>
                      <th>Effect</th>
                      <th class="r">Advance</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td class="wrap">New, or repaid on time under ½× this invoice’s 90% advance</td>
                      <td>Starts at tier 1</td>
                      <td class="r num">70%</td>
                    </tr>
                    <tr>
                      <td class="wrap">Repaid on time ½–2× the advance</td>
                      <td>Starts at tier 2</td>
                      <td class="r num">80%</td>
                    </tr>
                    <tr>
                      <td class="wrap">Repaid on time 2× the advance or more</td>
                      <td>Starts at tier 3</td>
                      <td class="r num">90%</td>
                    </tr>
                    <tr>
                      <td class="wrap">Last payment was late</td>
                      <td>One tier lower</td>
                      <td class="r num">−10 pts</td>
                    </tr>
                    <tr>
                      <td class="wrap">
                        Would exceed 25% of the vault <small>ignored once 10× the advance is repaid on time</small>
                      </td>
                      <td>One tier lower</td>
                      <td class="r num">−10 pts</td>
                    </tr>
                    <tr>
                      <td class="wrap">Has ever defaulted</td>
                      <td>Refused, verdict 010</td>
                      <td class="r num">0%</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p class="prose quiet" style={{ marginTop: '10px', fontSize: '13px' }}>
                A client lowered below tier 1 is also refused. The record counts USDT repaid on time on advanced invoices, measured against the
                advance being asked for, so neither cycling money the vault never risked nor a run of tiny invoices builds history for a large one.
              </p>
            </div>
          </div>
        </div>

        <div class="stack">
          <aside class="panel">
            <div class="sec">
              <h2>Where the policy lives</h2>
              {!policy.live && (
                <div class="note tone-wait" style={{ marginBottom: '12px' }}>
                  This vault is still on the stand-in contract. It gives the same answers, but it is ordinary Solidity, not a taped-out circuit.
                </div>
              )}
              <dl class="rows">
                <dt>Source</dt>
                <dd>{policy.live ? <>TapeOut circuit <span class="num">#{String(policy.circuitId)}</span>, 94 NAND gates</> : 'Stand-in contract'}</dd>
                {policy.live && (
                  <>
                    <dt>Processor</dt>
                    <dd>
                      <Addr value={policy.processor} />
                    </dd>
                  </>
                )}
                <dt>Adapter</dt>
                <dd>
                  <Addr value={policy.adapter} />
                </dd>
                {policy.netlistMatches !== null && (
                  <>
                    <dt>Netlist</dt>
                    <dd>
                      {policy.netlistMatches ? 'Unchanged since deploy' : 'DIFFERS from the pinned hash'}
                    </dd>
                  </>
                )}
              </dl>
            </div>
            <div class="sec">
              <h3>Who can change it</h3>
              <Governance policy={policy} now={snap.now} />
              <dl class="rows" style={{ marginTop: '10px' }}>
                <dt>Vault owner</dt>
                <dd>
                  <Addr value={policy.owner} account={shell.account} />
                </dd>
              </dl>
            </div>
          </aside>

          {sameAddr(policy.owner, shell.account) && <CreditLines shell={shell} actions={actions} />}
        </div>
      </div>
    </>
  );
}

function Governance({ policy, now }: { policy: Policy; now: bigint }) {
  if (policy.frozen) {
    return <div class="note tone-ok">Nobody. The circuit is frozen: this vault can never be pointed at another policy.</div>;
  }
  if (policy.pendingEta > 0n && now > policy.pendingEta + CIRCUIT_TIMELOCK) {
    return (
      <p class="prose">
        The owner proposed adapter <Addr value={policy.pendingAdapter} />, but the proposal lapsed on {fmtDate(policy.pendingEta + CIRCUIT_TIMELOCK)} without taking effect. A
        replacement now needs a new proposal and another 7 days’ notice.
      </p>
    );
  }
  if (policy.pendingEta > 0n) {
    return (
      <div class="note tone-wait">
        <strong>A policy change is scheduled.</strong> The owner proposed adapter <Addr value={policy.pendingAdapter} />. It can take effect{' '}
        {now >= policy.pendingEta ? 'at any moment' : `from ${fmtDate(policy.pendingEta)}`}. Liquidity providers who disagree can withdraw first.
      </div>
    );
  }
  if (!policy.hasLpDeposits) {
    return <p class="prose">There are no deposits yet, so the owner can still replace the policy at once. From the first deposit on, a replacement needs 7 days’ notice, shown here.</p>;
  }
  return (
    <p class="prose">
      The owner can propose a replacement, which takes effect only after 7 days’ notice shown here, so liquidity providers can leave first.
      {policy.live ? ' The owner can also freeze the circuit, after which it can never change.' : ''}
    </p>
  );
}

function Explorer({ policy }: { policy: Policy }) {
  const [bits, setBits] = useState(ALL_SAFETY_BITS);
  const [result, setResult] = useState<{ bits: number; verdict: number; tier: number } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let stale = false;
    setFailed(false);
    evaluatePolicy(policy.adapter, bits)
      .then((r) => !stale && setResult({ bits, ...r }))
      .catch(() => !stale && setFailed(true));
    return () => {
      stale = true;
    };
  }, [bits, policy.adapter]);

  const flip = (i: number) => setBits((b) => b ^ (1 << i));
  const check = (i: number) => (
    <tr key={i}>
      <td>{BITS[i].key}</td>
      <td>
        <label for={`x-${i}`} style={{ justifyContent: 'flex-start' }}>
          {BITS[i].label}
        </label>
      </td>
      <td>
        <input id={`x-${i}`} type="checkbox" checked={!!((bits >> i) & 1)} onChange={() => flip(i)} />
      </td>
    </tr>
  );

  return (
    <div class="panel strong">
      <div class="sec">
        <div class="sec-head">
          <h2>Ask the circuit</h2>
          <button class="btn small" onClick={() => setBits(ALL_SAFETY_BITS)} disabled={bits === ALL_SAFETY_BITS}>
            Reset
          </button>
        </div>
        <p class="prose" style={{ marginBottom: '14px' }}>
          Set any of the eleven facts. Each change is sent to {policy.live ? <>circuit <span class="num">#{String(policy.circuitId)}</span></> : 'the policy contract'} on{' '}
          {chain.name} as a free read, the same call the vault makes before it pays an advance. All 2,048 combinations are open to anyone.
        </p>

        {result && result.bits === bits ? (
          <VerdictBand verdict={result.verdict} tier={result.tier} tone={verdictTone(result.verdict)} />
        ) : (
          <div class="skeleton" style={{ height: '58px' }} />
        )}
        {failed && (
          <div class="note tone-deny" style={{ marginTop: '10px' }} role="alert">
            The network did not answer. Change any input to try again.
          </div>
        )}
        <BitStrip bits={bits} />

        <table class="bit-table">
          <tbody>
            {[0, 1, 2, 3, 4, 5].map(check)}
            <tr class="h-row">
              <td>H</td>
              <td>
                <label for="x-h" style={{ justifyContent: 'flex-start' }}>
                  Client’s on-time history
                </label>
              </td>
              <td>
                <select id="x-h" value={(bits >> 6) & 3} onChange={(e) => setBits((b) => (b & ~(3 << 6)) | (Number(inputValue(e)) << 6))}>
                  {HISTORY_BUCKETS.map((label, i) => (
                    <option key={i} value={i}>
                      {label}
                    </option>
                  ))}
                </select>
              </td>
            </tr>
            {[8, 9, 10].map(check)}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function CreditLines({ shell, actions }: { shell: Shell; actions: Actions }) {
  const [client, setClient] = useState('');
  const [limitText, setLimitText] = useState('');
  const [tried, setTried] = useState(false);
  const [profile, setProfile] = useState<ClientProfile | null>(null);
  const clientOk = isAddress40(client);
  const limit = parseUsdt(limitText);

  useEffect(() => {
    setProfile(null);
    if (!clientOk) return;
    let stale = false;
    readClientProfile(client.trim() as Address)
      .then((p) => !stale && setProfile(p))
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [client, shell.busy]);

  return (
    <form
      class="panel"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (clientOk && limit !== null) actions.setCreditLimit(getAddress(client.trim()), limit).then((ok) => ok && (setLimitText(''), setTried(false)));
      }}
    >
      <div class="sec">
        <h2>Client credit lines</h2>
        <p class="prose" style={{ marginBottom: '14px' }}>
          Only you, the vault owner, see this. The vault advances nothing against a client without a line; set it to 0 to stop new advances.
        </p>
        <Field id="c-client" label="Client wallet" error={tried && !clientOk ? 'Enter a wallet address: 0x followed by 40 hex characters, copied exactly (its capital letters are a checksum).' : ''}>
          <input id="c-client" type="text" class="num" value={client} onInput={(e) => setClient(inputValue(e))} placeholder="0x…" autocomplete="off" spellcheck={false} />
        </Field>
        <Field
          id="c-limit"
          label="Credit line"
          error={tried && limit === null ? 'Enter the line in USDT, for example 25000.' : ''}
          hint={profile ? `Now ${fmtUsdt(profile.creditLimit)} USDT, with ${fmtUsdt(profile.activeExposure)} USDT in use.` : 'The most the vault may have advanced against this client at one time.'}
        >
          <div class="with-unit">
            <input id="c-limit" type="text" inputMode="decimal" class="num" value={limitText} onInput={(e) => setLimitText(inputValue(e))} placeholder="25000" />
            <span>USDT</span>
          </div>
        </Field>
        <div class="actions">
          <button class="btn primary" type="submit" disabled={!!shell.busy}>
            Set credit line
          </button>
        </div>
      </div>
    </form>
  );
}
