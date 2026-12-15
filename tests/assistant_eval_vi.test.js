// v2.8.65 — Trợ lý tiếng Việt chấm trên 2 bộ đánh giá giữ riêng (không có trong dữ liệu huấn luyện):
// eval_vi.json (158 câu) và bộ mù eval_vi_b.json (88 câu, soạn sau khi khóa huấn luyện).
// Đường đi ngoại tuyến của app: quy tắc → sửa lỗi gõ → khớp câu mẫu an toàn. Câu ngoài phạm vi không được chạy lệnh.
const test = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('child_process');
const path = require('path');
const C = require('../assistant-core.js');
const G = require('../geodesy.js');
const DATA = require('../assistant-dataset.js');
const run = set => JSON.parse(execFileSync(process.execPath, [path.join(__dirname, '..', 'tools', 'ai', 'eval_router.js'), '--json', '--set=' + set]).toString());

test('bộ đánh giá A: ≥ 97% đúng, 0 lần chạy nhầm lệnh với câu ngoài phạm vi', () => {
    const r = run('a');
    assert.ok(r.acc >= 0.97, `độ chính xác ${r.ok}/${r.total}: ${JSON.stringify(r.fails.slice(0, 5))}`);
    assert.strictEqual(r.falseAction, 0);
});

test('bộ đánh giá mù B: ≥ 97% đúng, câu gõ sai ≥ 90%, 0 lần chạy nhầm lệnh', () => {
    const r = run('b');
    assert.ok(r.acc >= 0.97, `độ chính xác ${r.ok}/${r.total}: ${JSON.stringify(r.fails.slice(0, 5))}`);
    const [ok, n] = r.byGroup.sai_go;
    assert.ok(ok / n >= 0.9, `gõ sai ${ok}/${n}`);
    assert.strictEqual(r.falseAction, 0);
});

test('dữ liệu huấn luyện không chứa câu nào của 2 bộ đánh giá', () => {
    const held = new Set([...require('../tools/ai/eval_vi.json').items, ...require('../tools/ai/eval_vi_b.json').items].map(x => C.fold(x[0]).trim()));
    const leak = DATA.filter(d => held.has(C.fold(d[0]).trim()));
    assert.deepStrictEqual(leak.map(d => d[0]), []);
});

test('sửa lỗi gõ không đụng mã mốc / số, không đổi câu đã đúng', () => {
    assert.strictEqual(C.fixTypos('mo minicat', DATA), 'mo minicad');
    assert.strictEqual(C.fixTypos('ve da giat', DATA), 've da giac');
    assert.strictEqual(C.fixTypos('tim moc M12', DATA), null);
    assert.strictEqual(C.fixTypos('mở bản đồ', DATA), null);
});

test('câu có thể gây mất dữ liệu / ngoài phạm vi bị chặn ngay ở quy tắc', () => {
    const ctx = { provinces: G.VN_PROVINCES };
    assert.strictEqual(C.route('xóa hết dữ liệu', ctx).args.blocked, 'destructive');
    assert.strictEqual(C.route('dịch câu này sang tiếng anh', ctx).args.blocked, 'translate');
    assert.strictEqual(C.understand('xoá toàn bộ mốc đi', ctx, DATA).by, 'rules');
});
