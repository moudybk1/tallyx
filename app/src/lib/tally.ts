// Every read the app makes. Calls are awaited one after another on purpose: the public X Layer RPC answers
// HTTP 403 to bursts of parallel requests (docs/09).
import type { Address, ReadContractReturnType } from 'viem';
import { APP_CONFIG } from './config';
import { ADAPTER_ABI, ERC20_ABI, TALLY_ABI } from './abi';
import { publicClient } from './chain';

export const tally = { address: APP_CONFIG.tallyProtocol, abi: TALLY_ABI } as const;
export const usdt = { address: APP_CONFIG.usdtToken, abi: ERC20_ABI } as const;

export type Invoice = ReadContractReturnType<typeof TALLY_ABI, 'getInvoicesRange'>[number];
export type Metrics = ReadContractReturnType<typeof TALLY_ABI, 'getVaultMetrics'>;

/** TallyProtocol.InvoiceStatus */
export const ST = { NONE: 0, CREATED: 1, ACCEPTED: 2, FUNDED: 3, SETTLED: 4, DISPUTED: 5, DEFAULTED: 6 } as const;

export type Snapshot = {
  now: bigint; // timestamp of the latest block: all due-date arithmetic uses chain time, not the PC clock
  metrics: Metrics;
  invoices: Invoice[];
  wallet: { usdt: bigint; shares: bigint; shareValue: bigint } | null;
};

const PAGE = 50n;
const MAX_INVOICES = 500n;

export async function readSnapshot(account: Address | null): Promise<Snapshot> {
  const now = (await publicClient.getBlock()).timestamp;
  const metrics = await publicClient.readContract({ ...tally, functionName: 'getVaultMetrics' });

  // ponytail: reads the newest 500 invoices straight from the contract on every refresh. Past that, move the
  // ledger to an indexer (optional-phase2-ops in the master package).
  const count = metrics.invoiceCount;
  const invoices: Invoice[] = [];
  for (let start = count > MAX_INVOICES ? count - MAX_INVOICES + 1n : 1n; start <= count; start += PAGE) {
    invoices.push(...(await publicClient.readContract({ ...tally, functionName: 'getInvoicesRange', args: [start, PAGE] })));
  }

  let wallet: Snapshot['wallet'] = null;
  if (account) {
    const balance = await publicClient.readContract({ ...usdt, functionName: 'balanceOf', args: [account] });
    const shares = await publicClient.readContract({ ...tally, functionName: 'shareBalance', args: [account] });
    const shareValue =
      shares > 0n ? await publicClient.readContract({ ...tally, functionName: 'convertToAssets', args: [shares] }) : 0n;
    wallet = { usdt: balance, shares, shareValue };
  }
  return { now, metrics, invoices, wallet };
}

export type ClientProfile = {
  creditLimit: bigint;
  activeExposure: bigint;
  onTime: number;
  late: number;
  defaults: number;
  lastWasLate: boolean;
  bucket: number;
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
    bucket: Number(p[6]),
  };
}

export type Detail = {
  id: bigint;
  verdict: number;
  tier: number;
  bits: number;
  advanceIfApproved: bigint;
  profile: ClientProfile;
  /** Only for an advanced invoice: what paying it right now would distribute. */
  settlement: { daysLate: bigint; lpYield: bigint; latePenalty: bigint; protocolFee: bigint; supplierPayout: bigint } | null;
};

export async function readDetail(inv: Invoice): Promise<Detail> {
  const e = await publicClient.readContract({ ...tally, functionName: 'evaluateInvoiceDetailed', args: [inv.id] });
  const profile = await readClientProfile(inv.client);
  let settlement: Detail['settlement'] = null;
  if (inv.status === ST.FUNDED) {
    const s = await publicClient.readContract({ ...tally, functionName: 'previewSettlement', args: [inv.id] });
    settlement = { daysLate: s[0], lpYield: s[1], latePenalty: s[2], protocolFee: s[3], supplierPayout: s[4] };
  }
  return { id: inv.id, verdict: e[0], tier: e[1], bits: Number(e[2]), advanceIfApproved: e[3], profile, settlement };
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
};

export async function readPolicy(): Promise<Policy> {
  const owner = await publicClient.readContract({ ...tally, functionName: 'owner' });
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
  return { owner, adapter, live, processor, circuitId, netlistMatches, frozen, pendingAdapter, pendingEta, hasLpDeposits: totalShares > 0n };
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
