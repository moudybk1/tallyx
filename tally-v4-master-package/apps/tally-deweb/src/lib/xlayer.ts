import {
  createPublicClient,
  createWalletClient,
  custom,
  http,
  formatUnits,
  parseUnits,
  type Address,
  type Hash,
} from 'viem';
import { APP_CONFIG, xLayerMainnet } from './config';
import { ERC20_ABI, TALLY_PROTOCOL_ABI } from './abi';

declare global {
  interface Window {
    okxwallet?: any;
    ethereum?: any;
  }
}

export const publicClient = createPublicClient({
  chain: xLayerMainnet,
  transport: http(),
});

export function getInjectedProvider(): any {
  return window.okxwallet || window.ethereum || null;
}

export async function connectXLayerWallet(): Promise<{
  account: Address;
  walletClient: ReturnType<typeof createWalletClient>;
}> {
  const provider = getInjectedProvider();
  if (!provider) {
    throw new Error('No EVM wallet detected. Install OKX Wallet or MetaMask.');
  }

  const walletClient = createWalletClient({
    chain: xLayerMainnet,
    transport: custom(provider),
  });

  const [account] = await walletClient.requestAddresses();
  const chainIdHex = `0x${xLayerMainnet.id.toString(16)}`;
  try {
    await provider.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: chainIdHex }],
    });
  } catch (err: any) {
    if (err?.code === 4902) {
      await provider.request({
        method: 'wallet_addEthereumChain',
        params: [
          {
            chainId: chainIdHex,
            chainName: xLayerMainnet.name,
            nativeCurrency: xLayerMainnet.nativeCurrency,
            rpcUrls: [xLayerMainnet.rpcUrls.default.http[0]],
            blockExplorerUrls: [APP_CONFIG.explorerBaseUrl],
          },
        ],
      });
    }
  }

  return { account, walletClient };
}

export async function ensureUsdtAllowance(
  walletClient: ReturnType<typeof createWalletClient>,
  owner: Address,
  amountAtomic: bigint
): Promise<Hash | null> {
  const current = await publicClient.readContract({
    address: APP_CONFIG.usdtToken,
    abi: ERC20_ABI,
    functionName: 'allowance',
    args: [owner, APP_CONFIG.tallyProtocol],
  });
  if (current >= amountAtomic) return null;

  const hash = await walletClient.writeContract({
    account: owner,
    chain: xLayerMainnet,
    address: APP_CONFIG.usdtToken,
    abi: ERC20_ABI,
    functionName: 'approve',
    args: [APP_CONFIG.tallyProtocol, amountAtomic],
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

export function fmtUsdt(atomic: bigint): string {
  const num = Number(formatUnits(atomic, 6));
  return num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function parseUsdt(val: string): bigint {
  return parseUnits(val || '0', 6);
}

export function isConfiguredContract(): boolean {
  return APP_CONFIG.tallyProtocol.toLowerCase() !== '0x0000000000000000000000000000000000000000';
}

export { TALLY_PROTOCOL_ABI, ERC20_ABI };
