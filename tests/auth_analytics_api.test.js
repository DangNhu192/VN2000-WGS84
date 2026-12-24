const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { Readable } = require('stream');

const ROOT = path.join(__dirname, '..');
const auth = require('../api/auth.js');
const analytics = require('../api/analytics.js');
const admin = require('../api/admin.js');

function createMockReq({ method = 'GET', url = '/', headers = {}, body = null } = {}) {
    const req = Readable.from(body !== null && typeof body === 'string' ? [body] : []);
    req.method = method;
    req.url = url;
    req.headers = Object.assign({ host: 'localhost:8080' }, headers);
    req.socket = { remoteAddress: '127.0.0.1', encrypted: false };
    if (body !== null && typeof body === 'object') {
        req.body = body;
    }
    return req;
}

function createMockRes() {
    const headers = {};
    let raw = '';
    return {
        statusCode: 200,
        headers,
        setHeader(k, v) {
            headers[String(k).toLowerCase()] = v;
        },
        getHeader(k) {
            return headers[String(k).toLowerCase()];
        },
        end(chunk) {
            if (chunk) raw += String(chunk);
        },
        json() {
            return raw ? JSON.parse(raw) : null;
        },
        text() {
            return raw;
        }
    };
}

function withEnv(vars, fn) {
    const prev = {};
    for (const k of Object.keys(vars)) {
        prev[k] = process.env[k];
        if (vars[k] === undefined || vars[k] === null) delete process.env[k];
        else process.env[k] = String(vars[k]);
    }
    const restore = () => {
        for (const k of Object.keys(vars)) {
            if (prev[k] === undefined) delete process.env[k];
            else process.env[k] = prev[k];
        }
    };
    try {
        const res = fn();
        if (res && typeof res.then === 'function') {
            return res.finally(restore);
        }
        restore();
        return res;
    } catch (e) {
        restore();
        throw e;
    }
}

test('GET /api/auth trả readiness chuẩn, Cache-Control: no-store và không lộ secret', async () => {
    await withEnv({
        GOOGLE_CLIENT_ID: undefined,
        ADMIN_EMAIL: undefined,
        AUTH_SESSION_SECRET: 'super-secret-do-not-expose',
        UPSTASH_REDIS_REST_URL: undefined,
        UPSTASH_REDIS_REST_TOKEN: undefined
    }, async () => {
        const req = createMockReq({ method: 'GET', url: '/api/auth' });
        const res = createMockRes();
        await auth.handler(req, res);

        assert.equal(res.statusCode, 200);
        assert.equal(res.getHeader('cache-control'), 'no-store');
        const body = res.json();
        assert.equal(body.ok, true);
        assert.equal(body.googleConfigured, false);
        assert.equal(body.googleClientId, null);
        assert.equal(body.adminEmail, 'dnpn.ttqt@gmail.com');
        assert.equal(body.persistenceMode, 'local');
        assert.equal(body.authenticated, false);
        assert.equal(body.user, null);
        assert.ok(!res.text().includes('super-secret-do-not-expose'));
    });
});

test('POST /api/auth { action: google } thiếu GOOGLE_CLIENT_ID trả 503 google_not_configured', async () => {
    await withEnv({ GOOGLE_CLIENT_ID: undefined }, async () => {
        const req = createMockReq({
            method: 'POST',
            url: '/api/auth',
            body: { action: 'google', credential: 'fake.jwt.token' }
        });
        const res = createMockRes();
        await auth.handler(req, res);

        assert.equal(res.statusCode, 503);
        assert.deepEqual(res.json(), { ok: false, error: 'google_not_configured' });
    });
});

test('POST /api/auth xác minh Google ID token: cấp admin STRICT cho dnpn.ttqt@gmail.com đã verified', async () => {
    const clientId = 'test-google-client.apps.googleusercontent.com';
    const futureExp = Math.floor(Date.now() / 1000) + 3600;

    await withEnv({
        GOOGLE_CLIENT_ID: clientId,
        ADMIN_EMAIL: 'dnpn.ttqt@gmail.com',
        AUTH_SESSION_SECRET: 'hmac-test-key-123456'
    }, async () => {
        const mockAdminFetch = async () => ({
            ok: true,
            json: async () => ({
                aud: clientId,
                iss: 'https://accounts.google.com',
                sub: 'google-sub-admin-1',
                email: 'DNPN.TTQT@gmail.com',
                email_verified: 'true',
                name: 'Admin VN2000',
                picture: 'https://example.com/admin.png',
                exp: String(futureExp)
            })
        });

        const req1 = createMockReq({
            method: 'POST',
            url: '/api/auth',
            headers: { 'x-forwarded-proto': 'https' },
            body: { action: 'google', credential: 'valid-admin-id-token' }
        });
        const res1 = createMockRes();
        await auth.handler(req1, res1, mockAdminFetch);

        assert.equal(res1.statusCode, 200);
        const body1 = res1.json();
        assert.equal(body1.ok, true);
        assert.equal(body1.user.role, 'admin');
        assert.equal(body1.user.verified, true);
        assert.equal(body1.user.email, 'dnpn.ttqt@gmail.com');
        const setCookie = res1.getHeader('set-cookie');
        assert.ok(setCookie.startsWith('vn2k_session='));
        assert.ok(setCookie.includes('HttpOnly'));
        assert.ok(setCookie.includes('SameSite=Lax'));
        assert.ok(setCookie.includes('Path=/'));
        assert.ok(setCookie.includes('Secure'));

        // Email khác verified chỉ được role: 'user'
        const mockUserFetch = async () => ({
            ok: true,
            json: async () => ({
                aud: clientId,
                iss: 'https://accounts.google.com',
                sub: 'google-sub-user-2',
                email: 'user@example.com',
                email_verified: true,
                name: 'Normal User',
                exp: String(futureExp)
            })
        });
        const req2 = createMockReq({
            method: 'POST',
            url: '/api/auth',
            body: { action: 'google', credential: 'valid-user-id-token' }
        });
        const res2 = createMockRes();
        await auth.handler(req2, res2, mockUserFetch);
        assert.equal(res2.statusCode, 200);
        assert.equal(res2.json().user.role, 'user');

        // Email admin nhưng chưa verified → từ chối 401
        const mockUnverifiedFetch = async () => ({
            ok: true,
            json: async () => ({
                aud: clientId,
                sub: 'google-sub-admin-fake',
                email: 'dnpn.ttqt@gmail.com',
                email_verified: 'false',
                exp: String(futureExp)
            })
        });
        const req3 = createMockReq({
            method: 'POST',
            url: '/api/auth',
            body: { action: 'google', credential: 'unverified-admin-token' }
        });
        const res3 = createMockRes();
        await auth.handler(req3, res3, mockUnverifiedFetch);
        assert.equal(res3.statusCode, 401);
        assert.equal(res3.json().error, 'email_not_verified');

        // Sai audience → từ chối 401
        const mockBadAudFetch = async () => ({
            ok: true,
            json: async () => ({
                aud: 'wrong-client-id',
                email: 'dnpn.ttqt@gmail.com',
                email_verified: true,
                exp: String(futureExp)
            })
        });
        const req4 = createMockReq({
            method: 'POST',
            url: '/api/auth',
            body: { action: 'google', credential: 'bad-aud-token' }
        });
        const res4 = createMockRes();
        await auth.handler(req4, res4, mockBadAudFetch);
        assert.equal(res4.statusCode, 401);
        assert.equal(res4.json().error, 'invalid_audience');

        // Logout xóa cookie
        const reqOut = createMockReq({
            method: 'POST',
            url: '/api/auth',
            body: { action: 'logout' }
        });
        const resOut = createMockRes();
        await auth.handler(reqOut, resOut);
        assert.equal(resOut.statusCode, 200);
        assert.ok(resOut.getHeader('set-cookie').includes('Max-Age=0'));
    });
});

test('HMAC session cookie: xác minh, từ chối giả mạo/hết hạn và chống leo quyền local', () => {
    withEnv({ AUTH_SESSION_SECRET: 'hmac-test-secret-xyz' }, () => {
        const token = auth.signSession({
            id: 'google:123',
            email: 'dnpn.ttqt@gmail.com',
            name: 'Admin',
            provider: 'google',
            verified: true,
            role: 'admin'
        });
        const parsed = auth.parseSessionCookie(token);
        assert.ok(parsed);
        assert.equal(parsed.role, 'admin');

        // Sửa chữ ký → null
        const tamperedSig = token.slice(0, -1) + (token.endsWith('a') ? 'b' : 'a');
        assert.equal(auth.parseSessionCookie(tamperedSig), null);

        // Sửa payload nhưng giữ chữ ký cũ → null
        const [enc, sig] = token.split('.');
        const fakePayload = Buffer.from(JSON.stringify({ email: 'dnpn.ttqt@gmail.com', role: 'admin', verified: true, provider: 'google', exp: 9999999999 })).toString('base64url');
        assert.equal(auth.parseSessionCookie(`${fakePayload}.${sig}`), null);
        assert.ok(enc !== fakePayload);

        // Hết hạn → null
        assert.equal(auth.parseSessionCookie(token, Math.floor(Date.now() / 1000) + 8 * 24 * 3600), null);

        // Tài khoản local dù cố đặt email admin + role admin vẫn bị hạ xuống 'user'
        const localToken = auth.signSession({
            id: 'local:1',
            email: 'dnpn.ttqt@gmail.com',
            name: 'Local Spoof',
            provider: 'local',
            verified: true,
            role: 'admin'
        });
        const localParsed = auth.parseSessionCookie(localToken);
        assert.equal(localParsed.role, 'user');
    });
});

test('/api/analytics: không số giả, đếm thật visit/heartbeat/leave và phân loại x-vercel-ip-country', async () => {
    await withEnv({
        UPSTASH_REDIS_REST_URL: undefined,
        UPSTASH_REDIS_REST_TOKEN: undefined
    }, async () => {
        analytics._resetMemoryForTest();

        // GET ban đầu = 0 hoàn toàn (zero fake/random seed)
        const r0 = createMockRes();
        await analytics.handler(createMockReq({ method: 'GET', url: '/api/analytics' }), r0);
        assert.equal(r0.statusCode, 200);
        assert.equal(r0.getHeader('cache-control'), 'no-store');
        const initSnap = r0.json();
        assert.equal(initSnap.ok, true);
        assert.equal(initSnap.totalVisits, 0);
        assert.equal(initSnap.activeUsers, 0);
        assert.equal(initSnap.region, 'UNKNOWN');
        assert.equal(initSnap.countryCode, 'UNKNOWN');
        assert.equal(initSnap.scope, 'server-memory');
        assert.deepEqual(initSnap.regions, { VN: 0, other: 0, countries: {} });

        // Visit từ Việt Nam
        const r1 = createMockRes();
        await analytics.handler(createMockReq({
            method: 'POST',
            url: '/api/analytics',
            headers: { 'x-vercel-ip-country': 'VN' },
            body: { sessionId: 'sess-vn-1', event: 'visit' }
        }), r1);
        const s1 = r1.json();
        assert.equal(s1.totalVisits, 1);
        assert.equal(s1.activeUsers, 1);
        assert.equal(s1.region, 'VN');
        assert.equal(s1.countryCode, 'VN');
        assert.equal(s1.regions.VN, 1);
        assert.equal(s1.regions.other, 0);
        assert.equal(s1.regions.countries.VN, 1);

        // Visit từ Mỹ (US → OTHER)
        const r2 = createMockRes();
        await analytics.handler(createMockReq({
            method: 'POST',
            url: '/api/analytics',
            headers: { 'x-vercel-ip-country': 'us' },
            body: { sessionId: 'sess-us-2', event: 'visit' }
        }), r2);
        const s2 = r2.json();
        assert.equal(s2.totalVisits, 2);
        assert.equal(s2.activeUsers, 2);
        assert.equal(s2.region, 'OTHER');
        assert.equal(s2.countryCode, 'US');
        assert.equal(s2.regions.VN, 1);
        assert.equal(s2.regions.other, 1);
        assert.equal(s2.regions.countries.US, 1);

        // Heartbeat không tăng totalVisits
        const r3 = createMockRes();
        await analytics.handler(createMockReq({
            method: 'POST',
            url: '/api/analytics',
            headers: { 'x-vercel-ip-country': 'VN' },
            body: { sessionId: 'sess-vn-1', event: 'heartbeat' }
        }), r3);
        assert.equal(r3.json().totalVisits, 2);
        assert.equal(r3.json().activeUsers, 2);

        // Leave giảm activeUsers nhưng giữ nguyên totalVisits
        const r4 = createMockRes();
        await analytics.handler(createMockReq({
            method: 'POST',
            url: '/api/analytics',
            headers: { 'x-vercel-ip-country': 'VN' },
            body: { sessionId: 'sess-vn-1', event: 'leave' }
        }), r4);
        assert.equal(r4.json().totalVisits, 2);
        assert.equal(r4.json().activeUsers, 1);

        // GET không tăng totalVisits
        const r5 = createMockRes();
        await analytics.handler(createMockReq({ method: 'GET', url: '/api/analytics' }), r5);
        assert.equal(r5.json().totalVisits, 2);
        assert.equal(r5.json().activeUsers, 1);
        assert.equal(r5.json().dailyTrend.length, 1);
        assert.equal(r5.json().dailyTrend[0].visits, 2);
    });
});

test('/api/analytics: chế độ Upstash Redis REST trả scope global', async () => {
    await withEnv({
        UPSTASH_REDIS_REST_URL: 'https://mock-redis.upstash.io',
        UPSTASH_REDIS_REST_TOKEN: 'mock-token'
    }, async () => {
        const mockRedisFetch = async (url, opts) => {
            assert.ok(url.endsWith('/pipeline'));
            assert.equal(opts.headers.Authorization, 'Bearer mock-token');
            const cmds = JSON.parse(opts.body);
            const result = cmds.map((c) => {
                if (c[0] === 'GET') return { result: '42' };
                if (c[0] === 'ZCARD') return { result: 5 };
                if (c[0] === 'HGETALL' && c[1].endsWith('regions')) return { result: ['VN', '30', 'OTHER', '12'] };
                if (c[0] === 'HGETALL' && c[1].endsWith('countries')) return { result: ['VN', '30', 'JP', '12'] };
                if (c[0] === 'HGETALL' && c[1].endsWith('daily')) return { result: ['2026-12-23', '7'] };
                return { result: 1 };
            });
            return { ok: true, json: async () => result };
        };

        const res = createMockRes();
        await analytics.handler(createMockReq({
            method: 'GET',
            url: '/api/analytics',
            headers: { 'x-vercel-ip-country': 'VN' }
        }), res, mockRedisFetch);
        assert.equal(res.statusCode, 200);
        const snap = res.json();
        assert.equal(snap.scope, 'global');
        assert.equal(snap.totalVisits, 42);
        assert.equal(snap.activeUsers, 5);
        assert.equal(snap.regions.VN, 30);
        assert.equal(snap.regions.other, 12);
        assert.equal(snap.regions.countries.JP, 12);
    });
});

test('/api/admin: chặn 401/403 và cho phép admin dnpn.ttqt@gmail.com xem overview + cập nhật cài đặt', async () => {
    await withEnv({
        ADMIN_EMAIL: 'dnpn.ttqt@gmail.com',
        AUTH_SESSION_SECRET: 'admin-test-secret-789',
        GOOGLE_CLIENT_ID: 'client-id-123',
        UPSTASH_REDIS_REST_URL: undefined,
        UPSTASH_REDIS_REST_TOKEN: undefined,
        GROQ_API_KEY: 'groq-present'
    }, async () => {
        analytics._resetMemoryForTest();
        admin._resetSettingsForTest();

        // 1. Không có cookie → 401
        const r401 = createMockRes();
        await admin.handler(createMockReq({ method: 'GET', url: '/api/admin?action=overview' }), r401);
        assert.equal(r401.statusCode, 401);

        // 2. Có cookie user thường → 403
        const userToken = auth.signSession({
            id: 'google:user-99',
            email: 'other@gmail.com',
            name: 'Other',
            provider: 'google',
            verified: true,
            role: 'user'
        });
        const r403 = createMockRes();
        await admin.handler(createMockReq({
            method: 'GET',
            url: '/api/admin?action=overview',
            headers: { cookie: `vn2k_session=${encodeURIComponent(userToken)}` }
        }), r403);
        assert.equal(r403.statusCode, 403);

        // 3. Admin hợp lệ → 200 overview
        const adminToken = auth.signSession({
            id: 'google:admin-1',
            email: 'dnpn.ttqt@gmail.com',
            name: 'Admin',
            provider: 'google',
            verified: true,
            role: 'admin'
        });
        const adminCookie = `vn2k_session=${encodeURIComponent(adminToken)}`;

        const rOverview = createMockRes();
        await admin.handler(createMockReq({
            method: 'GET',
            url: '/api/admin?action=overview',
            headers: { cookie: adminCookie }
        }), rOverview);
        assert.equal(rOverview.statusCode, 200);
        const ov = rOverview.json();
        assert.equal(ov.ok, true);
        assert.equal(ov.config.version, '2.9.1');
        assert.equal(ov.config.adminEmail, 'dnpn.ttqt@gmail.com');
        assert.equal(ov.config.googleConfigured, true);
        assert.equal(ov.config.redisConfigured, false);
        assert.equal(ov.config.aiConfigured, true);
        assert.equal(ov.scope, 'server-memory');
        assert.equal(ov.flags.guestSingleOnly, true);

        // 4. Cập nhật settings (chỉ nhận key hợp lệ)
        const rUpdate = createMockRes();
        await admin.handler(createMockReq({
            method: 'POST',
            url: '/api/admin',
            headers: { cookie: adminCookie },
            body: {
                action: 'update_settings',
                flags: { maintenanceMode: true, allowMiniCad: false, sneakyKey: true },
                announcement: '  Bảo trì định kỳ lúc 22:00  '
            }
        }), rUpdate);
        assert.equal(rUpdate.statusCode, 200);
        const up = rUpdate.json();
        assert.equal(up.ok, true);
        assert.equal(up.flags.maintenanceMode, true);
        assert.equal(up.flags.allowMiniCad, false);
        assert.equal(Object.prototype.hasOwnProperty.call(up.flags, 'sneakyKey'), false);
        assert.equal(up.announcement, 'Bảo trì định kỳ lúc 22:00');
    });
});

test('sw.js: biên dịch được, bypass /api/* và các host auth/analytics/geo động, giữ nguyên rule cũ', () => {
    const swSrc = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    assert.doesNotThrow(() => new vm.Script(swSrc, { filename: 'sw.js' }));

    assert.ok(swSrc.includes("if (url.origin === location.origin && (url.pathname === '/api' || url.pathname.startsWith('/api/'))) return;"));
    for (const host of [
        'accounts.google.com',
        'oauth2.googleapis.com',
        'www.googleapis.com',
        'identitytoolkit.googleapis.com',
        'securetoken.googleapis.com',
        'firestore.googleapis.com',
        'ipapi.co',
        'ipwho.is',
        '.supabase.co'
    ]) {
        assert.ok(swSrc.includes(host), `sw.js thiếu bypass cho ${host}`);
    }

    // Chạy mô phỏng fetch listener để xác nhận bypass gọi return sớm (không gọi event.respondWith)
    let fetchHandler = null;
    const sandbox = {
        URL,
        location: { origin: 'https://vn2000.example' },
        self: {
            addEventListener(type, fn) {
                if (type === 'fetch') fetchHandler = fn;
            },
            skipWaiting() {}
        },
        caches: { open() {}, match() {} },
        fetch() {}
    };
    vm.runInNewContext(swSrc, sandbox);
    assert.equal(typeof fetchHandler, 'function');

    const bypassUrls = [
        'https://vn2000.example/api/auth',
        'https://vn2000.example/api/analytics?x=1',
        'https://vn2000.example/api/admin?action=overview',
        'https://accounts.google.com/gsi/client',
        'https://oauth2.googleapis.com/tokeninfo?id_token=abc',
        'https://ipapi.co/json/',
        'https://ipwho.is/',
        'https://myproj.supabase.co/rest/v1/visits'
    ];
    for (const u of bypassUrls) {
        let responded = false;
        fetchHandler({
            request: { method: 'GET', url: u, headers: { get: () => '' } },
            respondWith() { responded = true; }
        });
        assert.equal(responded, false, `sw.js phải bypass network-only cho ${u}`);
    }

    // Xác nhận bảo toàn các quy tắc cũ
    assert.ok(swSrc.includes("const NETWORK_TIMEOUT_MS = 3000;"));
    assert.ok(swSrc.includes("const DATA_CACHE = 'vn2000-data-admin-2025-07-01';"));
    assert.ok(swSrc.includes("if (cachedResponse && !(cachedResponse.type === 'opaque' && req.mode === 'cors')) return cachedResponse;"));
});

test('server.js: mount đầy đủ /api/auth, /api/analytics, /api/admin', () => {
    const serverSrc = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
    assert.ok(serverSrc.includes("req.url === '/api/auth'"));
    assert.ok(serverSrc.includes("require('./api/auth.js')"));
    assert.ok(serverSrc.includes("req.url === '/api/analytics'"));
    assert.ok(serverSrc.includes("require('./api/analytics.js')"));
    assert.ok(serverSrc.includes("req.url === '/api/admin'"));
    assert.ok(serverSrc.includes("require('./api/admin.js')"));
});
