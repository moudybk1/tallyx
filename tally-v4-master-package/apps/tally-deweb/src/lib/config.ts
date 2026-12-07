import { defineChain, type Address } from 'viem';

export const xLayerMainnet = defineChain({
  id: Number(import.meta.env.VITE_XLAYER_CHAIN_ID || 196),
  name: 'X Layer Mainnet',
  nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
  rpcUrls: {
    default: { http: [import.meta.env.VITE_XLAYER_RPC_URL || 'https://rpc.xlayer.tech'] },
  },
  blockExplorers: {
    default: {
      name: 'OKLink X Layer',
      url: import.meta.env.VITE_OKLINK_EXPLORER || 'https://www.oklink.com/xlayer',
    },
  },
});

/** Where the encrypted invoice goes.
 *  file  - (default) the supplier downloads one encrypted .tally.json file and sends it with the link;
 *          works across devices and needs no server.
 *  local - this browser's storage only. Good for a one-browser rehearsal, never for a real client. */
export type StorageMode = 'file' | 'local';

const ZERO = '0x0000000000000000000000000000000000000000' as Address;

export const APP_CONFIG = {
  tallyProtocol: (import.meta.env.VITE_TALLY_PROTOCOL || ZERO) as Address,
  // USD₮0 on X Layer (the active one). The older bridged USDT 0x1e4a...d41d is dormant.
  usdtToken: (import.meta.env.VITE_USDT_ADDRESS || '0x779Ded0c9e1022225f8E0630b35a9b54bE713736') as Address,
  dewebBaseUrl: (import.meta.env.VITE_DEWEB_BASE_URL || '').replace(/\/$/, ''),
  explorerBaseUrl: (import.meta.env.VITE_OKLINK_EXPLORER || 'https://www.oklink.com/xlayer').replace(/\/$/, ''),
  storageMode: ((import.meta.env.VITE_STORAGE_MODE || 'file') === 'local' ? 'local' : 'file') as StorageMode,
  enableFaucet: String(import.meta.env.VITE_ENABLE_MOCK_FAUCET || 'false') === 'true',
};
