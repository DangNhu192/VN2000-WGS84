#!/usr/bin/env node
/**
 * Chấm điểm trợ lý tiếng Việt trên bộ đánh giá giữ riêng tools/ai/eval_vi.json.
 * Chạy đúng đường đi NGOẠI TUYẾN của app: quy tắc (route) → nếu không hiểu, khớp câu mẫu gần nhất (localIntent).
 *   node tools/ai/eval_router.js            → bảng tóm tắt theo nhóm và theo công cụ
 *   node tools/ai/eval_router.js --fail     → in thêm từng câu sai
 *   node tools/ai/eval_router.js --json     → in JSON (dùng trong test)
 *   node tools/ai/eval_router.js --set=b    → bộ đánh giá mù B (eval_vi_b.json)
 */
const path = require('path');
const C = require('../../assistant-core.js');
const G = require('../../geodesy.js');
const DATA = require('../../assistant-dataset.js');
const SET = (process.argv.find(a => a.startsWith('--set=')) || '--set=a').slice(6);
const EVAL = require(SET === 'b' ? './eval_vi_b.json' : './eval_vi.json').items;   // --set=b: bộ đánh giá mù

const ctx = { provinces: G.VN_PROVINCES };

function predict(text) {
    if (typeof C.understand === 'function') {
        const u = C.understand(text, ctx, DATA);
        if (u.r.intent === 'unknown' || u.r.intent === 'empty') return { by: u.by, call: null };
        return { by: u.by, call: C.callOf(u.r, ctx) || { tool: u.r.intent, args: u.r.args || {} } };
    }
    const r = C.route(text, ctx);
    if (r && r.intent && r.intent !== 'unknown') return { by: 'rules', call: C.callOf(r, ctx) || { tool: r.intent, args: r.args || {} } };
    return { by: 'none', call: null };
}

function argsMatch(expected, got) {
    for (const [k, v] of Object.entries(expected)) {
        let g = got ? got[k] : undefined;
        if (typeof v === 'string' && typeof g === 'string') {
            // cùng một tỉnh dù có tiền tố "TP." / "Tỉnh"; tra diện tích "thửa 2" ≡ "2"
            const same = C.fold(v) === C.fold(g) || C.provinceKey(v) === C.provinceKey(g) || C.fold(g) === 'thua ' + C.fold(v);
            if (!same) return false;
            continue;
        }
        if (typeof v === 'number') { if (!(typeof g === 'number' && Math.abs(g - v) < 1e-6)) return false; continue; }
        if (g !== v) return false;
    }
    return true;
}

function run() {
    const byGroup = {}, byTool = {}, fails = [];
    let ok = 0, falseAction = 0;
    for (const [text, tool, args, group] of EVAL) {
        const p = predict(text);
        const gotTool = p.call ? p.call.tool : null;
        const pass = tool === null ? gotTool === null : (gotTool === tool && argsMatch(args, p.call.args));
        if (tool === null && gotTool !== null) falseAction++;
        ok += pass ? 1 : 0;
        const g = byGroup[group] = byGroup[group] || [0, 0]; g[0] += pass ? 1 : 0; g[1]++;
        const tk = tool || '(từ chối)';
        const t = byTool[tk] = byTool[tk] || [0, 0]; t[0] += pass ? 1 : 0; t[1]++;
        if (!pass) fails.push({ text, want: tool, wantArgs: args, got: gotTool, gotArgs: p.call && p.call.args, by: p.by });
    }
    return { total: EVAL.length, ok, acc: ok / EVAL.length, falseAction, byGroup, byTool, fails };
}

if (require.main === module) {
    const res = run();
    if (process.argv.includes('--json')) { console.log(JSON.stringify(res)); process.exit(0); }
    const pct = (a, b) => `${(100 * a / b).toFixed(1)}% (${a}/${b})`;
    console.log(`TỔNG: ${pct(res.ok, res.total)} · chạy nhầm lệnh với câu ngoài phạm vi: ${res.falseAction}`);
    console.log('Theo nhóm:'); Object.entries(res.byGroup).forEach(([g, [a, b]]) => console.log(`  ${g.padEnd(10)} ${pct(a, b)}`));
    console.log('Theo công cụ (chỉ những công cụ chưa đạt 100%):');
    Object.entries(res.byTool).filter(([, [a, b]]) => a < b).forEach(([t, [a, b]]) => console.log(`  ${t.padEnd(16)} ${pct(a, b)}`));
    if (process.argv.includes('--fail')) res.fails.forEach(f => console.log(`  ✘ "${f.text}" → muốn ${f.want} ${JSON.stringify(f.wantArgs)} | được ${f.got} ${JSON.stringify(f.gotArgs || {})} [${f.by}]`));
}
module.exports = { run, predict };
