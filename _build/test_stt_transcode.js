/* 语音转写「多服务商 + 自动转码 + 长音频切段」专项（2026-12-04 主人需求）
   口径：① 上传格式与大模型要求不符 → 浏览器本地自动转成 16kHz/16 位 PCM WAV；
        ② 长音频超过该通道单段上限 → 本地切段、逐段转写、按序拼接；
        ③ 预设的每家服务商：支持的就接上，没通道的（Kimi / 混元）如实给指引；
        ④ 中途某段失败保留已完成部分，不白花额度。
   覆盖：格式识别 / 路由判定 / 转码产物 / 切段落点 / DeepSeek 两段 / 智谱 multipart+prompt /
        千问 input_audio+asr_options / 段失败保留 / Kimi·混元 不硬调 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright-core');
const EDGE = 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const HTML = path.resolve(__dirname, '..', 'ops-diagnosis-agent.html');

let pass = 0, fail = 0;
function ok(c, m, extra) { if (c) { pass++; console.log('  PASS ' + m + (extra ? '  ' + extra : '')); } else { fail++; console.log('  FAIL ' + m + (extra ? '  ' + extra : '')); } }

function serve() {
  return new Promise(function (res) {
    var s = http.createServer(function (req, r) {
      r.writeHead(404); r.end('no');
    });
    s.listen(0, '127.0.0.1', function () { res(s); });
  });
}

(async () => {
  /* ---------- 源码守卫 ---------- */
  const SRC = fs.readFileSync(path.join(__dirname, '05_llm.js'), 'utf8');
  ok(/var STT_ROUTE = \{/.test(SRC) && /deepseek:[\s\S]{0,200}volc:[\s\S]{0,200}qwen:[\s\S]{0,200}glm:/.test(SRC), '通道矩阵含 DeepSeek / 豆包 / 千问 / 智谱');
  ok(/ollama:[\s\S]{0,160}custom:/.test(SRC), '通道矩阵含本机 Ollama 与自定义网关');
  ok(/function sttRouteOf\(c\)/.test(SRC) && /function sttSegSend\(/.test(SRC), '存在路由判定与分通道发送');
  ok(/function sttQuietIn\(/.test(SRC) && /function sttCuts\(/.test(SRC), '存在「从尾部往前切、找停顿处」的切段实现');
  ok(/function sttSliceFile\(/.test(SRC) && /copyToChannel/.test(SRC), '按采样点切片生成独立 WAV 段（不重解码整段）');
  ok(/partial: function \(txt, note\)/.test(SRC), '中途失败保留已完成部分的 partial 出口');
  ok(/qwen3-asr-flash/.test(SRC) && /dashscope\|aliyuncs/.test(SRC), '千问改用官方 ASR 模型（qwen-plus 不能转写）');
  ok(/glm-asr-2512/.test(SRC) && /prompt/.test(SRC), '智谱走 /audio/transcriptions 并带 prompt 上文');
  ok(!/function sttAutoConv/.test(SRC), '旧的单通道自动转码入口已并入统一调度（无重复实现）');
  const PROXY = fs.readFileSync(path.join(__dirname, 'llm_proxy.py'), 'utf8');
  ok(/audio\/transcriptions/.test(PROXY), '本地代理支持 /audio/transcriptions 原样透传');

  const srv = await serve();
  const PORT = srv.address().port, BASE = 'http://127.0.0.1:' + PORT;

  const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] });
  const ctx = await browser.newContext();
  const page = await ctx.newPage();

  /* 页面壳：直接从磁盘返，避免静态服务重复实现 */
  await page.route('**/', async function (route) {
    await route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(HTML) });
  });

  /* 页内合成音频：gap=true 时每分钟第 9–10 秒留静音，便于验证「切点落在停顿处」 */
  await page.addInitScript(() => {
    window.sfxWav = function (sec, rate, gap) {
      var n = Math.max(1, Math.round(sec * rate)), bytes = 44 + n * 2;
      var buf = new ArrayBuffer(bytes), v = new DataView(buf);
      var ws = function (o, s) { for (var i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
      ws(0, 'RIFF'); v.setUint32(4, bytes - 8, true); ws(8, 'WAVE');
      ws(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
      v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
      ws(36, 'data'); v.setUint32(40, n * 2, true);
      for (var i = 0; i < n; i++) {
        var t = i / rate;
        var silent = gap && t >= (Math.floor(t / 10) * 10 + 9) && t < (Math.floor(t / 10) * 10 + 10);
        var val = silent ? 0 : Math.round(Math.sin(2 * Math.PI * 440 * t) * 8000);
        v.setInt16(44 + i * 2, val, true);
      }
      return new Uint8Array(buf);
    };
  });

  /* mock 三个语音端点 */
  const hits = { asr: [], tras: [], chat: [] };
  let mode = {};
  function pickBody(buf) { return buf ? buf.toString('latin1') : ''; }
  await page.route('**/v1/tools/asr', async function (route) {
    hits.asr.push(pickBody(route.request().postDataBuffer()));
    var n = hits.asr.length;
    if (mode.asr === 'fail2' && n === 2) {
      await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { message: 'mock 段失败' } }) });
      return;
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ text: '第' + n + '段文字' }) });
  });
  await page.route('**/v1/audio/transcriptions', async function (route) {
    hits.tras.push(pickBody(route.request().postDataBuffer()));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ text: 'GLM第' + hits.tras.length + '段' }) });
  });
  await page.route('**/v1/chat/completions', async function (route) {
    var body = route.request().postData() || '';
    var isProof = /PROOFREAD校对任务/.test(body);
    if (isProof) {
      /* 转录后通读校对：返回「无改动」JSON，不计入 ASR 请求数 */
      await route.fulfill({ status: 200, contentType: 'application/json',
        body: JSON.stringify({ choices: [{ message: { content: JSON.stringify({ text: 'DASHSCOPE转写', changes: [] }) } }] }) });
      return;
    }
    hits.chat.push(body);
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ choices: [{ message: { content: 'DASHSCOPE转写' } }] }) });
  });

  async function boot(patch) {
    await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
    await page.evaluate(function (a) {
      localStorage.setItem('opsdiag.gate', JSON.stringify({ v: 2877810214, t: Date.now() }));
      localStorage.setItem('opsdiag.llm', JSON.stringify(Object.assign({
        on: true, pid: 'deepseek', base: a.base + '/v1', key: 'sk-test', model: 'deepseek-chat',
        temp: 0, timeout: 30, mask: true
      }, a.patch)));
    }, { base: BASE, patch: patch || {} });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__llm && window.__llm.sttUpload, null, { timeout: 10000 });
  }
  async function upload(fn) {
    await page.evaluate(function () { var o = document.getElementById('sttOv'); if (o) o.remove(); });
    await page.evaluate(fn);
  }
  async function waitDone() {
    await page.waitForFunction(function () {
      var s = document.getElementById('sttStage');
      var st = (s && s.textContent) || '';
      var terminal = /部分完成|无法|不认|不支持|超出|网络|HTTP|失败|未接入|TokenHub|Kimi/.test(st);
      /* 成功路径要等通读校对结束（textarea 渲染出来），不能卡在「正在通读校对…」中间态 */
      var done = /转写完成/.test(st) && !/正在通读校对/.test(st) && !!document.getElementById('sttTxt');
      return terminal || done;
    }, null, { timeout: 60000 });
    return page.evaluate(function () {
      return {
        stage: (document.getElementById('sttStage') || {}).textContent || '',
        body: (document.getElementById('sttBody') || {}).textContent || '',
        txt: (document.getElementById('sttTxt') || {}).value || ''
      };
    });
  }

  await boot();

  /* ---------- ① 格式识别 ---------- */
  const fmts = await page.evaluate(() => {
    const L = window.__llm, mk = (n, t) => new File([new Uint8Array(8)], n, { type: t });
    return {
      mp3: L.sttFmtOf(mk('a.mp3', 'audio/mpeg')), wav: L.sttFmtOf(mk('a.wav', 'audio/wav')),
      m4a: L.sttFmtOf(mk('a.m4a', 'audio/mp4')), aac: L.sttFmtOf(mk('a.aac', 'audio/aac')),
      flac: L.sttFmtOf(mk('a.flac', 'audio/flac')), amr: L.sttFmtOf(mk('a.amr', 'audio/amr'))
    };
  });
  ok(fmts.mp3 === 'mp3' && fmts.wav === 'wav' && fmts.m4a === 'm4a' && fmts.aac === 'aac', '直读格式识别正常（mp3/wav/m4a/aac）');
  ok(fmts.flac === '' && fmts.amr === '', 'flac / amr 识别为「需转码」，交给自动转码处理');

  /* ---------- ② 路由判定（8 家预设） ---------- */
  const routes = await page.evaluate(() => {
    const R = window.__llm.sttRouteOf;
    return {
      deepseek: R({ pid: 'deepseek', model: 'deepseek-chat', base: 'https://api.deepseek.com/v1' }).id,
      doubao: R({ pid: 'doubao', model: 'doubao-seed-1-6-250615', base: 'https://ark.cn-beijing.volces.com/api/v3' }).id,
      qwen: R({ pid: 'qwen', model: 'qwen-plus', base: 'https://dashscope.aliyuncs.com/compatible-mode/v1' }).id,
      glm: R({ pid: 'glm', model: 'glm-4-flash', base: 'https://open.bigmodel.cn/api/paas/v4' }).id,
      ollama: R({ pid: 'ollama', model: 'lfm3-audio', base: 'http://localhost:11434/v1' }).id,
      custom: R({ pid: 'custom', model: 'whisper-1', base: 'https://gw.example.com/v1' }).id,
      kimiNA: !!R({ pid: 'kimi', model: 'moonshot-v1-32k', base: 'https://api.moonshot.cn/v1' }).na,
      hunyuanNA: !!R({ pid: 'hunyuan', model: 'hunyuan-turbo', base: 'https://api.hunyuan.cloud.tencent.com/v1' }).na
    };
  });
  ok(routes.deepseek === 'deepseek' && routes.doubao === 'volc' && routes.qwen === 'qwen' && routes.glm === 'glm', 'DeepSeek / 豆包 / 千问 / 智谱 路由正确');
  ok(routes.ollama === 'ollama' && routes.custom === 'custom', '本机 Ollama 与自定义网关路由正确');
  ok(routes.kimiNA && routes.hunyuanNA, 'Kimi 与混元判定为「无可用通道」，给指引而不是硬调');

  /* ---------- ③ 转码产物合规 ---------- */
  const w = await page.evaluate(async () => {
    const f = new File([window.sfxWav(1.0, 44100)], '走访录音.mp3', { type: 'audio/mpeg' });
    const o = await window.__llm.sttToWav(f, 16000);
    const ab = await o.blob.arrayBuffer(), v = new DataView(ab);
    const s = (off, len) => Array.from({ length: len }, (_, i) => String.fromCharCode(v.getUint8(off + i))).join('');
    return {
      riff: s(0, 4), wave: s(8, 4), pcm: v.getUint16(20, true), ch: v.getUint16(22, true),
      rate: v.getUint32(24, true), bits: v.getUint16(34, true), dur: o.dur, hasBuf: !!o.buf
    };
  });
  ok(w.riff === 'RIFF' && w.wave === 'WAVE' && w.pcm === 1 && w.bits === 16, '转码产物是 16 位 PCM 的合法 WAV');
  ok(w.ch === 1 && w.rate === 16000, '转码产物单声道 16kHz（体积小、各家都收）', 'ch=' + w.ch + ' rate=' + w.rate);
  ok(w.hasBuf === true, '转码同时保留 AudioBuffer，切段不必二次解码');
  ok(w.dur > 0.9 && w.dur < 1.2, '时长未失真', 'dur=' + w.dur.toFixed(2) + 's');

  /* ---------- ④ 切段：落点、长度、总数 ---------- */
  const cut = await page.evaluate(async () => {
    const f = new File([window.sfxWav(30, 16000, true)], '长录音.wav', { type: 'audio/wav' });
    const o = await window.__llm.sttToWav(f, 16000);
    const cs = window.__llm.sttCuts(o.buf, 10);
    return {
      n: cs.length,
      spans: cs.map(c => [Math.round(c.s * 100) / 100, Math.round(c.e * 100) / 100]),
      maxLen: Math.max.apply(null, cs.map(c => c.e - c.s)),
      tot: cs.reduce((a, c) => a + (c.e - c.s), 0)
    };
  });
  ok(cut.n >= 3 && cut.n <= 4, '30 秒音频按 10 秒段切出 3~4 段', '段数 ' + cut.n);
  ok(cut.maxLen <= 10 + 1.5 + 0.05, '每段不超「段长+静音偏移」上限（各通道 seg 已对官方上限留裕量）', '最长 ' + cut.maxLen.toFixed(2) + 's');
  ok(Math.abs(cut.tot - 30) < 0.3, '各段时长累加等于全长（不丢不重）', cut.tot.toFixed(2) + 's');
  const onGap = cut.spans.slice(1).every(function (sp) {
    var m = sp[0] % 10;
    return (m > 8.4 && m <= 10.001);
  });
  ok(onGap, '切点落在停顿处（避开话头被切断）', JSON.stringify(cut.spans.slice(1).map(x => x[0])));

  /* ---------- ⑤ DeepSeek：130 秒 mp3 命名 → 转码 + 切 2 段 + 拼接 ---------- */
  hits.asr.length = 0; mode = {};
  await upload(() => {
    window.__llm.sttUpload(new File([window.sfxWav(130, 16000)], '走访录音.mp3', { type: 'audio/mpeg' }));
  });
  let r1 = await waitDone();
  ok(hits.asr.length === 2, 'DeepSeek 超 120 秒自动切成 2 段上传', hits.asr.length + ' 段');
  ok(hits.asr.every(b => /RIFF/.test(b) && /WAVE/.test(b)), '两段都是转码后的 WAV（请求体含 RIFF/WAVE）');
  ok(/第1段文字/.test(r1.txt) && /第2段文字/.test(r1.txt), '两段结果按序拼成整篇', JSON.stringify(r1.txt.slice(0, 24)));
  ok(/转写完成/.test(r1.stage), '完成后提示「转写完成」', r1.stage.slice(0, 24));

  /* ---------- ⑥ 智谱 GLM：60 秒 → 28 秒段，multipart + prompt 上文 ---------- */
  await boot({ pid: 'glm', model: 'glm-4-flash', base: BASE + '/v1' });
  hits.tras.length = 0;
  await upload(() => {
    window.__llm.sttUpload(new File([window.sfxWav(60, 16000)], '现场.m4a', { type: 'audio/mp4' }));
  });
  let r2 = await waitDone();
  ok(hits.tras.length === 3, '智谱按 28 秒切 3 段（60 秒 → 28/28/4）', hits.tras.length + ' 段');
  ok(hits.tras.every(b => /glm-asr-2512/.test(b)), '每段都带 model=glm-asr-2512');
  ok(/name="prompt"/.test(hits.tras[1]) && !/name="prompt"/.test(hits.tras[0]), '第 2 段起带 prompt 上文（首段不带）');
  ok(/GLM第1段/.test(r2.txt) && /GLM第3段/.test(r2.txt), '三段结果拼接完整', JSON.stringify(r2.txt.slice(0, 20)));

  /* ---------- ⑦ 通义千问：input_audio(data URI) + asr_options ---------- */
  await boot({ pid: 'qwen', model: 'qwen3-asr-flash', base: BASE + '/v1', timeout: 30 });
  hits.chat.length = 0;
  await upload(() => {
    window.__llm.sttUpload(new File([window.sfxWav(40, 16000)], '访谈.wav', { type: 'audio/wav' }));
  });
  let r3 = await waitDone();
  ok(hits.chat.length === 1, '千问 40 秒（<280 秒上限）只发 1 次');
  ok(/"model":"qwen3-asr-flash"/.test(hits.chat[0]), '千问用的是 ASR 模型，不是对话模型');
  ok(/"data":"data:audio\/wav;base64,/.test(hits.chat[0]), '音频以 data URI 形式传入 input_audio');
  ok(/"asr_options":\{"language":"zh"/.test(hits.chat[0]), '带 asr_options 语言提示提升准确率');
  ok(/DASHSCOPE转写/.test(r3.txt), '千问通道转写成功');

  /* ---------- ⑧ 段失败：保留已完成部分 ---------- */
  await boot();
  hits.asr.length = 0; mode = { asr: 'fail2' };
  await upload(() => {
    window.__llm.sttUpload(new File([window.sfxWav(130, 16000)], '中断.wav', { type: 'audio/wav' }));
  });
  let r4 = await waitDone();
  ok(/部分完成/.test(r4.stage), '第 2 段失败 → 判定为「部分完成」而不是全丢', r4.stage.slice(0, 26));
  ok(/第1段文字/.test(r4.txt), '已完成的第 1 段文字仍在，可直接并入');
  ok(/第 2\/2 段失败/.test(r4.body), '结果区说明哪一段失败、原因是什么', JSON.stringify(r4.body.slice(0, 26)));
  mode = {};

  /* ---------- ⑨ Kimi / 混元：说清楚为什么不行，不发请求 ---------- */
  await boot({ pid: 'kimi', model: 'moonshot-v1-32k', base: BASE + '/v1' });
  hits.asr.length = 0; hits.chat.length = 0;
  await upload(() => {
    window.__llm.sttUpload(new File([window.sfxWav(2, 16000)], '短录音.wav', { type: 'audio/wav' }));
  });
  let r5 = await waitDone();
  ok(/Kimi/.test(r5.stage) && /豆包|千问|智谱|DeepSeek/.test(r5.stage), 'Kimi 无语音通道 → 明说原因并给可用替代', r5.stage.slice(0, 30));
  ok(hits.asr.length === 0 && hits.chat.length === 0, 'Kimi 场景一次请求都没发（不硬调）');

  await boot({ pid: 'hunyuan', model: 'hunyuan-turbo', base: BASE + '/v1' });
  await upload(() => {
    window.__llm.sttUpload(new File([window.sfxWav(2, 16000)], '短录音.wav', { type: 'audio/wav' }));
  });
  let r6 = await waitDone();
  ok(/TokenHub/.test(r6.stage), '混元 → 说明 ASR 走 TokenHub 单独开通，密钥不通用', r6.stage.slice(0, 34));

  console.log('\n通过 ' + pass + ' / 失败 ' + fail);
  await browser.close(); srv.close();
  process.exit(fail ? 1 : 0);
})().catch(function (e) { console.error('测试异常：', e && e.message); process.exit(1); });
