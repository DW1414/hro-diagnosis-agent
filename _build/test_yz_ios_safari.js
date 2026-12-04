/* iOS Safari 英仔语音专项（主人 2026-12-04 反馈：Safari 上英仔语音理论可用却跳键盘麦克风）：
   ① 语音按钮事件必须是 pointerdown（iOS 要求 start() 在同步手势栈，click 会脱离）；
   ② onerror 按错误码分类：not-allowed/network 不跳键盘麦克风，只有 service-not-allowed 才跳。 */
const { chromium } = require('playwright-core');
const path=require('path');
const fs=require('fs');
let pass=0,fail=0;
function ok(c,m){if(c){pass++;console.log('  PASS '+m);}else{fail++;console.log('  FAIL '+m);}}
const EDGE='C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

(async()=>{
  const browser=await chromium.launch({executablePath:EDGE,headless:true,args:['--no-sandbox']});
  const llm=fs.readFileSync(path.resolve(__dirname,'05_llm.js'),'utf8');

  // 1) 源码守卫：事件绑定用 pointerdown，不用 click
  ok(/yzMic'\).addEventListener\('pointerdown'/.test(llm),'英仔语音按钮绑定 pointerdown（iOS 同步手势栈）');
  ok(!/yzMic'\).addEventListener\('click'/.test(llm),'英仔语音按钮不再用 click');

  // 2) 源码守卫：onerror 按错误码分类，不再一律跳键盘麦克风
  const seg=llm.slice(llm.indexOf('yzRec.onerror'),llm.indexOf('yzRec.start()',llm.indexOf('yzRec.onerror')));
  ok(/not-allowed/.test(seg),'onerror 处理 not-allowed（权限）');
  ok(/network/.test(seg),'onerror 处理 network（网络）');
  ok(/service-not-allowed/.test(seg),'onerror 处理 service-not-allowed（容器）');
  const na=seg.split('\n').filter(function(l){return /not-allowed|麦克风权限未放开/.test(l);}).join(' ');
  ok(!/yzMicHint/.test(na)&&/权限/.test(na),'not-allowed 分支说清权限、不跳键盘麦克风');

  // 3) 运行时：iOS Safari + SR 正常 start → 按钮进「聆听中」而非跳键盘
  const ctx=await browser.newContext({viewport:{width:390,height:844},
    userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'});
  await ctx.addInitScript(()=>{
    window.__srStarted=false;
    function SR(){ this.onerror=null;this.onend=null;this.onstart=null;this.onresult=null; }
    SR.prototype.start=function(){ window.__srStarted=true; if(this.onstart) this.onstart(); };
    SR.prototype.stop=function(){ if(this.onend) this.onend(); };
    window.webkitSpeechRecognition=SR; window.SpeechRecognition=SR;
  });
  const page=await ctx.newPage();
  await page.goto('file://'+path.resolve(__dirname,'..','ops-diagnosis-agent.html'),{waitUntil:'domcontentloaded'});
  await page.waitForTimeout(400);
  await page.evaluate(()=>{
    var c; try{c=JSON.parse(localStorage.getItem('opsdiag.llm')||'{}');}catch(e){c={};}
    c.on=true;c.provider='deepseek';c.key='sk-test';c.model='deepseek-chat';
    localStorage.setItem('opsdiag.llm',JSON.stringify(c));
  });
  await page.reload({waitUntil:'domcontentloaded'}); await page.waitForTimeout(400);
  await page.evaluate(()=>document.getElementById('aiAskFab').click());
  await page.waitForTimeout(250);
  await page.evaluate(()=>{
    var b=document.getElementById('yzMic');
    b.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true}));
  });
  await page.waitForTimeout(120);
  const rt=await page.evaluate(()=>({started:window.__srStarted,
    txt:document.getElementById('yzMic').textContent}));
  ok(rt.started===true,'iOS Safari：SR.start() 被调用（实时转录启动）');
  ok(/聆听中/.test(rt.txt),'iOS Safari：按钮显示「聆听中」而非跳键盘（"'+rt.txt+'"）');

  console.log('\n通过 '+pass+' / 失败 '+fail);
  await browser.close();
  process.exit(fail?1:0);
})().catch(e=>{console.error('测试异常:',e.message);process.exit(1);});
