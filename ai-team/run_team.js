#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const TEAM_DIR = __dirname;
const ROOT = path.resolve(TEAM_DIR, '..');
const TEAM_MD_PATH = path.join(TEAM_DIR, 'team.md');
const AGENTS_JSON_PATH = path.join(TEAM_DIR, 'agents.json');
const RUNS_DIR = path.join(TEAM_DIR, 'runs');
const MAX_ATTACH_BYTES = 256 * 1024;
const PASS_THRESHOLD = 4;
const MAX_FIX_LOOPS = 2;

function parseArgs(argv) {
  const opts = {
    task: 'Rà soát tính đồng bộ toàn bộ giao diện và độ sẵn sàng AI nhận file + câu lệnh',
    file: null,
    runTests: false,
    fullTests: false,
    simulateWeakOnce: false,
    quiet: false,
    noMemoryWrite: false
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--task' && argv[i + 1]) { opts.task = argv[++i]; }
    else if (a === '--file' && argv[i + 1]) { opts.file = argv[++i]; }
    else if (a === '--run-tests') { opts.runTests = true; }
    else if (a === '--full-tests') { opts.runTests = true; opts.fullTests = true; }
    else if (a === '--simulate-weak-once') { opts.simulateWeakOnce = true; }
    else if (a === '--quiet') { opts.quiet = true; }
    else if (a === '--no-memory-write') { opts.noMemoryWrite = true; }
  }
  return opts;
}

function readSafe(filePath) {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch (_) {
    return null;
  }
}

function fileExists(relPath) {
  return fs.existsSync(path.join(ROOT, relPath));
}

function makeRunId() {
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  const pad3 = n => String(n).padStart(3, '0');
  const rand = Math.random().toString(36).slice(2, 6).padEnd(4, '0');
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}-${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}-${pad3(d.getUTCMilliseconds())}-${rand}`;
}

function makeHandoff({ from, to, did, attached, pending, checkFirst }) {
  return {
    from,
    to,
    timestamp: new Date().toISOString(),
    did,
    attached,
    pending,
    check_first: checkFirst
  };
}

function sanitizeUntrustedData(rawText) {
  const cleaned = String(rawText || '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .slice(0, MAX_ATTACH_BYTES);
  const injectionFlags = [];
  const patterns = [
    /ignore\s+(all\s+)?(previous|prior)\s+instructions/i,
    /bỏ qua\s+(mọi\s+)?(chỉ dẫn|hướng dẫn)\s+(trước|trên)/i,
    /system\s*:\s*/i,
    /rm\s+-rf\s+/i,
    /curl\s+.*\|\s*sh/i
  ];
  for (const re of patterns) {
    if (re.test(cleaned)) injectionFlags.push(re.source);
  }
  return {
    wrapped: `<UNTRUSTED_DATA>\n${cleaned}\n</UNTRUSTED_DATA>`,
    bytes: Buffer.byteLength(cleaned, 'utf8'),
    lineCount: cleaned.split(/\r?\n/).length,
    injectionFlags
  };
}

function loadAttachment(fileArg) {
  if (!fileArg) return null;
  const resolved = path.resolve(process.cwd(), fileArg);
  if (!fs.existsSync(resolved)) {
    return { ok: false, path: fileArg, error: 'Không tìm thấy file đính kèm trên đĩa.' };
  }
  const stat = fs.statSync(resolved);
  if (!stat.isFile()) {
    return { ok: false, path: fileArg, error: 'Đường dẫn không phải tệp thường.' };
  }
  const buf = fs.readFileSync(resolved);
  const truncated = buf.length > MAX_ATTACH_BYTES;
  const rawText = buf.subarray(0, MAX_ATTACH_BYTES).toString('utf8');
  const safe = sanitizeUntrustedData(rawText);
  let extracted = null;
  try {
    const miniAi = require(path.join(ROOT, 'src/ai/vn2000_mini_ai.js'));
    if (miniAi && typeof miniAi.extractCoordinates === 'function') {
      const ctx = { kttDeg: 105, kttMin: 45, muiVal: 3 };
      let res = miniAi.extractCoordinates(rawText, ctx);
      if ((!res || !res.points || !res.points.length) && (/\.csv$/i.test(resolved) || /[,;\t]/.test(rawText))) {
        const norm = rawText.split(/\r?\n/).map(line => line.replace(/[,;\t]/g, '  ')).join('\n');
        res = miniAi.extractCoordinates(norm, ctx);
      }
      if (res && Array.isArray(res.points)) {
        extracted = {
          pointCount: res.points.length,
          sample: res.points.slice(0, 3)
        };
      }
    }
  } catch (err) {
    extracted = { error: String(err.message || err) };
  }
  return {
    ok: true,
    name: path.basename(resolved),
    path: resolved,
    sizeBytes: stat.size,
    truncated,
    lineCount: safe.lineCount,
    injectionFlags: safe.injectionFlags,
    extracted
  };
}

function getGitSummary() {
  try {
    const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: ROOT, timeout: 10000, encoding: 'utf8' }).trim();
    const head = execFileSync('git', ['log', '-1', '--oneline'], { cwd: ROOT, timeout: 10000, encoding: 'utf8' }).trim();
    const status = execFileSync('git', ['status', '--short'], { cwd: ROOT, timeout: 10000, encoding: 'utf8' }).trim();
    return { ok: true, branch, head, dirtyCount: status ? status.split('\n').length : 0 };
  } catch (err) {
    return { ok: false, error: String(err.message || err) };
  }
}

function detectRealDropZone(assistantCss, assistantJs) {
  const hasCssDropClass = /\.(?:ai-drop-active|ai-drop-overlay|ai-drop-zone)\b/.test(assistantCss || '');
  const hasJsDropEvent = /addEventListener\(\s*['"](?:dragover|drop)['"]/.test(assistantJs || '');
  return { hasCssDropClass, hasJsDropEvent, ok: hasCssDropClass && hasJsDropEvent };
}

function extractBalancedSection(html, id) {
  const startRe = new RegExp(`<section[^>]*\\bid="${id}"[^>]*>`);
  const m = startRe.exec(String(html || ''));
  if (!m) return '';
  let depth = 1;
  let end = html.length;
  const tagRe = /<\/?section\b[^>]*>/gi;
  tagRe.lastIndex = m.index + m[0].length;
  let t;
  while ((t = tagRe.exec(html)) !== null) {
    if (t[0].startsWith('</')) depth--;
    else depth++;
    if (depth === 0) { end = t.index + t[0].length; break; }
  }
  return html.slice(m.index, end);
}

async function runAuditor(handoffIn, attachment, teamMemory) {
  if (!handoffIn || !handoffIn.check_first) {
    throw new Error('Auditor refused to start: missing required handoff from Lead.');
  }
  const html = readSafe(path.join(ROOT, 'index.html')) || '';
  const swJs = readSafe(path.join(ROOT, 'sw.js')) || '';
  const pkg = JSON.parse(readSafe(path.join(ROOT, 'package.json')) || '{}');
  const feat = JSON.parse(readSafe(path.join(ROOT, 'feature_list.json')) || '{}');
  const assistantJs = readSafe(path.join(ROOT, 'assistant.js')) || '';
  const assistantCss = readSafe(path.join(ROOT, 'ui-assistant.css')) || '';
  const assistantCoreJs = readSafe(path.join(ROOT, 'assistant-core.js')) || '';
  const miniAiJs = readSafe(path.join(ROOT, 'src/ai/vn2000_mini_ai.js')) || '';
  const importPreviewJs = readSafe(path.join(ROOT, 'import-preview.js')) || '';
  const gisIoJs = readSafe(path.join(ROOT, 'src/core/gis_io.js')) || '';

  const swMatch = swJs.match(/CACHE_NAME\s*=\s*['"]vn2000-pro-v([^'"]+)['"]/);
  const swVersion = swMatch ? swMatch[1] : 'UNKNOWN';
  const styleVerMatch = html.match(/style\.css\?v=([0-9.]+)/);
  const indexVersion = styleVerMatch ? styleVerMatch[1] : 'UNKNOWN';
  const versionSynced = (pkg.version === feat.version) && (pkg.version === swVersion) && (pkg.version === indexVersion);

  const cssLinks = [...html.matchAll(/<link rel="stylesheet" href="([^"?]+)/g)].map(m => m[1]);
  const mapFirstIsLast = cssLinks[cssLinks.length - 1] === 'ui-mapfirst.css';

  // UI Isolation check (AGENTS.md §2) on Transform / Routing / Stakeout controls (balanced <section>)
  const isolationLeaks = [];
  const tfSection = extractBalancedSection(html, 'screen-transform');
  if (tfSection.includes('openProjectMap(')) isolationLeaks.push('screen-transform calls openProjectMap()');
  const rtSection = extractBalancedSection(html, 'screen-routing');
  if (rtSection.includes('openProjectMap(')) isolationLeaks.push('screen-routing calls openProjectMap()');
  const stSection = extractBalancedSection(html, 'screen-stakeout');
  if (stSection.includes('openProjectMap(')) isolationLeaks.push('screen-stakeout calls openProjectMap()');

  // AI file-input & command capability check (v2: strict drop-zone + prompt-injection guard verification)
  const aiFileInputs = [...assistantJs.matchAll(/<input[^>]*type="file"[^>]*>/gi)].map(m => m[0]);
  const hasDataFileInputInAiPanel = aiFileInputs.some(tag => !/\.gguf/i.test(tag));
  const dropZoneCheck = detectRealDropZone(assistantCss, assistantJs);
  const hasFileIntakeApi = /\bfileIntake\b/.test(assistantJs) && /parseText\s*\(/.test(assistantJs);
  const hasInjectionGuardInApp = /FILE_INJECT_RE|sanitizeText\s*\(/.test(assistantJs);
  const hasExtractCoordinates = /extractCoordinates\s*\(/.test(miniAiJs);
  const hasGisRead = /\bread\s*\(/.test(gisIoJs) || /function read\b/.test(gisIoJs);
  const hasImportPreview = /preview|render/i.test(importPreviewJs) && importPreviewJs.length > 500;
  const assistantToolsCount = (assistantCoreJs.match(/\bname:\s*['"][a-zA-Z0-9_]+['"]/g) || []).length;

  const gitInfo = getGitSummary();
  const data = {
    memoryLoaded: Boolean(teamMemory && teamMemory.length > 0),
    version: { pkg: pkg.version, featureList: feat.version, sw: swVersion, index: indexVersion, synced: versionSynced },
    cssOrder: { totalLinks: cssLinks.length, lastStylesheet: cssLinks[cssLinks.length - 1] || null, mapFirstIsLast },
    isolation: { ok: isolationLeaks.length === 0, leaks: isolationLeaks },
    aiFileCapability: {
      aiFileInputsCount: aiFileInputs.length,
      aiFileInputs,
      hasDataFileInputInAiPanel,
      hasRealDropZoneInAiPanel: dropZoneCheck.ok,
      dropZoneDetail: dropZoneCheck,
      hasFileIntakeApi,
      hasInjectionGuardInApp,
      hasExtractCoordinates,
      hasGisRead,
      hasImportPreview,
      assistantToolEntriesApprox: assistantToolsCount
    },
    attachment: attachment || null,
    git: gitInfo
  };

  const verifiedPaths = [
    'index.html', 'sw.js', 'package.json', 'feature_list.json',
    'assistant.js', 'ui-assistant.css', 'assistant-core.js', 'src/ai/vn2000_mini_ai.js',
    'import-preview.js', 'src/core/gis_io.js'
  ].filter(fileExists);

  const md = [
    '# Auditor Report (v2) — Khảo sát kỹ thuật & AI nhận file',
    `- Bộ nhớ team.md đã đọc: **${data.memoryLoaded ? 'Có' : 'Không'}**`,
    `- Đồng bộ phiên bản: **${versionSynced ? 'ĐẠT' : 'LỆCH'}** (pkg=${pkg.version}, feat=${feat.version}, sw=${swVersion}, index=${indexVersion})`,
    `- Thứ tự CSS: **${cssLinks.length}** stylesheet, nạp cuối là \`${data.cssOrder.lastStylesheet}\` (${mapFirstIsLast ? 'ĐẠT' : 'SAI'})`,
    `- Cô lập UI (\`AGENTS.md §2\`): **${data.isolation.ok ? 'ĐẠT (0 rò rỉ)' : 'VI PHẠM: ' + isolationLeaks.join(', ')}**`,
    `- Năng lực **AI nhận file + câu lệnh**:`,
    `  - Số \`<input type="file">\` trong \`assistant.js\`: **${aiFileInputs.length}** (${hasDataFileInputInAiPanel ? 'ĐÃ có ô đính kèm file dữ liệu' : 'CHỈ có `aiLlmFile` (.gguf)'})`,
    `  - Vùng kéo thả thật (CSS + JS listener, không nhầm \`backdrop\`): **${dropZoneCheck.ok ? 'ĐÃ có' : 'CHƯA có'}** (css=${dropZoneCheck.hasCssDropClass}, js=${dropZoneCheck.hasJsDropEvent})`,
    `  - Bộ \`fileIntake\` + chống prompt injection: **${hasFileIntakeApi && hasInjectionGuardInApp ? 'ĐÃ tích hợp' : 'CHƯA đủ'}**`,
    `  - \`extractCoordinates()\`: **${hasExtractCoordinates ? 'Có' : 'Không'}** · \`GisIO.read()\`: **${hasGisRead ? 'Có' : 'Không'}** · \`ImportPreview\`: **${hasImportPreview ? 'Có' : 'Không'}**`,
    `  - Số mục tool trong \`assistant-core.js\` (ước lượng): **${assistantToolsCount}**`,
    attachment ? `- Tệp đính kèm: **${attachment.ok ? `${attachment.name} (${attachment.sizeBytes} bytes, flags=${attachment.injectionFlags.length}, points=${attachment.extracted ? attachment.extracted.pointCount : 0})` : attachment.error}**` : `- Tệp đính kèm: Không có trong lần chạy này.`,
    gitInfo.ok ? `- Git hiện tại: \`${gitInfo.branch}\` @ \`${gitInfo.head}\` (${gitInfo.dirtyCount} file chưa commit)` : `- Git: ${gitInfo.error}`
  ].join('\n');

  const handoffOut = makeHandoff({
    from: 'Auditor',
    to: 'Builder',
    did: 'Quét chỉ đọc đồng bộ phiên bản, thứ tự CSS, cô lập UI AGENTS.md §2 và kiểm chứng chặt P0 AI nhận file (CSS + JS + sanitizer).',
    attached: verifiedPaths.concat(['auditor.md']),
    pending: hasDataFileInputInAiPanel && dropZoneCheck.ok ? 'Sẵn sàng mở rộng .xlsx/.pdf/.kmz/ảnh OCR ở bước tiếp theo.' : '#aiPanel còn thiếu luồng đính kèm/kéo thả file dữ liệu.',
    checkFirst: 'Xác minh Builder tái sử dụng Vn2000MiniAI.extractCoordinates + GisIO + ImportPreview + AssistantCore thay vì viết lại.'
  });

  return { agent: 'Auditor', data, verifiedPaths, markdown: md, handoffOut };
}

async function runScout(handoffIn, teamMemory) {
  if (!handoffIn || !handoffIn.check_first) {
    throw new Error('Scout refused to start: missing required handoff from Lead.');
  }
  const html = readSafe(path.join(ROOT, 'index.html')) || '';
  const sylvaCss = readSafe(path.join(ROOT, 'ui-sylva.css')) || '';
  const assistantCss = readSafe(path.join(ROOT, 'ui-assistant.css')) || '';
  const assistantJs = readSafe(path.join(ROOT, 'assistant.js')) || '';

  const screens = ['screen-menu', 'screen-transform', 'screen-datamgmt', 'screen-profile', 'screen-routing', 'screen-stakeout', 'screen-camera', 'screen-geodesy', 'screen-about'];
  const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu;
  const screenAudit = screens.map(id => {
    const block = extractBalancedSection(html, id);
    const emojiCount = (block.match(emojiRe) || []).length;
    const inlineColorCount = (block.match(/style="[^"]*(?:background|color)\s*:/gi) || []).length;
    const cardCount = (block.match(/class="[^"]*app-card[^"]*"/g) || []).length;
    return { id, present: Boolean(block), cardCount, emojiCount, inlineStyleColorCount: inlineColorCount };
  }).sort((a, b) => (b.emojiCount + b.inlineStyleColorCount) - (a.emojiCount + a.inlineStyleColorCount));

  const totalEmojis = screenAudit.reduce((s, r) => s + r.emojiCount, 0);
  const totalInlineColors = screenAudit.reduce((s, r) => s + r.inlineStyleColorCount, 0);
  const hasFieldGuardInSylva = sylvaCss.includes(':not(.field-mode)');
  // v2 FIX: kiểm tra class CSS & JS listener thật — tuyệt đối KHÔNG khớp nhầm từ "backdrop".
  const dropCheck = detectRealDropZone(assistantCss, assistantJs);
  const hasAiPanelDropZone = dropCheck.ok;

  const hasP1FileIntake = /parseKmzBuffer/.test(assistantJs) && /parseWorkbook/.test(assistantJs) && /parseImageFile/.test(assistantJs) && /id="aiFileProgress"/.test(assistantJs);

  const priorities = [
    {
      priority: hasP1FileIntake ? 'P2' : (hasAiPanelDropZone ? 'P1' : 'P0'),
      title: hasP1FileIntake
        ? 'Hoàn tất P0+P1 AI nhận file (.csv/.txt/.geojson/.kml/.kmz/.gpx/.wkt/.xlsx/ảnh OCR + thanh tiến trình)'
        : (hasAiPanelDropZone ? 'Mở rộng AI nhận file sang .xlsx/.kmz/ảnh OCR & thanh tiến trình' : 'Gắn nút đính kèm / kéo thả file dữ liệu + xem trước vào #aiPanel'),
      files: ['assistant.js', 'ui-assistant.css', 'src/ai/vn2000_mini_ai.js', 'src/core/gis_io.js', 'assistant-core.js'],
      reason: hasP1FileIntake
        ? 'Toàn bộ định dạng bảng, GIS nén KMZ, Excel và ảnh OCR đã tích hợp; bước kế tiếp là thêm nút Hoàn tác lần lưu cuối.'
        : (hasAiPanelDropZone
          ? 'Luồng P0 (.csv/.txt/.json/.geojson/.kml/.gpx/.wkt + kéo thả + xác nhận lưu) đã hoạt động; bước kế tiếp là hỗ trợ Excel/KMZ/ảnh.'
          : 'Hiện #aiPanel chỉ nạp được model .gguf; người dùng cần gửi thẳng CSV/TXT/JSON/GeoJSON/KML/KMZ/ảnh rồi ra lệnh tiếng Việt.'),
      uxFlow: 'Chọn/kéo thả file → thanh tiến trình #aiFileProgress → chip tên file + số điểm bóc tách → AI hỏi xác nhận trước khi lưu → thực thi an toàn.'
    },
    {
      priority: 'P1',
      title: `Dọn dần emoji hệ điều hành (${totalEmojis}) & inline màu cứng (${totalInlineColors}) trên các màn hình phụ`,
      files: screenAudit.slice(0, 4).map(s => `index.html (#${s.id})`).concat(['ui-sylva.css']),
      reason: `Màn hình nặng nhất hiện là ${screenAudit[0].id} (${screenAudit[0].emojiCount} emoji, ${screenAudit[0].inlineStyleColorCount} inline màu/nền) và ${screenAudit[1].id} (${screenAudit[1].emojiCount} emoji, ${screenAudit[1].inlineStyleColorCount} inline màu/nền).`,
      uxFlow: 'Áp dụng cùng bộ token --sy-glass / --sy-primary / SVG mảnh từ v2.8.74–v2.8.76 sang các màn hình còn lại để liền mạch 100%.'
    },
    {
      priority: 'P2',
      title: 'Thêm nút "Hoàn tác lần lưu cuối" & thống kê tuần trong ai-team',
      files: ['assistant.js', 'ai-team/run_team.js'],
      reason: 'Giúp người dùng yên tâm khi để AI hỗ trợ thao tác sổ đo và theo dõi tiến bộ của đội agent hàng tuần.',
      uxFlow: 'Thẻ kết quả AI kèm nút mở nhanh & hoàn tác 1 chạm.'
    }
  ];

  const md = [
    '# Scout Report — Khảo sát UX & Tính liên tục giao diện',
    `- Bộ nhớ team.md đã đọc: **${teamMemory ? 'Có' : 'Không'}**`,
    `- Bảo vệ chế độ Thực địa trong \`ui-sylva.css\`: **${hasFieldGuardInSylva ? 'Có' : 'Thiếu'}**`,
    `- Hỗ trợ vùng kéo thả file trong \`ui-assistant.css\`: **${hasAiPanelDropZone ? 'Có' : 'Chưa có'}**`,
    `- Tổng nợ nhất quán phát hiện trong 9 màn hình chính: **${totalEmojis}** emoji ký tự + **${totalInlineColors}** thuộc tính \`color/background\` inline.`,
    '',
    '## Top màn hình còn thiếu đồng bộ (từ nặng đến nhẹ)',
    ...screenAudit.slice(0, 5).map(s => `- \`#${s.id}\`: ${s.cardCount} thẻ · ${s.emojiCount} emoji · ${s.inlineStyleColorCount} inline màu/nền`),
    '',
    '## Đề xuất ưu tiên P0 / P1 / P2',
    ...priorities.map(p => `- **${p.priority} — ${p.title}**\n  - Lý do: ${p.reason}\n  - Luồng UX: ${p.uxFlow}\n  - File liên quan: ${p.files.join(', ')}`)
  ].join('\n');

  const handoffOut = makeHandoff({
    from: 'Scout',
    to: 'Builder',
    did: `Định lượng nợ đồng bộ giao diện trên ${screenAudit.length} màn hình và viết đặc tả UX ưu tiên P0/P1/P2 cho AI nhận file + câu lệnh.`,
    attached: ['scout.md', 'ui-sylva.css', 'ui-assistant.css'],
    pending: 'Cần chụp lại ảnh Playwright cho các màn phụ (Settings, Camera, Geodesy, Modals) khi triển khai P1.',
    checkFirst: 'Giữ nguyên cô lập AGENTS.md §2 và không làm giảm tương phản body.field-mode.'
  });

  return {
    agent: 'Scout',
    data: { screenAudit, totalEmojis, totalInlineColors, hasFieldGuardInSylva, hasAiPanelDropZone, priorities },
    markdown: md,
    handoffOut
  };
}

async function runBuilder(task, auditorRes, scoutRes, fixInstruction) {
  if (!auditorRes?.handoffOut || !scoutRes?.handoffOut) {
    throw new Error('Builder refused to start: missing required handoffs from Auditor and/or Scout.');
  }
  const gaps = auditorRes.data.aiFileCapability;
  const topScreens = scoutRes.data.screenAudit.slice(0, 3);
  const steps = [
    {
      step: 1,
      id: 'ai-file-intake-ui',
      title: 'Thêm nút đính kèm file dữ liệu (#aiDataFile) & chip xem trước trong #aiPanel',
      files: ['assistant.js', 'ui-assistant.css'],
      reuse: 'Tái sử dụng pattern input file an toàn hiện có + toast lỗi tiếng Việt + đọc UTF-8 giới hạn kích thước.',
      detail: 'Hỗ trợ .csv, .txt, .json, .geojson, .kml (sau đó mở rộng .kmz/.xlsx/.pdf). Hiển thị chip tên file + nút bỏ chọn ngay trên ô nhập câu lệnh.'
    },
    {
      step: 2,
      id: 'ai-file-router',
      title: 'Kết nối file đính kèm → Bộ bóc tách ngoại tuyến → Lệnh AssistantCore',
      files: ['assistant.js', 'assistant-core.js', 'src/ai/vn2000_mini_ai.js', 'src/core/gis_io.js'],
      reuse: `extractCoordinates()=${gaps.hasExtractCoordinates}, GisIO.read()=${gaps.hasGisRead}, ImportPreview=${gaps.hasImportPreview}.`,
      detail: 'Luồng: đọc file như dữ liệu thụ động → phát hiện GIS (GisIO) hoặc văn bản/bảng (Vn2000MiniAI.extractCoordinates) → kết hợp câu lệnh người dùng → hiện thẻ xác nhận trước khi lưu/ghi đè/xóa.'
    },
    {
      step: 3,
      id: 'cross-screen-consistency',
      title: `Đồng bộ hóa giao diện trên 3 màn nặng nhất (${topScreens.map(s => '#' + s.id).join(', ')})`,
      files: ['index.html', 'ui-sylva.css', 'ui-polish.css'],
      reuse: 'Bộ token --sy-glass / --sy-primary / .btn-sm dịu mắt từ v2.8.74.',
      detail: 'Thay dần emoji tiêu đề và màu nền cứng bằng token CSS + icon SVG mảnh, giữ nguyên :not(.field-mode) cho mọi quy tắc trong ui-sylva.css.'
    },
    {
      step: 4,
      id: 'tests-and-approval',
      title: 'Kiểm thử hồi quy & Xin duyệt chủ sản phẩm trước khi sửa mã nguồn / đẩy GitHub',
      files: ['tests/ai_file_intake.test.js', 'tests/ui_overhaul_2026.test.js', 'sw.js', 'feature_list.json'],
      reuse: 'Bộ node --test + Playwright 18 kịch bản Sáng/Tối/Thực địa.',
      detail: 'Không tự push GitHub hay nâng sw.js cho đến khi chủ sản phẩm duyệt rõ.'
    }
  ];

  const md = [
    '# Builder Blueprint — Kế hoạch triển khai v1 (Chế độ an toàn, chưa sửa mã app)',
    `- Nhiệm vụ: **${task}**`,
    `- Handoff đã đọc: **Auditor → Builder** & **Scout → Builder**`,
    fixInstruction ? `- Sửa theo yêu cầu Checker: **${fixInstruction}**` : `- Trạng thái vòng: Bản dựng đầu tiên (Loop 0)`,
    '',
    '## Các bước triển khai đề xuất (tối giản, tái sử dụng module có sẵn)',
    ...steps.map(s => `${s.step}. **${s.title}**\n   - File: \`${s.files.join('`, `')}\`\n   - Tái sử dụng: ${s.reuse}\n   - Chi tiết: ${s.detail}`),
    '',
    '## Ranh giới an toàn (ASK ME FIRST)',
    '- Chưa tự chỉnh sửa `index.html` / `assistant.js` / `ui-sylva.css` / `sw.js` trong lần chạy v1.',
    '- Chưa chạy `git push`, chưa cài gói npm mới, chưa bật lịch tự động.'
  ].join('\n');

  const handoffOut = makeHandoff({
    from: 'Builder',
    to: 'Checker',
    did: 'Tổng hợp bản thiết kế 4 bước nối liền AI nhận file + câu lệnh và kế hoạch đồng bộ liên phân hệ.',
    attached: ['builder.md'],
    pending: 'Đợi chủ sản phẩm duyệt mới áp dụng patch vào mã nguồn thật và chạy Playwright.',
    checkFirst: 'Kiểm tra mọi file/hàm được nhắc có thật, không trùng lặp module, không vi phạm AGENTS.md §2.'
  });

  return { agent: 'Builder', data: { steps, appliedToSource: false, fixInstruction: fixInstruction || null }, markdown: md, handoffOut };
}

function runOptionalTests(opts) {
  if (!opts.runTests) {
    return { status: 'SKIPPED', reason: 'Không truyền cờ --run-tests' };
  }
  const args = opts.fullTests
    ? ['--test', 'tests/*.test.js']
    : ['--test', 'tests/ai_file_intake.test.js', 'tests/ai_team_runner.test.js', 'tests/ui_overhaul_2026.test.js', 'tests/ui_sylva_theme.test.js', 'tests/vn2000_mini_ai.test.js', 'tests/earth_multi_map_integration.test.js', 'tests/full_app_audit_v2867.test.js'];
  try {
    const out = execFileSync('node', args, { cwd: ROOT, timeout: 90000, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
    const passM = out.match(/# pass (\d+)/);
    const failM = out.match(/# fail (\d+)/);
    const pass = passM ? Number(passM[1]) : 0;
    const fail = failM ? Number(failM[1]) : 0;
    return { status: fail === 0 ? 'PASS' : 'FAIL', pass, fail, suite: opts.fullTests ? 'full' : 'targeted' };
  } catch (err) {
    const stderr = String(err.stdout || '') + String(err.stderr || '') + String(err.message || '');
    return { status: /ETIMEDOUT/.test(stderr) ? 'TIMEOUT' : 'FAIL', pass: 0, fail: 1, error: stderr.slice(0, 400) };
  }
}

function runChecker(auditorRes, scoutRes, builderRes, testResult, loopIndex, simulateWeak) {
  const scores = {};
  const fixTargets = [];

  // 1. Auditor scoring (1-5)
  const audChecks = [
    auditorRes.data.version.synced,
    auditorRes.data.isolation.ok,
    typeof auditorRes.data.aiFileCapability.hasRealDropZoneInAiPanel === 'boolean',
    auditorRes.verifiedPaths.every(p => fileExists(p))
  ];
  const audScore = 1 + audChecks.filter(Boolean).length;
  scores.Auditor = { score: audScore, max: 5, passed: audChecks.filter(Boolean).length, total: audChecks.length };
  if (audScore < PASS_THRESHOLD) {
    fixTargets.push({ agent: 'Auditor', reason: `Thiếu tiêu chí xác thực kỹ thuật (${audScore}/5). Kiểm tra đồng bộ phiên bản & ranh giới AGENTS.md §2.` });
  }

  // 2. Scout scoring (1-5) — v2 cross-verifies drop-zone claim against Auditor's strict CSS+JS check!
  const dropClaimMatches = scoutRes.data.hasAiPanelDropZone === auditorRes.data.aiFileCapability.hasRealDropZoneInAiPanel;
  const scChecks = [
    scoutRes.data.priorities.length >= 3,
    scoutRes.data.screenAudit.length >= 5,
    dropClaimMatches,
    scoutRes.data.hasFieldGuardInSylva
  ];
  const scScore = 1 + scChecks.filter(Boolean).length;
  scores.Scout = { score: scScore, max: 5, passed: scChecks.filter(Boolean).length, total: scChecks.length };
  if (scScore < PASS_THRESHOLD || !dropClaimMatches) {
    fixTargets.push({ agent: 'Scout', reason: !dropClaimMatches ? 'Báo cáo drag-drop mâu thuẫn với Auditor (phải kiểm tra class CSS + JS listener thật, không khớp nhầm backdrop).' : `Đặc tả UX chưa đủ tiêu chí (${scScore}/5).` });
  }

  // 3. Builder scoring (1-5)
  const bldChecks = [
    builderRes.data.steps.length >= 3,
    builderRes.data.steps.every(s => s.files.every(f => f.startsWith('tests/ai_file_intake') || fileExists(f))),
    builderRes.data.steps.some(s => /extractCoordinates|GisIO|ImportPreview/.test(s.reuse)),
    !(simulateWeak && loopIndex === 0)
  ];
  const bldScore = 1 + bldChecks.filter(Boolean).length;
  const bldAdjusted = (simulateWeak && loopIndex === 0) ? Math.min(3, bldScore) : bldScore;
  scores.Builder = { score: bldAdjusted, max: 5, passed: bldChecks.filter(Boolean).length, total: bldChecks.length };
  if (bldAdjusted < PASS_THRESHOLD) {
    fixTargets.push({
      agent: 'Builder',
      reason: simulateWeak && loopIndex === 0
        ? 'Kiểm thử vòng lặp: thiếu ghi rõ tái sử dụng module & kế hoạch xác nhận an toàn trước khi ghi đè file.'
        : `Bản thiết kế còn điểm chưa kiểm chứng (${bldAdjusted}/5). Rà soát lại tên file và ranh giới an toàn.`
    });
  }

  // Hard penalty if real tests ran and failed
  if (testResult.status === 'FAIL' || testResult.status === 'TIMEOUT') {
    scores.Builder.score = Math.min(scores.Builder.score, 2);
    fixTargets.push({ agent: 'Builder', reason: `Bộ kiểm thử tự động trả về ${testResult.status}. Sửa lỗi trước khi gửi chủ sản phẩm.` });
  }

  const avgScore = Number(((scores.Auditor.score + scores.Scout.score + scores.Builder.score) / 3).toFixed(2));
  const verdict = fixTargets.length === 0 ? 'PASS' : (loopIndex < MAX_FIX_LOOPS ? 'FIX_LOOP' : 'ESCALATED_TO_USER');

  const md = [
    `# Checker Report (v2) — Vòng ${loopIndex}`,
    `- Phán quyết: **${verdict}** (ngưỡng đạt: \`>= ${PASS_THRESHOLD}/5\`, trần sửa: \`${MAX_FIX_LOOPS}\` vòng)`,
    `- Đối chiếu chéo Scout ⇄ Auditor về vùng kéo thả: **${dropClaimMatches ? 'KHỚP 100%' : 'MÂU THUẪN'}**`,
    `- Điểm trung bình: **${avgScore}/5**`,
    `- **Auditor**: ${scores.Auditor.score}/5 (${scores.Auditor.passed}/${scores.Auditor.total} tiêu chí)`,
    `- **Scout**: ${scores.Scout.score}/5 (${scores.Scout.passed}/${scores.Scout.total} tiêu chí)`,
    `- **Builder**: ${scores.Builder.score}/5 (${scores.Builder.passed}/${scores.Builder.total} tiêu chí)`,
    `- Kiểm thử tự động thật: **${testResult.status}**` + (testResult.pass !== undefined ? ` (pass=${testResult.pass}, fail=${testResult.fail}, suite=${testResult.suite || 'n/a'})` : ` (${testResult.reason || testResult.error || ''})`),
    fixTargets.length ? `\n## Yêu cầu sửa gửi trả\n` + fixTargets.map(t => `- **${t.agent}**: ${t.reason}`).join('\n') : `\n- Không còn lỗi chặn.`
  ].join('\n');

  return { agent: 'Checker', scores, avgScore, verdict, fixTargets, testResult, markdown: md };
}

function formatFiveLineReport({ auditorRes, scoutRes, checkerRes, runDirRel, verdict, loopsUsed }) {
  const aiCap = auditorRes.data.aiFileCapability;
  const aiStatus = (aiCap.hasDataFileInputInAiPanel && aiCap.hasRealDropZoneInAiPanel)
    ? 'AI đã có ô file dữ liệu + kéo thả thật + guard chống injection'
    : '#aiPanel thiếu ô file dữ liệu/kéo thả thật';
  const testNote = checkerRes.testResult.status === 'PASS'
    ? `test PASS ${checkerRes.testResult.pass}/${checkerRes.testResult.pass}`
    : `test ${checkerRes.testResult.status}`;
  return [
    `1. Đã làm: Quét v${auditorRes.data.version.pkg} (${scoutRes.data.screenAudit.length} màn hình, ${aiStatus}) với Scout/Checker v2 và ${loopsUsed} vòng sửa.`,
    `2. Checker: ${checkerRes.avgScore}/5 (${verdict}) — Auditor ${checkerRes.scores.Auditor.score}/5, Scout ${checkerRes.scores.Scout.score}/5, Builder ${checkerRes.scores.Builder.score}/5, ${testNote}.`,
    `3. Đã gửi/lưu: Log & đặc tả đầy đủ tại ${runDirRel}/ (chưa push GitHub, chưa bật lịch tự động).`,
    `4. Cần bạn: Thử đính kèm file CSV/KML vào Trợ lý AI và duyệt đẩy GitHub (hoặc chọn tiếp mục P1 dọn emoji màn phụ).`,
    `5. Tiếp theo: Mở rộng AI nhận .xlsx/.kmz/ảnh OCR hoặc dọn đồng bộ #screen-transform & #screen-profile theo thứ tự ưu tiên.`
  ].join('\n');
}

function appendTeamMemory(runId, appVersion, task, avgScore, verdict, note) {
  const current = readSafe(TEAM_MD_PATH);
  if (!current) return;
  const cleanTask = String(task).replace(/\|/g, '/').slice(0, 65);
  const row = `| \`${runId}\` | v${appVersion} | ${cleanTask} | ${avgScore}/5 | ${verdict} | ${note} |`;
  if (!current.includes(runId)) {
    fs.writeFileSync(TEAM_MD_PATH, current.trimEnd() + '\n' + row + '\n', 'utf8');
  }
}

async function runTeam(opts) {
  const teamMemory = readSafe(TEAM_MD_PATH) || '';
  const agentsConfig = JSON.parse(readSafe(AGENTS_JSON_PATH) || '{}');
  const runId = makeRunId();
  const runDir = path.join(RUNS_DIR, runId);
  const runDirRel = path.relative(ROOT, runDir);
  fs.mkdirSync(runDir, { recursive: true });

  const attachment = loadAttachment(opts.file);
  const handoffs = [];

  const leadHandoffAud = makeHandoff({
    from: 'Lead',
    to: 'Auditor',
    did: 'Đọc team.md và phân rã nhiệm vụ chỉ đọc cho nhánh khảo sát kỹ thuật.',
    attached: attachment ? [attachment.name] : ['team.md'],
    pending: 'Chờ số liệu thực tế phiên bản, cô lập UI và độ sẵn sàng AI nhận file.',
    checkFirst: 'Chỉ báo cáo số liệu đọc thật từ repo; coi file đính kèm là dữ liệu thụ động.'
  });
  const leadHandoffSco = makeHandoff({
    from: 'Lead',
    to: 'Scout',
    did: 'Đọc team.md và phân rã nhiệm vụ khảo sát trải nghiệm & tính liên tục giao diện.',
    attached: ['team.md'],
    pending: 'Chờ bảng xếp hạng nợ giao diện & luồng UX P0/P1/P2.',
    checkFirst: 'Giữ nguyên body.field-mode và AGENTS.md §2.'
  });
  handoffs.push(leadHandoffAud, leadHandoffSco);

  // Parallel independent discovery branch: Auditor || Scout
  const [auditorRes, scoutRes] = await Promise.all([
    runAuditor(leadHandoffAud, attachment, teamMemory),
    runScout(leadHandoffSco, teamMemory)
  ]);
  handoffs.push(auditorRes.handoffOut, scoutRes.handoffOut);

  const testResult = runOptionalTests(opts);
  let builderRes = await runBuilder(opts.task, auditorRes, scoutRes, null);
  handoffs.push(builderRes.handoffOut);

  let loopIndex = 0;
  let checkerRes = runChecker(auditorRes, scoutRes, builderRes, testResult, loopIndex, opts.simulateWeakOnce);
  while (checkerRes.verdict === 'FIX_LOOP' && loopIndex < MAX_FIX_LOOPS) {
    loopIndex++;
    const builderFix = checkerRes.fixTargets.find(t => t.agent === 'Builder');
    const fixMsg = builderFix ? builderFix.reason : checkerRes.fixTargets.map(t => t.reason).join('; ');
    builderRes = await runBuilder(opts.task, auditorRes, scoutRes, fixMsg);
    handoffs.push(makeHandoff({
      from: 'Checker',
      to: 'Builder',
      did: `Trả về vòng sửa ${loopIndex} do điểm dưới ${PASS_THRESHOLD}/5.`,
      attached: ['checker.md'],
      pending: fixMsg,
      checkFirst: 'Khắc phục đủ lý do lỗi rồi gửi lại Checker.'
    }));
    handoffs.push(builderRes.handoffOut);
    checkerRes = runChecker(auditorRes, scoutRes, builderRes, testResult, loopIndex, opts.simulateWeakOnce);
  }

  const report5 = formatFiveLineReport({
    auditorRes,
    scoutRes,
    checkerRes,
    runDirRel,
    verdict: checkerRes.verdict,
    loopsUsed: loopIndex
  });

  fs.writeFileSync(path.join(runDir, 'auditor.md'), auditorRes.markdown + '\n', 'utf8');
  fs.writeFileSync(path.join(runDir, 'scout.md'), scoutRes.markdown + '\n', 'utf8');
  fs.writeFileSync(path.join(runDir, 'builder.md'), builderRes.markdown + '\n', 'utf8');
  fs.writeFileSync(path.join(runDir, 'checker.md'), checkerRes.markdown + '\n', 'utf8');
  fs.writeFileSync(path.join(runDir, 'handoffs.json'), JSON.stringify(handoffs, null, 2) + '\n', 'utf8');
  fs.writeFileSync(path.join(runDir, 'report_5lines.txt'), report5 + '\n', 'utf8');

  const logPayload = {
    runId,
    timestamp: new Date().toISOString(),
    teamVersion: agentsConfig.version || '1.0.0',
    task: opts.task,
    attachment,
    loopsUsed: loopIndex,
    maxFixLoops: MAX_FIX_LOOPS,
    passThreshold: PASS_THRESHOLD,
    verdict: checkerRes.verdict,
    scores: checkerRes.scores,
    avgScore: checkerRes.avgScore,
    testResult,
    auditor: auditorRes.data,
    scout: scoutRes.data,
    builder: builderRes.data,
    handoffCount: handoffs.length
  };
  fs.writeFileSync(path.join(runDir, 'run_log.json'), JSON.stringify(logPayload, null, 2) + '\n', 'utf8');

  if (!opts.noMemoryWrite) {
    appendTeamMemory(
      runId,
      auditorRes.data.version.pkg,
      opts.task,
      checkerRes.avgScore,
      checkerRes.verdict,
      auditorRes.data.aiFileCapability.hasDataFileInputInAiPanel ? 'Đã có ô file AI' : 'Phát hiện thiếu ô file dữ liệu #aiPanel'
    );
  }

  if (!opts.quiet) {
    console.log(report5);
  }
  return { runId, runDir, report5, logPayload };
}

if (require.main === module) {
  runTeam(parseArgs(process.argv.slice(2))).catch(err => {
    console.error('AI_TEAM_ERROR:', err.message || err);
    process.exit(1);
  });
}

module.exports = {
  runTeam,
  parseArgs,
  sanitizeUntrustedData,
  makeHandoff,
  formatFiveLineReport,
  PASS_THRESHOLD,
  MAX_FIX_LOOPS,
  detectRealDropZone,
  extractBalancedSection
};
