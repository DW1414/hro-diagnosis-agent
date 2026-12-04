/* 语音转写「格式不符自动转码」专项（2026-12-04 主人需求）
   口径：上传的音频格式与所选大模型要求不符时，浏览器本地自动转成 16kHz/16 位 PCM WAV 再上传，
        主人不需要手动转格式；DeepSeek 返回 400（位深/编码不合规）也自动转换重试一次。
   覆盖：① 格式识别 ② 转码产物合规（RIFF/单声道/16kHz/16 位）③ DeepSeek 通道端到端
        ④ 400 自动重试 ⑤ 豆包通道转码后走 input_audio(wav) ⑥ 解不开的音频给准确归因 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright-core');
const EDGE = 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const HTML = path.resolve(__dirname, '..', 'ops-diagnosis-agent.html');

let pass = 0, fail = 0;
function ok(c, m, extra) { if (c) { pass++; console.log('  PASS ' + m + (extra ? '  ' + extra : '')); } else { fail++; console.log('  FAIL ' + m + (extra ? '  ' + extra : '')); } }

/* 静态服务：页面与 mock 接口同源，避开 CORS */
function serve() {
  return new Promise(function (res) {
    var s = http.createServer(function (req, r) {
      if (req.url === '/' || req.url === '/index.html') {
        r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        r.end(fs.readFileSync(HTML));
        return;
      }
      r.writeHead(404); r.end('no');
    });
    s.listen(0, '127.0.0.1', function () { res(s); });
  });
}

(async () => {
  /* ---------- 源码守卫：改造点真的在 ---------- */
  const SRC = fs.readFileSync(path.join(__dirname, '05_llm.js'), 'utf8');
  ok(/function sttAutoConv\(file, ov, c, ch\)/.test(SRC), '存在 sttAutoConv 自动转码入口');
  ok(/function sttToWav\(file, rate\)/.test(SRC), '存在 sttToWav（解码 → 重采样 → 写 WAV）');
  ok(/decodeAudioData/.test(SRC) && /OfflineAudioContext/.test(SRC), '用浏览器原生 decodeAudioData + OfflineAudioContext');
  ok(/xhr\.status === 400 && !retried/.test(SRC) && /sttAutoConv\(file, ov, c, 'deepseek'\)/.test(SRC), 'DeepSeek 400 触发自动转码重试');
  ok(/if \(!fmt\) \{ sttAutoConv\(file, ov, c, 'volc'\); return; \}/.test(SRC), '豆包通道格式不符 → 自动转码而不是直接拒收');
  ok(/200 \* 1024 \* 1024/.test(SRC) && !/文件超过 25MB，请先切分或压缩/.test(SRC), '前置大小阈值放宽（超限先转码压小，不再直接拒收）');
  ok(!/当前暂不支持该音频格式/.test(SRC), '删掉「暂不支持该格式，请自行转码」的旧拦截');

  const srv = await serve();
  const PORT = srv.address().port, BASE = 'http://127.0.0.1:' + PORT;

  const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] });
  const ctx = await browser.newContext();
  const page = await ctx.newPage();

  /* 页面内生成一段真 WAV（440Hz 正弦），用来冒充各种扩展名 */
  await page.addInitScript(() => {
    window.sfxWav = function (sec, rate) {
      var n = Math.max(1, Math.round(sec * rate)), bytes = 44 + n * 2;
      var buf = new ArrayBuffer(bytes), v = new DataView(buf);
      var ws = function (o, s) { for (var i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
      ws(0, 'RIFF'); v.setUint32(4, bytes - 8, true); ws(8, 'WAVE');
      ws(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
      v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
      ws(36, 'data'); v.setUint32(40, n * 2, true);
      for (var i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.round(Math.sin(2 * Math.PI * 440 * i / rate) * 8000), true);
      return new Uint8Array(buf);
    };
  });

  /* mock 接口：记录请求体，按模式返回 */
  const asrHits = [], chatHits = [];
  let asrMode = 'ok';
  await page.route('**/v1/tools/asr', async function (route) {
    const buf = route.request().postDataBuffer();
    asrHits.push(buf ? buf.toString('latin1') : '');
    if (asrMode === '400once' && asrHits.length === 1) {
      await route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: { message: 'unsupported audio format' } }) });
      return;
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ request_id: 'r1', text: '转写成功内容', duration_ms: 600 }) });
  });
  await page.route('**/v1/chat/completions', async function (route) {
    chatHits.push(route.request().postData() || '');
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ choices: [{ message: { content: '豆包转写成功' } }] }) });
  });

  async function setCfg(patch) {
    await page.evaluate(function (a) {
      localStorage.setItem('opsdiag.gate', JSON.stringify({ v: 2877810214, t: Date.now() }));
      localStorage.setItem('opsdiag.llm', JSON.stringify(Object.assign({
        on: true, pid: 'deepseek', base: a.base + '/v1', key: 'sk-test', model: 'deepseek-chat',
        temp: 0, timeout: 30, mask: true
      }, a.patch)));
    }, { base: BASE, patch: patch || {} });
  }

  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await setCfg();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__llm && window.__llm.sttUpload, null, { timeout: 10000 });

  /* ---------- ① 格式识别 ---------- */
  const fmts = await page.evaluate(() => {
    const L = window.__llm, mk = (n, t) => new File([new Uint8Array(8)], n, { type: t });
    return {
      mp3: L.sttFmtOf(mk('a.mp3', 'audio/mpeg')), wav: L.sttFmtOf(mk('a.wav', 'audio/wav')),
      m4a: L.sttFmtOf(mk('a.m4a', 'audio/mp4')), aac: L.sttFmtOf(mk('a.aac', 'audio/aac')),
      flac: L.sttFmtOf(mk('a.flac', 'audio/flac')), amr: L.sttFmtOf(mk('a.amr', 'audio/amr'))
    };
  });
  ok(fmts.mp3 === 'mp3' && fmts.wav === 'wav' && fmts.m4a === 'm4a' && fmts.aac === 'aac', '豆包直读格式识别正常（mp3/wav/m4a/aac）');
  ok(fmts.flac === '' && fmts.amr === '', 'flac / amr 识别为「需转码」，交由自动转码处理');

  /* ---------- ② 转码产物合规 ---------- */
  const w = await page.evaluate(async () => {
    const f = new File([window.sfxWav(1.0, 44100)], '走访录音.mp3', { type: 'audio/mpeg' });
    const o = await window.__llm.sttToWav(f, 16000);
    const ab = await o.blob.arrayBuffer(), v = new DataView(ab);
    const s = (off, len) => Array.from({ length: len }, (_, i) => String.fromCharCode(v.getUint8(off + i))).join('');
    return {
      type: o.blob.type, size: o.blob.size, dur: o.dur, riff: s(0, 4), wave: s(8, 4),
      pcm: v.getUint16(20, true), ch: v.getUint16(22, true), rate: v.getUint32(24, true), bits: v.getUint16(34, true)
    };
  });
  ok(w.riff === 'RIFF' && w.wave === 'WAVE', '转码产物是合法 RIFF/WAVE 容器');
  ok(w.pcm === 1 && w.bits === 16, '转码产物为 16 位 PCM（DeepSeek 硬要求）', 'pcm=' + w.pcm + ' bits=' + w.bits);
  ok(w.ch === 1 && w.rate === 16000, '转码产物为单声道 16kHz（体积小、两家都收）', 'ch=' + w.ch + ' rate=' + w.rate);
  ok(w.dur > 0.9 && w.dur < 1.2, '时长未失真', 'dur=' + w.dur.toFixed(2) + 's');
  ok(w.size < 40 * 1024, '1 秒音频转码后体积很小（顺带压小大文件）', w.size + ' B');

  /* ---------- ③ DeepSeek 通道：mp3 命名 → 自动转码 → 上传成功 ---------- */
  await page.evaluate(() => {
    const o = document.getElementById('sttOv'); if (o) o.remove();
    window.__llm.sttUpload(new File([window.sfxWav(0.6, 44100)], '走访录音.mp3', { type: 'audio/mpeg' }));
  });
  await page.waitForFunction(() => { const t = document.getElementById('sttTxt'); return !!(t && t.value); }, null, { timeout: 20000 });
  const got1 = await page.evaluate(() => document.getElementById('sttTxt').value);
  ok(/转写成功内容/.test(got1), 'DeepSeek：格式不符自动转码后转写成功', '“' + got1.slice(0, 12) + '”');
  ok(asrHits.length === 1 && /RIFF/.test(asrHits[0]) && /WAVE/.test(asrHits[0]), '上传的确实是转码后的 WAV（请求体含 RIFF/WAVE），不是原 mp3');
  const stage1 = await page.evaluate(() => (document.getElementById('sttStage') || {}).textContent || '');
  ok(/转码|16kHz/.test(stage1) || /转写完成/.test(stage1), '过程有转码/上传进度提示', '“' + stage1.slice(0, 22) + '”');

  /* ---------- ④ 400 自动重试：格式合规但位深/编码不合规 ---------- */
  asrMode = '400once'; asrHits.length = 0;
  await page.evaluate(() => {
    const o = document.getElementById('sttOv'); if (o) o.remove();
    window.__llm.sttUpload(new File([window.sfxWav(0.5, 22050)], '原始.wav', { type: 'audio/wav' }));
  });
  await page.waitForFunction(() => { const t = document.getElementById('sttTxt'); return !!(t && t.value); }, null, { timeout: 20000 });
  ok(asrHits.length === 2, 'DeepSeek 返回 400 → 自动转码后重试一次', asrHits.length + ' 次请求');
  ok(asrHits[0].indexOf('RIFF') >= 0 && asrHits[1].indexOf('RIFF') >= 0, '重试请求同样是 WAV 容器');

  /* ---------- ⑤ 豆包通道：flac → 转码 → input_audio(format=wav) ---------- */
  await setCfg({ pid: 'doubao', model: 'doubao-seed-2-1-lite', base: BASE + '/v1' });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__llm && window.__llm.sttUpload, null, { timeout: 10000 });
  chatHits.length = 0;
  await page.evaluate(() => {
    const o = document.getElementById('sttOv'); if (o) o.remove();
    window.__llm.sttUpload(new File([window.sfxWav(0.5, 44100)], '现场.flac', { type: 'audio/flac' }));
  });
  await page.waitForFunction(() => { const t = document.getElementById('sttTxt'); return !!(t && t.value); }, null, { timeout: 20000 });
  ok(chatHits.length === 1, '豆包通道只发一次请求（转码后直传）');
  ok(/"format":"wav"/.test(chatHits[0]), '豆包收到的是 format=wav 的转码结果（不是 flac）');
  const b64 = (chatHits[0].match(/"data":"([^"]+)"/) || [])[1] || '';
  ok(b64 && Buffer.from(b64, 'base64').slice(0, 4).toString('latin1') === 'RIFF', 'base64 解出来确实是 RIFF 头');

  /* ---------- ⑥ 解不开的音频：如实给归因，不假装成功 ---------- */
  await page.evaluate(() => {
    const o = document.getElementById('sttOv'); if (o) o.remove();
    const junk = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    window.__llm.sttUpload(new File([junk], '坏文件.amr', { type: 'audio/amr' }));
  });
  await page.waitForFunction(() => {
    const s = document.getElementById('sttStage');
    return !!(s && /无法自动转码|解不开/.test(s.textContent || ''));
  }, null, { timeout: 15000 });
  const whyTxt = await page.evaluate(() => document.getElementById('sttStage').textContent || '');
  ok(/无法自动转码|解不开/.test(whyTxt), '解不开的音频明确说无法转码，并给出替代做法');
  ok(/WAV|豆包/.test(whyTxt), '归因里给出可行替代（转 WAV 或换豆包多模态）');

  console.log('\n通过 ' + pass + ' / 失败 ' + fail);
  await browser.close(); srv.close();
  process.exit(fail ? 1 : 0);
})().catch(function (e) { console.error('测试异常：', e && e.message); process.exit(1); });
