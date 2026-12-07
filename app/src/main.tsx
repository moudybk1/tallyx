import { render } from 'preact';
import './styles.css';
import { App } from './App';
import { RPC_URLS } from './lib/config';

// Local rehearsal only: sign with anvil's unlocked accounts. Dropped from production builds (DEV is false there).
if (import.meta.env.DEV && import.meta.env.VITE_DEV_WALLET === 'true') {
  const { installDevWallet } = await import('./dev-wallet');
  await installDevWallet(RPC_URLS[0]).catch((err) => console.warn('Dev wallet unavailable:', err));
}

render(<App />, document.getElementById('app')!);
