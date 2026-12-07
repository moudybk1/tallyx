// Client-side AES-256-GCM encryption, document proof and #fragment key handoff.
// The plain SHA-256 of the PDF is never published: the chain only stores keccak256(sha256(pdf)).
import { keccak256 } from 'viem';

export interface EncryptedInvoiceBlob {
  schema: 'tally.invoice.v4';
  cipher: 'AES-256-GCM';
  ivBase64: string;
  originalMime: string;
  originalName: string;
  originalBytes: number;
  docCommitment: `0x${string}`; // keccak256(sha256(pdf)) - safe to publish, same value as on chain
  ciphertextBase64: string;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlToBytes(b64u: string): Uint8Array {
  const pad = '='.repeat((4 - (b64u.length % 4)) % 4);
  const b64 = b64u.replace(/-/g, '+').replace(/_/g, '/') + pad;
  return base64ToBytes(b64);
}

export async function sha256Hex(data: ArrayBuffer | Uint8Array): Promise<`0x${string}`> {
  const buf = data instanceof Uint8Array ? data : new Uint8Array(data);
  const digest = await crypto.subtle.digest('SHA-256', buf as BufferSource);
  return `0x${bytesToHex(new Uint8Array(digest))}`;
}

/** keccak256 over the 32 raw bytes of sha256(pdf) == Solidity keccak256(abi.encodePacked(bytes32)). */
export function docCommitmentOf(docSha256: `0x${string}`): `0x${string}` {
  return keccak256(docSha256);
}

export async function encryptInvoiceFile(file: File): Promise<{
  blob: EncryptedInvoiceBlob;
  docSha256: `0x${string}`;
  docCommitment: `0x${string}`;
  keyFragment: string;
}> {
  const rawBuf = await file.arrayBuffer();
  const docSha256 = await sha256Hex(rawBuf);
  const docCommitment = docCommitmentOf(docSha256);

  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, rawBuf);
  const rawKey = new Uint8Array(await crypto.subtle.exportKey('raw', key));

  const blob: EncryptedInvoiceBlob = {
    schema: 'tally.invoice.v4',
    cipher: 'AES-256-GCM',
    ivBase64: bytesToBase64(iv),
    originalMime: file.type || 'application/pdf',
    originalName: 'invoice', // the file's real name is not encrypted, so it is not kept: it can say too much
    originalBytes: rawBuf.byteLength,
    docCommitment,
    ciphertextBase64: bytesToBase64(new Uint8Array(cipherBuf)),
  };

  return {
    blob,
    docSha256,
    docCommitment,
    keyFragment: bytesToBase64Url(rawKey),
  };
}

// Types the browser may display from a blob: URL. A blob: page runs in this app's origin, so anything that can
// carry script (HTML, SVG, ...) is never opened inline: the supplier controls the file and its declared type.
const INLINE_SAFE_MIME = ['application/pdf', 'image/png', 'image/jpeg'];

export async function decryptInvoiceBlob(
  blob: EncryptedInvoiceBlob,
  keyFragment: string
): Promise<{
  computedSha256: `0x${string}`;
  blobUrl: string;
  /** false: offer the file as a download only */
  canOpenInline: boolean;
}> {
  const rawKey = base64UrlToBytes(keyFragment.trim());
  const key = await crypto.subtle.importKey('raw', rawKey as BufferSource, { name: 'AES-GCM' }, false, ['decrypt']);
  const iv = base64ToBytes(blob.ivBase64);
  const cipherBytes = base64ToBytes(blob.ciphertextBase64);

  const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, cipherBytes as BufferSource);
  const bytes = new Uint8Array(plainBuf);
  const computedSha256 = await sha256Hex(bytes);
  const canOpenInline = INLINE_SAFE_MIME.includes(blob.originalMime);
  const fileBlob = new Blob([bytes], { type: canOpenInline ? blob.originalMime : 'application/octet-stream' });

  return { computedSha256, blobUrl: URL.createObjectURL(fileBlob), canOpenInline };
}

export function buildDewebInvoiceUrl(baseUrl: string, invoiceId: bigint | number, keyFragment: string): string {
  const origin = baseUrl || `${window.location.origin}${window.location.pathname}`;
  return `${origin}#inv=${invoiceId.toString()}&k=${encodeURIComponent(keyFragment)}`;
}

export function parseHashFragment(): { invoiceId: number | null; keyFragment: string } {
  const raw = window.location.hash.replace(/^#/, '');
  const params = new URLSearchParams(raw);
  const invStr = params.get('inv');
  const k = params.get('k') || '';
  return {
    invoiceId: invStr && /^\d+$/.test(invStr) ? Number(invStr) : null,
    keyFragment: k,
  };
}
