/* 2.4.1 端到端测试（Playwright · file:// 直开本地新版 · 2026-11-30 第三轮批注后）
   覆盖：顶部版本行（程序+知识库同行、无日期）/ 核心竞争力框架真树（根+5分支+叶子连线，未诊断态）
        判定过程标题联动（未诊断=核心竞争力四大维度，诊断中=判定过程）/ 进度环 idle 隐藏
        报告区录入态隐藏 / 工具栏精简 / 语音转文字入口（未开 AI 提醒卡）
        英仔抽屉（无说明卡、单容器对话 yzFlow、发送浅绿前置、清空对话、🎤 说话）
        配置面板（语音转写模型字段已删除——跟随大模型预设自动适配）
        生成报告（AI off）→ 报告区显示 + 环 100% + 审查依据默认折叠 + 速览卡（标签诊断速览靠左、亮点TOP3、lpFoot）*/
const { chromium } = require('playwright-core');
const PWD = require('./_pwd');
const path = require('path');
const fs = require('fs');
const FILE = 'file:///' + path.resolve(__dirname, '..', 'ops-diagnosis-agent.html').replace(/\\/g, '/');
const res = [];
function ck(n, v, extra) { res.push([n, !!v]); console.log((v ? 'PASS ' : 'FAIL ') + n + (extra ? '  ' + extra : '')); }
const wait = ms => new Promise(r => setTimeout(r, ms));
/* 合成一段真 WAV（16 位 PCM 单声道），供语音转写用例使用——2026-12-04 起先解码才能转码，假字节过不去 */
function wavBuf(sec, rate) {
  const n = Math.round(sec * rate), bytes = 44 + n * 2, b = Buffer.alloc(bytes);
  b.write('RIFF', 0); b.writeUInt32LE(bytes - 8, 4); b.write('WAVE', 8);
  b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 440 * i / rate) * 8000), 44 + i * 2);
  return b;
}

const TEXT = '走访客户：苏州精控电子有限公司。项目经理张伟经理介绍，现场一线员工流失率偏高，近三个月离职 28 人。'
  + '联系电话 13812345678。招聘交付不及时，客户多次投诉；考勤靠纸质签到，无系统留痕。';
const CFG_ON = JSON.stringify({ on: true, pid: 'custom', base: 'http://127.0.0.1:8899/v1', key: 'sk-ui-test', model: 'mock-model', temp: 0.3, timeout: 60, mask: true });

(async () => {
  const b = await chromium.launch({ channel: 'msedge', headless: true });
  const ctx = await b.newContext({ viewport: { width: 1500, height: 1050 } });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push('PAGEERROR: ' + e.message));
  p.on('console', m => { if (m.type() === 'error') errs.push('CONSOLE: ' + m.text()); });

  try {
    await p.goto(FILE, { waitUntil: 'load' });
    await wait(600);
    await p.fill('#gateIn', PWD);
    await p.click('#gateBtn');
    await wait(700);

    /* ① 顶部版本行：两版本同行、无更新日期 */
    const verLine = (await p.textContent('.brand .sub')) || '';
    ck('1 版本行含程序与知识库两个版本', verLine.indexOf('程序 v') >= 0 && verLine.indexOf('知识库 v') >= 0, verLine.trim());
    ck('2 版本行不含更新日期', verLine.indexOf('2026') < 0);
    ck('3 副标题描述已删除', verLine.indexOf('四维审查') < 0 && verLine.indexOf('语音 / 文本') < 0);
    ck('3b 顶部提示含「大模型离线可用」', ((await p.textContent('.tips')) || '').indexOf('大模型离线可用') >= 0);

    /* ② 未诊断态：报告区隐藏、四大核心树状图、进度环隐藏 */
    ck('4 报告区录入态隐藏', await p.evaluate(() => document.getElementById('cardReport').hidden === true));
    ck('5 框架树状图显示且含 5 个分支', await p.evaluate(() => {
      const ct = document.getElementById('coreTree');
      return !!ct && !ct.classList.contains('off') && ct.querySelectorAll('.ctBranch').length === 5;
    }));
    const treeTxt = (await p.textContent('#coreTree')) || '';
    ck('6 树状图为核心竞争力框架（四大维度+加分项）', treeTxt.indexOf('极致的现场管理') >= 0 && treeTxt.indexOf('无敌的外包铁军') >= 0
      && treeTxt.indexOf('卓越的招聘交付') >= 0 && treeTxt.indexOf('领先的IT系统') >= 0
      && treeTxt.indexOf('其他加分项') >= 0 && treeTxt.indexOf('权重 35') >= 0);
    ck('7 树状图为真树（根节点+分支连线+叶子）', await p.evaluate(() => {
      const root = document.querySelector('#coreTree .ctRoot');
      const brs = document.querySelectorAll('#coreTree .ctBranch');
      const leaves = document.querySelectorAll('#coreTree .ctLeaf');
      const foot = (document.getElementById('coreTree').textContent || '').indexOf('一票否决') >= 0;
      return !!root && root.textContent.indexOf('核心竞争力体系') >= 0 && brs.length === 5 && leaves.length >= 15 && foot;
    }));
    ck('7b 未诊断态标题=核心竞争力四大维度', await p.evaluate(() =>
      (document.querySelector('#bProc h2') || {}).textContent.indexOf('核心竞争力四大维度') >= 0));
    /* 2026-12-01 主人定：树默认收起、可展开下一级；标题右侧「逐条留痕」小字删除 */
    ck('7c 树状图默认收起，点击可展开下一级', await p.evaluate(() => {
      const folds = Array.from(document.querySelectorAll('#coreTree details.ctFold'));
      if (folds.length !== 5 || folds.some(f => f.open)) return false;
      const first = folds[0];
      first.open = true;
      const leaves = first.querySelectorAll('.ctLeaf');
      const vis = leaves.length > 0 && leaves[0].getBoundingClientRect().height > 0;
      first.open = false;
      return vis;
    }));
    ck('7d 判定过程标题无「逐条留痕」小字', await p.evaluate(() =>
      (document.querySelector('#bProc h2') || {}).textContent.indexOf('逐条留痕') < 0));
    /* 2026-12-01 主人定：二级维度这一层也可往下点，展开显示已有说明（不新增内容） */
    ck('7e 二级维度默认收起，点开第三级为 Excel E 列「项目执行与考核范围」原文', await p.evaluate(() => {
      const lf = Array.from(document.querySelectorAll('#coreTree details.ctLeafFold'));
      if (lf.length !== 19 || lf.some(f => f.open)) return false;
      const first = lf[0];
      first.open = true;
      const desc = first.querySelector('.ctLeafDesc');
      const t = desc ? desc.textContent : '';
      const ok = !!desc
        && desc.querySelector('.ctLeafTitle') && desc.querySelector('.ctLeafTitle').textContent === '项目执行与考核范围'
        && desc.querySelectorAll('ol.ctScope li').length === 6
        && /安全制度体系建设/.test(t) && /客户安全管理KPI指标达成/.test(t)
        && !/审查要点|证据信号/.test(t)
        && desc.getBoundingClientRect().height > 0;
      first.open = false;
      return ok;
    }));
    ck('7e2 19 个二级维度全部展开出考核范围原文编号列表（共 70 条）', await p.evaluate(() => {
      const lf = Array.from(document.querySelectorAll('#coreTree details.ctLeafFold'));
      lf.forEach(f => { f.open = true; });
      const titles = lf.filter(f => {
        const d = f.querySelector('.ctLeafDesc');
        return d && d.querySelector('.ctLeafTitle') && d.querySelector('ol.ctScope');
      }).length;
      const total = document.querySelectorAll('#coreTree ol.ctScope li').length;
      const noReview = !/审查要点|证据信号/.test(document.getElementById('coreTree').textContent);
      lf.forEach(f => { f.open = false; });
      return titles === 19 && total === 70 && noReview;
    }));
    /* 7e3：逐字校验——70 条编号细则全部来自《00-核心竞争力打造流程》全文转写 MD 的 E 列，零编造 */
    const trPath = path.resolve(__dirname, '..', '_kb_intake', '00-核心竞争力打造流程_全文转写.md');
    const tr = fs.readFileSync(trPath, 'utf8');
    const sec = tr.split('## 二、Sheet 1')[1].split('### ★')[0];
    const exp = [];
    sec.split(/\r?\n/).forEach(ln => {
      if (!/^\|/.test(ln)) return;
      const cells = ln.split('|');
      if (cells.length < 8) return;
      let e = (cells[6] || '').trim().replace(/^21：/, '');
      if (!e || /项目执行与考核范围|---|（E）/.test(e)) return;
      e.split('↵').forEach(s => {
        s = s.trim().replace(/^\d+、/, '').trim();
        if (s) exp.push(s);
      });
    });
    ck('7e3 考核范围 70 条逐字来自全文转写 MD（零编造）', await p.evaluate((exp) => {
      const li = Array.from(document.querySelectorAll('#coreTree .ctScope li')).map(x => x.textContent.trim());
      return exp.length === 70 && li.length === 70 && li.every(s => exp.indexOf(s) >= 0);
    }, exp), exp.length + ' 条原文');
    ck('7f 二级层保留树形连线与展开箭头', await p.evaluate(() =>
      document.querySelectorAll('#coreTree .ctLeaf .ctDot').length === 19
      && document.querySelectorAll('#coreTree .ctLeaf b').length === 19));
    ck('8 进度环 idle 态隐藏', await p.evaluate(() => document.getElementById('pRingWrap').classList.contains('off')));
    ck('9 READY 日志已删除', ((await p.textContent('#plog')) || '').indexOf('已装载') < 0);
    /* 2026-12-01 主人批注「下拉对齐」：宽屏右栏卡片底部与左栏对齐，不再留一大块空白 */
    ck('9b 宽屏两栏底部对齐', await p.evaluate(() => {
      const a = document.getElementById('cardIn').getBoundingClientRect();
      const b = document.getElementById('cardProc').getBoundingClientRect();
      return Math.abs(a.bottom - b.bottom) < 8;
    }), await p.evaluate(() => JSON.stringify({
      left: Math.round(document.getElementById('cardIn').getBoundingClientRect().bottom),
      right: Math.round(document.getElementById('cardProc').getBoundingClientRect().bottom)
    })));
    ck('9c 右栏卡片内部可滚动（去掉静态 660 限高的同时保留长日志滚动）', await p.evaluate(() => {
      const bp = document.getElementById('bProc');
      return !!bp && getComputedStyle(bp).display === 'flex' && /auto|scroll/.test(getComputedStyle(bp).overflowY);
    }));
    /* 2026-12-01 主人批注「渐变绿拉到下面这个位置」：树不再卡 660，底部渐变绿落到卡片底部 */
    ck('9d 宽屏树不限高、底部与判定过程卡对齐（渐变绿不断在中间）', await p.evaluate(() => {
      const ct = document.getElementById('coreTree'), card = document.getElementById('cardProc');
      return getComputedStyle(ct).maxHeight === 'none'
        && Math.abs(ct.getBoundingClientRect().bottom - card.getBoundingClientRect().bottom) < 40;
    }), await p.evaluate(() => JSON.stringify({
      treeMax: getComputedStyle(document.getElementById('coreTree')).maxHeight,
      treeBottom: Math.round(document.getElementById('coreTree').getBoundingClientRect().bottom),
      cardBottom: Math.round(document.getElementById('cardProc').getBoundingClientRect().bottom)
    })));

    /* ③ 语音文件转文字入口：录入页「按下说话」后方；未开 AI → 提醒卡 */
    ck('10 录入页有语音转文字按钮（按下说话后方）', await p.isVisible('#btnSttFile')
      && await p.evaluate(() => {
        const w = document.querySelector('.hold-wrap');
        return w && w.textContent.indexOf('按下说话') >= 0 && w.textContent.indexOf('语音转文字') >= 0;
      }));
    await p.click('#btnSttFile');
    await wait(400);
    ck('11 未开 AI 点语音 → 居中提醒卡', await p.evaluate(() => !!document.getElementById('aiNeedCard')));
    const needTxt = (await p.textContent('#aiNeedCard')) || '';
    ck('12 提醒卡为语音专用文案', needTxt.indexOf('语音') >= 0);
    await p.click('#ancClose');
    await wait(250);

    /* ④ 英仔抽屉（AI on）：无上传入口、有 🎤 说话、清空对话、上下文 */
    await p.evaluate(c => localStorage.setItem('opsdiag.llm', c), CFG_ON);
    await p.click('#aiAskFab');
    await wait(400);
    ck('13 抽屉标题「英仔 · AI 助手」', ((await p.textContent('#aidTitle')) || '').trim() === '英仔 · AI 助手');
    ck('14 抽屉头部内嵌英仔头像', (await p.$$('#yzHead img.yzimg')).length === 1);
    ck('15 上传语音转文字入口已移除', (await p.$$('#yzStt')).length === 0);
    ck('16 面板有「清空对话」按钮', await p.isVisible('#yzClear'));
    ck('17 输入区有 🎤 说话（语音输入）', await p.isVisible('#yzMic')
      && ((await p.textContent('#yzMic')) || '').indexOf('说话') >= 0);
    ck('18 对话计数行存在且为新文案', ((await p.textContent('#yzCount')) || '').indexOf('本机已保留') >= 0
      && ((await p.textContent('#yzCount')) || '').indexOf('清除浏览器数据后对话清空') >= 0);
    const drawerTxt = (await p.textContent('#aiDrawer')) || '';
    ck('18b 顶部说明卡已删除', drawerTxt.indexOf('材料模式') < 0 && drawerTxt.indexOf('答疑模式') < 0);
    ck('18c 多轮对话合并单容器（yzFlow）', await p.evaluate(() =>
      !!document.getElementById('yzFlow')
      && document.querySelectorAll('#yzFlow .yzTurn').length === document.querySelectorAll('.yzTurn').length));
    ck('18d 发送浅绿且排在说话前', await p.evaluate(() => {
      const send = document.getElementById('aidSend'), mic = document.getElementById('yzMic');
      if (!send || !mic) return false;
      const c = send.className || '';
      return c.indexOf('yzSend') >= 0 && send.getBoundingClientRect().left < mic.getBoundingClientRect().left;
    }));
    ck('18e 底部按钮为「返回置顶」（无关闭按钮）', await p.evaluate(() => {
      const t = document.getElementById('yzTop');
      return !!t && (t.textContent || '').indexOf('返回置顶') >= 0 && !document.getElementById('aidCancel');
    }));
    /* 2026-12-01 主人批注：提示说明重复出现 bug + 返回置顶无实际功能 */
    await p.route('**/chat/completions', route => {
      if (route.request().method() === 'OPTIONS') {
        return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST,OPTIONS' } });
      }
      route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' },
        body: JSON.stringify({ choices: [{ message: { content: '模拟回答' } }] }) });
    });
    await p.fill('#aidAsk', '测试问题甲'); await p.click('#aidSend'); await wait(700);
    await p.fill('#aidAsk', '测试问题乙'); await p.click('#aidSend'); await wait(700);
    ck('18f 连发两问后底部提示只保留一条（不随轮次累积）', await p.evaluate(() =>
      document.querySelectorAll('#aidBody .aidHint').length === 1));
    ck('18g 返回置顶真的滚回抽屉顶部（aidBody）', await p.evaluate(() => {
      const ab = document.getElementById('aidBody');
      ab.scrollTop = 300;
      document.getElementById('yzTop').click();
      return ab.scrollTop === 0;
    }));
    await p.click('#aidClose');
    await wait(250);

    /* 上下文持久化 */
    await p.evaluate(() => {
      localStorage.setItem('opsdiag.aihist', JSON.stringify([
        { q: '测试问题一', a: '测试回答一', ts: Date.now() - 60000 },
        { q: '测试问题二', a: '测试回答二', ts: Date.now() }
      ]));
      const ta = document.getElementById('aidAsk'); if (ta) ta.dataset.mat = 'x';
    });
    await p.click('#aiAskFab');
    await wait(400);
    ck('19 重开后计数显示 2 轮', ((await p.textContent('#yzCount')) || '').indexOf('本机已保留 2') >= 0);
    ck('19b 返回置顶点击后对话滚回顶部', await p.evaluate(() => {
      const ab = document.getElementById('aidBody');   /* 真滚动容器（主人 2026-12-01 批注后修正） */
      ab.scrollTop = 120;
      document.getElementById('yzTop').click();
      return ab.scrollTop === 0;
    }));
    await p.click('#yzClear');
    await wait(300);
    ck('20 清空后归零且存储已清', ((await p.textContent('#yzCount')) || '').indexOf('本机已保留 0') >= 0
      && await p.evaluate(() => !localStorage.getItem('opsdiag.aihist')));
    await p.click('#aidClose');
    await wait(250);

    /* ④b 语音转文字（2026-11-30 主人定）：跟随大模型预设自动适配
       豆包多模态 → chat/completions + input_audio；不再请求 /audio/transcriptions */
    let sttSeen = null, oldEndpointHit = false;
    await p.route('**/chat/completions', route => {
      if (route.request().method() === 'OPTIONS') {
        return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST,OPTIONS' } });
      }
      try {
        const j = JSON.parse(route.request().postData() || '{}');
        const usr = (j.messages || []).map(m => m.content).join(' ');
        const isProof = /PROOFREAD校对任务/.test(usr);
        if (isProof) {
          /* 转录后通读校对请求：返回「无改动」JSON，不影响 ASR 断言 */
          route.fulfill({ status: 200, contentType: 'application/json',
            headers: { 'Access-Control-Allow-Origin': '*' },
            body: JSON.stringify({ choices: [{ message: { content: JSON.stringify({ text: '（模拟转写）走访口述：现场安全制度健全。', changes: [] }) } }] }) });
          return;
        }
        const c0 = j.messages && j.messages[0] && j.messages[0].content && j.messages[0].content[0];
        sttSeen = { model: j.model, type: c0 && c0.type, fmt: c0 && c0.input_audio && c0.input_audio.format,
          hasData: !!(c0 && c0.input_audio && c0.input_audio.data) };
      } catch (e) {}
      route.fulfill({ status: 200, contentType: 'application/json',
        headers: { 'Access-Control-Allow-Origin': '*' },
        body: JSON.stringify({ choices: [{ message: { content: '（模拟转写）走访口述：现场安全制度健全。' } }] }) });
    });
    await p.route('**/audio/transcriptions', route => { oldEndpointHit = true; route.abort(); });
    await p.evaluate(() => {
      const c = JSON.parse(localStorage.getItem('opsdiag.llm'));
      c.model = 'doubao-seed-2-1-lite-260915';
      localStorage.setItem('opsdiag.llm', JSON.stringify(c));
    });
    const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.click('#btnSttFile')]);
    await chooser.setFiles({ name: '走访录音.m4a', mimeType: 'audio/mp4', buffer: Buffer.from('fakem4a') });
    await wait(900);
    ck('20b 语音转写走 chat/completions + input_audio', !!sttSeen && sttSeen.type === 'input_audio'
      && sttSeen.fmt === 'm4a' && sttSeen.hasData === true);
    ck('20c 不再请求旧 /audio/transcriptions 端点', oldEndpointHit === false);
    ck('20d 转写结果回填且可编辑', await p.evaluate(() => {
      const t = document.getElementById('sttTxt');
      return !!t && t.value.indexOf('模拟转写') >= 0 && !!document.getElementById('sttToTx');
    }));
    await p.evaluate(() => { const c = document.getElementById('sttClose'); if (c) c.click(); });
    await wait(200);

    /* ④c DeepSeek 官方 ASR 通道（2026-12-01 补：主人上传符合格式的 WAV 仍被直接拒绝） */
    const CFG_DS = JSON.stringify({ on: true, pid: 'deepseek', base: 'http://127.0.0.1:8899/v1',
      key: 'sk-ui-test', model: 'deepseek-chat', temp: 0.3, timeout: 60, mask: true });
    await p.evaluate(c => localStorage.setItem('opsdiag.llm', c), CFG_DS);
    let asrSeen = null, asrCount = 0;
    await p.route('**/tools/asr', route => {
      if (route.request().method() === 'OPTIONS') {
        return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST,OPTIONS' } });
      }
      asrCount++;
      asrSeen = { ct: route.request().headers()['content-type'] || '', auth: route.request().headers()['authorization'] || '' };
      route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' },
        body: JSON.stringify({ request_id: 'mock', text: '（模拟ASR转写）走访口述：现场安全制度健全。', duration_ms: 3200 }) });
    });
    const [chooser2] = await Promise.all([p.waitForEvent('filechooser'), p.click('#btnSttFile')]);
    await chooser2.setFiles({ name: '音频示例.wav', mimeType: 'audio/wav', buffer: wavBuf(0.4, 16000) });
    await wait(1500);
    ck('20e DeepSeek 配置真正调用官方 /tools/asr（multipart + 带 Key，不再只读配置就拒绝）',
      !!asrSeen && /multipart\/form-data/.test(asrSeen.ct) && /Bearer/.test(asrSeen.auth));
    ck('20f ASR 结果回填且不再弹「仅支持 WAV/Opus」兼容提示', await p.evaluate(() => {
      const t = document.getElementById('sttTxt');
      const s = (document.getElementById('sttStage') || {}).textContent || '';
      return !!t && t.value.indexOf('模拟ASR转写') >= 0 && s.indexOf('无法整段转写') < 0 && s.indexOf('仅支持 WAV') < 0;
    }));
    await p.evaluate(() => { const c = document.getElementById('sttClose'); if (c) c.click(); });
    await wait(200);
    const asrBefore = asrCount;
    const [chooser3] = await Promise.all([p.waitForEvent('filechooser'), p.click('#btnSttFile')]);
    await chooser3.setFiles({ name: '录音.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('fakemp3') });
    await wait(900);
    ck('20g 解不开的音频如实说明「无法解码」（不发请求、不假装成功）', await p.evaluate(() => {
      const s = (document.getElementById('sttStage') || {}).textContent || '';
      return /无法解码|解不开/.test(s) && !document.getElementById('sttTxt');
    }) && asrCount === asrBefore, 'asr 请求数 ' + asrCount);
    await p.evaluate(() => { const c = document.getElementById('sttClose'); if (c) c.click(); });
    await wait(200);

    /* ⑤ 配置面板：语音转写模型字段已删除（跟随大模型预设自动适配，2026-11-30 主人定） */
    await p.evaluate(() => window.__llm.openConfig());
    await wait(350);
    ck('21 语音转写模型字段已删除', await p.evaluate(() => !document.getElementById('aiSttM')));
    ck('22 配置仍可保存（无 stt 残留字段）', await p.evaluate(() => {
      document.getElementById('aiSave').click();
      const c = JSON.parse(localStorage.getItem('opsdiag.llm'));
      return !('stt' in c);
    }));
    ck('23 同行布局：接口地址旁是温度', await p.evaluate(() => {
      const ra = document.getElementById('aiBase').getBoundingClientRect();
      const rb = document.getElementById('aiTemp').getBoundingClientRect();
      return Math.abs(ra.top - rb.top) < 6;
    }));
    await p.click('#aidClose');
    await wait(250);

    /* ⑥ 工具栏精简 + 生成报告（AI off） */
    ck('24 工具栏仅 3 按钮：下载/打印/速览', await p.evaluate(() => {
      const bs = Array.from(document.querySelectorAll('.rtbar button')).map(x => x.id);
      return bs.length === 3 && bs[0] === 'btnDown' && bs[1] === 'btnPrint' && bs[2] === 'btnLead';
    }));
    await p.evaluate(() => {
      const c = JSON.parse(localStorage.getItem('opsdiag.llm'));
      c.on = false;
      localStorage.setItem('opsdiag.llm', JSON.stringify(c));
    });
    await p.fill('#mName', '华东智能制造外包项目');
    await p.fill('#tx', TEXT);
    await p.click('#bSupp h2');
    await wait(250);
    await p.fill('#tx2', '客户要求补员周期压缩到 7 天。');
    await p.fill('#mConf', '21 人（项目经理 1+行政 2+主管 3）');
    await p.click('#btnRun');
    /* 2026-12-01 主人批注「进度显示不合理，点击后直接是90%」：分步重放应在中途可见 */
    await wait(500);
    ck('26p 点击后 0.5s 进度仍在爬升（非直接 90%）', await p.evaluate(() => {
      const n = parseInt((document.getElementById('pPct') || {}).textContent || '', 10);
      return n > 0 && n < 90;
    }), '当前 ' + (await p.textContent('#pPct')));
    await wait(2200);

    ck('25 报告已生成且报告区显示', ((await p.textContent('#rptTag')) || '').indexOf('分') >= 0
      && await p.evaluate(() => document.getElementById('cardReport').hidden === false));
    ck('26 进度环 100%', ((await p.textContent('#pPct')) || '') === '100%');
    ck('27 三步条全部点亮', (await p.$$('#stepBar .stp.done')).length === 3);
    /* 26x 统一进度（2026-12-01 主人定）：AI 阶段进度环与六段条/三步条对应，随 AI 实际进度推进 */
    ck('26b AI 阶段起步：环 90% 且六段条全亮、三步条「报告」位 act', await p.evaluate(() => {
      window.__diag.aiProgress(0, 2, 'AI 增强 · 缺口信息补全中…');
      const pct = (document.getElementById('pPct') || {}).textContent;
      const doneSeg = document.querySelectorAll('#rail i.done').length;
      const chips = Array.from(document.querySelectorAll('#stepBar .stp'));
      return pct === '90%' && doneSeg === 6 && chips.length === 3
        && chips[0].classList.contains('done') && chips[1].classList.contains('done')
        && chips[2].classList.contains('act') && !chips[2].classList.contains('done');
    }));
    ck('26c AI 阶段推进：进度随 done/total 增长到 95%', await p.evaluate(() => {
      window.__diag.aiProgress(1, 2, 'AI 增强 · 整改建议改写与总结中…');
      return (document.getElementById('pPct') || {}).textContent === '95%';
    }));
    ck('26d AI 完成回调：环回到 100%', await p.evaluate(() => {
      window.__diag.aiDone();
      return (document.getElementById('pPct') || {}).textContent === '100%';
    }));
    await wait(300);
    ck('28 树状图已切走', await p.evaluate(() => document.getElementById('coreTree').classList.contains('off')));
    ck('28b 诊断态标题切回「判定过程」', await p.evaluate(() =>
      (document.querySelector('#bProc h2') || {}).textContent.indexOf('判定过程') >= 0));
    ck('29 领导速览卡自动弹出', await p.evaluate(() =>
      document.getElementById('leadOv').classList.contains('on')));
    const tagTxt = (await p.textContent('#leadCard .lpTag')) || '';
    ck('30 标签改「诊断速览」且靠左', tagTxt.trim() === '诊断速览'
      && await p.evaluate(() => {
        const t = document.querySelector('#leadCard .lpTag').getBoundingClientRect();
        const b = document.querySelector('#leadCard .lpBanner').getBoundingClientRect();
        return t.left - b.left < 40;   /* 标签贴近横幅左缘 */
      }));
    ck('31 海报横幅含项目名与元信息', ((await p.textContent('.lpBanner')) || '').indexOf('华东智能制造外包项目') >= 0);
    ck('31b 配置单起一行（lpMeta2）', await p.evaluate(() => {
      const m1 = document.querySelector('#leadCard .lpMeta'), m2 = document.querySelector('#leadCard .lpMeta2');
      return !!m1 && !!m2 && m2.textContent.indexOf('配置 21 人') >= 0 && m1.textContent.indexOf('配置') < 0;
    }));
    ck('32 底部落款 lpFoot 存在', await p.evaluate(() => !!document.querySelector('#leadCard .lpFoot')));
    ck('33 A4 比例（宽:高≈210:297）', await p.evaluate(() => {
      const r = document.getElementById('leadCard').getBoundingClientRect();
      return Math.abs(r.height / r.width - 297 / 210) < 0.03;
    }), await p.evaluate(() => {
      const r = document.getElementById('leadCard').getBoundingClientRect();
      return Math.round(r.width) + 'x' + Math.round(r.height);
    }));
    ck('34 Part 表头中文名 + 四维条形 + TOP 整改齐备', await p.evaluate(() => {
      const ths = Array.from(document.querySelectorAll('#leadCard .lpParts th')).map(x => x.textContent.trim());
      return ths.length === 7 && ths[0] === '关键指标' && ths[1] === '现场查验' && ths[2] === '满意度评价'
        && document.querySelectorAll('#leadCard .lpDim').length >= 1
        && document.querySelectorAll('#leadCard .lpFix li').length >= 1;
    }));
    const hlTxt = (await p.textContent('#leadCard')) || '';
    ck('34b 速览卡含亮点 TOP（有亮点数据时）', hlTxt.indexOf('亮点 TOP') >= 0 || hlTxt.indexOf('重点整改 TOP') >= 0);
    ck('34c 速览卡深蓝科技风（深蓝渐变底 + 青蓝得分）', await p.evaluate(() => {
      const card = document.getElementById('leadCard');
      const cs = getComputedStyle(card);
      const bg = cs.backgroundImage + ' ' + cs.backgroundColor;
      const score = getComputedStyle(document.querySelector('#leadCard .lpScore')).color;
      return bg.indexOf('rgb(12, 34, 68)') >= 0 && score === 'rgb(95, 208, 255)';
    }));
    ck('35 「不再自动弹」勾选即记忆', await p.evaluate(() => {
      document.getElementById('leadNoMore').checked = true;
      document.getElementById('leadNoMore').dispatchEvent(new Event('change', { bubbles: true }));
      return localStorage.getItem('opsdiag.nolead') === '1';
    }));
    await p.screenshot({ path: path.join(__dirname, 'n24b_lead.png') });
    await p.click('#leadClose');
    await wait(300);
    ck('36 速览按钮重开浮层', await p.evaluate(() => {
      document.getElementById('btnLead').click();
      return document.getElementById('leadOv').classList.contains('on');
    }));
    /* 42 导出图片完整性（2026-12-01 主人定）：截图时解除 A4 高度约束、隐藏按钮行、滚动归零、深蓝底 */
    await p.evaluate(() => {
      window.__cap = null;
      window.html2canvas = function (el, opts) {
        const opt = document.querySelector('#leadCard .leadOpt'), btns = document.querySelector('#leadCard .leadBtns');
        window.__cap = { ar: el.style.aspectRatio, scroll: el.scrollTop,
          optHidden: !!(opt && opt.style.display === 'none'), btnsHidden: !!(btns && btns.style.display === 'none'),
          bg: opts && opts.backgroundColor };
        const c = document.createElement('canvas'); c.width = 1320; c.height = 1870;
        return Promise.resolve(c);
      };
    });
    const pngDl = p.waitForEvent('download', { timeout: 8000 });
    await p.click('#leadImg2');
    let pngOk = false, pngName = '';
    try { const d = await pngDl; pngOk = true; pngName = d.suggestedFilename(); } catch (e) {}
    ck('42b 存图片触发 PNG 下载', pngOk && /_领导速览\.png$/.test(pngName), pngName);
    ck('42c 截图参数正确（卡片展开/按钮行隐藏/深蓝底/滚动归零）', await p.evaluate(() => {
      const c = window.__cap || {};
      return c.ar === 'auto' && c.scroll === 0 && c.optHidden === true && c.btnsHidden === true && c.bg === '#0b1e3a';
    }));
    await p.click('#leadClose');
    await wait(250);
    ck('37 覆盖度检查自动展开、可再收起', await p.evaluate(() => {
      const bb = document.querySelector('#bCover .blkBody');
      const openNow = bb && bb.style.display !== 'none';
      const h = document.querySelector('#bCover h2'); h.click();
      const closed = document.querySelector('#bCover .blkBody').style.display === 'none';
      h.click();
      return openNow && closed;
    }));
    /* 审查依据（2026-11-30 主人定）：默认折叠+点击查看；折叠态导出不体现、展开态导出才体现 */
    ck('39 审查依据默认折叠（点击查看）', await p.evaluate(() => {
      const f = document.getElementById('secDimsFold');
      return !!f && !f.open && (f.textContent || '').indexOf('点击查看') >= 0;
    }));
    const htmlFolded = await p.evaluate(() => window.__diag.reportHtml());
    ck('40 折叠态导出不含审查依据', htmlFolded.indexOf('secDims') < 0);
    const htmlOpen = await p.evaluate(() => {
      document.getElementById('secDimsFold').open = true;
      return window.__diag.reportHtml();
    });
    ck('41 展开态导出包含审查依据', htmlOpen.indexOf('secDims') >= 0 && htmlOpen.indexOf('审查依据') >= 0);
    const dlPromise = p.waitForEvent('download', { timeout: 8000 });
    await p.evaluate(() => document.getElementById('btnLead').click());
    await p.click('#leadHtml');
    let dlOk = false, dlName = '';
    try { const d = await dlPromise; dlOk = true; dlName = d.suggestedFilename(); } catch (e) {}
    ck('38 存网页触发下载', dlOk, dlName);
    await p.click('#leadClose');
    await wait(200);

    /* 43 知识库补充审阅稿 v1 已确认录入（2026-12-01 主人拍板）：仅本地 MD、结构数量不变、10 处增量、脱敏 */
    const KBDIR = path.resolve(__dirname, '..', '知识库_v2_MD');
    const r1 = fs.readFileSync(path.join(KBDIR, '01_RULE_问题识别与方法匹配判定标准.md'), 'utf8');
    const r3 = fs.readFileSync(path.join(KBDIR, '03_KNOWLEDGE_外包项目运营知识库.md'), 'utf8');
    /* 43 数量基准随 2026-12-04 走访素材增量升级：KP 60→67 / 卡 100→111；分卷结构仍为 5 */
    ck('43 知识库结构数量（KP 67 / 卡 111 / 分卷 5；2026-12-04 增量）',
      (r3.match(/^### KP-/gm) || []).length === 67 && (r3.match(/^### ACT-/gm) || []).length === 111
      && (r3.match(/KBVOL/g) || []).length === 5);
    ck('43b A/B/C 佐证行保留且定性为参考佐证（12-01批次，数量随12-04增量增长）',
      (r1.match(/^- 量化参考线/gm) || []).length >= 1
      && (r3.match(/^- 量化对照/gm) || []).length >= 6
      && (r3.match(/^- 验收参考线/gm) || []).length >= 3
      && /仅作佐证、不改评分/.test(r1));
    const added = (r1 + r3).split('\n').filter(l => /^- (量化参考线|量化对照|验收参考线)/.test(l)).join('\n');
    ck('43c 新增行全量脱敏（无项目名/客户名/公司名/具体金额）',
      !/有限公司|股份有限公司|项目名称|客户名|公司名|万元|元\/人/.test(added)
      && (added.match(/某行业标杆实践/g) || []).length >= 10);
    ck('43d 三处笔误已校正（ACT-HR / 验收 / 01_RULE）',
      /ACT-HR-01/.test(r3) && !/ACT-RDSR-\d+/.test(r3) && /^- 验收参考线/gm.test(r3)
      && /## 项目亮点成果信号/.test(r1));

    /* 43e~43j 2026-12-04 走访素材增量入库专项（选项B：IT子项绑GOV族） */
    const r2 = fs.readFileSync(path.join(KBDIR, '02_RULE_描述完整性判定标准.md'), 'utf8');
    ck('43e 新增11张措施卡全部在库',
      ['ACT-RSK-09','ACT-IE-13','ACT-IE-14','ACT-CAR-09','ACT-CAR-10','ACT-GOV-15','ACT-GOV-16','ACT-HR-13','ACT-GOV-17','ACT-GOV-18','ACT-GOV-19']
        .every(id => (r3.match(new RegExp('^### ' + id + ' ', 'gm')) || []).length === 1));
    ck('43f 新增7条知识包全部在库',
      ['KP-MDA-PRB-04','KP-MDA-PRB-05','KP-MDA-PRB-06','KP-FMQ-PRB-07','KP-LGH-PRB-05','KP-LGH-PRB-06','KP-PCQ-PRB-05']
        .every(id => (r3.match(new RegExp('^### ' + id + ' ', 'gm')) || []).length === 1));
    ck('43g 判定A第6条改为选项B（IT绑GOV族）',
      /仅 C6/.test(r1) && /IT 应用子项已绑定 GOV 族/.test(r1) && /ACT-GOV-18/.test(r1) && /ACT-GOV-17/.test(r1));
    ck('43h 判定B混合项拆分规则已落地',
      /混合项拆分规则/.test(r2) && /两面拆分/.test(r2));
    ck('43i 种子内嵌新卡新KP且IT族绑定生效', await p.evaluate(() => {
      var K = window.__KB_SEED__; if(!K) return false;
      var d = K.aspects.find(a=>a.code==='D').items;
      return K.acts.length===111 && Object.keys(K.kp).length===67 && K.meta.ver==='2.4.0'
        && d[0].families.indexOf('GOV')>=0 && d[1].families.indexOf('GOV')>=0 && d[2].families.indexOf('GOV')>=0
        && K.acts.some(a=>a.id==='ACT-GOV-18');
    }));
    ck('43j 本轮新增行全量脱敏（无客户名/项目名/金额）',
      (function(){ var lines=r3.split('\n').filter(l=>/ACT-RSK-09|ACT-GOV-18|KP-MDA-PRB-05|KP-PCQ-PRB-05/.test(l)).join('\n');
        return lines.length>0 && !/有限公司|股份有限公司|项目名称|客户名|万元|元\/人|单价/.test(lines); })());
    /* 2026-12-01 主人拍板③「增量帮我发版」：种子升 v2.3.1，10 处增量进种子
       （解析白名单扩「量化对照/验收参考线/量化参考线」→ kp.qc / act.qc / extract.hl.qc，仅作佐证不参与评分） */
    ck('43e 种子版本已升且佐证字段入种子（v2.4.0；KP/卡 qc 增量保留）', await p.evaluate(() => {
      const s = window.__KB_SEED__; if (!s || !s.meta || !/^2\.(3\.1|4\.0)$/.test(s.meta.ver)) return false;
      const nKp = Object.values(s.kp || {}).filter(v => v.qc).length;
      const nAct = (s.acts || []).filter(a => a.act && a.act.qc).length;
      return nKp >= 6 && nAct >= 3;
    }));
    ck('43f 增量字段仅作佐证：评分引擎零改动（种子无评分项引用 qc）', await p.evaluate(() => {
      const s = window.__KB_SEED__;
      /* qc 只存在 kp/acts/extract.hl，评分 rows/score 不引用 qc */
      const scoreStr = JSON.stringify(s.score || {});
      return scoreStr.indexOf('qc') < 0;
    }));

    await p.screenshot({ path: path.join(__dirname, 'n24b_final.png'), fullPage: false });

    /* ⑦ 手机端适配（主人 2026-12-01 批注「输入框内重合」）：最后切 390 视口，不扰动前面桌面用例 */
    await p.setViewportSize({ width: 390, height: 844 });
    await wait(350);
    ck('44 手机端项目信息改单列、字段互不重叠且无横向溢出', await p.evaluate(() => {
      const mg = document.querySelector('.mg');
      const fs = Array.from(document.querySelectorAll('#bMeta .mg > .field')).map(f => f.getBoundingClientRect());
      return getComputedStyle(mg).gridTemplateColumns.trim().split(/\s+/).length === 1
        && fs.length === 5 && fs.every(r => r.width > 300)
        && fs[0].bottom <= fs[1].top + 1
        && document.documentElement.scrollWidth <= window.innerWidth;
    }), await p.evaluate(() => getComputedStyle(document.querySelector('.mg')).gridTemplateColumns));
    ck('45 手机端日期框提示字不叠日期值（:valid 兜底，不依赖 .filled）', await p.evaluate(() => {
      const md = document.getElementById('mDate');
      md.value = '2026-12-01';   /* 故意不触发 change/input、不加 .filled */
      const d = document.querySelector('#bMeta .dph');
      return d && getComputedStyle(d).display === 'none';
    }));
  } finally {
    await b.close();
  }
  const bad = res.filter(r => !r[1]).length;
  console.log('结果：' + (res.length - bad) + '/' + res.length + ' 通过');
  console.log('--- 运行错误 ---', errs.length ? errs.join('\n') : '无');
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
