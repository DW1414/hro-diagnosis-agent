/* 语音 service-not-allowed 兜底专项（2026-12-04 真机确诊 iOS 夸克场景）：
   SR 对象存在，但 start() 报 service-not-allowed → 应弹出带「改用 AI 录音转写」按钮的卡片，
   点按钮 → 调 sttPick；提示语切到 VOICE_TIP 不被 applyHints 覆盖。 */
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
    /* 模拟 iOS 夸克：SR 存在，但 start() 当报 service-not-allowed */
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

  // 1) 源码守卫：service-not-allowed 分支显示 AI 按钮、文案已修正
  {
    const app=fs.readFileSync(path.resolve(__dirname,'02_app.js'),'utf8');
    ok(/service-not-allowed/.test(app)&&/micModalShow\([^)]*true\)/.test(app),'service-not-allowed 分支调用 micModalShow(showAI=true)');
    ok(/改用 AI 录音转写/.test(app),'卡片有「改用 AI 录音转写」按钮');
    ok(!/service-not-allowed[^']{0,40}需 https/.test(app),'service-not-allowed 文案不再误导为需 https');
  }

  // 2) 触发识别 → 报 service-not-allowed → 弹卡显示 AI 按钮
  await page.evaluate(()=>{
    const b=document.getElementById('holdBtn');
    b.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true}));
  });
  await page.waitForTimeout(120);
  const st=await page.evaluate(()=>{
    const m=document.getElementById('micModal'),ai=document.getElementById('micAI'),retry=document.getElementById('micRetry');
    return {modalOn:m?m.classList.contains('on'):false,
      aiShown:ai?(ai.style.display!=='none'):false,
      retryHidden:retry?(retry.style.display==='none'):false,
      title:document.getElementById('micT')?document.getElementById('micT').textContent:''};
  });
  ok(st.modalOn,'service-not-allowed 弹出指引卡片');
  ok(st.aiShown,'卡片显示「改用 AI 录音转写」按钮');
  ok(st.retryHidden,'卡片隐藏不适用「我已放开，重试」按钮');
  ok(/不可用|限制/.test(st.title),'卡片标题点明实时语音不可用（"'+st.title+'"）');

  // 3) 点 AI 按钮 → 触发 sttPick + 提示语切 VOICE_TIP
  await page.evaluate(()=>{
    document.getElementById('micAI').click();
  });
  await page.waitForTimeout(80);
  const after=await page.evaluate(()=>({
    picked:window.__sttPicked,
    tip:document.getElementById('holdTip').textContent,
    fb:(window.__diag&&window.__diag.voiceFb)?window.__diag.voiceFb().fb:null
  }));
  ok(after.picked>=1,'点 AI 按钮触发 sttPick（'+after.picked+' 次）');
  ok(/AI 转写|AI 转文字/.test(after.tip),'提示语切到 AI 转写（"'+after.tip.slice(0,36)+'"）');
  ok(after.fb===true,'VOICE_FB 标记置 true');

  console.log('\n通过 '+pass+' / 失败 '+fail);
  await browser.close();
  process.exit(fail?1:0);
})().catch(e=>{console.error('测试异常:',e.message);process.exit(1);});
