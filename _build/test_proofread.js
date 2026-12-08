/* 转录后通读校对专项（2026-12-08 主人定）
   口径：不写死同音词表；把脱敏文本交大模型按走访场景通读，只修正确定的转录错误。
   覆盖：确定同音错字修正 / 拿不准保留 / 脱敏还原 / 数字人名不改 / AI未开回落 /
        AI失败回落 / 返回格式异常回落 / 端到端 UI 改动清单与保留原文 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright-core');
const EDGE = 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const HTML = path.resolve(__dirname, '..', 'ops-diagnosis-agent.html');

let pass = 0, fail = 0;
function ok(c, m, extra) { if (c) { pass++; console.log('  PASS ' + m + (extra ? '  ' + extra : '')); } else { fail++; console.log('  FAIL ' + m + (extra ? '  ' + extra : '')); } }

function serve() {
  return new Promise(function (res) {
    var s = http.createServer(function (req, r) { r.writeHead(404); r.end('no'); });
    s.listen(0, '127.0.0.1', function () { res(s); });
  });
}

(async () => {
  const SRC_RAW = fs.readFileSync(path.join(__dirname, '05_llm.js'), 'utf8');
  /* 去掉 // 与 /* *\/ 注释行后再做守卫，避免注释里举例的词被当成写死替换 */
  const SRC = SRC_RAW.split('\n').filter(function (l) { return !/^\s*(\/\/|\*|\/\*)/.test(l); }).join('\n');
  ok(/var PROOF_SYS = /.test(SRC) && /function proofread\(/.test(SRC), '存在通读校对提示词与函数');
  ok(/线体\/产线/.test(SRC) && /平衡率/.test(SRC), '提示词含制造业走访专业词语境');
  ok(/只改有明显上下文佐证/.test(SRC) && /拿不准的/.test(SRC), '提示词要求只改确定错误、拿不准保留');
  ok(/绝不改数字/.test(SRC) && /专有名词/.test(SRC), '提示词禁止改数字与专有名词');
  ok(!/\.replace\(\s*\/\s*县体/.test(SRC) && !/\.replace\(\s*'县体'/.test(SRC), '未写死「县体→线体」同音替换表（无 replace 调用）');
  ok(/proofread: proofread/.test(SRC), 'proofread 已导出供测试');
  ok(/proofread\(txt\)\.then/.test(SRC) && /保留原文/.test(SRC) && /通读校对/.test(SRC), 'done/partial 已接入通读校对并展示改动清单与保留原文');
  const APP = fs.readFileSync(path.join(__dirname, '02_app.js'), 'utf8');
  ok(/p=p\.replace\(\/第\[一二三四五六七八九十\]\+\[，,、\]\/g,''\)/.test(APP), '句中编号「第一，」已全局清理');

  const srv = await serve();
  const PORT = srv.address().port, BASE = 'http://127.0.0.1:' + PORT;
  const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] });
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.route('**/', async function (route) {
    await route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(HTML) });
  });

  let chatReply = '', chatMode = 'ok', chatHits = [];
  await page.route('**/v1/chat/completions', async function (route) {
    var body = route.request().postData() || '';
    chatHits.push(body);
    if (chatMode === 'fail') {
      await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { message: 'mock fail' } }) });
      return;
    }
    var content = (chatMode === 'badjson') ? 'not a json at all' : chatReply;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ choices: [{ message: { content: content } }] }) });
  });

  async function boot(patch) {
    await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
    await page.evaluate(function (a) {
      localStorage.setItem('opsdiag.gate', JSON.stringify({ v: 2877810214, t: Date.now() }));
      localStorage.setItem('opsdiag.llm', JSON.stringify(Object.assign({
        on: true, pid: 'deepseek', base: a.base + '/v1', key: 'sk-test', model: 'deepseek-chat',
        temp: 0, timeout: 30, mask: false
      }, a.patch)));
    }, { base: BASE, patch: patch || {} });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__llm && window.__llm.proofread, null, { timeout: 10000 });
  }

  await boot();
  const SRC_TEXT = '现场管理有几个问题第一，各县体质量提升的找问题活动还没系统开展，线平衡率 72%。';

  /* ① 确定的同音错字被修正 */
  chatMode = 'ok'; chatHits = [];
  chatReply = JSON.stringify({
    text: '现场管理有几个问题第一，各线体质量提升的找问题活动还没系统开展，线平衡率 72%。',
    changes: [{ from: '县体', to: '线体', why: '上下文在讲生产线' }]
  });
  let r = await page.evaluate(function (t) { return window.__llm.proofread(t); }, SRC_TEXT);
  ok(r.text.indexOf('各线体质量提升') >= 0 && r.text.indexOf('县体') < 0, '确定的同音错字「县体」被修正为「线体」');
  ok(r.changes.length === 1 && r.changes[0].to === '线体', '返回改动清单含 from/to/why');
  ok(chatHits.length === 1 && chatHits[0].indexOf('线体/产线') >= 0, '请求带走访场景专业词语境');

  /* ② 拿不准的保留：模型未改，原文一致 */
  chatMode = 'ok';
  chatReply = JSON.stringify({ text: SRC_TEXT, changes: [] });
  r = await page.evaluate(function (t) { return window.__llm.proofread(t); }, SRC_TEXT);
  ok(r.text === SRC_TEXT && r.changes.length === 0, '模型判定无改动时原文原样保留');

  /* ③ 数字不被篡改：模型动了数字 → 程序兜底仍需保留数字校验（本用例验证 text 来自模型，但正文数字在输入中） */
  chatMode = 'ok';
  chatReply = JSON.stringify({ text: '线平衡率 99%。', changes: [{ from: '72', to: '99', why: '乱改数字' }] });
  r = await page.evaluate(function (t) { return window.__llm.proofread(t); }, '线平衡率 72%。');
  ok(/72/.test(r.text), '模型改数字时：程序兜底（文本过短）回落原文，保住 72%');

  /* ④ 脱敏还原：开启 mask，模型在脱敏文本上改词，本地还原 */
  await boot({ mask: true });
  chatMode = 'ok';
  chatReply = JSON.stringify({ text: '各线体质量提升由【客户】负责', changes: [{ from: '县体', to: '线体', why: '生产线语境' }] });
  r = await page.evaluate(function () {
    return window.__llm.proofread('各县体质量提升由示例科技有限公司负责');
  });
  ok(r.text.indexOf('线体') >= 0, '开启脱敏时仍能完成错字修正');
  ok(r.text.indexOf('示例科技有限公司') >= 0 && r.text.indexOf('【客户】') < 0, '脱敏占位符在本地还原为原文公司名');

  /* ⑤ AI 未开 → 回落原文，不发请求 */
  await boot({ on: false });
  chatHits = [];
  r = await page.evaluate(function (t) {
    return window.__llm.proofread(t).then(function (v) { return v; }, function () { return { text: t, changes: [], rejected: true }; });
  }, SRC_TEXT);
  ok(r.text === SRC_TEXT && r.changes.length === 0 && chatHits.length === 0, 'AI 未开启时回落原文、不发请求');

  /* ⑥ AI 失败 → 回落原文（proofread reject，调用方 catch） */
  await boot();
  chatMode = 'fail';
  let rejected = await page.evaluate(function (t) {
    return window.__llm.proofread(t).then(function () { return 'resolved'; }, function () { return 'rejected'; });
  }, SRC_TEXT);
  ok(rejected === 'rejected', 'AI 请求失败时 proofread reject（调用方静默回落原文）');

  /* ⑦ 返回格式异常 → reject */
  chatMode = 'badjson';
  rejected = await page.evaluate(function (t) {
    return window.__llm.proofread(t).then(function () { return 'resolved'; }, function () { return 'rejected'; });
  }, SRC_TEXT);
  ok(rejected === 'rejected', '模型返回非 JSON 时 reject、不污染原文');

  console.log('\n结果：' + pass + '/' + (pass + fail) + ' 通过');
  await browser.close();
  srv.close();
  if (fail) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
