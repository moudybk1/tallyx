import { defineChain, type Address } from 'viem';

const env = import.meta.env;
const chainId = Number(env.VITE_XLAYER_CHAIN_ID || 196);

/** False on a local rehearsal chain (anvil); explorer links are hidden there. */
export const IS_XLAYER = chainId === 196;

// Public X Layer endpoints, both answering browsers (CORS *) on 8 Dec 2026: rpc.xlayer.tech (docs/09) and dRPC's.
// xlayerrpc.okx.com, the old fallback, refused connections from 7 Dec 2026. A local chain gets none of them: anvil
// must not fall back to mainnet.
const PUBLIC_RPC_URLS = IS_XLAYER || !env.VITE_XLAYER_RPC_URL ? ['https://rpc.xlayer.tech', 'https://xlayer.drpc.org'] : [];

/** Reads try VITE_XLAYER_RPC_URL first, then the public endpoints, so one RPC going down does not stop the page. */
export const RPC_URLS: string[] = [env.VITE_XLAYER_RPC_URL, ...PUBLIC_RPC_URLS].filter(Boolean);

/** What a wallet is told when it adds X Layer: the public endpoints only. The custom URL may carry an API key, and a
 *  wallet would then send all of its X Layer traffic, for every site, through it. */
export const WALLET_RPC_URLS: string[] = PUBLIC_RPC_URLS.length ? PUBLIC_RPC_URLS : RPC_URLS;

const explorer = (env.VITE_OKLINK_EXPLORER || 'https://www.oklink.com/x-layer/evm').replace(/\/$/, '');

export const chain = defineChain({
  id: chainId,
  name: IS_XLAYER ? 'X Layer' : `Local chain ${chainId}`,
  nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
  rpcUrls: { default: { http: WALLET_RPC_URLS } },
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
