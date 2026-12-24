/**
 * Vercel Serverless Function: Thống kê lượt truy cập, người dùng đang hoạt động & khu vực (VN / Quốc gia khác).
 * Không dùng thư viện ngoài (zero-dependency CommonJS).
 *
 * Nguồn khu vực: header `x-vercel-ip-country` (ISO 2 chữ cái viết hoa, vd: 'VN', 'US', 'JP').
 *   - 'VN' → region 'VN'
 *   - mã ISO hợp lệ khác → region 'OTHER'
 *   - không có header → countryCode 'UNKNOWN', region 'UNKNOWN'
 *
 * Lưu trữ:
 *   - Khi có UPSTASH_REDIS_REST_URL & UPSTASH_REDIS_REST_TOKEN → Redis REST (scope: 'global', TTL active 90s).
 *   - Khi không có → bộ nhớ tiến trình (scope: 'server-memory', khởi tạo từ 0, KHÔNG số giả/ngẫu nhiên).
 */
const auth = require('./auth.js');

const ACTIVE_TTL_MS = 90 * 1000;
const MAX_DAYS_TREND = 30;
const REDIS_PREFIX = 'vn2k:analytics:';

const env = (k, d = '') => (process.env[k] !== undefined && process.env[k] !== '' ? process.env[k] : d);

function isRedisConfigured() {
    return Boolean(env('UPSTASH_REDIS_REST_URL') && env('UPSTASH_REDIS_REST_TOKEN'));
}

function getCountryInfo(req) {
    const raw = req && req.headers ? req.headers['x-vercel-ip-country'] : '';
    const code = String(raw || '').trim().toUpperCase();
    if (/^[A-Z]{2}$/.test(code)) {
        return {
            countryCode: code,
            region: code === 'VN' ? 'VN' : 'OTHER'
        };
    }
    return {
        countryCode: 'UNKNOWN',
        region: 'UNKNOWN'
    };
}

function sanitizeSessionId(raw) {
    const cleaned = String(raw || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
    if (!cleaned) return '';
    return cleaned.slice(0, 64);
}

function todayKey(nowMs) {
    return new Date(nowMs).toISOString().slice(0, 10);
}

// ---- Bộ nhớ tiến trình trung thực (khởi tạo 0, không sinh số giả) ----
const memState = {
    totalVisits: 0,
    activeSessions: new Map(), // sessionId -> expiresAtMs
    regions: {
        VN: 0,
        other: 0,
        countries: {}
    },
    daily: {} // YYYY-MM-DD -> visits
};

function pruneMemoryActive(nowMs) {
    for (const [sid, exp] of memState.activeSessions.entries()) {
        if (exp <= nowMs) memState.activeSessions.delete(sid);
    }
}

function formatDailyTrend(dailyObj) {
    return Object.keys(dailyObj || {})
        .sort()
        .slice(-MAX_DAYS_TREND)
        .map((date) => ({ date, visits: Number(dailyObj[date]) || 0 }));
}

function readMemorySnapshot(req, nowMs) {
    pruneMemoryActive(nowMs);
    const { countryCode, region } = getCountryInfo(req);
    return {
        ok: true,
        totalVisits: memState.totalVisits,
        activeUsers: memState.activeSessions.size,
        region,
        countryCode,
        regions: {
            VN: memState.regions.VN,
            other: memState.regions.other,
            countries: Object.assign({}, memState.regions.countries)
        },
        dailyTrend: formatDailyTrend(memState.daily),
        scope: 'server-memory'
    };
}

function recordMemoryEvent(req, { sessionId, event, regionHint }, nowMs) {
    pruneMemoryActive(nowMs);
    const { countryCode, region } = getCountryInfo(req);

    if (event === 'visit') {
        memState.totalVisits += 1;
        const day = todayKey(nowMs);
        memState.daily[day] = (memState.daily[day] || 0) + 1;
        const hint = String(regionHint || '').trim().toUpperCase();
        const bucket = region !== 'UNKNOWN' ? region : (hint === 'VN' || hint === 'OTHER' ? hint : 'UNKNOWN');
        if (bucket === 'VN') {
            memState.regions.VN += 1;
            const cKey = countryCode !== 'UNKNOWN' ? countryCode : 'VN';
            memState.regions.countries[cKey] = (memState.regions.countries[cKey] || 0) + 1;
        } else if (bucket === 'OTHER') {
            memState.regions.other += 1;
            if (countryCode !== 'UNKNOWN') {
                memState.regions.countries[countryCode] = (memState.regions.countries[countryCode] || 0) + 1;
            }
        }
        if (sessionId) memState.activeSessions.set(sessionId, nowMs + ACTIVE_TTL_MS);
    } else if (event === 'heartbeat') {
        if (sessionId) memState.activeSessions.set(sessionId, nowMs + ACTIVE_TTL_MS);
    } else if (event === 'leave') {
        if (sessionId) memState.activeSessions.delete(sessionId);
    }

    return readMemorySnapshot(req, nowMs);
}

// ---- Upstash Redis REST (native fetch, pipeline) ----
async function redisPipeline(commands, fetchImpl) {
    const baseUrl = String(env('UPSTASH_REDIS_REST_URL')).replace(/\/+$/, '');
    const token = env('UPSTASH_REDIS_REST_TOKEN');
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    try {
        const r = await fetchImpl(`${baseUrl}/pipeline`, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(commands),
            signal: ctrl.signal
        });
        if (!r.ok) {
            throw new Error(`redis_http_${r.status}`);
        }
        const data = await r.json();
        return Array.isArray(data) ? data.map((item) => (item && item.result !== undefined ? item.result : null)) : [];
    } finally {
        clearTimeout(timer);
    }
}

function hashToObject(arr) {
    const out = {};
    if (!Array.isArray(arr)) return out;
    for (let i = 0; i < arr.length; i += 2) {
        const k = String(arr[i] || '');
        const v = Number(arr[i + 1]) || 0;
        if (k) out[k] = v;
    }
    return out;
}

async function readRedisSnapshot(req, fetchImpl, nowMs) {
    const results = await redisPipeline([
        ['ZREMRANGEBYSCORE', REDIS_PREFIX + 'active', '-inf', String(nowMs)],
        ['GET', REDIS_PREFIX + 'total'],
        ['ZCARD', REDIS_PREFIX + 'active'],
        ['HGETALL', REDIS_PREFIX + 'regions'],
        ['HGETALL', REDIS_PREFIX + 'countries'],
        ['HGETALL', REDIS_PREFIX + 'daily']
    ], fetchImpl);

    const { countryCode, region } = getCountryInfo(req);
    const totalVisits = Number(results[1]) || 0;
    const activeUsers = Number(results[2]) || 0;
    const regionHash = hashToObject(results[3]);
    const countries = hashToObject(results[4]);
    const dailyObj = hashToObject(results[5]);

    return {
        ok: true,
        totalVisits,
        activeUsers,
        region,
        countryCode,
        regions: {
            VN: regionHash.VN || 0,
            other: regionHash.OTHER || 0,
            countries
        },
        dailyTrend: formatDailyTrend(dailyObj),
        scope: 'global'
    };
}

async function recordRedisEvent(req, { sessionId, event, regionHint }, fetchImpl, nowMs) {
    const { countryCode, region } = getCountryInfo(req);
    const cmds = [
        ['ZREMRANGEBYSCORE', REDIS_PREFIX + 'active', '-inf', String(nowMs)]
    ];

    if (event === 'visit') {
        cmds.push(['INCR', REDIS_PREFIX + 'total']);
        cmds.push(['HINCRBY', REDIS_PREFIX + 'daily', todayKey(nowMs), '1']);
        const hint = String(regionHint || '').trim().toUpperCase();
        const bucket = region !== 'UNKNOWN' ? region : (hint === 'VN' || hint === 'OTHER' ? hint : 'UNKNOWN');
        if (bucket === 'VN') {
            cmds.push(['HINCRBY', REDIS_PREFIX + 'regions', 'VN', '1']);
            const cKey = countryCode !== 'UNKNOWN' ? countryCode : 'VN';
            cmds.push(['HINCRBY', REDIS_PREFIX + 'countries', cKey, '1']);
        } else if (bucket === 'OTHER') {
            cmds.push(['HINCRBY', REDIS_PREFIX + 'regions', 'OTHER', '1']);
            if (countryCode !== 'UNKNOWN') {
                cmds.push(['HINCRBY', REDIS_PREFIX + 'countries', countryCode, '1']);
            }
        }
        if (sessionId) cmds.push(['ZADD', REDIS_PREFIX + 'active', String(nowMs + ACTIVE_TTL_MS), sessionId]);
    } else if (event === 'heartbeat') {
        if (sessionId) cmds.push(['ZADD', REDIS_PREFIX + 'active', String(nowMs + ACTIVE_TTL_MS), sessionId]);
    } else if (event === 'leave') {
        if (sessionId) cmds.push(['ZREM', REDIS_PREFIX + 'active', sessionId]);
    }

    await redisPipeline(cmds, fetchImpl);
    return readRedisSnapshot(req, fetchImpl, nowMs);
}

async function getAnalyticsSnapshot(req, fetchImpl) {
    fetchImpl = fetchImpl || fetch;
    const nowMs = Date.now();
    if (isRedisConfigured()) {
        try {
            return await readRedisSnapshot(req, fetchImpl, nowMs);
        } catch (e) {
            return readMemorySnapshot(req, nowMs);
        }
    }
    return readMemorySnapshot(req, nowMs);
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

    const nowMs = Date.now();

    if (req.method === 'GET') {
        const snapshot = await getAnalyticsSnapshot(req, fetchImpl);
        return send(200, snapshot);
    }

    if (req.method !== 'POST') {
        return send(405, { ok: false, error: 'method_not_allowed' });
    }

    let body;
    try {
        body = await auth.readBody(req);
    } catch (e) {
        return send(400, { ok: false, error: e.message });
    }

    const event = String((body && body.event) || 'visit').trim().toLowerCase();
    if (!['visit', 'heartbeat', 'leave'].includes(event)) {
        return send(400, { ok: false, error: 'invalid_event' });
    }
    const sessionId = sanitizeSessionId(body && body.sessionId);
    const regionHint = body && body.regionHint ? String(body.regionHint) : '';

    if (isRedisConfigured()) {
        try {
            const snap = await recordRedisEvent(req, { sessionId, event, regionHint }, fetchImpl, nowMs);
            return send(200, snap);
        } catch (e) {
            const fallback = recordMemoryEvent(req, { sessionId, event, regionHint }, nowMs);
            return send(200, fallback);
        }
    }

    const snap = recordMemoryEvent(req, { sessionId, event, regionHint }, nowMs);
    return send(200, snap);
}

function resetMemoryForTest() {
    memState.totalVisits = 0;
    memState.activeSessions.clear();
    memState.regions.VN = 0;
    memState.regions.other = 0;
    memState.regions.countries = {};
    memState.daily = {};
}

const exported = (req, res) => handler(req, res);
exported.handler = handler;
exported.getAnalyticsSnapshot = getAnalyticsSnapshot;
exported.getCountryInfo = getCountryInfo;
exported.redisPipeline = redisPipeline;
exported._resetMemoryForTest = resetMemoryForTest;

module.exports = exported;
