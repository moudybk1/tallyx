// Development only (vite dev + VITE_DEV_WALLET=true): signs with anvil's unlocked accounts so the whole flow can
// be rehearsed without a browser wallet, even with OKX Wallet or MetaMask installed (lib/chain.ts asks this one first).
// Pick the account with ?as=<index>. main.tsx only imports this file behind import.meta.env.DEV, so it is not part of
// the production build.
export async function installDevWallet(rpcUrl: string): Promise<void> {
  const rpc = async (method: string, params: unknown[] = []) => {
    const res = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
    const json = await res.json();
    if (json.error) throw Object.assign(new Error(json.error.message), json.error);
    return json.result;
  };
  const accounts: string[] = await rpc('eth_accounts');
  const index = Number(new URLSearchParams(location.search).get('as') ?? 0);
  const mine = [accounts[index] ?? accounts[0]];
  window.tallyDevWallet = {
    request: ({ method, params }: { method: string; params?: unknown[] }) =>
      method === 'eth_requestAccounts' || method === 'eth_accounts'
        ? Promise.resolve(mine)
        : method.startsWith('wallet_')
          ? Promise.resolve(null)
          : rpc(method, params),
    on() {},
    removeListener() {},
  };
}
