/* 语音 service-not-allowed 兜底专项（2026-12-04 iOS 夸克真机确诊）：
   SR 存在但 start() 报 service-not-allowed → 弹卡，输入法语音（micIME）优先、AI 转写（micAI）备选。 */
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
    function FakeSR(){ this.onerror=null; this.onend=null; this.onstart=null; this.onresult=null; }
    FakeSR.prototype.start=function(){ var self=this; setTimeout(function(){ if(self.onerror) self.onerror({error:'service-not-allowed'}); },0); };
    FakeSR.prototype.stop=function(){};
    window.SpeechRecognition=FakeSR;
    window.webkitSpeechRecognition=FakeSR;
    window.__sttPicked=0;
  });
  const page=await ctx.newPage();
  await page.goto('file://'+path.resolve(__dirname,'..','ops-diagnosis-agent.html'),{waitUntil:'domcontentloaded'});
  await page.waitForTimeout(400);
  await page.evaluate(()=>{
    if(!window.__llm) window.__llm={};
    window.__llm.sttPick=function(){ window.__sttPicked++; };
  });

  // 1) 源码守卫
  {
    const app=fs.readFileSync(path.resolve(__dirname,'02_app.js'),'utf8');
    ok(/micIME/.test(app)&&/定位到口述框/.test(app),'卡片有「定位到口述框」按钮（输入法语音优先）');
    ok(/AI 录音转写/.test(app),'卡片保留 AI 转写备选按钮');
    const se=app.slice(app.indexOf("service-not-allowed'"),app.indexOf("service-not-allowed'")+900);
    ok(se.indexOf('输入法')<se.indexOf('AI 录音转写'),'service-not-allowed 卡片中输入法优先于 AI 转写');
  }

  // 2) 触发识别 → 弹卡，两按钮都显示
  await page.evaluate(()=>{
    document.getElementById('holdBtn').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true}));
  });
  await page.waitForTimeout(120);
  const st=await page.evaluate(()=>{
    const m=document.getElementById('micModal'),ime=document.getElementById('micIME'),ai=document.getElementById('micAI'),retry=document.getElementById('micRetry');
    return {modalOn:m?m.classList.contains('on'):false,
      imeShown:ime?(ime.style.display!=='none'):false,
      aiShown:ai?(ai.style.display!=='none'):false,
      retryHidden:retry?(retry.style.display==='none'):false,
      body:document.getElementById('micB')?document.getElementById('micB').textContent:''};
  });
  ok(st.modalOn,'service-not-allowed 弹出指引卡片');
  ok(st.imeShown,'卡片显示「定位到口述框说话」按钮');
  ok(st.aiShown,'卡片显示「AI 录音转写」备选按钮');
  ok(st.retryHidden,'隐藏不适用「我已放开重试」');
  ok(/输入法.*麦克风|键盘.*麦克风/.test(st.body),'卡片正文优先讲输入法语音（"'+st.body.slice(0,36)+'"）');

  // 3) 点 micIME → focus 口述框、不触发 AI
  await page.evaluate(()=>document.getElementById('micIME').click());
  await page.waitForTimeout(80);
  const ime=await page.evaluate(()=>({focused:document.activeElement?(document.activeElement.id||document.activeElement.tagName):'',picked:window.__sttPicked}));
  ok(ime.focused==='tx','点 micIME focus 到口述框（实际 '+ime.focused+'）');
  ok(ime.picked===0,'点 micIME 不触发 AI 转写');

  // 4) 再弹卡点 micAI → 触发 sttPick
  await page.evaluate(()=>{
    document.getElementById('holdBtn').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true}));
  });
  await page.waitForTimeout(120);
  await page.evaluate(()=>document.getElementById('micAI').click());
  await page.waitForTimeout(80);
  const ai=await page.evaluate(()=>({picked:window.__sttPicked,tip:document.getElementById('holdTip').textContent}));
  ok(ai.picked>=1,'点 micAI 触发 sttPick（'+ai.picked+' 次）');
  ok(/键盘麦克风/.test(ai.tip),'点 AI 后提示语仍为简洁键盘麦克风引导（"'+ai.tip.slice(0,30)+'"）');

  console.log('\n通过 '+pass+' / 失败 '+fail);
  await browser.close();
  process.exit(fail?1:0);
})().catch(e=>{console.error('测试异常:',e.message);process.exit(1);});
