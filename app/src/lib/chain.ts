import {
  createClient,
  custom,
  fallback,
  getAddress,
  http,
  type Abi,
  type Address,
  type PublicClient,
  type TransactionReceipt,
  type Transport,
} from 'viem';
import { getBlock, getBlockNumber, getLogs, readContract, simulateContract, waitForTransactionReceipt, writeContract } from 'viem/actions';
import { APP_CONFIG, chain, RPC_URLS, WALLET_RPC_URLS } from './config';
import { ERC20_ABI } from './abi';

declare global {
  interface Window {
    okxwallet?: any;
    ethereum?: any;
    tallyDevWallet?: any; // dev-wallet.ts, `npm run dev` only
  }
}

// Only the actions the page calls, imported one by one: createPublicClient and createWalletClient bundle every action
// viem has (signature checks, ENS, blobs...), about 100 KB that kept the single file over DeWEB Launchpad's
// 500,000-byte limit.
const client = createClient({
  chain,
  transport: fallback(RPC_URLS.map((url) => http(url))),
  pollingInterval: 1_500,
});
// typed as viem's own PublicClient methods (types only: nothing more is bundled)
type Actions = PublicClient<Transport, typeof chain>;
const bound = <K extends keyof Actions>(action: (c: typeof client, p?: any) => unknown) =>
  ((p?: any) => action(client, p)) as unknown as Actions[K];
export const publicClient = {
  getBlock: bound<'getBlock'>(getBlock),
  getBlockNumber: bound<'getBlockNumber'>(getBlockNumber),
  getLogs: bound<'getLogs'>(getLogs),
  readContract: bound<'readContract'>(readContract),
  simulateContract: bound<'simulateContract'>(simulateContract),
  waitForTransactionReceipt: bound<'waitForTransactionReceipt'>(waitForTransactionReceipt),
};

// The anvil dev wallet comes first, or an installed OKX Wallet would take over a local rehearsal it cannot reach.
// import.meta.env.DEV is false in production builds, so there the extensions are all that is looked at.
export const injectedProvider = (): any =>
  (import.meta.env.DEV ? window.tallyDevWallet : undefined) ?? window.okxwallet ?? window.ethereum ?? null;

async function ensureChain(provider: any): Promise<void> {
  const want = `0x${chain.id.toString(16)}`;
  const have = await provider.request({ method: 'eth_chainId' });
  if (String(have).toLowerCase() === want) return;
  try {
    await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: want }] });
  } catch (err: any) {
    if (err?.code === 4001) throw err; // the user said no
    // unknown network in this wallet: add it (wallets report this as 4902 or a wrapped -32603)
    await provider.request({
      method: 'wallet_addEthereumChain',
      params: [
        {
          chainId: want,
          chainName: chain.name,
          nativeCurrency: chain.nativeCurrency,
          rpcUrls: WALLET_RPC_URLS,
          blockExplorerUrls: [chain.blockExplorers.default.url],
        },
      ],
    });
  }
}

/** Opens this page, link key included, in the OKX app's own browser: a phone's browser has no wallet. */
export const okxAppLink = (page = window.location.href) => `okx://wallet/dapp/url?dappUrl=${encodeURIComponent(page)}`;

/** Asks the wallet for an account and moves it to the right network. */
export async function connectWallet(): Promise<Address> {
  const provider = injectedProvider();
  if (!provider) throw new Error('No wallet found in this browser. Install OKX Wallet or MetaMask, then reload.');
  const accounts: string[] = await provider.request({ method: 'eth_requestAccounts' });
  if (!accounts?.length) throw new Error('The wallet returned no account.');
  await ensureChain(provider);
  return getAddress(accounts[0]);
}

/** An account the wallet already exposes to this page, without prompting. */
export async function connectedAccount(): Promise<Address | null> {
  try {
    const accounts: string[] = (await injectedProvider()?.request({ method: 'eth_accounts' })) ?? [];
    return accounts.length ? getAddress(accounts[0]) : null;
  } catch {
    return null;
  }
}

export type Call = { address: Address; abi: Abi; functionName: string; args?: readonly unknown[] };
export type Stage = (label: string) => void;

/** Simulate first (so a revert shows its reason before the wallet opens), then sign, then wait for the receipt.
 *  `beforeSign` runs once the simulation has passed, just before the wallet is asked. */
export async function sendTx(account: Address, call: Call, stage: Stage, beforeSign?: () => void): Promise<TransactionReceipt> {
  const provider = injectedProvider();
  if (!provider) throw new Error('No wallet found in this browser.');
  stage('Checking the transaction');
  const { request } = await publicClient.simulateContract({ account, ...call } as any);
  await ensureChain(provider);
  beforeSign?.();
  stage('Confirm in your wallet');
  const hash = await writeContract(createClient({ chain, transport: custom(provider) }), request as any);
  stage('Waiting for the network to confirm');
  const receipt = await publicClient.waitForTransactionReceipt({ hash }).catch(() => {
    // it was sent: say so with its hash, or the user may send it again (a second registration fails as a duplicate)
    throw new Error(`Sent as ${hash}, but this page has not seen it confirmed. Look it up on the explorer before trying again.`);
  });
  if (receipt.status !== 'success') throw new Error('The transaction was included but reverted.');
  // A load-balanced public RPC can answer the next read from a node a block behind the receipt, and the page would
  // show the state from before the transaction (a new invoice "not on this vault"). Wait until the RPC has the block.
  // Limitation: one node reaching the block does not prove the next read lands on it; the 12 s refresh catches the rest.
  stage('Waiting for the network to update');
  for (let i = 0; i < 8 && (await publicClient.getBlockNumber({ cacheTime: 0 })) < receipt.blockNumber; i++) await sleep(750);
  return receipt;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Approves exactly `amount` USDT for TallyProtocol if the current allowance is short. */
export async function ensureAllowance(owner: Address, amount: bigint, stage: Stage): Promise<void> {
  const allowance = () =>
    publicClient.readContract({
      address: APP_CONFIG.usdtToken,
      abi: ERC20_ABI,
      functionName: 'allowance',
      args: [owner, APP_CONFIG.tallyProtocol],
    });
  const current = await allowance();
  if (current >= amount) return;
  const approve = (value: bigint) =>
    sendTx(
      owner,
      { address: APP_CONFIG.usdtToken, abi: ERC20_ABI, functionName: 'approve', args: [APP_CONFIG.tallyProtocol, value] },
      (label) => stage(`USDT approval: ${label.toLowerCase()}`),
    );
  // USDT-style tokens refuse to move an allowance from one non-zero value to another. Approvals here are exact and
  // spent at once, so a leftover only exists after a failed transaction.
  if (current > 0n) await approve(0n);
  await approve(amount);
  // A load-balanced public RPC can serve the next read from a node one block behind the receipt.
  for (let i = 0; i < 8 && (await allowance()) < amount; i++) await sleep(750);
}
