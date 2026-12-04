/* 主页面 iOS Safari「语音只能用一次」专项（主人 2026-12-04 反馈：主动停止后再次点击无法转录）
   iOS Safari 真脾气：同一个 SR 实例 stop() 后即作废，再 start() 不响应/抛错。
   修复：startRec 每次开始都 build() 换新实例；onend 静音重启也换新实例。
   验证：三连点（开始→停止→再开始）第二次开始必须换新实例且 start 成功。 */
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
  ok(/if\(recOn\)\{ build\(\); try\{rec\.start\(\);\}catch\(x\)\{\} \}/.test(app),'onend 静音重启也换新实例');
  ok(/每次开始都换新实例/.test(built),'构建产物已含最新修复（不是旧版本）');

  const ctx=await browser.newContext({viewport:{width:390,height:844},
    userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'});
  await ctx.addInitScript(()=>{
    window.__srStarted=false;window.__srCount=0;window.__fireStart=true;
    function SR(){ this.onerror=null;this.onend=null;this.onstart=null;this.onresult=null; }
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

  await tap();   // ② 停止（实例 A 作废）
  const off=await page.evaluate(()=>({c:window.__srCount,
    hasOn:document.getElementById('holdBtn').classList.contains('on')}));
  ok(off.c===1&&!off.hasOn,'停止后按钮复位、实例 A 作废');

  await tap();   // ③ 再开始（必须换新实例 B）
  const rt=await page.evaluate(()=>({c:window.__srCount,started:window.__srStarted,
    hasOn:document.getElementById('holdBtn').classList.contains('on')}));
  ok(rt.c===2&&rt.started,'停止后再点：换新实例 B 成功转录（iOS 主诉修复，实例数 '+rt.c+'）');
  ok(rt.hasOn,'再次聆听中按钮点亮');

  await tap();   // ④ 再停止 → 再开始，循环使用不坏
  await tap();
  const rt2=await page.evaluate(()=>({c:window.__srCount}));
  ok(rt2.c===3,'循环使用第三次开始仍正常（实例数 '+rt2.c+'）');

  console.log('\n通过 '+pass+' / 失败 '+fail);
  await browser.close();
  process.exit(fail?1:0);
})().catch(e=>{console.error('测试异常:',e.message);process.exit(1);});
