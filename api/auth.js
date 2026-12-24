/**
 * Vercel Serverless Function: Xác thực Google Identity Services & Quản lý phiên HMAC HttpOnly.
 * Không dùng thư viện ngoài (zero-dependency CommonJS).
 *
 * Biến môi trường:
 *   GOOGLE_CLIENT_ID      (tùy chọn) — Bật đăng nhập Google thật (OIDC ID token verification qua tokeninfo).
 *   ADMIN_EMAIL           (tùy chọn) — Mặc định 'dnpn.ttqt@gmail.com'. Chỉ email này khi verified mới có role 'admin'.
 *   AUTH_SESSION_SECRET   (tùy chọn) — Khóa HMAC-SHA256 ký cookie phiên vn2k_session.
 *   UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN (tùy chọn) — Xác định persistenceMode 'redis' | 'local'.
 *   AI_ALLOWED_ORIGINS    (tùy chọn) — Danh sách origin cho phép CORS.
 */
const crypto = require('crypto');

const COOKIE_NAME = 'vn2k_session';
const SESSION_TTL_SEC = 7 * 24 * 3600; // 7 ngày
const DEFAULT_ADMIN_EMAIL = 'dnpn.ttqt@gmail.com';
const MAX_BODY_BYTES = 16384;
const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

const env = (k, d = '') => (process.env[k] !== undefined && process.env[k] !== '' ? process.env[k] : d);
const list = (v) => String(v || '').split(',').map((s) => s.trim()).filter(Boolean);

function getAdminEmail() {
    return String(env('ADMIN_EMAIL', DEFAULT_ADMIN_EMAIL)).trim().toLowerCase();
}

function getSessionSecret() {
    return env('AUTH_SESSION_SECRET', EPHEMERAL_SECRET);
}

function isRedisConfigured() {
    return Boolean(env('UPSTASH_REDIS_REST_URL') && env('UPSTASH_REDIS_REST_TOKEN'));
}

function allowedOrigin(origin, host) {
    if (!origin) return true;
    const allow = list(env('AI_ALLOWED_ORIGINS', ''));
    if (allow.length) return allow.includes(origin);
    try {
        const o = new URL(origin);
        return o.host === host || /\.vercel\.app$/.test(o.hostname) || o.hostname === 'localhost' || o.hostname === '127.0.0.1';
    } catch (e) {
        return false;
    }
}

function readBody(req) {
    return new Promise((resolve, reject) => {
        if (req.body && typeof req.body === 'object') return resolve(req.body);
        if (typeof req.body === 'string') {
            try { return resolve(req.body ? JSON.parse(req.body) : {}); } catch (e) { return reject(new Error('bad_json')); }
        }
        let size = 0;
        let raw = '';
        req.on('data', (chunk) => {
            size += chunk.length;
            if (size > MAX_BODY_BYTES) {
                reject(new Error('too_large'));
                if (typeof req.destroy === 'function') req.destroy();
                return;
            }
            raw += chunk;
        });
        req.on('end', () => {
            try { resolve(raw ? JSON.parse(raw) : {}); } catch (e) { reject(new Error('bad_json')); }
        });
        req.on('error', reject);
    });
}

function b64urlEncode(input) {
    return Buffer.from(input).toString('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/g, '');
}

function b64urlDecode(input) {
    let str = String(input || '').replace(/-/g, '+').replace(/_/g, '/');
    while (str.length % 4) str += '=';
    return Buffer.from(str, 'base64').toString('utf8');
}

function signHmac(data) {
    return crypto.createHmac('sha256', getSessionSecret())
        .update(data)
        .digest('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/g, '');
}

function signSession(user, nowSec) {
    const issued = Number.isFinite(nowSec) ? nowSec : Math.floor(Date.now() / 1000);
    const adminEmail = getAdminEmail();
    const email = String(user.email || '').trim().toLowerCase();
    const verified = user.verified === true;
    const provider = user.provider === 'google' ? 'google' : 'local';
    const role = (provider === 'google' && verified && email === adminEmail) ? 'admin' : 'user';
    const payload = {
        id: String(user.id || `${provider}:${email}`).slice(0, 160),
        email,
        name: String(user.name || email.split('@')[0] || 'Người dùng').slice(0, 120),
        picture: user.picture ? String(user.picture).slice(0, 512) : null,
        provider,
        role,
        verified,
        iat: issued,
        exp: issued + SESSION_TTL_SEC
    };
    const encoded = b64urlEncode(JSON.stringify(payload));
    const sig = signHmac(encoded);
    return `${encoded}.${sig}`;
}

function parseSessionCookie(rawToken, nowSec) {
    if (!rawToken || typeof rawToken !== 'string') return null;
    const parts = rawToken.split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
    const [encoded, sig] = parts;
    const expected = signHmac(encoded);
    const sigBuf = Buffer.from(sig, 'utf8');
    const expBuf = Buffer.from(expected, 'utf8');
    if (sigBuf.length !== expBuf.length) return null;
    if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;

    let payload;
    try {
        payload = JSON.parse(b64urlDecode(encoded));
    } catch (e) {
        return null;
    }
    if (!payload || typeof payload !== 'object') return null;
    const now = Number.isFinite(nowSec) ? nowSec : Math.floor(Date.now() / 1000);
    if (!Number.isFinite(payload.exp) || now >= payload.exp) return null;
    if (!payload.email || typeof payload.email !== 'string') return null;

    const email = payload.email.trim().toLowerCase();
    const verified = payload.verified === true;
    const provider = payload.provider === 'google' ? 'google' : 'local';
    const adminEmail = getAdminEmail();
    const role = (provider === 'google' && verified && email === adminEmail) ? 'admin' : 'user';

    return {
        id: String(payload.id || `${provider}:${email}`),
        email,
        name: String(payload.name || email.split('@')[0]),
        picture: payload.picture ? String(payload.picture) : null,
        provider,
        role,
        verified
    };
}

function parseCookies(cookieHeader) {
    const out = {};
    if (!cookieHeader || typeof cookieHeader !== 'string') return out;
    const pairs = cookieHeader.split(';');
    for (const pair of pairs) {
        const idx = pair.indexOf('=');
        if (idx === -1) continue;
        const key = pair.slice(0, idx).trim();
        const val = pair.slice(idx + 1).trim();
        if (key) {
            try { out[key] = decodeURIComponent(val); } catch (e) { out[key] = val; }
        }
    }
    return out;
}

function verifySession(req) {
    const cookies = parseCookies(req && req.headers ? req.headers.cookie : '');
    return parseSessionCookie(cookies[COOKIE_NAME]);
}

function isSecureRequest(req) {
    const proto = String((req && req.headers && req.headers['x-forwarded-proto']) || '').split(',')[0].trim().toLowerCase();
    return proto === 'https' || Boolean(req && req.socket && req.socket.encrypted) || process.env.NODE_ENV === 'production';
}

function buildSetCookie(token, maxAge, req) {
    const parts = [
        `${COOKIE_NAME}=${encodeURIComponent(token)}`,
        'HttpOnly',
        'SameSite=Lax',
        'Path=/',
        `Max-Age=${maxAge}`
    ];
    if (isSecureRequest(req)) parts.push('Secure');
    return parts.join('; ');
}

function applyCorsAndJsonHeaders(req, res) {
    const origin = (req.headers && req.headers.origin) || '';
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    if (origin && allowedOrigin(origin, req.headers && req.headers.host)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    }
    return origin;
}

async function verifyGoogleCredential(credential, googleClientId, fetchImpl) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 10000);
    try {
        const url = `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`;
        const r = await fetchImpl(url, { method: 'GET', signal: ctrl.signal });
        if (!r.ok) {
            return { ok: false, error: 'invalid_google_token' };
        }
        const info = await r.json();
        if (!info || typeof info !== 'object') {
            return { ok: false, error: 'invalid_google_token' };
        }
        if (String(info.aud || '') !== googleClientId) {
            return { ok: false, error: 'invalid_audience' };
        }
        if (info.iss && info.iss !== 'accounts.google.com' && info.iss !== 'https://accounts.google.com') {
            return { ok: false, error: 'invalid_issuer' };
        }
        const emailVerified = info.email_verified === true || info.email_verified === 'true';
        if (!emailVerified || !info.email) {
            return { ok: false, error: 'email_not_verified' };
        }
        const exp = Number(info.exp);
        if (!Number.isFinite(exp) || Math.floor(Date.now() / 1000) >= exp) {
            return { ok: false, error: 'token_expired' };
        }
        const email = String(info.email).trim().toLowerCase();
        const adminEmail = getAdminEmail();
        return {
            ok: true,
            user: {
                id: 'google:' + String(info.sub || email).slice(0, 128),
                email,
                name: String(info.name || info.given_name || email.split('@')[0]).trim().slice(0, 120),
                picture: info.picture ? String(info.picture).slice(0, 512) : null,
                provider: 'google',
                role: email === adminEmail ? 'admin' : 'user',
                verified: true
            }
        };
    } catch (e) {
        return { ok: false, error: e && e.name === 'AbortError' ? 'google_verify_timeout' : 'google_verify_failed' };
    } finally {
        clearTimeout(timer);
    }
}

async function handler(req, res, fetchImpl) {
    fetchImpl = fetchImpl || fetch;
    const origin = applyCorsAndJsonHeaders(req, res);
    const send = (status, obj) => {
        res.statusCode = status;
        res.end(JSON.stringify(obj));
    };

    if (req.method === 'OPTIONS') {
        res.statusCode = 204;
        return res.end();
    }
    if (!allowedOrigin(origin, req.headers && req.headers.host)) {
        return send(403, { ok: false, error: 'origin_not_allowed' });
    }

    const googleClientId = env('GOOGLE_CLIENT_ID', '') || null;
    const adminEmail = getAdminEmail();
    const persistenceMode = isRedisConfigured() ? 'redis' : 'local';

    if (req.method === 'GET') {
        const user = verifySession(req);
        return send(200, {
            ok: true,
            googleConfigured: Boolean(googleClientId),
            googleClientId,
            adminEmail,
            persistenceMode,
            authenticated: Boolean(user),
            user
        });
    }

    if (req.method !== 'POST') {
        return send(405, { ok: false, error: 'method_not_allowed' });
    }

    let body;
    try {
        body = await readBody(req);
    } catch (e) {
        return send(400, { ok: false, error: e.message });
    }

    const action = String((body && body.action) || '').trim();

    if (action === 'logout') {
        res.setHeader('Set-Cookie', buildSetCookie('', 0, req));
        return send(200, { ok: true });
    }

    if (action === 'me') {
        const user = verifySession(req);
        return send(200, {
            ok: true,
            authenticated: Boolean(user),
            user
        });
    }

    if (action === 'google') {
        if (!googleClientId) {
            return send(503, { ok: false, error: 'google_not_configured' });
        }
        const credential = String((body && body.credential) || '').trim();
        if (!credential || credential.length > 4096) {
            return send(400, { ok: false, error: 'missing_credential' });
        }
        const verified = await verifyGoogleCredential(credential, googleClientId, fetchImpl);
        if (!verified.ok) {
            return send(401, { ok: false, error: verified.error });
        }
        const token = signSession(verified.user);
        res.setHeader('Set-Cookie', buildSetCookie(token, SESSION_TTL_SEC, req));
        return send(200, { ok: true, user: verified.user });
    }

    return send(400, { ok: false, error: 'unknown_action' });
}

const exported = (req, res) => handler(req, res);
exported.handler = handler;
exported.verifySession = verifySession;
exported.parseSessionCookie = parseSessionCookie;
exported.signSession = signSession;
exported.parseCookies = parseCookies;
exported.getAdminEmail = getAdminEmail;
exported.isRedisConfigured = isRedisConfigured;
exported.allowedOrigin = allowedOrigin;
exported.readBody = readBody;
exported.COOKIE_NAME = COOKIE_NAME;

module.exports = exported;
