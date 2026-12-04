/* 语音容器兜底专项（2026-12-04 真机实测输入法语音可用后重构）：
   无 SR 的容器 → 语音按钮不改灰；点按钮 focus 口述框弹键盘（输入法语音优先），
   AI 转写降为卡片备选；英仔语音同样优先引导输入法。 */
const { chromium } = require('playwright-core');
const path=require('path');
const fs=require('fs');
const EDGE='C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
let pass=0,fail=0;
function ok(c,m){if(c){pass++;console.log('  PASS '+m);}else{fail++;console.log('  FAIL '+m);}}

(async()=>{
  const browser=await chromium.launch({executablePath:EDGE,headless:true,args:['--no-sandbox']});
  const ctx=await browser.newContext({viewport:{width:1200,height:800},
    userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'});
  await ctx.addInitScript(()=>{
    delete window.SpeechRecognition;
    delete window.webkitSpeechRecognition;
    window.__sttPicked=0;
  });
  const page=await ctx.newPage();
  await page.goto('file://'+path.resolve(__dirname,'..','ops-diagnosis-agent.html'),{waitUntil:'domcontentloaded'});
  await page.waitForTimeout(400);
  await page.evaluate(()=>{
    if(!window.__llm) window.__llm={};
    window.__llm.sttPick=function(){ window.__sttPicked++; };
  });

  // 1) 按钮状态 + 提示语（输入法语音优先）
  const state=await page.evaluate(()=>{
    const b=document.getElementById('holdBtn'),m=document.getElementById('holdBtnM'),t=document.getElementById('holdTip');
    return {bDis:b?b.disabled:null,mDis:m?m.disabled:null,
      bOp:b?b.style.opacity:null, tip:t?t.textContent:'',
      fb:(window.__diag&&window.__diag.voiceFb)?window.__diag.voiceFb().fb:null};
  });
  ok(state.bDis===false&&state.mDis===false,'无SR容器：语音按钮未禁用');
  ok(state.bOp===''||state.bOp==null||state.bOp==='1','无SR容器：语音按钮未变灰');
  ok(state.fb===true,'无SR容器：VOICE_FB 标记 true');
  ok(/输入法.*麦克风|键盘.*麦克风/.test(state.tip),'提示语优先引导输入法语音（"'+state.tip.slice(0,42)+'"）');

  // 2) 点按钮 → focus 口述框（不直接触发 sttPick）
  await page.evaluate(()=>{
    const b=document.getElementById('holdBtn');
    b.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true}));
  });
  await page.waitForTimeout(80);
  const afterClick=await page.evaluate(()=>({
    focused:document.activeElement?(document.activeElement.id||document.activeElement.tagName):'',
    picked:window.__sttPicked
  }));
  ok(afterClick.focused==='tx','无SR容器：点按钮 focus 到口述框 tx（实际 '+afterClick.focused+'）');
  ok(afterClick.picked===0,'无SR容器：点按钮不直接触发 AI 转写（输入法优先）');

  // 3) 源码守卫
  {
    const app=fs.readFileSync(path.resolve(__dirname,'02_app.js'),'utf8');
    const llm=fs.readFileSync(path.resolve(__dirname,'05_llm.js'),'utf8');
    const iv=app.slice(app.indexOf('function initVoice'),app.indexOf('function build()',app.indexOf('function initVoice')));
    ok(/focusOral/.test(iv)&&/ta\.focus\(\)/.test(iv),'主输入区 !SR 分支 focus 口述框');
    ok(/if\(!mobile\)/.test(iv),'主输入区：桌面端走变灰分支、移动端不禁用');
    const vt=app.slice(app.indexOf('VOICE_TIP='),app.indexOf('VOICE_TIP=')+160);
    ok(/键盘麦克风/.test(vt)&&vt.length<200,'VOICE_TIP 简洁且优先引导键盘麦克风');
    const yz=llm.slice(llm.indexOf('function yzVoiceToggle'),llm.indexOf('function aiAsk',llm.indexOf('function yzVoiceToggle')));
    ok(/!SR/.test(yz)&&/yzMicHint\(\)/.test(yz),'英仔 !SR 分支用平台化语音提示');
  }

  console.log('\n通过 '+pass+' / 失败 '+fail);
  await browser.close();
  process.exit(fail?1:0);
})().catch(e=>{console.error('测试异常:',e.message);process.exit(1);});
