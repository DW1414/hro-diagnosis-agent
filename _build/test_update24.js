/* 06_update.js（2.4 三按钮）单元回归 · jsdom
   覆盖：① 三按钮+关闭✕ 齐全 ②「稍后」/「✕」仅会话级不写永久 skip
        ③「本次不再提示」写永久 skip ④ 同 build 不再弹 ⑤ kbSchema 不兼容时 skip 失效强制弹
        ⑥ 版本一致回到 current ⑦ 2.4+ 首次清存量 skip 并打 skipMig 标记 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const SRC = fs.readFileSync(path.join(__dirname, '06_update.js'), 'utf8');
const res = [];
function ck(n, v, extra) { res.push([n, !!v]); console.log((v ? 'PASS ' : 'FAIL ') + n + (extra ? '  ' + extra : '')); }
const wait = ms => new Promise(r => setTimeout(r, ms));

let VJSON = { ver: '2.4.1', build: 'NEWBUILD', notes: '修复若干问题', kbSchema: '1' };
function make(seed) {
  const dom = new JSDOM('<!doctype html><html><head></head><body><div class="brand"><span class="sub"></span></div></body></html>', {
    url: 'http://local.test/', runScripts: 'dangerously', pretendToBeVisual: true,
    beforeParse(w) {
      w.__APP_BUILD__ = { ver: '2.4.0', build: 'BUILD24', kbSchema: '1' };
      w.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve(VJSON) });
      if (seed) w.localStorage.setItem('opsdiag.hu', JSON.stringify(seed));
    }
  });
  dom.window.eval(SRC);
  return dom;
}

(async () => {
  const dom = make(null);
  const w = dom.window, D = w.document;
  const bar = () => D.getElementById('huBar');
  const cfg = () => JSON.parse(w.localStorage.getItem('opsdiag.hu') || '{}');
  await wait(30);

  await w.__hu.check(true);
  ck('1 新版本弹出更新条', !!bar() && bar().classList.contains('on'));
  ck('2 三按钮 + 关闭✕ 齐全', ['huGo', 'huLater', 'huSkip', 'huX'].every(id => !!D.getElementById(id)));
  ck('3 更新条显示新版本号与说明', (bar().textContent || '').indexOf('v2.4.1') >= 0
    && (bar().textContent || '').indexOf('修复若干问题') >= 0);

  /* 稍后：会话级 */
  D.getElementById('huLater').click();
  ck('4 「稍后」状态 later 且浮条隐藏', w.__hu.state().state === 'later' && !bar().classList.contains('on'));
  ck('5 「稍后」不写永久 skip', !cfg().skip);
  await w.__hu.check(true);
  ck('6 再次检查仍会弹出（稍后只管本次会话）', bar().classList.contains('on'));

  /* ✕ 关闭：同为会话级 */
  D.getElementById('huX').click();
  ck('7 「✕」状态 later 且浮条隐藏', w.__hu.state().state === 'later' && !bar().classList.contains('on'));
  ck('8 「✕」不写永久 skip', !cfg().skip);

  /* 本次不再提示：永久 */
  await w.__hu.check(true);
  D.getElementById('huSkip').click();
  ck('9 「本次不再提示」写入当前 build 的 skip', cfg().skip === 'NEWBUILD' && w.__hu.state().state === 'skipped');
  ck('10 点后浮条隐藏', !bar().classList.contains('on'));
  await w.__hu.check(true);
  ck('11 同一 build 再次检查不再弹', !bar().classList.contains('on') && w.__hu.state().state === 'skipped');

  /* 主人 2026-12-04 定：「本次不再提示」只跳当前 build，下个版本照常弹 */
  VJSON = { ver: '2.6.0', build: 'NEXTBUILD', notes: '下一版本更新', kbSchema: '1' };
  await w.__hu.check(true);
  ck('11b 下个版本更新后 skip 失效、正常弹出', bar().classList.contains('on') && w.__hu.state().state === 'ready');
  ck('11c 新版本浮条显示新版本号', (bar().textContent || '').indexOf('v2.6.0') >= 0);
  /* 恢复原 VJSON 供后续 kbSchema 用例 */
  VJSON = { ver: '2.5.0', build: 'NEWBUILD', notes: '', kbSchema: '1' };

  /* kbSchema 不兼容：skip 失效强制弹 + 备份提示 */
  VJSON = { ver: '2.5.0', build: 'KBNEW', notes: '知识库结构升级', kbSchema: '2' };
  w.localStorage.setItem('opsdiag.hu', JSON.stringify({ skip: 'KBNEW', skipMig: 1 }));
  await w.__hu.check(true);
  ck('12 kbSchema 不兼容时 skip 失效、强制弹更新条', bar().classList.contains('on'));
  ck('13 更新条提示先导出备份', (bar().textContent || '').indexOf('知识库结构') >= 0);
  D.getElementById('huLater').click();

  /* 版本一致 */
  VJSON = { ver: '2.4.0', build: 'BUILD24', notes: '', kbSchema: '1' };
  await w.__hu.check(true);
  ck('14 版本一致 → current 且浮条隐藏', w.__hu.state().state === 'current' && !bar().classList.contains('on'));
  ck('15 顶部显示程序版本 v2.4.0', (D.getElementById('appVer').textContent || '').indexOf('v2.4.0') >= 0);

  /* 存量 skip 迁移：2.4+ 首次打开清一次（boot 走 DOMContentLoaded，稍等再读） */
  const dom2 = make({ skip: 'OLDBUILD', auto: false });
  await wait(120);
  const c2 = JSON.parse(dom2.window.localStorage.getItem('opsdiag.hu'));
  ck('16 2.4+ 首次打开清掉存量 skip', !c2.skip);
  ck('17 打上 skipMig 标记（只清一次）', c2.skipMig === 1);
  ck('18 迁移不误伤其它配置项', c2.auto === false);

  const bad = res.filter(r => !r[1]).length;
  console.log('结果：' + (res.length - bad) + '/' + res.length + ' 通过');
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
