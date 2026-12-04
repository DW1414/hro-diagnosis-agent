/* 评分项缺数值区「无 / 不适用」标注下拉回显专项（主人 2026-12-02 批注）
   回归点：选「无/不适用」后下拉框不再复位成「标注…」，重绘后仍回显，选「清除标注」回到「标注…」。
   运行：node _build/test_kna.js
*/
const fs = require('fs'), path = require('path'), { JSDOM } = require('jsdom');
const html = fs.readFileSync(path.join(__dirname, '..', 'ops-diagnosis-agent.html'), 'utf8');
let pass = 0, fail = 0;
function ok(c, msg, extra) { if (c) { pass++; console.log('  PASS ' + msg + (extra ? '  ' + extra : '')); } else { fail++; console.log('  FAIL ' + msg + (extra ? '  ' + extra : '')); } }

const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
const w = dom.window;
w.scrollTo = () => {}; w.HTMLElement.prototype.scrollIntoView = function () {};
w.URL.createObjectURL = () => 'blob:stub'; w.URL.revokeObjectURL = () => {};
const $ = id => w.document.getElementById(id);

setTimeout(() => {
  try {
    $('mName').value = '标注回显验证项目';
    $('tx').value = '某制造外包项目，约 120 人，A 类。现场 SOP 覆盖不全，作业遵守度偏低，招聘渠道单一。';
    $('tx2').value = '';
    $('btnRun').click();

    const findSel = () => w.document.querySelector('[data-kna]');
    let sel = findSel();
    if (!sel) { console.log('FATAL: 未渲染评分项缺数值标注下拉'); process.exit(1); }
    const id = sel.getAttribute('data-kna');
    console.log('  评分项标注下拉：' + id + '｜初始显示「' + sel.options[sel.selectedIndex].textContent.trim() + '」');

    function fire(v) {
      sel.value = v;
      sel.dispatchEvent(new w.Event('change', { bubbles: true }));
      return sel.options[sel.selectedIndex].textContent.trim();
    }

    const s1 = fire('NA');
    ok(sel.value === 'NA' && s1 === '无 / 不适用', '1 选「无 / 不适用」后下拉回显该选项', 'value=' + sel.value + ' / 显示=' + s1);

    /* 触发覆盖度区重绘（勾选「显示全部」），验证生成处按 KPIV 状态回显 */
    const showAll = $('cvShowAll');
    if (showAll) {
      showAll.checked = true;
      showAll.dispatchEvent(new w.Event('change', { bubbles: true }));
      sel = findSel();
      const s2 = sel ? sel.options[sel.selectedIndex].textContent.trim() : '(未找到)';
      ok(sel && sel.value === 'NA' && s2 === '无 / 不适用', '2 覆盖度区重绘后仍回显「无 / 不适用」', 'value=' + (sel && sel.value) + ' / 显示=' + s2);
    } else {
      console.log('  SKIP 未找到「显示全部」开关（重绘回显未验证）');
    }

    /* 主人 2026-12-03 批注：选了「无/不适用」后点回「标注…」要能真正切回输入态，
       原逻辑把值强行弹回 NA，导致切不回来。 */
    const s3a = fire('');
    ok(sel.value === '' && s3a === '标注…', '3 「无/不适用」→ 点回「标注…」能切回输入态（不再弹回 NA）', 'value=' + sel.value + ' / 显示=' + s3a);

    const s3b = fire('NA');
    ok(sel.value === 'NA', '3b 再次选「无/不适用」仍生效', 'value=' + sel.value);
    const s3c = fire('CLR');
    ok(sel.value === '' && s3c === '标注…', '3c 选「清除标注」后回到「标注…」', 'value=' + sel.value + ' / 显示=' + s3c);

    const s4 = fire('');
    ok(sel.value === '' && s4 === '标注…', '4 选占位项不会误改标注状态', 'value=' + sel.value + ' / 显示=' + s4);

    console.log('\n===== 通过 ' + pass + ' / 失败 ' + fail + ' =====');
    process.exit(fail ? 1 : 0);
  } catch (e) { console.log('FATAL: ' + e.stack); process.exit(1); }
}, 450);
