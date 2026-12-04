/* 主页面 iOS Safari「语音只能用一次」专项（主人 2026-12-04 反馈：主动停止后再次点击无法转录）
   两条 iOS 铁律（WebKit 官方工单）：
   ① 326069：同标签页第 2 次会话只开麦不出字，新建实例/刷新都无效；
   ② 331739：stop/end 后再起新实例会把音频捕获源卡死。
   修复：每次开始 build() 换新实例；iOS 上 onend 不自动重启（提示再点）；无结果 6 秒快速失败。
   验证：三连点循环能反复转录 + 静音结束不重启 + 无结果快速失败。 */
const { chromium } = require('playwright-core');
const path=require('path');
const fs=require('fs');
let pass=0,fail=0;
function ok(c,m){if(c){pass++;console.log('  PASS '+m);}else{fail++;console.log('  FAIL '+m);}}
const EDGE='C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const HTML='file://'+path.resolve(__dirname,'..','ops-diagnosis-agent.html');

(async()=>{
  const browser=await chromium.launch({executablePath:EDGE,headless:true,args:['--no-sandbox']});
  const app=fs.readFileSync(path.resolve(__dirname,'02_app.js'),'utf8');
  const built=fs.readFileSync(path.resolve(__dirname,'..','ops-diagnosis-agent.html'),'utf8');

  // 源码守卫
  ok(/go=function\(\)\{\s*build\(\);/.test(app),'startRec 每次开始都 build() 换新实例');
  ok(/已暂停，再点一次继续/.test(app),'iOS 上 onend 不自动重启、提示再点（WebKit 326069/331739）');
  ok(/build\(\); try\{rec\.start\(\);\}catch\(x\)\{\}/.test(app),'桌面端 onend 换新实例静音重启保连续');
  ok(/iosFlg\?6000:10000/.test(app),'无结果快速失败：iOS 6 秒 / 桌面 10 秒');
  ok(/每次开始都换新实例/.test(built),'构建产物已含最新修复（不是旧版本）');

  const ctx=await browser.newContext({viewport:{width:390,height:844},
    userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'});
  await ctx.addInitScript(()=>{
    window.__srStarted=false;window.__srCount=0;window.__fireStart=true;window.__srInst=null;
    function SR(){ this.onerror=null;this.onend=null;this.onstart=null;this.onresult=null; window.__srInst=this; }
    SR.prototype.start=function(){
      /* 模拟 iOS Safari：停过的实例作废，同一实例再 start 直接抛 InvalidStateError */
      if(this.__dead){ var e=new Error('InvalidStateError'); e.name='InvalidStateError'; throw e; }
      window.__srStarted=true; window.__srCount++;
      if(this.onstart) this.onstart();
    };
    SR.prototype.stop=function(){ this.__dead=true; };
    window.webkitSpeechRecognition=SR; window.SpeechRecognition=SR;
  });
  const page=await ctx.newPage();
  await page.goto(HTML,{waitUntil:'domcontentloaded'}); await page.waitForTimeout(400);

  async function tap(){
    await page.evaluate(()=>{
      var b=document.getElementById('holdBtn');
      b.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true}));
    });
    await page.waitForTimeout(120);
  }
  await tap();   // ① 开始（实例 A）
  let n=await page.evaluate(()=>window.__srCount);
  let on=await page.evaluate(()=>document.getElementById('holdBtn').classList.contains('on'));
  ok(n===1&&on,'第一次点击：实例 A 启动、按钮点亮（实例数 '+n+'）');

  // ② 模拟静音自然结束 onend → iOS 不自动重启（WebKit 326069/331739）
  await page.evaluate(()=>{window.__srInst.onend();});
  await page.waitForTimeout(80);
  const eo=await page.evaluate(()=>({c:window.__srCount||0,
    on:document.getElementById('holdBtn').classList.contains('on'),
    tip:(document.getElementById('holdTip')||{}).textContent||''}));
  ok(eo.c===1,'静音结束不自动重启（仍只有实例 A，不重启防音频源卡死）');
  ok(!eo.on&&/已暂停/.test(eo.tip),'复位并提示「已暂停，再点一次继续」（"'+eo.tip+'"）');

  await tap();   // ③ 再开始（必须换新实例 B）
  const rt=await page.evaluate(()=>({c:window.__srCount,started:window.__srStarted,
    hasOn:document.getElementById('holdBtn').classList.contains('on')}));
  ok(rt.c===2&&rt.started,'静音后再点：换新实例 B 成功转录（iOS 主诉修复，实例数 '+rt.c+'）');
  ok(rt.hasOn,'再次聆听中按钮点亮');

  await tap();   // ④ 停止
  await tap();   // ⑤ 再开始（实例 C）
  const rt2=await page.evaluate(()=>({c:window.__srCount}));
  ok(rt2.c===3,'停止→再开始循环第三次仍正常（实例数 '+rt2.c+'）');

  // ⑥ 无结果快速失败：不触发任何 onresult，iOS 6 秒后应自动停并弹引导
  //    注意：后台标签页的定时器会被 Chromium 节流 → 关掉旧页 + 用虚拟时钟推进
  await page.close();
  const p2=await ctx.newPage();
  await p2.goto(HTML,{waitUntil:'domcontentloaded'});
  await p2.clock.install();
  await p2.evaluate(()=>{
    var b=document.getElementById('holdBtn');
    b.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true}));
  });
  const started=await p2.evaluate(()=>document.getElementById('holdBtn').classList.contains('on'));
  ok(started,'⑥点击后进入聆听（前置条件）');
  await p2.clock.fastForward(6500);
  await p2.waitForTimeout(150);
  const fr=await p2.evaluate(()=>({
    on:document.getElementById('holdBtn').classList.contains('on'),
    modalOn:!!(document.getElementById('micModal')&&document.getElementById('micModal').classList.contains('on')),
    title:(document.getElementById('micT')||{}).textContent||''}));
  ok(!fr.on,'无结果 6 秒后自动停止聆听（不再假装在听）');
  ok(fr.modalOn&&/没有响应/.test(fr.title),'弹出「实时语音没有响应」引导卡（"'+fr.title+'"）');

  console.log('\n通过 '+pass+' / 失败 '+fail);
  await browser.close();
  process.exit(fail?1:0);
})().catch(e=>{console.error('测试异常:',e.message);process.exit(1);});
