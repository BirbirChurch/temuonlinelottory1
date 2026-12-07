import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Request, type Response } from 'express';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 3000;

const PIN_SALT = 'temu-lottery-pin-salt-v1';
const DEFAULT_PIN_HASH_HEX = '61b60f65647103169a1e3606f3678bb8d1cd764e259bcd5dbc7594025dc46a77';
const PIN_STORE_PATH = path.resolve(__dirname, '.temu-pin.json');

const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

function loadInitialPinHashHex(): string {
  try {
    if (fs.existsSync(PIN_STORE_PATH)) {
      const raw = fs.readFileSync(PIN_STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as { hash?: unknown };
      if (typeof parsed.hash === 'string' && /^[a-f0-9]{64}$/i.test(parsed.hash)) {
        return parsed.hash.toLowerCase();
      }
    }
  } catch {
    // Fallback to env/default hash if store is unreadable
  }

  if (process.env.LOTTERY_ACCESS_PIN && process.env.LOTTERY_ACCESS_PIN.trim().length > 0) {
    return crypto.scryptSync(process.env.LOTTERY_ACCESS_PIN.trim(), PIN_SALT, 32).toString('hex');
  }
  return DEFAULT_PIN_HASH_HEX;
}

function savePinHashHex(hashHex: string): void {
  fs.writeFileSync(
    PIN_STORE_PATH,
    JSON.stringify({ hash: hashHex, updatedAt: new Date().toISOString() }, null, 2),
    { encoding: 'utf8', mode: 0o600 }
  );
}

let activePinHashHex = loadInitialPinHashHex();

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const attemptStore = new Map<string, RateLimitEntry>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const entry = attemptStore.get(ip);
  if (!entry || now > entry.resetAt) {
    return false;
  }
  return entry.count >= 20;
}

function recordFailedAttempt(ip: string): void {
  const now = Date.now();
  const entry = attemptStore.get(ip);
  if (!entry || now > entry.resetAt) {
    attemptStore.set(ip, { count: 1, resetAt: now + 60_000 });
    return;
  }
  entry.count += 1;
}

function verifyPinHash(candidate: string): boolean {
  const derived = crypto.scryptSync(candidate, PIN_SALT, 32);
  const target = Buffer.from(activePinHashHex, 'hex');
  if (derived.length !== target.length) return false;
  return crypto.timingSafeEqual(derived, target);
}

function signSessionToken(): string {
  const payload = JSON.stringify({
    scope: 'lottery-operator',
    iat: Date.now(),
    exp: Date.now() + 12 * 60 * 60 * 1000,
    nonce: crypto.randomBytes(8).toString('hex'),
  });
  const encoded = Buffer.from(payload, 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySessionToken(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return false;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length) return false;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return false;

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
      scope?: string;
      exp?: number;
    };
    return parsed.scope === 'lottery-operator' && typeof parsed.exp === 'number' && Date.now() < parsed.exp;
  } catch {
    return false;
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '16kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.post('/api/pin/verify', (req: Request, res: Response) => {
    const clientIp = req.ip || 'unknown';
    if (isRateLimited(clientIp)) {
      res.status(429).json({
        ok: false,
        error: 'ብዙ የተሳሳቱ ሙከራዎች ተደርገዋል። እባክዎ ከ1 ደቂቃ በኋላ እንደገና ይሞክሩ።',
      });
      return;
    }

    const body = req.body as { pin?: unknown } | undefined;
    const pin = typeof body?.pin === 'string' ? body.pin.trim() : '';

    if (!/^\d{4,8}$/.test(pin)) {
      res.status(400).json({
        ok: false,
        error: 'እባክዎ ትክክለኛ 4 አሃዝ መገቢያ ቁልፍ ያስገቡ።',
      });
      return;
    }

    if (!verifyPinHash(pin)) {
      recordFailedAttempt(clientIp);
      res.status(401).json({
        ok: false,
        error: 'ያስገቡት መገቢያ ቁልፍ ትክክል አይደለም።',
      });
      return;
    }

    attemptStore.delete(clientIp);
    const token = signSessionToken();
    res.json({ ok: true, token });
  });

  app.post('/api/pin/verify-token', (req: Request, res: Response) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token || !verifySessionToken(token)) {
      res.status(401).json({ ok: false });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/pin/change', (req: Request, res: Response) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token || !verifySessionToken(token)) {
      res.status(401).json({ ok: false, error: 'ፈቃድ የለዎትም። እባክዎ እንደገና ይግቡ።' });
      return;
    }

    const clientIp = req.ip || 'unknown';
    if (isRateLimited(clientIp)) {
      res.status(429).json({
        ok: false,
        error: 'ብዙ የተሳሳቱ ሙከራዎች ተደርገዋል። እባክዎ ከ1 ደቂቃ በኋላ እንደገና ይሞክሩ።',
      });
      return;
    }

    const body = req.body as { currentPin?: unknown; newPin?: unknown } | undefined;
    const currentPin = typeof body?.currentPin === 'string' ? body.currentPin.trim() : '';
    const newPin = typeof body?.newPin === 'string' ? body.newPin.trim() : '';

    if (!/^\d{4,8}$/.test(currentPin) || !/^\d{4,8}$/.test(newPin)) {
      res.status(400).json({ ok: false, error: 'ቁልፉ ከ4 እስከ 8 አሃዝ ቁጥር ብቻ መሆን አለበት።' });
      return;
    }

    if (!verifyPinHash(currentPin)) {
      recordFailedAttempt(clientIp);
      res.status(401).json({ ok: false, error: 'የቀድሞው መገቢያ ቁልፍ ትክክል አይደለም።' });
      return;
    }

    attemptStore.delete(clientIp);
    const nextHashHex = crypto.scryptSync(newPin, PIN_SALT, 32).toString('hex');
    try {
      savePinHashHex(nextHashHex);
    } catch {
      res.status(500).json({ ok: false, error: 'አዲሱን ቁልፍ ማስቀመጥ አልተቻለም።' });
      return;
    }
    activePinHashHex = nextHashHex;
    const refreshedToken = signSessionToken();
    res.json({ ok: true, token: refreshedToken });
  });

  // Optional Chapa (Ethiopian Banks & Telebirr) server-side payment gateway proxy
  let chapaStatusCache: {
    keyDigest: string;
    configured: boolean;
    mode: 'live' | 'test' | 'unconfigured';
    reason?: string;
    checkedAt: number;
  } | null = null;

  async function getChapaGatewayStatus(): Promise<{
    configured: boolean;
    mode: 'live' | 'test' | 'unconfigured';
    reason?: string;
  }> {
    const secretKey = process.env.CHAPA_SECRET_KEY?.trim() || '';
    if (!secretKey) {
      return { configured: false, mode: 'unconfigured', reason: 'missing_key' };
    }
    if (!/^CHASECK(_TEST)?-[A-Za-z0-9]{10,}/i.test(secretKey)) {
      return { configured: false, mode: 'unconfigured', reason: 'invalid_key_format' };
    }

    const detectedMode: 'live' | 'test' = /^CHASECK_TEST-/i.test(secretKey) ? 'test' : 'live';
    const keyDigest = crypto.createHash('sha256').update(secretKey).digest('hex');
    const now = Date.now();
    if (
      chapaStatusCache &&
      chapaStatusCache.keyDigest === keyDigest &&
      now - chapaStatusCache.checkedAt < 5 * 60 * 1000
    ) {
      return {
        configured: chapaStatusCache.configured,
        mode: chapaStatusCache.mode,
        reason: chapaStatusCache.reason,
      };
    }

    try {
      const checkRes = await fetch('https://api.chapa.co/v1/banks', {
        headers: { Authorization: `Bearer ${secretKey}` },
      });
      const configured = checkRes.ok;
      const reason = configured ? undefined : 'inactive_or_rejected_by_chapa';
      chapaStatusCache = {
        keyDigest,
        configured,
        mode: configured ? detectedMode : 'unconfigured',
        reason,
        checkedAt: now,
      };
      return {
        configured,
        mode: configured ? detectedMode : 'unconfigured',
        reason,
      };
    } catch {
      chapaStatusCache = {
        keyDigest,
        configured: false,
        mode: 'unconfigured',
        reason: 'network_error',
        checkedAt: now,
      };
      return { configured: false, mode: 'unconfigured', reason: 'network_error' };
    }
  }

  app.get('/api/payments/chapa/status', async (_req: Request, res: Response) => {
    const status = await getChapaGatewayStatus();
    res.json({ ok: true, ...status });
  });

  app.post('/api/payments/chapa/init', async (req: Request, res: Response) => {
    const secretKey = process.env.CHAPA_SECRET_KEY?.trim();
    if (!secretKey || !/^CHASECK(_TEST)?-[A-Za-z0-9]{10,}/i.test(secretKey)) {
      res.status(503).json({
        ok: false,
        error: 'የChapa ኦንላይን ጌትዌይ ቁልፍ (CHAPA_SECRET_KEY) በትክክል አልተሞላም። ቀጥታ የባንክ ቁጥር እና የFT ቁጥር በመጠቀም መክፈል ይችላሉ።',
      });
      return;
    }

    const body = req.body as {
      amount?: unknown;
      phone?: unknown;
      fullName?: unknown;
      roundId?: unknown;
      txRef?: unknown;
      returnUrl?: unknown;
    };

    const amount = Number(body?.amount);
    const phone = typeof body?.phone === 'string' ? body.phone.trim() : '';
    const fullName = typeof body?.fullName === 'string' ? body.fullName.trim() : '';
    const roundId = typeof body?.roundId === 'string' ? body.roundId.trim() : '';
    const txRef = typeof body?.txRef === 'string' ? body.txRef.trim() : '';
    const returnUrl = typeof body?.returnUrl === 'string' ? body.returnUrl.trim() : '';

    if (!Number.isFinite(amount) || amount < 1 || !fullName || !phone || !txRef) {
      res.status(400).json({ ok: false, error: 'የክፍያ መረጃዎች የተሟሉ አይደሉም።' });
      return;
    }

    try {
      const [firstName, ...restName] = fullName.split(/\s+/);
      const lastName = restName.join(' ') || 'Temu';
      const response = await fetch('https://api.chapa.co/v1/transaction/initialize', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secretKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: String(amount),
          currency: 'ETB',
          phone_number: phone,
          first_name: firstName.slice(0, 50),
          last_name: lastName.slice(0, 50),
          tx_ref: txRef.slice(0, 80),
          return_url:
            returnUrl ||
            `${req.protocol}://${req.get('host')}/?round=${encodeURIComponent(roundId)}&tx_ref=${encodeURIComponent(txRef)}`,
          customization: {
            title: 'ተሙ 100 ሺህ ሎቶሪ',
            description: `የዕጣ ክፍያ (${roundId})`,
          },
        }),
      });
      const json = (await response.json()) as {
        status?: string;
        message?: string;
        data?: { checkout_url?: string };
      };
      if (!response.ok || json.status !== 'success' || !json.data?.checkout_url) {
        const msg =
          typeof json.message === 'string' && /invalid api key|can't accept payments/i.test(json.message)
            ? 'የChapa ቁልፍ ገና አልጸደቀም ወይም ትክክል አይደለም። እባክዎ ከላይ ያለውን ቀጥታ የባንክ ክፍያ መመዝገቢያ ይጠቀሙ።'
            : json.message || 'የChapa ክፍያ ማስጀመር አልተቻለም።';
        res.status(502).json({
          ok: false,
          error: msg,
        });
        return;
      }
      res.json({ ok: true, checkoutUrl: json.data.checkout_url, txRef });
    } catch {
      res.status(502).json({
        ok: false,
        error: 'ከChapa ሰርቨር ጋር መገናኘት አልተቻለም። እባክዎ ቀጥታ የባንክ ሂሳብ ቁጥር እና FT በመጠቀም ይክፈሉ።',
      });
    }
  });

  app.get('/api/payments/chapa/verify/:txRef', async (req: Request, res: Response) => {
    const secretKey = process.env.CHAPA_SECRET_KEY?.trim();
    if (!secretKey || !/^CHASECK(_TEST)?-[A-Za-z0-9]{10,}/i.test(secretKey)) {
      res.status(503).json({ ok: false, error: 'CHAPA_SECRET_KEY በትክክል አልተሞላም።' });
      return;
    }
    const txRef = String(req.params.txRef || '').trim();
    if (!/^[a-zA-Z0-9_-]{4,80}$/.test(txRef)) {
      res.status(400).json({ ok: false, error: 'ትክክለኛ የክፍያ መለያ አይደለም።' });
      return;
    }
    try {
      const response = await fetch(`https://api.chapa.co/v1/transaction/verify/${encodeURIComponent(txRef)}`, {
        headers: { Authorization: `Bearer ${secretKey}` },
      });
      const json = (await response.json()) as {
        status?: string;
        data?: {
          status?: string;
          amount?: number | string;
          currency?: string;
          reference?: string;
          method?: string;
        };
      };
      const verified =
        response.ok && json.status === 'success' && json.data?.status?.toLowerCase() === 'success';
      const numericAmount = json.data?.amount !== undefined ? Number(json.data.amount) : null;
      res.json({
        ok: response.ok && json.status === 'success',
        verified,
        paymentStatus: json.data?.status ?? 'unknown',
        amount: Number.isFinite(numericAmount) ? numericAmount : null,
        currency: json.data?.currency ?? 'ETB',
        reference: json.data?.reference ?? txRef,
        method: json.data?.method ?? null,
      });
    } catch {
      res.status(502).json({ ok: false, error: 'የChapa ማረጋገጫ ጥያቄ አልተሳካም።' });
    }
  });

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: { server: httpServer },
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      const indexHtml = path.join(distPath, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
