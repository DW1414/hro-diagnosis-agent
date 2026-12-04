/* 英仔语音真机场景排查：iOS 夸克 SR 存在但 service-not-allowed，点 #yzMic 后应有可见反馈 */
const { chromium } = require('playwright-core');
const path=require('path');
const EDGE='C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
let pass=0,fail=0;
function ok(c,m){if(c){pass++;console.log('  PASS '+m);}else{fail++;console.log('  FAIL '+m);}}

(async()=>{
  const browser=await chromium.launch({executablePath:EDGE,headless:true,args:['--no-sandbox']});
  const ctx=await browser.newContext({viewport:{width:390,height:844},
    userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'});
  await ctx.addInitScript(()=>{
    function FakeSR(){ this.onerror=null; this.onend=null; this.onstart=null; this.onresult=null; }
    FakeSR.prototype.start=function(){ var self=this; setTimeout(function(){ if(self.onerror) self.onerror({error:'service-not-allowed'}); },0); };
    FakeSR.prototype.stop=function(){};
    window.SpeechRecognition=FakeSR; window.webkitSpeechRecognition=FakeSR;
  });
  const page=await ctx.newPage();
  const errs=[]; page.on('pageerror',e=>errs.push(e.message));
  await page.goto('file://'+path.resolve(__dirname,'..','ops-diagnosis-agent.html'),{waitUntil:'domcontentloaded'});
  await page.waitForTimeout(500);

  // 开启 AI（否则 aiAsk() 直接 return 面板打不开）+ 打开英仔面板
  await page.evaluate(()=>{
    var c; try{ c=JSON.parse(localStorage.getItem('opsdiag.llm')||'{}'); }catch(e){ c={}; }
    c.on=true;
    c.provider='deepseek'; c.key='sk-test'; c.model='deepseek-chat';
    localStorage.setItem('opsdiag.llm',JSON.stringify(c));
  });
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForTimeout(400);
  const opened=await page.evaluate(()=>{
    var f=document.getElementById('aiAskFab');
    if(f){ f.click(); return f.id; }
    return null;
  });
  console.log('  英仔面板入口:',opened||'未找到');
  await page.waitForTimeout(300);

  const st=await page.evaluate(()=>{
    var mic=document.getElementById('yzMic'), ta=document.getElementById('aidAsk');
    return {micExists:!!mic, taExists:!!ta,
      micVisible:mic?!!(mic.offsetWidth||mic.offsetHeight||mic.getClientRects().length):false,
      taVisible:ta?!!(ta.offsetWidth||ta.offsetHeight||ta.getClientRects().length):false,
      toastCount:document.querySelectorAll('.toast,.toastMsg,[class*=toast]').length};
  });
  console.log('  面板状态:',JSON.stringify(st));
  ok(st.micExists,'英仔语音按钮存在');

  if(st.micExists){
    // 记录 toast 变化
    await page.evaluate(()=>{ window.__toasts=[]; var d=document.createElement('div'); });
    await page.evaluate(()=>{ document.getElementById('yzMic').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true})); });
    await page.waitForTimeout(150);
    const after=await page.evaluate(()=>{
      var ta=document.getElementById('aidAsk');
      var focused=document.activeElement&&document.activeElement.id==='aidAsk';
      return {focused:focused,
        micText:document.getElementById('yzMic')?document.getElementById('yzMic').textContent:''};
    });
    console.log('  点击后:',JSON.stringify(after));
    ok(after.focused,'点英仔语音按钮 focus 输入框');
    ok(/键盘麦克风/.test(after.micText),'按钮自身显示引导文字（"'+after.micText+'"）');
  }
  ok(errs.length===0,'无 JS 报错'+(errs.length?'（'+errs.join('; ')+'）':''));

  console.log('\n通过 '+pass+' / 失败 '+fail);
  await browser.close();
  process.exit(fail?1:0);
})().catch(e=>{console.error('测试异常:',e.message);process.exit(1);});
