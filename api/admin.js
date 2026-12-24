/**
 * Vercel Serverless Function: Trang quản trị & thống kê chuyên nghiệp cho Admin.
 * Không dùng thư viện ngoài (zero-dependency CommonJS).
 *
 * Bảo mật: Bắt buộc cookie phiên HMAC hợp lệ (từ api/auth.js) với:
 *   - verified === true
 *   - provider === 'google'
 *   - role === 'admin'
 *   - email.toLowerCase() === adminEmail.toLowerCase() (mặc định 'dnpn.ttqt@gmail.com')
 */
const auth = require('./auth.js');
const analytics = require('./analytics.js');

const APP_VERSION = '2.9.1';
const REDIS_SETTINGS_KEY = 'vn2k:admin:settings';
const ALLOWED_FLAG_KEYS = [
    'maintenanceMode',
    'guestSingleOnly',
    'allowAiFileIntake',
    'allowProjectMap',
    'allowMiniCad'
];

const DEFAULT_FLAGS = {
    maintenanceMode: false,
    guestSingleOnly: true,
    allowAiFileIntake: true,
    allowProjectMap: true,
    allowMiniCad: true
};

const env = (k, d = '') => (process.env[k] !== undefined && process.env[k] !== '' ? process.env[k] : d);

// Lưu trữ tạm trong bộ nhớ tiến trình khi không cấu hình Redis
let memSettings = {
    flags: Object.assign({}, DEFAULT_FLAGS),
    announcement: '',
    updatedAt: null
};

function sanitizeFlags(input, baseFlags) {
    const out = Object.assign({}, DEFAULT_FLAGS, baseFlags || {});
    if (!input || typeof input !== 'object') return out;
    for (const key of ALLOWED_FLAG_KEYS) {
        if (Object.prototype.hasOwnProperty.call(input, key)) {
            out[key] = Boolean(input[key]);
        }
    }
    return out;
}

function sanitizeAnnouncement(input) {
    if (input === undefined || input === null) return '';
    return String(input).replace(/\s+/g, ' ').trim().slice(0, 500);
}

function isAiConfigured() {
    return Boolean(
        env('GROQ_API_KEY') ||
        env('GEMINI_API_KEY') ||
        (env('AI_API_KEY') && env('AI_BASE_URL') && env('AI_MODEL'))
    );
}

async function loadSettings(fetchImpl) {
    if (auth.isRedisConfigured()) {
        try {
            const results = await analytics.redisPipeline([['GET', REDIS_SETTINGS_KEY]], fetchImpl);
            if (results && results[0]) {
                const parsed = JSON.parse(String(results[0]));
                return {
                    flags: sanitizeFlags(parsed.flags, DEFAULT_FLAGS),
                    announcement: sanitizeAnnouncement(parsed.announcement),
                    updatedAt: parsed.updatedAt || null,
                    scope: 'global'
                };
            }
            return {
                flags: Object.assign({}, DEFAULT_FLAGS),
                announcement: '',
                updatedAt: null,
                scope: 'global'
            };
        } catch (e) {
            // Rơi về bộ nhớ tiến trình trung thực khi Redis lỗi tạm thời
        }
    }
    return {
        flags: Object.assign({}, memSettings.flags),
        announcement: memSettings.announcement,
        updatedAt: memSettings.updatedAt,
        scope: 'server-memory'
    };
}

async function saveSettings(next, fetchImpl) {
    const payload = {
        flags: sanitizeFlags(next.flags, memSettings.flags),
        announcement: sanitizeAnnouncement(next.announcement),
        updatedAt: new Date().toISOString()
    };
    if (auth.isRedisConfigured()) {
        try {
            await analytics.redisPipeline([
                ['SET', REDIS_SETTINGS_KEY, JSON.stringify(payload)]
            ], fetchImpl);
            return Object.assign({ scope: 'global' }, payload);
        } catch (e) {
            // Rơi về bộ nhớ tiến trình khi Redis lỗi tạm thời
        }
    }
    memSettings = {
        flags: Object.assign({}, payload.flags),
        announcement: payload.announcement,
        updatedAt: payload.updatedAt
    };
    return Object.assign({ scope: 'server-memory' }, payload);
}

function checkAdminAuth(req) {
    const user = auth.verifySession(req);
    if (!user) return { ok: false, status: 401, error: 'unauthorized' };
    const adminEmail = auth.getAdminEmail();
    const isAdmin = (
        user.provider === 'google' &&
        user.verified === true &&
        user.role === 'admin' &&
        String(user.email || '').toLowerCase() === adminEmail
    );
    if (!isAdmin) return { ok: false, status: 403, error: 'forbidden' };
    return { ok: true, user, adminEmail };
}

async function handler(req, res, fetchImpl) {
    fetchImpl = fetchImpl || fetch;
    const origin = (req.headers && req.headers.origin) || '';
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    if (origin && auth.allowedOrigin(origin, req.headers && req.headers.host)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    }
    const send = (status, obj) => {
        res.statusCode = status;
        res.end(JSON.stringify(obj));
    };

    if (req.method === 'OPTIONS') {
        res.statusCode = 204;
        return res.end();
    }
    if (!auth.allowedOrigin(origin, req.headers && req.headers.host)) {
        return send(403, { ok: false, error: 'origin_not_allowed' });
    }

    const guard = checkAdminAuth(req);
    if (!guard.ok) {
        return send(guard.status, { ok: false, error: guard.error });
    }

    if (req.method === 'GET') {
        const parsed = new URL(req.url || '/api/admin', `http://${(req.headers && req.headers.host) || 'localhost'}`);
        const action = parsed.searchParams.get('action') || 'overview';
        if (action !== 'overview') {
            return send(400, { ok: false, error: 'unknown_action' });
        }

        const [snapshot, settings] = await Promise.all([
            analytics.getAnalyticsSnapshot(req, fetchImpl),
            loadSettings(fetchImpl)
        ]);

        return send(200, {
            ok: true,
            stats: {
                totalVisits: snapshot.totalVisits,
                activeUsers: snapshot.activeUsers,
                regions: snapshot.regions
            },
            dailyTrend: snapshot.dailyTrend,
            config: {
                version: APP_VERSION,
                adminEmail: guard.adminEmail,
                googleConfigured: Boolean(env('GOOGLE_CLIENT_ID')),
                redisConfigured: auth.isRedisConfigured(),
                aiConfigured: isAiConfigured()
            },
            flags: settings.flags,
            announcement: settings.announcement,
            scope: snapshot.scope
        });
    }

    if (req.method === 'POST') {
        let body;
        try {
            body = await auth.readBody(req);
        } catch (e) {
            return send(400, { ok: false, error: e.message });
        }
        const action = String((body && body.action) || '').trim();
        if (action !== 'update_settings') {
            return send(400, { ok: false, error: 'unknown_action' });
        }

        const current = await loadSettings(fetchImpl);
        const nextFlags = body.flags !== undefined ? sanitizeFlags(body.flags, current.flags) : current.flags;
        const nextAnnouncement = body.announcement !== undefined ? sanitizeAnnouncement(body.announcement) : current.announcement;
        const saved = await saveSettings({ flags: nextFlags, announcement: nextAnnouncement }, fetchImpl);

        return send(200, {
            ok: true,
            flags: saved.flags,
            announcement: saved.announcement,
            updatedAt: saved.updatedAt,
            scope: saved.scope
        });
    }

    return send(405, { ok: false, error: 'method_not_allowed' });
}

function resetSettingsForTest() {
    memSettings = {
        flags: Object.assign({}, DEFAULT_FLAGS),
        announcement: '',
        updatedAt: null
    };
}

const exported = (req, res) => handler(req, res);
exported.handler = handler;
exported._resetSettingsForTest = resetSettingsForTest;
exported.DEFAULT_FLAGS = DEFAULT_FLAGS;

module.exports = exported;
