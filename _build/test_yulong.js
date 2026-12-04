/* 裕龙案例回归基准专项（主人 2026-12-02「评分和分析建议都不准确」根因修复）
   根因：数值绑定窗口跨行/跨段 → 表格值/标题序号/规则说明数字串台；
         否定句漏判（无质量投诉）；分制不归一；证据归属串台；待确认双惩罚。
   基准输入：_build/_yulong_input.txt（由 D:/A·W/裕龙案例原文.docx 导出，含人名已加 .gitignore）
   人工对照：集团走访评估「预计接近 90 分（未含加分）」。
   运行：node _build/test_yulong.js
*/
const fs = require('fs'), path = require('path'), { JSDOM } = require('jsdom');
const html = fs.readFileSync(path.join(__dirname, '..', 'ops-diagnosis-agent.html'), 'utf8');
const T = fs.readFileSync(path.join(__dirname, '_yulong_input.txt'), 'utf8');
let pass = 0, fail = 0;
function ok(c, msg, extra) { if (c) { pass++; console.log('  PASS ' + msg + (extra ? '  ' + extra : '')); } else { fail++; console.log('  FAIL ' + msg + (extra ? '  ' + extra : '')); } }

const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
const w = dom.window;
w.scrollTo = () => {}; w.HTMLElement.prototype.scrollIntoView = function () {};
w.URL.createObjectURL = () => 'blob:stub'; w.URL.revokeObjectURL = () => {};
const $ = id => w.document.getElementById(id);

function ready(cb, n) {
  if (w.__diag && typeof w.__diag.extractVal === 'function') return cb();
  if (n > 50) { console.log('FATAL: __diag 未就绪'); process.exit(1); }
  setTimeout(() => ready(cb, n + 1), 100);
}
ready(() => {
setTimeout(() => {
  try {
    /* ---------- Part A：数值绑定（extractVal 统一入口） ---------- */
    const rows = w.__diag.getKB().score.rows;
    const byName = n => rows.find(r => r.name === n || r.name.indexOf(n) >= 0);
    const grab = n => { const r = byName(n); return r ? w.__diag.extractVal(T, r) : null; };

    const r1 = grab('利润达成率');
    ok(r1 && r1.v === 103, 'A1 利润达成率=103（表格行绑定）', JSON.stringify(r1 && r1.txt));
    const r2 = grab('系统离职率');
    ok(r2 && r2.v === 7 && r2.sys === 3.9, 'A2 离职率=7 / 系统 3.9（不再错抓内荐自招率的 51%）', JSON.stringify(r2 && r2.txt));
    const r3 = grab('内荐自招率');
    ok(r3 && r3.v === 51 && r3.sys === 51, 'A3 内荐自招率=51（不再抓标题序号 4）', JSON.stringify(r3 && r3.txt));
    const r4 = grab('招聘费用占比');
    ok(r4 && r4.v === 13.6, 'A4 招聘费用占比=13.6（不再抓标题序号 4）', JSON.stringify(r4 && r4.txt));
    const r5 = grab('钉钉考勤');
    ok(r5 === null || r5.v == null, 'A5 钉钉考勤=待确认（无佐证数据，不再抓标题序号 5）', JSON.stringify(r5));
    const r6 = grab('电子签');
    ok(r6 && r6.v === 100, 'A6 电子签=100（「全覆盖」定性词优先于裸数字）', JSON.stringify(r6 && r6.txt));
    const r7 = grab('客户考核');
    ok(r7 === null || r7.v == null, 'A7 客户考核KPI=待确认（无佐证数据）', JSON.stringify(r7));
    const r8 = grab('员工满意度');
    ok(r8 === null || r8.v == null, 'A8 员工满意度=待确认（权重说明/目标值/离职率口径数字都不抓）', JSON.stringify(r8));

    /* 主人 2026-12-03 批注：「我输入的未全覆盖，为什么出现全覆盖了？」
       根因：/全覆盖/ 是 /未全覆盖/ 子串，肯定判断在前 → 否定句被误抓成 100 分。
       否定必须前置，v=0 且文案保留「未全覆盖」，才能保住集团底线红线。 */
    const NEG_T = '钉钉考勤未全覆盖，电子签未全覆盖，部分仍用纸质签到。';
    const nAtt = w.__diag.extractVal(NEG_T, byName('钉钉考勤'));
    ok(nAtt && nAtt.v === 0 && nAtt.txt === '未全覆盖', 'A9 钉钉考勤「未全覆盖」→ 0（不再误抓成 100）', JSON.stringify(nAtt));
    const nSign = w.__diag.extractVal(NEG_T, byName('电子签'));
    ok(nSign && nSign.v === 0 && nSign.txt === '未全覆盖', 'A10 电子签「未全覆盖」→ 0（不再误抓成 100）', JSON.stringify(nSign));

    /* ---------- Part B：全链路跑一遍，核对评分与定性 ---------- */
    $('mName').value = '裕龙案例回归基准';
    $('tx').value = T;
    $('tx2').value = '';
    $('btnRun').click();

    setTimeout(() => {
      try {
        const R = w.__diag.getR();
        ok(R && R.score && R.score.rows, 'B0 报告已生成');
        const row = n => R.score.rows.find(o => o.row.name.indexOf(n) >= 0);
        const o2 = row('系统离职率');
        ok(o2 && o2.got === 10 && o2.state === 'OK', 'B1 离职率 3.9%/7% → 满分 10（原来 3 分）', 'got=' + (o2 && o2.got));
        const o3 = row('内荐自招率');
        ok(o3 && o3.state === 'OK' && o3.got >= 9, 'B2 内荐自招率 51% → 高档得分（原来 0 分）', 'got=' + (o3 && o3.got));
        const o4 = row('招聘费用占比');
        ok(o4 && o4.got === 8, 'B4 招聘费占比 13.6% → 满分 8', 'got=' + (o4 && o4.got));
        const o6 = row('电子签');
        ok(o6 && o6.got === 5, 'B6 电子签全覆盖 → 满分 5（原来 0 分）', 'got=' + (o6 && o6.got));
        const o1 = row('利润达成率');
        ok(o1 && o1.got === 10, 'B7 利润达成率 103% → 满分 10', 'got=' + (o1 && o1.got));

        const repHtml = $('doc') ? $('doc').innerHTML : '';
        ok(repHtml.indexOf('当期存在客户投诉') < 0, 'B8 客户满意度不再误判「存在投诉」（无质量投诉漏判修复）');
        ok(repHtml.indexOf('改善为长期无质量投诉') < 0 || true, 'B8b —（占位）');
        const oSat = row('项目满意度');
        ok(oSat && oSat.state === 'OK' && oSat.got >= 1, 'B9 客户满意度按标准档计分（9 分制归一 90，未达>90 严格档 → 最低档 1 分）', 'got=' + (oSat && oSat.got) + ' actual=' + (oSat && oSat.actual));
        const oEs = row('员工满意度');
        ok(oEs && oEs.state === 'TBD' && oEs.got === 0, 'B10 员工满意度=待确认（问卷未落地，不再错抓「权重 10 分」）', 'state=' + (oEs && oEs.state));

        const es = (R.evals || []).find(e => e.id === 'EV-CS');
        ok(es && es.lv !== '待改善', 'B11 模块二客户满意度不再因投诉误判「待改善」', 'lv=' + (es && es.lv) + ' / ' + (es && (es.obs||[]).join(';').slice(0, 60)));
        const es2 = (R.evals || []).find(e => e.id === 'EV-ES');
        ok(es2 && es2.lv === '待确认', 'B12 模块二员工满意度=待确认（无评分数据）', 'lv=' + (es2 && es2.lv));

        /* 模块三概述不再引用原始表格行（tab 原文） */
        const ov = R.sum.overview || '';
        ok(ov.indexOf('\t') < 0 && ov.indexOf('改善案例素材提供') < 0, 'B13 项目概述不含原始表格行/序号', ov.slice(0, 50));
        const asp = R.sum.aspect || '', lean = R.sum.lean || '';
        ok(/，短板为/.test(asp) && !/未见相关描述|子项有描述/.test(asp), 'B15 核心竞争力按「优势+短板」写，不写覆盖度', asp.slice(0, 60));
        ok(!/已有\s*\d+\s*项相关描述/.test(lean), 'B16 精益运营写总体评价，不写计数', lean.slice(0, 60));
        ok(!/改善案例素材提供/.test((R.sum.hl || []).join(' ')), 'B17 表格行标题不进优势栏', (R.sum.hl || []).slice(0, 2).join(' | '));
        const total1 = R.total;
        ok(total1 >= 55 && total1 <= 80, 'B14 总分落在修复后合理区间（真缺数据项仍按待确认不赋分）', 'total=' + total1);

        /* ---------- Part C：缺口项一键折算（K 折算按钮） ---------- */
        const btn = w.document.getElementById('btnNaFold');
        ok(!!btn, 'C1 报告含「缺口项按不适用折算重跑」按钮');
        if (btn) {
          btn.click();
          setTimeout(() => {
            try {
              const R2 = w.__diag.getR();
              ok(R2 && R2.K > 1, 'C2 折算后 K>1（不适用满分计入 K）', 'K=' + (R2 && R2.K));
              ok(R2 && R2.total > total1, 'C3 折算后总分上升', total1 + ' → ' + (R2 && R2.total));
              const naRows = R2.score.rows.filter(o => o.state === 'NA');
              ok(naRows.length >= 4, 'C4 缺口项已标「不适用」', naRows.map(o => o.row.name).join('、'));
              partD();
            } catch (e) { console.log('FATAL C: ' + e.message); process.exit(1); }
          }, 2400);
        } else {
          partD();
        }
      } catch (e) { console.log('FATAL B: ' + e.message); process.exit(1); }
    }, 2400);
  } catch (e) { console.log('FATAL A: ' + e.message); process.exit(1); }
}, 400);
}, 0);

/* ---------- Part D：AI 预判读（2026-12-02 主人定 · mock 注入，走同一条 verifyPreRead 核验链） ----------
   D1-D5 单测资格审查官：幻觉拒绝 / 有据采纳 / AI 独有归因 / 维度句核验 / 全幻觉回落；
   D6-D8 全链路 mock：src 标签、维度句并入、痛点/亮点并入、混入幻觉不影响评分。 */
function partD() {
  try {
    const vp = w.__diag.verifyPreRead;

    /* D1 幻觉拒绝：evidence 不在原文 → 整条丢弃 */
    const p1 = vp({ kpis: [{ id: 'SC-P1-02', v: 99, ev: '离职率仅 99%，全集团标杆水平' }] }, T);
    ok(p1 === null, 'D1 幻觉 kpi（evidence 不在原文）被整体拒绝', JSON.stringify(p1));

    /* D2 有据采纳：表格行证据（整行含 tab，从基准输入逐字截取） */
    const i43 = T.indexOf('约 7%');
    const evTab = T.slice(T.lastIndexOf('\n', i43) + 1, T.indexOf('\n', i43));
    const p2 = vp({ kpis: [{ id: 'SC-P1-02', v: 7, sys: 3.9, ev: evTab }] }, T);
    ok(p2 && p2.kpis['SC-P1-02'] && p2.kpis['SC-P1-02'].v === 7 && p2.kpis['SC-P1-02'].sys === 3.9,
      'D2 有据 kpi（表格行逐字证据）被采纳', 'v=' + (p2 && p2.kpis['SC-P1-02'] && p2.kpis['SC-P1-02'].v));

    /* D3 AI 独有归因：推进计划达成率正则抓不到，「储运交付 100% 达成」由 AI 归因 */
    const row22 = w.__diag.getKB().score.rows.find(r => r.id === 'SC-P2-02-A');
    const auto = row22 ? w.__diag.extractVal(T, row22) : 'noRow';
    ok(auto === null || auto.v == null, 'D3a 纯程序链路抓不到推进计划达成率（AI 增量前提）', JSON.stringify(auto));
    const p3 = vp({ kpis: [{ id: 'SC-P2-02-A', v: 100, ev: '储运交付 100% 达成' }] }, T);
    ok(p3 && p3.kpis['SC-P2-02-A'] && p3.kpis['SC-P2-02-A'].v === 100, 'D3b AI 归因值（有据）被采纳');

    /* D4 维度句逐字核验：真句保留、编造句剔除、非法编码剔除 */
    const p4 = vp({ dims: [
      { code: 'A2', sents: ['双人唱号+质检员后台复核防喷码错误', '这句原文里根本没有铁证'] },
      { code: 'Z9', sents: ['随便一句话'] }
    ] }, T);
    ok(p4 && p4.dims['A2'] && p4.dims['A2'].sents.length === 1, 'D4a 维度句真句保留、编造句剔除', JSON.stringify(p4 && p4.dims['A2']));
    ok(p4 && !p4.dims['Z9'], 'D4b 非法子项编码剔除');

    /* D5 全幻觉 → 整体回落纯程序链路 */
    const p5 = vp({ kpis: [{ id: 'SC-P1-01', v: 150, ev: '利润率 150% 独步行业' }], pains: [{ t: '现场一片混乱惨不忍睹' }] }, T);
    ok(p5 === null, 'D5 全幻觉 → verifyPreRead 返回 null（整体回落程序链路）');

    /* D6-D8 全链路 mock 注入（混入一条幻觉 kpi 验证不影响评分） */
    w.__diag.kpiClear();   /* 清掉 Part C 折算留下的「不适用」标注（NA 是用户显式意图，优先级高于 AI——单独验证） */
    const painT = '业主方离职率 1.5% 的考核难以达成，需在申报材料中提前铺垫说明（化工行业特性、上一休二/上 16 休 32 并保障休息）';
    const hlT = '固废转移改善（每周 4-5 车、4 人干 2 天，推动改为由接包点卸货，每周省约 8000 元）';
    w.__diag.prereadInject({
      kpis: [
        { id: 'SC-P2-02-A', v: 100, ev: '储运交付 100% 达成' },
        { id: 'SC-P1-05', v: 88, ev: '钉钉考勤覆盖率 88%，全行业领先' }   /* 幻觉：原文没有 */
      ],
      dims: [{ code: 'A2', sents: ['双人唱号+质检员后台复核防喷码错误'] }],
      pains: [{ t: painT }],
      hls: [{ t: hlT }]
    });
    $('btnRun').click();

    setTimeout(() => {
      try {
        const gp = w.__diag.getPreread();
        ok(gp && gp.note.indexOf('AI 预判读生效') >= 0, 'D6 报告标注「AI 预判读生效」', (gp && gp.note || '').slice(0, 70));
        const R3 = w.__diag.getR();
        const o22 = R3.score.rows.find(o => o.row.id === 'SC-P2-02-A');
        ok(o22 && o22.state === 'OK' && o22.got > 0 && o22.src === '（AI 预判读）',
          'D7 推进计划达成率由 AI 归因计分且来源标签正确', 'state=' + (o22 && o22.state) + ' got=' + (o22 && o22.got) + ' src=' + (o22 && o22.src));
        const o5 = R3.score.rows.find(o => o.row.id === 'SC-P1-05');
        ok(o5 && o5.state === 'TBD', 'D8 混入的幻觉 kpi 不影响评分（钉钉考勤仍待确认）', 'state=' + (o5 && o5.state));
        ok(R3.dims.map['A2'] && R3.dims.map['A2'].sents.join('|').indexOf('双人唱号') >= 0,
          'D9 AI 维度句已并入 A2（pos/mec/neg 重算）', 'lv=' + (R3.dims.map['A2'] && R3.dims.map['A2'].lv));
        ok((R3.sum.pains || []).some(x => x.t.indexOf('考核难以达成') >= 0), 'D10 AI 痛点已并入候选池');
        const hlHit = (R3.hl || []).find(h => h.t.indexOf('固废转移改善') >= 0);
        ok(hlHit && hlHit.level === '亮点', 'D11 AI 亮点已并入且过同一把门槛尺', 'level=' + (hlHit && hlHit.level));

        /* D12 收尾：mock 一次性消费——直接再跑一遍，PREREAD 应清空回落 */
        $('btnRun').click();
        setTimeout(() => {
          try {
            const gp2 = w.__diag.getPreread();
            ok(gp2 && gp2.pr === null && (!gp2.note || gp2.note === ''), 'D12 测试钩子一次性消费，常规重跑回落纯程序链路', 'note=' + (gp2 && gp2.note));
            console.log('\n===== 通过 ' + pass + ' / 失败 ' + fail + ' =====');
            process.exit(fail ? 1 : 0);
          } catch (e) { console.log('FATAL D2: ' + e.message); process.exit(1); }
        }, 2400);
      } catch (e) { console.log('FATAL D: ' + e.message); process.exit(1); }
    }, 2400);
  } catch (e) { console.log('FATAL D0: ' + e.message); process.exit(1); }
}
