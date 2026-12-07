// Turns contract reverts and wallet errors into sentences that name the problem and what to do next.
const REASONS: Record<string, string> = {
  TALLY_CIRCUIT_001_WAIT_CLIENT: 'The circuit answered 001: the client has not accepted this invoice yet.',
  TALLY_CIRCUIT_010_CREDIT_POLICY: 'The circuit answered 010: the credit policy refuses this advance for this client.',
  TALLY_CIRCUIT_100_ALREADY_FUNDED: 'The circuit answered 100: this invoice has already been advanced once.',
  TALLY_CIRCUIT_101_INSUFFICIENT_LIQ: 'The circuit answered 101: the vault cannot cover this invoice under its 85% utilization cap.',
  TALLY_CIRCUIT_110_TENOR_EXCEEDS_60D: 'The circuit answered 110: the due date is more than 60 days away.',
  TALLY_CIRCUIT_111_DISPUTED_OR_OVERDUE: 'The circuit answered 111: the invoice is disputed, cancelled, written off or past due.',
  TALLY_CIRCUIT_REJECTED: 'The circuit did not approve this advance.',
  TALLY_CLIENT_CREDIT_LIMIT: 'This advance would exceed the credit line the vault owner has set for this client.',
  TALLY_DOC_PROOF_MISMATCH: 'That document hash does not match the commitment registered on chain for this invoice.',
  TALLY_ONLY_CLIENT: 'Only the client wallet named on this invoice can do that. Switch to that wallet.',
  TALLY_ONLY_SUPPLIER: 'Only the supplier wallet that registered this invoice can do that. Switch to that wallet.',
  TALLY_CANNOT_CANCEL_NOW: 'Only an invoice that was never advanced, and is waiting for the client or disputed, can be cancelled.',
  TALLY_REASON_TOO_LONG: 'Keep the reason under 280 bytes.',
  TALLY_STORAGE_REF_TOO_LONG: 'The document reference is too long for the vault.',
  TALLY_DEPOSITS_PAUSED_OVERDUE: 'Deposits are paused while an overdue advance is marked down in the share price. They reopen once it is paid or written off.',
  TALLY_NOT_ADVANCEABLE: 'This invoice cannot be advanced: it needs the client’s acceptance and must not be advanced already or past due.',
  TALLY_PROPOSAL_EXPIRED: 'That policy change waited too long after its notice ended. Propose it again.',
  TALLY_BAD_CIRCUIT_OUTPUT: 'The credit-policy circuit returned no answer. Try again; if it persists, the TapeOut processor may be down.',
  TALLY_NOT_OWNER: 'Only the vault owner can do that.',
  TALLY_NOT_FOUND: 'That invoice does not exist.',
  TALLY_SELF_INVOICE: 'The client wallet has to be different from your own.',
  TALLY_ZERO_CLIENT: 'Enter the client wallet address.',
  TALLY_MIN_FACE_VALUE_10_USDT: 'The smallest invoice the vault registers is 10 USDT.',
  TALLY_DUE_DATE_PAST: 'The due date has to be in the future.',
  TALLY_DUPLICATE_DOCUMENT: 'This exact document is already registered. One document can back only one invoice.',
  TALLY_INVALID_STATUS: 'This invoice is no longer waiting for acceptance.',
  TALLY_INVOICE_OVERDUE: 'This invoice is past its due date and can no longer be accepted.',
  TALLY_CANNOT_DISPUTE_NOW: 'An invoice can only be disputed before it is advanced.',
  TALLY_INVALID_SETTLE_STATUS: 'This invoice cannot be paid in its current state.',
  TALLY_INSUFFICIENT_LIQUIDITY: 'The vault does not hold that much liquid USDT right now. It returns as invoices are paid; withdraw a smaller amount.',
  TALLY_INVALID_SHARES: 'That is more than your position.',
  TALLY_ZERO_DEPOSIT: 'Enter an amount above zero.',
  TALLY_ZERO_SHARES: 'That amount is too small to mint a vault share.',
  TALLY_NOT_FUNDED: 'Only an advanced invoice can be flagged or written off.',
  TALLY_NOT_OVERDUE: 'This invoice is not past due yet.',
  TALLY_ALREADY_FLAGGED: 'This invoice is already flagged overdue.',
  TALLY_GRACE_PERIOD_ACTIVE: 'The 30-day grace period after the due date has not ended yet.',
  TALLY_USDT_TRANSFER_FROM_FAILED: 'The USDT transfer failed. Check the wallet balance and try again.',
  TALLY_USDT_TRANSFER_FAILED: 'The vault could not send USDT. Try again in a moment.',
  FAUCET_CAP_EXCEEDED: 'The demo faucet gives at most 100,000 USDT per call.',
};

// viem nests the useful text several causes deep
function causes(err: unknown): any[] {
  const out: any[] = [];
  for (let e: any = err, i = 0; e && i < 6; e = e.cause, i++) out.push(e);
  return out;
}

/** True when the wallet refused to sign, so nothing was sent. */
export const rejectedInWallet = (err: unknown) =>
  causes(err).some((e) => e.code === 4001 || /user rejected|user denied|rejected the request/i.test(`${e.shortMessage} ${e.message}`));

export function explain(err: unknown): string {
  if (rejectedInWallet(err)) return 'Cancelled in the wallet. Nothing was sent.';
  const text = causes(err)
    .flatMap((e) => [e.shortMessage, e.details, e.message, e.reason])
    .filter(Boolean)
    .join(' | ');
  const code = text.match(/TALLY_[A-Z0-9_]+|FAUCET_CAP_EXCEEDED/)?.[0];
  if (code) return REASONS[code] ?? code;
  if (/does not match the target chain|chain mismatch/i.test(text)) return 'The wallet is on another network. Switch it to X Layer and try again.';
  if (/insufficient funds/i.test(text)) return 'This wallet does not hold enough OKB to pay the network fee.';
  if (/ERC20_BALANCE|exceeds balance/i.test(text)) return 'This wallet does not hold enough USDT.';
  if (/failed to fetch|http request failed|networkerror|timed out|status: 4\d\d|status: 5\d\d/i.test(text)) {
    return 'The X Layer RPC did not answer. Check the connection; the page retries on its own.';
  }
  const first = (err as any)?.shortMessage || (err as any)?.message || String(err);
  return String(first).split('\n')[0];
}
