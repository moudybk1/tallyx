import { defineChain, type Address } from 'viem';

const env = import.meta.env;
const chainId = Number(env.VITE_XLAYER_CHAIN_ID || 196);

/** False on a local rehearsal chain (anvil); explorer links are hidden there. */
export const IS_XLAYER = chainId === 196;

// docs/09: rpc.xlayer.tech is the public endpoint, xlayerrpc.okx.com the fallback.
export const RPC_URLS: string[] = env.VITE_XLAYER_RPC_URL
  ? [env.VITE_XLAYER_RPC_URL]
  : ['https://rpc.xlayer.tech', 'https://xlayerrpc.okx.com'];

const explorer = (env.VITE_OKLINK_EXPLORER || 'https://www.oklink.com/xlayer').replace(/\/$/, '');

export const chain = defineChain({
  id: chainId,
  name: IS_XLAYER ? 'X Layer' : `Local chain ${chainId}`,
  nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
  rpcUrls: { default: { http: RPC_URLS } },
  blockExplorers: { default: { name: 'OKLink', url: explorer } },
});

/** Where the encrypted invoice goes.
 *  file  - (default) the supplier downloads one encrypted .tally.json file and sends it with the link;
 *          works across devices and needs no server.
 *  local - this browser's storage only. Good for a one-browser rehearsal, never for a real client. */
export type StorageMode = 'file' | 'local';

const ZERO = '0x0000000000000000000000000000000000000000' as Address;

export const APP_CONFIG = {
  tallyProtocol: (env.VITE_TALLY_PROTOCOL || ZERO) as Address,
  // USD₮0 on X Layer (the active one). The older bridged USDT 0x1e4a...d41d is dormant.
  usdtToken: (env.VITE_USDT_ADDRESS || '0x779Ded0c9e1022225f8E0630b35a9b54bE713736') as Address,
  dewebBaseUrl: (env.VITE_DEWEB_BASE_URL || '').replace(/\/$/, ''),
  storageMode: ((env.VITE_STORAGE_MODE || 'file') === 'local' ? 'local' : 'file') as StorageMode,
  enableFaucet: String(env.VITE_ENABLE_MOCK_FAUCET || 'false') === 'true',
};

export const isConfigured = () => APP_CONFIG.tallyProtocol.toLowerCase() !== ZERO;

/** Explorer URL for a transaction or address, or null on a local chain. */
export const explorerUrl = (kind: 'tx' | 'address', value: string): string | null =>
  IS_XLAYER ? `${explorer}/${kind}/${value}` : null;
