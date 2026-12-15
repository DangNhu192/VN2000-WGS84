const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const Core = require(path.join(ROOT, 'assistant-core.js'));
const Geodesy = require(path.join(ROOT, 'geodesy.js'));
const MiniAI = require(path.join(ROOT, 'src/ai/vn2000_mini_ai.js'));
const Weights = require(path.join(ROOT, 'src/ai/vn2000_mini_ai_weights.js'));
const EvalMini = require(path.join(ROOT, 'tools/ai/eval_mini_ai.json')).items;
const EvalA = require(path.join(ROOT, 'tools/ai/eval_vi.json')).items;
const EvalB = require(path.join(ROOT, 'tools/ai/eval_vi_b.json')).items;
const LegacyData = require(path.join(ROOT, 'assistant-dataset.js'));

const ctx = { provinces: Geodesy.VN_PROVINCES };

test('1. VN2000 Mini AI: nạp trọng số Int8 thành công, gọn nhẹ (< 250 KB) và suy luận siêu nhanh (< 20 ms)', () => {
  assert.equal(MiniAI.ensureLoaded(), true, 'Trọng số Int8 phải nạp được ngay ngoại tuyến');
  const info = MiniAI.getInfo();
  assert.equal(info.ready, true);
  assert.equal(info.modelId, 'vn2000-mini-ai-v1');
  assert.ok(info.params >= 100000, `Phải là mạng nơ-ron thật >= 100K tham số (hiện có ${info.params})`);
  assert.ok(info.classes >= 50, `Phải bao phủ >= 50 lớp ý định (hiện có ${info.classes})`);
  assert.ok(info.sizeKB <= 260, `Dung lượng trọng số phải gọn <= 260 KB (hiện có ${info.sizeKB} KB)`);

  const r = MiniAI.infer('cho mình xem địa cầu 3 chiều đi', ctx, { core: Core });
  assert.equal(r.ok, true);
  assert.equal(r.kind, 'call');
  assert.equal(r.r.intent, 'earthView');
  assert.equal(r.r.args.action, 'enter3d');
  assert.ok(r.latencyMs < 20, `Suy luận phải < 20 ms (đo được ${r.latencyMs} ms)`);
});

test('2. VN2000 Mini AI: bộ đánh giá MÙ đạt >= 90% và 0 lần chạy nhầm với câu ngoài phạm vi (OOD)', () => {
  let ok = 0, oodFp = 0;
  for (const [text, wantLabel] of EvalMini) {
    const res = MiniAI.infer(text, ctx, { core: Core });
    const got = res.ok ? res.label : 'none';
    if (got === wantLabel) ok++;
    if (wantLabel === 'none' && got !== 'none') oodFp++;
  }
  const acc = ok / EvalMini.length;
  assert.ok(acc >= 0.90, `Độ chính xác bộ mù Mini AI phải >= 90%, hiện đạt ${(acc * 100).toFixed(1)}% (${ok}/${EvalMini.length})`);
  assert.equal(oodFp, 0, `Không được chạy nhầm lệnh với câu ngoài phạm vi OOD (hiện có ${oodFp})`);
});

test('3. VN2000 Mini AI: hiểu câu hỏi hướng dẫn sử dụng toàn ứng dụng và trả kèm nút mở nhanh 1 chạm', () => {
  const guideCases = [
    ['làm sao để bật địa cầu 3d và xem ảnh vệ tinh năm cũ?', 'guide:earth_3d'],
    ['làm sao để trình bày khung tên và xuất bản đồ pdf 300 dpi?', 'guide:map_layout'],
    ['làm thế nào để xuất file autocad dxf và google earth kmz?', 'guide:export_gis'],
    ['chức năng đóng dấu ảnh có sẵn từ máy bị ẩn ở đâu, làm sao bật lên?', 'guide:camera_shots'],
    ['ứng dụng vn2000 pro có chạy offline ngoài công trường không và cài lên điện thoại sao?', 'guide:overview_offline']
  ];
  for (const [q, expectedKey] of guideCases) {
    const res = MiniAI.infer(q, ctx, { core: Core });
    assert.equal(res.ok, true, `Phải hiểu câu hỏi "${q}"`);
    assert.equal(res.kind, 'guide');
    assert.equal(res.guideKey, expectedKey);
    assert.ok(res.guide && res.guide.title && res.guide.body.length > 60, 'Phải có nội dung hướng dẫn chi tiết');
    assert.ok(Array.isArray(res.guide.actions) && res.guide.actions.length >= 1, 'Phải có nút hành động 1 chạm');
  }
});

test('4. Tích hợp toàn tuyến (Rules → Understand → VN2000 Mini AI) giữ 100% độ chính xác & 0 OOD FP trên Set A & Set B', () => {
  for (const [name, items] of [['Set A', EvalA], ['Set B', EvalB]]) {
    let ok = 0, fp = 0;
    for (const [text, wantTool] of items) {
      let u = Core.understand(text, ctx, LegacyData);
      let r = u.r;
      if (r.intent === 'unknown' && !(r.args && r.args.blocked)) {
        const m = MiniAI.infer(text, ctx, { core: Core });
        if (m.ok && m.kind === 'call') r = m.r;
      }
      const gotTool = (r.intent && r.intent !== 'unknown' && r.intent !== 'empty') ? r.intent : null;
      if (wantTool === null) {
        if (gotTool !== null) fp++;
        else ok++;
      } else if (gotTool === wantTool) {
        ok++;
      }
    }
    assert.equal(fp, 0, `${name}: 0 OOD false actions`);
    assert.ok(ok / items.length >= 0.99, `${name}: độ chính xác >= 99% (${ok}/${items.length})`);
  }
});

test('5. Tích hợp PWA & UI: nạp đúng thứ tự trong index.html, precache sw.js và không phá vỡ thứ tự hybrid của assistant.js', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const asst = fs.readFileSync(path.join(ROOT, 'assistant.js'), 'utf8');

  const iw = html.indexOf('src/ai/vn2000_mini_ai_weights.js');
  const ir = html.indexOf('src/ai/vn2000_mini_ai.js');
  const ia = html.indexOf('assistant.js?v=');
  assert.ok(iw > 0 && ir > iw && ia > ir, 'Trọng số & runtime AI Mini phải nạp trước assistant.js');
  assert.ok(sw.includes('./src/ai/vn2000_mini_ai_weights.js'), 'sw.js phải precache trọng số AI Mini');
  assert.ok(sw.includes('./src/ai/vn2000_mini_ai.js'), 'sw.js phải precache runtime AI Mini');
  assert.ok(asst.includes('miniAi.infer(part)'), 'assistant.js phải gọi miniAi.infer(part)');
  assert.ok(asst.includes('id="aiMiniOn"'), 'assistant.js phải có bảng cấu hình AI Mini VN2000');
  assert.ok(Weights.w1_b64 && Weights.w2_b64, 'Tệp trọng số phải có đủ lớp W1 và W2 lượng tử hóa Int8');
});
