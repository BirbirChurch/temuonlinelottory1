import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../firebase';

const PIN_SALT = 'temu-lottery-pin-salt-v1';
const DEFAULT_PIN_HASH = 'd75a8041636782a15fb54fd1d7ba4cbe72c3822e89f2a8d2bb1069743df7c8f7';
const LOCAL_PIN_HASH_KEY = 'temu_lottery_pin_hash_v1';
const LOCAL_ATTEMPTS_KEY = 'temu_lottery_pin_attempts_v1';
const LOCAL_SESSION_TTL_MS = 12 * 60 * 60 * 1000;

const ETHIOPIC_DIGIT_MAP: Record<string, string> = {
  '፩': '1',
  '፪': '2',
  '፫': '3',
  '፬': '4',
  '፭': '5',
  '፮': '6',
  '፯': '7',
  '፰': '8',
  '፱': '9',
};

export function normalizePinDigits(raw: string): string {
  return raw
    .split('')
    .map((ch) => {
      if (ETHIOPIC_DIGIT_MAP[ch]) return ETHIOPIC_DIGIT_MAP[ch];
      const code = ch.charCodeAt(0);
      if (code >= 0x0660 && code <= 0x0669) return String(code - 0x0660);
      if (code >= 0x06f0 && code <= 0x06f9) return String(code - 0x06f0);
      return ch;
    })
    .join('')
    .replace(/\D/g, '');
}

// Pure-TS SHA-256 fallback for environments without Web Crypto subtle
function sha256FallbackHex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);

  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);

  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }
  return Array.from(H)
    .map((x) => x.toString(16).padStart(8, '0'))
    .join('');
}

export async function hashPinSha256(pin: string): Promise<string> {
  const input = `${PIN_SALT}:${pin}`;
  if (globalThis.crypto?.subtle) {
    const encoded = new TextEncoder().encode(input);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return sha256FallbackHex(input);
}

function timingSafeHexEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function getLocalStoredPinHash(): string {
  try {
    const val = localStorage.getItem(LOCAL_PIN_HASH_KEY);
    if (val && /^[a-f0-9]{64}$/.test(val)) return val;
  } catch {
    // ignore storage access issues
  }
  return DEFAULT_PIN_HASH;
}

function saveLocalPinHash(hash: string): void {
  try {
    localStorage.setItem(LOCAL_PIN_HASH_KEY, hash);
  } catch {
    // ignore storage access issues
  }
}

function isLocallyRateLimited(): boolean {
  try {
    const raw = localStorage.getItem(LOCAL_ATTEMPTS_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { count?: number; resetAt?: number };
    if (!parsed.resetAt || Date.now() > parsed.resetAt) return false;
    return (parsed.count ?? 0) >= 20;
  } catch {
    return false;
  }
}

function recordLocalFailedAttempt(): void {
  try {
    const raw = localStorage.getItem(LOCAL_ATTEMPTS_KEY);
    const now = Date.now();
    const parsed = raw ? (JSON.parse(raw) as { count?: number; resetAt?: number }) : {};
    if (!parsed.resetAt || now > parsed.resetAt) {
      localStorage.setItem(LOCAL_ATTEMPTS_KEY, JSON.stringify({ count: 1, resetAt: now + 60_000 }));
    } else {
      localStorage.setItem(
        LOCAL_ATTEMPTS_KEY,
        JSON.stringify({ count: (parsed.count ?? 0) + 1, resetAt: parsed.resetAt })
      );
    }
  } catch {
    // ignore storage access issues
  }
}

function clearLocalFailedAttempts(): void {
  try {
    localStorage.removeItem(LOCAL_ATTEMPTS_KEY);
  } catch {
    // ignore storage access issues
  }
}

function createLocalSessionToken(): string {
  const exp = Date.now() + LOCAL_SESSION_TTL_MS;
  const nonceBytes = new Uint8Array(8);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(nonceBytes);
  } else {
    for (let i = 0; i < nonceBytes.length; i++) {
      nonceBytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const nonce = Array.from(nonceBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `local.${exp}.${nonce}`;
}

function verifyLocalSessionToken(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'local') return false;
  const exp = Number(parts[1]);
  return Number.isFinite(exp) && Date.now() < exp;
}

export async function syncPinHashFromFirebase(uid: string): Promise<void> {
  try {
    const snap = await getDoc(doc(db, 'operators', uid, 'config', 'pin'));
    if (snap.exists()) {
      const data = snap.data() as { pinHash?: unknown };
      if (typeof data.pinHash === 'string' && /^[a-f0-9]{64}$/.test(data.pinHash)) {
        saveLocalPinHash(data.pinHash);
      }
    }
  } catch {
    // Non-fatal if offline or not yet set
  }
}

async function savePinHashToFirebase(uid: string, pinHash: string): Promise<void> {
  await setDoc(doc(db, 'operators', uid, 'config', 'pin'), {
    pinHash,
    updatedAt: serverTimestamp(),
  });
}

export async function verifyAccessPin(
  pin: string
): Promise<{ ok: boolean; token?: string; error?: string }> {
  // Try Express API first when running with backend server
  try {
    const res = await fetch('/api/pin/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin }),
    });
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const data = (await res.json()) as { ok?: boolean; token?: string; error?: string };
      if (res.ok && data.ok && data.token) {
        const hash = await hashPinSha256(pin);
        saveLocalPinHash(hash);
        clearLocalFailedAttempts();
        return { ok: true, token: data.token };
      }
      return { ok: false, error: data.error || 'ያስገቡት መገቢያ ቁልፍ ትክክል አይደለም።' };
    }
  } catch {
    // Fall through to client/Firebase cryptographic verification
  }

  // Fallback for static/shared preview (no Express API route)
  if (isLocallyRateLimited()) {
    return {
      ok: false,
      error: 'ብዙ የተሳሳቱ ሙከራዎች ተደርገዋል። እባክዎ ከ1 ደቂቃ በኋላ እንደገና ይሞክሩ።',
    };
  }

  const candidateHash = await hashPinSha256(pin);
  const storedHash = getLocalStoredPinHash();
  if (!timingSafeHexEquals(candidateHash, storedHash)) {
    recordLocalFailedAttempt();
    return { ok: false, error: 'ያስገቡት መገቢያ ቁልፍ ትክክል አይደለም።' };
  }

  clearLocalFailedAttempts();
  return { ok: true, token: createLocalSessionToken() };
}

export async function verifyStoredPinToken(token: string): Promise<boolean> {
  if (!token) return false;
  if (token.startsWith('local.')) {
    return verifyLocalSessionToken(token);
  }
  try {
    const res = await fetch('/api/pin/verify-token', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json') || !res.ok) return false;
    const data = (await res.json()) as { ok?: boolean };
    return Boolean(data.ok);
  } catch {
    return false;
  }
}

export async function changeAccessPin(params: {
  pinToken: string;
  currentPin: string;
  newPin: string;
  uid?: string | null;
}): Promise<{ ok: boolean; token?: string; error?: string }> {
  const newHash = await hashPinSha256(params.newPin);

  if (!params.pinToken.startsWith('local.')) {
    try {
      const res = await fetch('/api/pin/change', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${params.pinToken}`,
        },
        body: JSON.stringify({ currentPin: params.currentPin, newPin: params.newPin }),
      });
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const data = (await res.json()) as { ok?: boolean; token?: string; error?: string };
        if (!res.ok || !data.ok) {
          return { ok: false, error: data.error || 'መገቢያ ቁልፉን መቀየር አልተቻለም።' };
        }
        saveLocalPinHash(newHash);
        if (params.uid) {
          try {
            await savePinHashToFirebase(params.uid, newHash);
          } catch {
            // non-fatal sync
          }
        }
        return { ok: true, token: data.token ?? params.pinToken };
      }
    } catch {
      // Fall through to Firebase + local verification if backend route is unavailable
    }
  }

  if (isLocallyRateLimited()) {
    return {
      ok: false,
      error: 'ብዙ የተሳሳቱ ሙከራዎች ተደርገዋል። እባክዎ ከ1 ደቂቃ በኋላ እንደገና ይሞክሩ።',
    };
  }

  if (params.uid) {
    await syncPinHashFromFirebase(params.uid);
  }

  const currentHash = await hashPinSha256(params.currentPin);
  const storedHash = getLocalStoredPinHash();
  if (!timingSafeHexEquals(currentHash, storedHash)) {
    recordLocalFailedAttempt();
    return { ok: false, error: 'የቀድሞው መገቢያ ቁልፍ ትክክል አይደለም።' };
  }

  clearLocalFailedAttempts();
  saveLocalPinHash(newHash);
  if (params.uid) {
    try {
      await savePinHashToFirebase(params.uid, newHash);
    } catch {
      return { ok: false, error: 'አዲሱን ቁልፍ በFirebase ላይ ማስቀመጥ አልተቻለም። እባክዎ እንደገና ይሞክሩ።' };
    }
  }

  return { ok: true, token: createLocalSessionToken() };
}
