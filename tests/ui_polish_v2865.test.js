// v2.8.65 — Tinh chỉnh giao diện & chức năng sau v2.8.62–64: vùng chạm tối thiểu 32 px cho các nút mới,
// gợi ý cuộn ngang thanh tab Cài đặt trên điện thoại, tải nhiều ảnh thư viện vào một thư mục (Chrome/Edge máy tính).
// Kiểm thử trình duyệt đầy đủ: scripts/polish_check.py (15/15).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const css = fs.readFileSync(path.join(root, 'ui-unified.css'), 'utf8');
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');

test('nút ▾ thanh dưới (màn nhỏ): khung bấm 36 px trong suốt, vòng tròn 20 px vẽ bằng ::before', () => {
    const block = css.slice(css.indexOf('@media (max-width: 1279.98px), (max-height: 620px) {'));
    assert.match(block, /\.dock-collapse-btn \{\s*width: 36px !important; height: 36px !important; top: -16px !important; right: 6px !important;/);
    assert.match(block, /\.dock-collapse-btn::before \{\s*content: ""; position: absolute; inset: 8px; border-radius: 50%; z-index: -1;/);
    assert.match(block, /body\[data-theme="light"\]:not\(\.field-mode\) nav#mobileBottomNav\.mobile-bottom-nav \.dock-collapse-btn::before/);
});

test('Cài đặt: ô trạng thái, nút trợ giúp, nút về Tổng quan, ô tìm kiếm ≥ 32 px', () => {
    assert.match(css, /#modalSettings \.stg-status-pill \{ min-height: 32px;/);
    assert.match(css, /#modalSettings #btnSettingsHelpGuide \{ width: 32px !important; height: 32px !important;/);
    assert.match(css, /#modalSettings \.btn-subtab-back \{ min-height: 32px;/);
    assert.match(css, /#modalSettings #txtSettingsSearch \{ min-height: 32px !important; height: 32px !important; \}/);
    assert.match(css, /\.ctx-project \{ height: 32px !important; \}/);
    assert.match(css, /#cadPtBulkStyle, #cadQSelKind, #cadQSelLayer, #cadInquiryMode, #planOvDpiSelect \{ min-height: 32px; \}/);
});

test('thanh tab Cài đặt (điện thoại) mờ dần ở cạnh còn tab; đồng bộ khi cuộn và khi đổi tab', () => {
    assert.match(css, /#macSettingsDock\.stg-dock-more-right \{[^}]*mask-image: linear-gradient\(to right/);
    assert.match(css, /#macSettingsDock\.stg-dock-more-left \{[^}]*mask-image: linear-gradient\(to left/);
    assert.match(app, /_syncSettingsDockFade\(\) \{[\s\S]{0,700}dock\.addEventListener\('scroll'/);
    assert.match(app, /switchSettingsTab\(tab = 'welcome'\) \{\s*setTimeout\(\(\) => this\._syncSettingsDockFade\(\), 350\);/);
});

test('thư viện: Tải về nhiều ảnh → chọn thư mục một lần (showDirectoryPicker), không được thì tải lần lượt kèm hướng dẫn', () => {
    const fn = app.slice(app.indexOf('    async downloadSelectedMedia() {'), app.indexOf('    async downloadSelectedMediaZip() {'));
    assert.match(fn, /window\.showDirectoryPicker\(\{ id: 'vn2k-gallery', mode: 'readwrite', startIn: 'downloads' \}\)/);
    assert.match(fn, /if \(err && err\.name === 'AbortError'\) return;/);
    assert.match(fn, /dir\.getFileHandle\(meta\.filename, \{ create: true \}\)/);
    assert.match(fn, /chọn Cho phép \(hoặc dùng 📦 Tải gói ZIP\)/);
});
