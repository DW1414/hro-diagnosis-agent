/* 桌面端语音兜底专项（主人 2026-12-04 定）：提示只给手机/平板；桌面 !SR 时按钮变灰 + 换浏览器，
   不弹移动端「键盘麦克风」引导。 */
const { chromium } = require('playwright-core');
const path=require('path');
const fs=require('fs');
const EDGE='C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
let pass=0,fail=0;
function ok(c,m){if(c){pass++;console.log('  PASS '+m);}else{fail++;console.log('  FAIL '+m);}}

(async()=>{
  const browser=await chromium.launch({executablePath:EDGE,headless:true,args:['--no-sandbox']});
  // 桌面 UA（Mac）
  const ctx=await browser.newContext({viewport:{width:1200,height:800},
    userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15'});
  await ctx.addInitScript(()=>{
    delete window.SpeechRecognition;
    delete window.webkitSpeechRecognition;
    Object.defineProperty(navigator,'maxTouchPoints',{get:()=>0});
  });
  const page=await ctx.newPage();
  await page.goto('file://'+path.resolve(__dirname,'..','ops-diagnosis-agent.html'),{waitUntil:'domcontentloaded'});
  await page.waitForTimeout(400);

  const st=await page.evaluate(()=>{
    var b=document.getElementById('holdBtn'),t=document.getElementById('holdTip');
    return {dis:b?b.disabled:null, op:b?b.style.opacity:null, tip:t?t.textContent:''};
  });
  ok(st.dis===true,'桌面 !SR：语音按钮禁用');
  ok(st.op==='0.45'||st.op==='0.44999999999999996','桌面 !SR：按钮变灰');
  ok(/Chrome|Edge|Safari/.test(st.tip),'桌面 !SR：提示换浏览器（"'+st.tip+'"）');
  ok(!/键盘麦克风|听写/.test(st.tip),'桌面 !SR：不出现移动端键盘麦克风/听写提示');

  // imeHint 平台化验证（通过 __diag 间接：VOICE_TIP 初始化时按平台取）
  const vt=await page.evaluate(()=>(window.__diag&&window.__diag.voiceFb)?window.__diag.voiceFb().tip:'');
  ok(/Chrome|Edge|Safari/.test(vt),'桌面 VOICE_TIP 提示换浏览器（"'+vt+'"）');

  console.log('\n通过 '+pass+' / 失败 '+fail);
  await browser.close();
  process.exit(fail?1:0);
})().catch(e=>{console.error('测试异常:',e.message);process.exit(1);});
