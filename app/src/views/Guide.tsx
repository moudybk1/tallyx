import type { ComponentChildren } from 'preact';
import type { Shell, View } from '../App';
import { VERDICTS } from '../components';

const SECTIONS: [string, string][] = [
  ['start', 'Before you start'],
  ['roles', 'Who does what'],
  ['round', 'An invoice, step by step'],
  ['fees', 'What it costs'],
  ['circuit', 'How the circuit decides'],
  ['liquidity', 'Providing liquidity'],
  ['privacy', 'What is public'],
  ['trouble', 'When something stops you'],
];

const VERDICT_HELP = [
  'The invoice id does not exist on this vault.',
  'The client has not accepted the invoice yet.',
  'The client failed the credit policy: a past default, or a record that drops it below tier 1.',
  'The vault will advance 70, 80 or 90% now.',
  'The invoice has been advanced already.',
  'Not enough USDT is liquid, or the advance would take the vault past 85% out in advances.',
  'The due date is more than 60 days away.',
  'The invoice is disputed, cancelled, written off or past due.',
];

export function Guide({ shell }: { shell: Shell }) {
  const to = (v: View) => () => shell.go(v);
  const jump = (id: string) => () => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });

  return (
    <div class="guide">
      <div class="page-head">
        <div>
          <h1>Guide</h1>
          <p class="sub">
            How to register an invoice, accept it, draw an advance, pay it and fund the vault, and what the credit-policy
            circuit looks at before any USDT moves.
          </p>
        </div>
      </div>

      <div class="cols">
        <div class="stack">
          <Section id="start" title="Before you start">
            <ul class="ticks">
              <li>
                <strong>A wallet on X Layer.</strong> OKX Wallet or MetaMask in a desktop browser. On a phone, open this page in
                the browser inside the OKX app: a phone's own browser has no wallet. The page asks the wallet to switch to X Layer
                when it connects.
              </li>
              <li>
                <strong>A little OKB for gas.</strong> X Layer is cheap: 0.001 OKB covers dozens of transactions.
              </li>
              <li>
                <strong>Demo USDT.</strong> This vault runs on a demo token with no value. <em>Get demo USDT</em> in the
                sidebar mints 10,000 to your wallet each time.
              </li>
              <li>
                <strong>Two accounts for a full round.</strong> The contract refuses an invoice whose supplier and client are the
                same wallet, so add a second account in your wallet to play the client.
              </li>
            </ul>
          </Section>

          <Section id="roles" title="Who does what">
            <div class="table-wrap">
            <table class="roles">
              <thead>
                <tr>
                  <th>Role</th>
                  <th class="wrap">What they do</th>
                  <th class="wrap">Where</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Supplier</td>
                  <td class="wrap">Registers an invoice for work done, draws the advance, receives the rest when the client pays.</td>
                  <td class="wrap">
                    <Go onClick={to('new')}>New invoice</Go>, the invoice page
                  </td>
                </tr>
                <tr>
                  <td>Client</td>
                  <td class="wrap">Checks the document, accepts the invoice, pays it by the due date.</td>
                  <td class="wrap">The payment link</td>
                </tr>
                <tr>
                  <td>Liquidity provider</td>
                  <td class="wrap">Deposits USDT that funds the advances and earns the fee on each one.</td>
                  <td>
                    <Go onClick={to('vault')}>Vault</Go>
                  </td>
                </tr>
                <tr>
                  <td>Vault owner</td>
                  <td class="wrap">Gives each client a credit line, the most the vault may have advanced against it at once.</td>
                  <td>
                    <Go onClick={to('policy')}>Credit policy</Go>
                  </td>
                </tr>
              </tbody>
            </table>
            </div>
          </Section>

          <Section id="round" title="An invoice, step by step">
            <ol class="steps">
              <li>
                <h3>The supplier registers it</h3>
                <p class="prose">
                  On <Go onClick={to('new')}>New invoice</Go>, choose the invoice document (PDF, PNG or JPEG, up to 10 MB), enter
                  the client's wallet, the amount (10 USDT or more) and the days until it is due, then <em>Encrypt and
                  register</em>. The document is encrypted in your browser with a fresh key; only its fingerprint goes on chain.
                  The browser then downloads a <code>.tally.json</code> file and shows a payment link. Send both to the client.
                  The link carries the key after <code>#k=</code>, so share it only with them.
                </p>
              </li>
              <li>
                <h3>The client accepts it</h3>
                <p class="prose">
                  The client opens the payment link (the key fills in by itself), chooses the <code>.tally.json</code> file and
                  presses <em>Decrypt and compare with the chain</em>. The document opens in their browser and its fingerprint is
                  checked against the one on chain. <em>Accept</em> then publishes the document's SHA-256, which only the
                  decrypted file gives, as proof the client saw it. A client who disagrees can dispute instead, with a reason.
                </p>
              </li>
              <li>
                <h3>The supplier draws the advance</h3>
                <p class="prose">
                  The invoice page shows the circuit's verdict and the eleven facts behind it. On <code>011 Advance
                  approved</code>, <em>Draw</em> pays 70, 80 or 90% of the face value to the supplier at once. The vault needs a
                  credit line for the client and enough liquid USDT; the due date must be 60 days away or less.
                </p>
              </li>
              <li>
                <h3>The client pays by the due date</h3>
                <p class="prose">
                  <em>Pay</em> approves and transfers the full face value. The vault takes back its advance plus the liquidity
                  providers' fee, the treasury takes 0.5%, and the supplier receives the rest. Paying on time raises the client's
                  record, which lifts its next advance. An invoice that was never advanced is paid straight to the supplier,
                  with no fees.
                </p>
              </li>
              <li>
                <h3>If the client does not pay</h3>
                <p class="prose">
                  Past the due date anyone can flag the advance overdue: its principal leaves the share price at once, and
                  deposits pause so nobody buys in at the discount. Paying late costs the supplier 0.20% of the face value per
                  started day, taken from its reserve, and lowers the client's next tier. Thirty days after the due date the
                  advance can be written off as a default; the circuit refuses that client from then on, and anything it pays
                  later goes to the liquidity providers.
                </p>
              </li>
            </ol>
          </Section>

          <Section id="fees" title="What it costs">
            <p class="prose">Every fee is a share of the invoice's face value, fixed when the invoice is registered.</p>
            <dl class="rows">
              <dt>Liquidity providers' fee, due in 30 days or less</dt>
              <dd class="num">1.5%</dd>
              <dt>Liquidity providers' fee, due in 31 to 60 days</dt>
              <dd class="num">2.8%</dd>
              <dt>Protocol fee, to the treasury</dt>
              <dd class="num">0.5%</dd>
              <dt>Late payment, from the supplier's reserve</dt>
              <dd class="num">0.20% a day</dd>
            </dl>
            <h3 class="example">A 400 USDT invoice due in 30 days, advanced at 90%</h3>
            <dl class="rows">
              <dt>Advance to the supplier now</dt>
              <dd class="num">360.00</dd>
              <dt>Liquidity providers' fee (1.5%)</dt>
              <dd class="num">6.00</dd>
              <dt>Protocol fee (0.5%)</dt>
              <dd class="num">2.00</dd>
              <dt>Reserve back to the supplier when the client pays</dt>
              <dd class="num">32.00</dd>
              <dt class="total">Client pays</dt>
              <dd class="num total">400.00</dd>
            </dl>
          </Section>

          <Section id="circuit" title="How the circuit decides">
            <p class="prose">
              Before every advance the vault reads eleven facts about the invoice and the client and sends them to
              CreditPolicyGate, a 94-gate circuit taped out on TapeOut. The circuit, not the vault owner, returns the verdict
              and the tier. On <Go onClick={to('policy')}>Credit policy</Go> you can set any of the eleven facts and ask it
              yourself; all 2,048 combinations are open.
            </p>
            <p class="prose">
              Six facts are safety checks: the invoice exists, is not disputed or past due, is not advanced yet, was accepted
              with document proof, is due within 60 days, and the vault has the liquidity. The other five describe the client:
            </p>
            <ul class="ticks">
              <li>
                <strong>Its on-time record</strong> starts the tier: USDT of advances it repaid on time, against this invoice's
                90% advance. Under half of it gives 70%, from half to twice 80%, twice or more 90%. Measuring volume, not count,
                means a run of tiny invoices cannot buy the top tier for a large one.
              </li>
              <li>
                <strong>A late last payment</strong> lowers the tier by one, and so does a client that would hold more than 25%
                of the vault, unless its record is ten times the advance.
              </li>
              <li>
                <strong>A past default</strong> refuses the client outright, and so does a tier pushed below 70%.
              </li>
            </ul>
            <div class="table-wrap">
            <table class="verdicts">
              <thead>
                <tr>
                  <th>Verdict</th>
                  <th class="wrap">What it means</th>
                </tr>
              </thead>
              <tbody>
                {VERDICTS.map((v, i) => (
                  <tr key={v.code} class={i === 3 ? 'ok' : ''}>
                    <td class="num">{v.code}</td>
                    <td class="wrap">
                      <strong>{v.name}.</strong> {VERDICT_HELP[i]}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </Section>

          <Section id="liquidity" title="Providing liquidity">
            <p class="prose">
              On <Go onClick={to('vault')}>Vault</Go>, deposit USDT: you approve the exact amount, then receive vault shares
              at the current share price. Every advance's fee stays in the vault, so the share price rises as invoices are
              paid. Withdraw any part of your position whenever enough USDT is liquid; the part out in advances comes back as
              clients pay. No more than 85% of the vault is ever out in advances, and deposits pause while an overdue advance
              is marked down.
            </p>
            <p class="prose">
              The contracts are tested but not audited. This vault runs on a demo USDT with no value, which{' '}
              <strong>Get demo USDT</strong> in the sidebar mints.
            </p>
          </Section>

          <Section id="privacy" title="What is public">
            <p class="prose">
              The document never leaves your browser unencrypted; the chain only keeps its fingerprint, and the key travels
              in the payment link you send. Everything else is public on X Layer: both wallets, the amount, the due date,
              every advance and payment, and each client's record. The ledger links each invoice's latest transaction to the
              OKLink explorer.
            </p>
          </Section>

          <Section id="trouble" title="When something stops you">
            <dl class="rows faq">
              <dt>"No credit line" on an approved invoice</dt>
              <dd>The vault owner has not vetted this client yet. Ask them to set a line on Credit policy.</dd>
              <dt>The wallet is on another network</dt>
              <dd>Connect again: the page asks the wallet to switch to X Layer, or to add it.</dd>
              <dt>No wallet on a phone</dt>
              <dd>Open the page in the OKX app's browser. Connect offers a link that does it, payment key included.</dd>
              <dt>The client lost the .tally.json file</dt>
              <dd>The invoice can no longer be accepted. The supplier cancels it and registers the document again.</dd>
              <dt>A payment link without its key</dt>
              <dd>Paste the key from the link you received into the document field, after #k=.</dd>
              <dt>Verdict 101, not enough liquidity</dt>
              <dd>Wait for invoices to be paid or for new deposits, then draw again.</dd>
            </dl>
          </Section>
        </div>

        <aside class="stack rail">
          <nav class="panel" aria-label="On this page">
            <div class="sec">
              <h2>On this page</h2>
              <ul class="toc">
                {SECTIONS.map(([id, title]) => (
                  <li key={id}>
                    <button onClick={jump(id)}>{title}</button>
                  </li>
                ))}
              </ul>
            </div>
          </nav>
          <div class="panel strong">
            <div class="sec">
              <h2>Quick start</h2>
              <ol class="quick">
                <li>Connect a wallet and press Get demo USDT.</li>
                <li>Deposit some USDT on Vault.</li>
                <li>Register an invoice to your second account.</li>
                <li>Accept it from the second account.</li>
                <li>Draw the advance, then pay it.</li>
              </ol>
              <div class="actions">
                <button class="btn primary" onClick={to('new')}>
                  New invoice
                </button>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: ComponentChildren }) {
  return (
    <section class="panel" id={id}>
      <div class="sec">
        <h2>{title}</h2>
        {children}
      </div>
    </section>
  );
}

function Go({ onClick, children }: { onClick: () => void; children: ComponentChildren }) {
  return (
    <button class="go" onClick={onClick}>
      {children}
    </button>
  );
}
