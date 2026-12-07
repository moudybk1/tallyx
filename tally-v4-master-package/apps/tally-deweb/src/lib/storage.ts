import { APP_CONFIG, type StorageMode } from './config';
import { sha256Hex, type EncryptedInvoiceBlob } from './crypto';

const LOCAL_PREFIX = 'tally_local_blob_';

/**
 * Where the encrypted invoice PDF travels. Only ciphertext ever leaves the supplier's browser.
 *
 * file  (default) - the supplier downloads one `<ref>.tally.json` file and sends it to the client together with
 *                   the payment link; the client opens that file in the Client tab. Works on any device, no server.
 * local           - kept in this browser's localStorage. Only for a one-browser rehearsal: a client on another
 *                   device cannot open it, and the UI says so.
 *
 * TapeRelay (X Layer's file network) is the post-hackathon target: its official client
 * (@taperelay/client, developer key from https://www.taperelay.com/console/) can store the same ciphertext.
 * It is not wired here because uploads need a funded developer key, which a public page must not embed.
 */
export interface StoredBlob {
  ref: string; // goes on chain as storageRef
  mode: StorageMode;
}

export async function storeEncryptedBlob(blob: EncryptedInvoiceBlob): Promise<StoredBlob> {
  const serialized = JSON.stringify(blob);
  const digest = (await sha256Hex(new TextEncoder().encode(serialized))).slice(2, 34);

  if (APP_CONFIG.storageMode === 'local') {
    const ref = `local:${digest}`;
    localStorage.setItem(LOCAL_PREFIX + ref, serialized);
    return { ref, mode: 'local' };
  }

  const ref = `file:${digest}`;
  const url = URL.createObjectURL(new Blob([serialized], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${ref.replace(':', '-')}.tally.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5_000);
  return { ref, mode: 'file' };
}

/** Load the ciphertext for `ref`. In file mode the client hands over the .tally.json it received. */
export async function loadEncryptedBlob(ref: string, file?: File | null): Promise<EncryptedInvoiceBlob> {
  if (ref.startsWith('local:')) {
    const local = localStorage.getItem(LOCAL_PREFIX + ref);
    if (!local) throw new Error('This invoice was stored in another browser (local rehearsal mode). Ask the supplier for the .tally.json file.');
    return JSON.parse(local) as EncryptedInvoiceBlob;
  }
  if (!file) throw new Error('Open the .tally.json file the supplier sent you.');
  const text = await file.text();
  const digest = (await sha256Hex(new TextEncoder().encode(text))).slice(2, 34);
  if (ref.startsWith('file:') && `file:${digest}` !== ref) {
    throw new Error('This file is not the one registered on X Layer for this invoice (fingerprint differs).');
  }
  return JSON.parse(text) as EncryptedInvoiceBlob;
}

export function storageLabel(ref: string): string {
  if (ref.startsWith('local:')) return 'LOCAL REHEARSAL (this browser only)';
  if (ref.startsWith('file:')) return 'ENCRYPTED FILE HANDOFF';
  return 'EXTERNAL';
}
