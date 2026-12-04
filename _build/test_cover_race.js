/* 覆盖度下拉「点未提及整条消失」竞态回归（主人 2026-12-04 批注，偶发）
   根因：change 同步重建 DOM → 同一次点击的 click 落到新 DOM 相邻卡片 → 误改状态。
   修复：change 时只记状态 + 锁死旧 select；重建延后到 setTimeout(0)。
   验证点：①change 后旧 select 立刻 disabled（点击穿透也改不动）；
           ②宏任务末尾完成重建后，目标条状态正确、其余条状态不变；
           ③「未提及」条目始终留在待补充清单。 */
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
    $('mName').value = '覆盖度竞态回归';
    $('tx').value = '某外包项目约 90 人。现场执行 SOP，有考勤打卡与电子签，招聘以内部推荐为主，员工满意度问卷已回收。';
    $('tx2').value = '';
    $('btnRun').click();
    setTimeout(() => {
      const d = w.__diag;
      const CV0 = d.buildCover();
      const rows0 = CV0.rows;
      // 选两个 MISS 子项：目标 A、邻居 B
      const missCodes = rows0.filter(r => r.st === 'MISS').map(r => r.code);
      const codeA = missCodes[0], codeB = missCodes[1];
      if (!codeA || !codeB) { console.log('FATAL: MISS 子项不足 2 个'); process.exit(1); }
      const selA = Array.from(w.document.querySelectorAll('[data-cv]')).find(el => el.getAttribute('data-cv') === codeA);
      const selB = Array.from(w.document.querySelectorAll('[data-cv]')).find(el => el.getAttribute('data-cv') === codeB);
      ok(!!selA && !!selB, '0 找到目标与邻居两条下拉', codeA + ' / ' + codeB);

      // 记录邻居 B 初始状态
      const bState0 = rows0.filter(r => r.code === codeB)[0].st;
      // 模拟「点未提及」：A 设为 MISS 并触发 change
      selA.value = 'MISS';
      selA.dispatchEvent(new w.Event('change', { bubbles: true }));

      // ① change 同步阶段：旧 select 必须立刻被锁死
      ok(selA.disabled === true, '1 change 后旧 select 立刻 disabled（防点击穿透）');

      // 模拟浏览器同一次点击的 mouseup/click 落到「相邻位置的新节点」——
      // 由于重建被延后，此刻 DOM 未变，selB 仍是原节点；即便事件打到它，值也未被误改
      ok(selB.value === bState0, '2 宏任务前邻居下拉值未被误改', 'B=' + selB.value);

      // 宏任务末尾：重建完成
      setTimeout(() => {
        const CV1 = d.buildCover();
        const rowA1 = CV1.rows.filter(r => r.code === codeA)[0];
        const rowB1 = CV1.rows.filter(r => r.code === codeB)[0];
        ok(rowA1 && rowA1.st === 'MISS', '3 重建后目标条仍为「未提及」', 'A=' + (rowA1 && rowA1.st));
        ok(rowB1 && rowB1.st === bState0, '4 重建后邻居条状态不变（未整条消失）', 'B=' + (rowB1 && rowB1.st));
        const selA2 = Array.from(w.document.querySelectorAll('[data-cv]')).find(el => el.getAttribute('data-cv') === codeA);
        ok(!!selA2, '5 「未提及」目标条仍留在待补充清单', codeA);
        console.log('\n===== 通过 ' + pass + ' / 失败 ' + fail + ' =====');
        process.exit(fail ? 1 : 0);
      }, 60);
    }, 900);
  } catch (e) { console.log('FATAL: ' + e.stack); process.exit(1); }
}, 500);
