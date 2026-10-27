const enc = new TextEncoder();

export function randomId(bytes = 12): string {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(a, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, bytes * 2);
}

function bytesToB64(bytes: ArrayBuffer): string {
  let s = '';
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s);
}

async function hmac(key: Uint8Array<ArrayBuffer>, data: string): Promise<ArrayBuffer> {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return crypto.subtle.sign('HMAC', k, enc.encode(data));
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

function bytesToHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Verify Creem's `creem-signature` header: HMAC-SHA256 of the raw body with the webhook secret, hex encoded.
 * Base64 and a `sha256=` prefix are accepted too, so a signature in either common shape still verifies.
 */
export async function verifyCreemSignature(secret: string, signature: string | null, body: string): Promise<boolean> {
  if (!secret.trim() || !signature) return false;
  const sum = await hmac(enc.encode(secret.trim()), body);
  const hex = bytesToHex(sum);
  const b64 = bytesToB64(sum);
  return signature
    .trim()
    .split(/[\s,]+/)
    .map((s) => s.replace(/^(sha256|v1)=/i, ''))
    .some((sig) => safeEqual(sig.toLowerCase(), hex) || safeEqual(sig, b64));
}

/** Sign a value for the dashboard login cookie. */
export async function signToken(secret: string, value: string): Promise<string> {
  const sig = bytesToB64(await hmac(enc.encode(secret), value)).replace(/=+$/, '');
  return `${value}.${sig}`;
}

export async function verifyToken(secret: string, token: string | undefined): Promise<string | null> {
  if (!token) return null;
  const i = token.lastIndexOf('.');
  if (i < 0) return null;
  const value = token.slice(0, i);
  const expected = await signToken(secret, value);
  return safeEqual(expected, token) ? value : null;
}

/** Compares digests rather than the strings, so the time taken says nothing about the password's length. */
export async function passwordsMatch(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest('SHA-256', enc.encode(s))));
  return safeEqual(bytesToHex(x), bytesToHex(y));
}
