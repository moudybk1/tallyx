// Every read the app makes. Calls are awaited one after another on purpose: the public X Layer RPC answers
// HTTP 403 to bursts of parallel requests (docs/09).
import { getAbiItem, type Address, type Hex, type ReadContractReturnType } from 'viem';
import { APP_CONFIG, IS_XLAYER } from './config';
import { ADAPTER_ABI, ERC20_ABI, TALLY_ABI } from './abi';
import { publicClient } from './chain';

export const tally = { address: APP_CONFIG.tallyProtocol, abi: TALLY_ABI } as const;
export const usdt = { address: APP_CONFIG.usdtToken, abi: ERC20_ABI } as const;

export type Invoice = ReadContractReturnType<typeof TALLY_ABI, 'getInvoicesRange'>[number];
export type Metrics = ReadContractReturnType<typeof TALLY_ABI, 'getVaultMetrics'>;

/** TallyProtocol.InvoiceStatus */
export const ST = { NONE: 0, CREATED: 1, ACCEPTED: 2, FUNDED: 3, SETTLED: 4, DISPUTED: 5, DEFAULTED: 6, CANCELLED: 7 } as const;

export type Snapshot = {
  now: bigint; // timestamp of the latest block: all due-date arithmetic uses chain time, not the PC clock
  head: bigint; // that block's number
  metrics: Metrics;
  invoices: Invoice[];
  wallet: { usdt: bigint; shares: bigint; shareValue: bigint } | null;
};

const PAGE = 50n;
const MAX_INVOICES = 500n;

/** `wanted`: an invoice the page is showing, read on its own if it is older than the newest 500. */
export async function readSnapshot(account: Address | null, wanted: number | null = null): Promise<Snapshot> {
  const latest = await publicClient.getBlock();
  const now = latest.timestamp;
  const metrics = await publicClient.readContract({ ...tally, functionName: 'getVaultMetrics' });

  // Limitation: reads the newest 500 invoices straight from the contract on every refresh. Past that, move the
  // ledger to an indexer (optional-phase2-ops in the master package).
  const count = metrics.invoiceCount;
  const invoices: Invoice[] = [];
  for (let start = count > MAX_INVOICES ? count - MAX_INVOICES + 1n : 1n; start <= count; start += PAGE) {
    invoices.push(...(await publicClient.readContract({ ...tally, functionName: 'getInvoicesRange', args: [start, PAGE] })));
  }
  if (wanted && BigInt(wanted) <= count && !invoices.some((i) => Number(i.id) === wanted)) {
    invoices.unshift(await publicClient.readContract({ ...tally, functionName: 'getInvoice', args: [BigInt(wanted)] }));
  }

  let wallet: Snapshot['wallet'] = null;
  if (account) {
    const balance = await publicClient.readContract({ ...usdt, functionName: 'balanceOf', args: [account] });
    const shares = await publicClient.readContract({ ...tally, functionName: 'shareBalance', args: [account] });
    const shareValue =
      shares > 0n ? await publicClient.readContract({ ...tally, functionName: 'convertToAssets', args: [shares] }) : 0n;
    wallet = { usdt: balance, shares, shareValue };
  }
  return { now, head: latest.number, metrics, invoices, wallet };
}

export type InvoiceTx = { hash: Hex; step: 'registered' | 'advanced' | 'paid' };

/** The transaction of an invoice's latest recorded step: its payment, else its advance, else its registration.
 *  The public RPCs answer log queries over 100 blocks at most, so a scan from the deploy is out. The contract keeps
 *  each step's time and X Layer makes one block a second, so the step's block is the head less the seconds since:
 *  one query over the 100 blocks around it finds the hash, and a second, re-aimed by the block found there, covers
 *  any drift. A hash never changes, so it is kept in this browser. */
export const latestStep = (inv: Invoice): InvoiceTx['step'] => (inv.settledAt > 0n ? 'paid' : inv.fundedAt > 0n ? 'advanced' : 'registered');

/** `step`: a given step's transaction instead of the latest one's. */
export async function invoiceTx(inv: Invoice, head: bigint, now: bigint, step = latestStep(inv)): Promise<InvoiceTx | null> {
  const [name, at]: ['InvoiceSettled' | 'AdvanceFunded' | 'InvoiceCreated', bigint] =
    step === 'paid' ? ['InvoiceSettled', inv.settledAt] : step === 'advanced' ? ['AdvanceFunded', inv.fundedAt] : ['InvoiceCreated', inv.createdAt];
  const key = `tally_tx_${tally.address}_${inv.id}_${step}`.toLowerCase();
  const kept = stored(key);
  if (kept) return { hash: kept as Hex, step };

  // a written-off invoice paid later records its payment as InvoiceRecovered; both are asked in the same query
  const events = (step === 'paid' ? [name, 'InvoiceRecovered' as const] : [name]).map((n) => getAbiItem({ abi: TALLY_ABI, name: n }));
  const find = async (around: bigint) => {
    const range = IS_XLAYER
      ? { fromBlock: around > 50n ? around - 50n : 0n, toBlock: around + 49n < head ? around + 49n : head }
      : { fromBlock: 0n, toBlock: head }; // a local chain has no range limit, and its blocks keep no pace
    const logs = (await publicClient.getLogs({ address: tally.address, events, ...range } as any)) as { args?: { id?: bigint }; transactionHash?: Hex }[];
    return logs.filter((l) => l.args?.id === inv.id).at(-1)?.transactionHash;
  };
  let block = head - (now - at);
  let hash = await find(block);
  if (!hash && IS_XLAYER) {
    block -= (await publicClient.getBlock({ blockNumber: block })).timestamp - at;
    hash = await find(block);
  }
  if (!hash) return null;
  store(key, hash);
  return { hash, step };
}

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // storage can be unavailable in a sandboxed frame
  }
}
function store(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* see stored() */
  }
}

export type ClientProfile = {
  creditLimit: bigint;
  activeExposure: bigint;
  onTime: number;
  late: number;
  defaults: number;
  lastWasLate: boolean;
  /** Advance principal the client has repaid on time: what the circuit's history bucket measures. */
  onTimeVolume: bigint;
};

export async function readClientProfile(client: Address): Promise<ClientProfile> {
  const p = await publicClient.readContract({ ...tally, functionName: 'getClientProfile', args: [client] });
  return {
    creditLimit: p[0],
    activeExposure: p[1],
    onTime: p[2],
    late: p[3],
    defaults: p[4],
    lastWasLate: p[5],
    onTimeVolume: p[6],
  };
}

export type Detail = {
  id: bigint;
  verdict: number;
  tier: number;
  bits: number;
  advanceIfApproved: bigint;
  profile: ClientProfile;
  /** Only for a disputed invoice: the client's words, public on chain. */
  disputeReason: string | null;
  /** Only for an advanced invoice: what paying it right now would distribute. */
  settlement: { daysLate: bigint; lpYield: bigint; latePenalty: bigint; protocolFee: bigint; supplierPayout: bigint } | null;
};

export async function readDetail(inv: Invoice): Promise<Detail> {
  const e = await publicClient.readContract({ ...tally, functionName: 'evaluateInvoiceDetailed', args: [inv.id] });
  const profile = await readClientProfile(inv.client);
  const disputeReason =
    inv.status === ST.DISPUTED ? await publicClient.readContract({ ...tally, functionName: 'disputeReason', args: [inv.id] }) : null;
  let settlement: Detail['settlement'] = null;
  if (inv.status === ST.FUNDED) {
    const s = await publicClient.readContract({ ...tally, functionName: 'previewSettlement', args: [inv.id] });
    settlement = { daysLate: s[0], lpYield: s[1], latePenalty: s[2], protocolFee: s[3], supplierPayout: s[4] };
  }
  return { id: inv.id, verdict: e[0], tier: e[1], bits: Number(e[2]), advanceIfApproved: e[3], profile, disputeReason, settlement };
}

export type Policy = {
  owner: Address;
  adapter: Address;
  live: boolean;
  processor: Address;
  circuitId: bigint;
  /** null for the stand-in, which has no netlist to pin */
  netlistMatches: boolean | null;
  frozen: boolean;
  pendingAdapter: Address;
  pendingEta: bigint;
  hasLpDeposits: boolean;
  /** The token the vault takes: the page warns when its build points at another. */
  usdt: Address;
};

/** TallyProtocol.historyBucket: the on-time record against an invoice's 90% ceiling (0: under 1/2x, 1: up to 2x,
 *  2: up to 10x, 3: 10x or more). */
export function historyBucket(onTimeVolume: bigint, ceiling: bigint): number {
  if (onTimeVolume * 2n < ceiling) return 0;
  if (onTimeVolume < 2n * ceiling) return 1;
  if (onTimeVolume < 10n * ceiling) return 2;
  return 3;
}

export async function readPolicy(): Promise<Policy> {
  const owner = await publicClient.readContract({ ...tally, functionName: 'owner' });
  const usdtToken = await publicClient.readContract({ ...tally, functionName: 'usdt' });
  const adapter = await publicClient.readContract({ ...tally, functionName: 'circuitAdapter' });
  const frozen = await publicClient.readContract({ ...tally, functionName: 'circuitFrozen' });
  const pendingAdapter = await publicClient.readContract({ ...tally, functionName: 'pendingAdapter' });
  const pendingEta = await publicClient.readContract({ ...tally, functionName: 'pendingAdapterEta' });
  const totalShares = await publicClient.readContract({ ...tally, functionName: 'totalShares' });
  const a = { address: adapter, abi: ADAPTER_ABI } as const;
  const live = await publicClient.readContract({ ...a, functionName: 'isLiveTapeOut' });
  const processor = await publicClient.readContract({ ...a, functionName: 'processorAddress' });
  const circuitId = await publicClient.readContract({ ...a, functionName: 'circuitId' });
  const netlistMatches = live ? await publicClient.readContract({ ...a, functionName: 'verifyPinnedNetlist' }) : null;
  return { owner, adapter, live, processor, circuitId, netlistMatches, frozen, pendingAdapter, pendingEta, hasLpDeposits: totalShares > 0n, usdt: usdtToken };
}

/** Runs an arbitrary 11-bit input through the same adapter the vault uses (a free eth_call). */
export async function evaluatePolicy(adapter: Address, bits: number): Promise<{ verdict: number; tier: number }> {
  const [verdict, tier] = await publicClient.readContract({
    address: adapter,
    abi: ADAPTER_ABI,
    functionName: 'evaluate',
    args: [BigInt(bits)],
  });
  return { verdict, tier };
}
