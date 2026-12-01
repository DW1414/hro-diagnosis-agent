/* 写作去重专项回归（主人 2026-12-01 定：同一件事只说一次，《写作要求》§十三）
   用含「重复亮点 / 重复痛点」的输入实测：速览 TOP 列表、详细报告优势/不足/重点提升栏目
   是否还有同一件事说两遍。运行：node _build/test_dedup.js
*/
const fs = require('fs'), path = require('path'), { JSDOM } = require('jsdom');
const html = fs.readFileSync(path.join(__dirname, '..', 'ops-diagnosis-agent.html'), 'utf8');
let pass = 0, fail = 0;
function ok(c, msg, extra) { if (c) { pass++; console.log('  PASS ' + msg + (extra ? '  ' + extra : '')); } else { fail++; console.log('  FAIL ' + msg + (extra ? '  ' + extra : '')); } }

/* 与 02_app.js 中 normThing / sameThing 保持同口径 */
function norm(s) {
  return String(s == null ? '' : s)
    .replace(/^\[补充\]\s*/, '').replace(/^项目亮点[：:]\s*/, '')
    .replace(/^［成效］\s*/, '').replace(/^\[P[0-3]\]\s*/, '')
    .replace(/^\d+[\.、．]\s*/, '')
    .replace(/【[^】]*】/g, '').replace(/\[[^\]]*\]/g, '')
    .replace(/[，,。；;：:、\s\-—～~（）()「」『』“”"'！!？?]/g, '')
    .toLowerCase();
}
function same(a, b) {
  const x = norm(a), y = norm(b);
  if (!x || !y) return false;
  if (x === y) return true;
  if (x.length >= 6 && y.length >= 6 && (x.indexOf(y) >= 0 || y.indexOf(x) >= 0)) return true;
  let best = 0, prev = [], cur = [];
  for (let i = 0; i < x.length; i++) {
    cur = [];
    for (let j = 0; j < y.length; j++) {
      if (x.charAt(i) === y.charAt(j)) { cur[j] = (prev[j - 1] || 0) + 1; if (cur[j] > best) best = cur[j]; }
    }
    prev = cur;
  }
  return best >= Math.max(8, Math.floor(Math.min(x.length, y.length) * 0.6));
}
function noDup(list) {
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++)
      if (same(list[i], list[j])) return [list[i], list[j]];
  return null;
}

const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
const w = dom.window;
w.scrollTo = () => {}; w.HTMLElement.prototype.scrollIntoView = function () {};
w.URL.createObjectURL = () => 'blob:stub'; w.URL.revokeObjectURL = () => {};
const $ = id => w.document.getElementById(id);

setTimeout(() => {
  try {
    $('mName').value = '去重验证演示项目';
    /* ① 同一亮点被拆成完整句 + 单独句（截图所示重复）② 痛点原文原样再录一遍 */
    $('tx').value = [
      '客户满意度评分 92，年内获客户表彰信 2 封。',
      '年内获客户表彰信 2 封。',
      '隐患排查台账每周更新，闭环率 97%。',
      '本月客户投诉 2 起，其中 1 起按客户判定标准批量返工，根因是外观判定标准在两个班组之间不统一。',
      '项目痛点：旺季用工弹性不足，主要靠临时借调地面。',
      '品质方面：SOP 覆盖率 88%，关键工序还有 3 份作业指导书未补齐。'
    ].join('\n');
    $('tx2').value = '项目经理补充：年内获客户表彰信 2 封；本月客户投诉 2 起，其中 1 起按客户判定标准批量返工，根因是外观判定标准在两个班组之间不统一。';
    $('btnRun').click();
    const R = w.__diag.getR();
    if (!R) { console.log('FATAL: 未生成报告对象'); process.exit(1); }

    console.log('--- 亮点候选（R.hl，' + R.hl.length + ' 条）---');
    R.hl.forEach((h, i) => console.log('  ' + (i + 1) + '. ' + h.t));
    console.log('--- 详细报告·核心竞争力优势（' + R.sum.hl.length + ' 条）---');
    R.sum.hl.forEach((x, i) => console.log('  ' + (i + 1) + '. ' + x));
    console.log('--- 详细报告·核心竞争力不足（' + R.sum.pain.length + ' 条）---');
    R.sum.pain.forEach((x, i) => console.log('  ' + (i + 1) + '. ' + x));
    console.log('--- 详细报告·重点提升/打造事项（' + R.sum.focus.length + ' 条）---');
    R.sum.focus.forEach((x, i) => console.log('  ' + (i + 1) + '. ' + x));

    ok(!noDup(R.hl.map(x => x.t)), '1 亮点候选内无「同一件事」重复', JSON.stringify(noDup(R.hl.map(x => x.t)) || ''));
    ok(!noDup(R.sum.hl), '2 详细报告优势栏无重复', JSON.stringify(noDup(R.sum.hl) || ''));
    ok(!noDup(R.sum.pain), '3 详细报告不足栏无重复', JSON.stringify(noDup(R.sum.pain) || ''));
    const cross = R.sum.focus.filter(f => R.sum.pain.some(p => same(f, p)));
    ok(cross.length === 0, '4 重点提升栏不抄写不足栏问题原文', JSON.stringify(cross));
    ok(R.sum.focus.length >= 1 && R.sum.focus.length <= 4, '5 重点提升栏 1~4 条且仍有效', R.sum.focus.length + ' 条');
    ok(R.hl.some(h => norm(h.t).indexOf('客户满意度评分92') >= 0 && norm(h.t).indexOf('年内获客户表彰信2封') >= 0),
      '6 去重后保留信息更完整的一条（可放在一起说）');
    ok(!R.hl.some(h => norm(h.t) === '年内获客户表彰信2封'), '7 被包含的短句不再单列一条');

    /* 速览卡 DOM：点开后读两条 TOP 列表 */
    const bl = $('btnLead');
    if (bl) { bl.click(); }
    const card = $('leadCard');
    if (card) {
      const hls = Array.from(card.querySelectorAll('.lpHl li')).map(x => x.textContent.trim());
      const fxs = Array.from(card.querySelectorAll('.lpFix:not(.lpHl) li')).map(x => x.textContent.trim());
      console.log('--- 速览·亮点 TOP（' + hls.length + ' 条）---');
      hls.forEach((x, i) => console.log('  ' + (i + 1) + '. ' + x));
      console.log('--- 速览·重点整改 TOP（' + fxs.length + ' 条）---');
      fxs.forEach((x, i) => console.log('  ' + (i + 1) + '. ' + x));
      ok(!noDup(hls), '8 速览亮点 TOP 无重复', JSON.stringify(noDup(hls) || ''));
      ok(!noDup(fxs), '9 速览重点整改 TOP 无重复', JSON.stringify(noDup(fxs) || ''));
      ok(!fxs.some(f => hls.some(h => same(f, h))), '10 速览两栏之间不重复');
    } else {
      console.log('  SKIP 速览卡 DOM 未渲染（数据层断言已覆盖）');
    }
    console.log('\n===== 通过 ' + pass + ' / 失败 ' + fail + ' =====');
    process.exit(fail ? 1 : 0);
  } catch (e) { console.log('FATAL: ' + e.stack); process.exit(1); }
}, 400);
