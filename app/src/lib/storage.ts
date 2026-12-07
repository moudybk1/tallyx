import { APP_CONFIG, type StorageMode } from './config';
import { sha256Hex, type EncryptedInvoiceBlob } from './crypto';

/**
 * Where the encrypted invoice document travels. Only ciphertext ever leaves the supplier's browser.
 *
 * file  (default) - the supplier downloads one `.tally.json` file and sends it to the client together with the
 *                   payment link. Works on any device, no server.
 * local           - kept in this browser's localStorage. Only for a one-browser rehearsal: a client on another
 *                   device cannot open it, and the UI says so.
 *
 * TapeRelay (X Layer's file network) is the post-hackathon target. It is not wired here because uploads need a
 * funded developer key, which a public page must not embed (docs/09).
 */
export type Handoff = {
  ref: string; // goes on chain as storageRef: "<mode>:<first 128 bits of sha256(file)>"
  mode: StorageMode;
  text: string; // the exact bytes of the .tally.json file
  fileName: string;
};

const LOCAL_BLOB = 'tally_local_blob_';
const LOCAL_KEY = 'tally_doc_key_';

const fingerprint = async (text: string) => (await sha256Hex(new TextEncoder().encode(text))).slice(2, 34);

export async function packHandoff(blob: EncryptedInvoiceBlob): Promise<Handoff> {
  const text = JSON.stringify(blob);
  const digest = await fingerprint(text);
  const mode = APP_CONFIG.storageMode;
  return { ref: `${mode}:${digest}`, mode, text, fileName: `tally-invoice-${digest.slice(0, 12)}.tally.json` };
}

/** Puts the ciphertext where the client can get it: a download (file mode) or this browser (local mode). */
export function deliverHandoff(h: Handoff): void {
  if (h.mode === 'local') {
    localStorage.setItem(LOCAL_BLOB + h.ref, h.text);
    return;
  }
  const url = URL.createObjectURL(new Blob([h.text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = h.fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5_000);
}

export const needsFile = (ref: string) => !ref.startsWith('local:');

/** Loads the ciphertext for `ref`. In file mode the client hands over the .tally.json it received. */
export async function loadEncryptedBlob(ref: string, file?: File | null): Promise<EncryptedInvoiceBlob> {
  let text: string;
  if (!needsFile(ref)) {
    const local = localStorage.getItem(LOCAL_BLOB + ref);
    if (!local) throw new Error('This invoice was stored in another browser (one-browser rehearsal mode), so its document cannot be opened here.');
    text = local;
  } else {
    if (!file) throw new Error('Choose the .tally.json file the supplier sent you.');
    text = await file.text();
    if (ref.startsWith('file:') && `file:${await fingerprint(text)}` !== ref) {
      throw new Error('This is not the file registered for this invoice: its fingerprint differs from the one on chain.');
    }
  }
  let blob: EncryptedInvoiceBlob;
  try {
    blob = JSON.parse(text);
  } catch {
    throw new Error('This is not a Tally invoice file.');
  }
  if (blob?.schema !== 'tally.invoice.v4' || !blob.ivBase64 || !blob.ciphertextBase64) {
    throw new Error('This is not a Tally invoice file.');
  }
  return blob;
}

export function storageLabel(ref: string): string {
  if (ref.startsWith('local:')) return 'This browser only (rehearsal)';
  if (ref.startsWith('file:')) return 'Encrypted file handoff';
  return 'External';
}

// The supplier's own browser remembers each document key (by public commitment) so the payment link can be
// shown again after a reload. The key still never leaves this browser except inside the link the supplier sends.
const memory = new Map<string, string>();

export function rememberKey(docCommitment: string, keyFragment: string): void {
  memory.set(docCommitment.toLowerCase(), keyFragment);
  try {
    localStorage.setItem(LOCAL_KEY + docCommitment.toLowerCase(), keyFragment);
  } catch {
    /* storage can be unavailable in a sandboxed frame: the key then lives until the tab closes */
  }
}

export function recallKey(docCommitment: string): string | null {
  const k = docCommitment.toLowerCase();
  try {
    return memory.get(k) ?? localStorage.getItem(LOCAL_KEY + k);
  } catch {
    return memory.get(k) ?? null;
  }
}
