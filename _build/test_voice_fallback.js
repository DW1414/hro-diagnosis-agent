/* 语音容器兜底专项（2026-12-04）：无 webkitSpeechRecognition 的容器（iOS夸克/安卓QQ浏览器）
   语音按钮不改灰、点击改走 AI 语音转写通道（sttPick）。 */
const { chromium } = require('playwright-core');
const path=require('path');
const fs=require('fs');
const EDGE='C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
let pass=0,fail=0;
function ok(c,m){if(c){pass++;console.log('  PASS '+m);}else{fail++;console.log('  FAIL '+m);}}

(async()=>{
  const browser=await chromium.launch({executablePath:EDGE,headless:true,args:['--no-sandbox']});
  const ctx=await browser.newContext({viewport:{width:1200,height:800}});
  await ctx.addInitScript(()=>{
    /* 模拟容器：删除实时语音识别 API，并 stub AI 转写入口记录调用 */
    delete window.SpeechRecognition;
    delete window.webkitSpeechRecognition;
    window.__sttPicked=0;
    Object.defineProperty(window,'__llmStubInstalled',{value:true,configurable:true});
  });
  const page=await ctx.newPage();
  await page.goto('file://'+path.resolve(__dirname,'..','ops-diagnosis-agent.html'),{waitUntil:'domcontentloaded'});
  await page.waitForTimeout(400);
  /* 在 __llm 对象上打桩 sttPick（05_llm.js boot 后才建对象） */
  await page.evaluate(()=>{
    if(!window.__llm) window.__llm={};
    window.__llm.sttPick=function(){ window.__sttPicked++; };
  });

  // 1) 语音按钮未禁用、提示语已切到 AI 转写
  const state=await page.evaluate(()=>{
    const b=document.getElementById('holdBtn'),m=document.getElementById('holdBtnM'),t=document.getElementById('holdTip');
    return {bDis:b?b.disabled:null,mDis:m?m.disabled:null,
      bOp:b?b.style.opacity:null, tip:t?t.textContent:'',
      fb:(window.__diag&&window.__diag.voiceFb)?window.__diag.voiceFb().fb:null};
  });
  ok(state.bDis===false&&state.mDis===false,'无SR容器：语音按钮未禁用');
  ok(state.bOp===''||state.bOp==null||state.bOp==='1','无SR容器：语音按钮未变灰');
  ok(state.fb===true,'无SR容器：VOICE_FB 标记为 true（防 applyHints 覆盖）');
  ok(/AI 转文字|AI 转写/.test(state.tip),'无SR容器：提示语切到 AI 转写（"'+state.tip.slice(0,40)+'"）');

  // 2) 点语音按钮触发 sttPick（AI 转写），而非哑火
  await page.evaluate(()=>{
    const b=document.getElementById('holdBtn');
    b.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true}));
  });
  const picked=await page.evaluate(()=>window.__sttPicked);
  ok(picked>=1,'无SR容器：点语音按钮触发 AI 转写（sttPick 调用 '+picked+' 次）');

  // 3) 源码守卫：两条语音管线都有 !SR → sttPick 兜底，且不再有"不支持就变灰"
  {
    const app=fs.readFileSync(path.resolve(__dirname,'02_app.js'),'utf8');
    const llm=fs.readFileSync(path.resolve(__dirname,'05_llm.js'),'utf8');
    const iv=app.slice(app.indexOf('function initVoice'),app.indexOf('function build()',app.indexOf('function initVoice')));
    ok(/!SR/.test(iv)&&/sttPick/.test(iv),'主输入区 initVoice：!SR 分支接 sttPick');
    ok(!/e.disabled=true/.test(iv),'主输入区：不再把语音按钮禁用变灰');
    const yz=llm.slice(llm.indexOf('function yzVoiceToggle'),llm.indexOf('function aiAsk',llm.indexOf('function yzVoiceToggle')));
    ok(/!SR/.test(yz)&&/sttPick/.test(yz),'英仔语音输入：!SR 分支接 sttPick');
  }

  console.log('\n通过 '+pass+' / 失败 '+fail);
  await browser.close();
  process.exit(fail?1:0);
})().catch(e=>{console.error('测试异常:',e.message);process.exit(1);});
