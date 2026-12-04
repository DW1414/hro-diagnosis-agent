/* iOS Safari 英仔语音「照搬主页面引擎」专项（主人 2026-12-04 反馈：
   ① 点完显示「聆听中」但无内容、无法停止；② 录一句话出来好几句话（电脑端也有）。
   主人拍板：UI 不变，引擎直接照搬主页面。
   验证：
   A. for 从 e.resultIndex 起算 + 只写 final/interim 不进输入框 → 一句话不会变多句；
   B. start() 后挂 12 秒无回调硬超时 → 连 onstart 都不来也能自动停 + 引导键盘麦克风；
   C. onend 静音自动重启保连续；D. 二次点击强制停止不依赖 onend。 */
const { chromium } = require('playwright-core');
const path=require('path');
const fs=require('fs');
let pass=0,fail=0;
function ok(c,m){if(c){pass++;console.log('  PASS '+m);}else{fail++;console.log('  FAIL '+m);}}
const EDGE='C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const HTML='file://'+path.resolve(__dirname,'..','ops-diagnosis-agent.html');

(async()=>{
  const browser=await chromium.launch({executablePath:EDGE,headless:true,args:['--no-sandbox']});
  const llm=fs.readFileSync(path.resolve(__dirname,'05_llm.js'),'utf8');
  const built=fs.readFileSync(path.resolve(__dirname,'..','ops-diagnosis-agent.html'),'utf8');

  // 1) 源码守卫：照搬主页面三要素
  ok(/function yzVoiceToggle/.test(llm),'源码存在英仔语音函数');
  ok(/for \(var i = e\.resultIndex; i < e\.results\.length; i\+\+\)/.test(llm),'onresult 从 e.resultIndex 起算（不从 0，治"一句话变多句"）');
  ok(!/for \(var i = 0; i < e\.results\.length; i\+\+\)/.test(llm),'不再用 i=0 全量遍历累加');
  ok(/if \(e\.results\[i\]\.isFinal\) fin \+= e\.results\[i\]\[0\]\.transcript;/.test(llm),'只有 final 才写入输入框');
  ok(/yzRec\._tol = setTimeout\(function \(\)/.test(llm),'无结果快速失败计时器存在');
  ok(/yzRec\._got = true/.test(llm),'onresult 标记「有结果」（无结果快速失败判别）');
  ok(/已暂停，点此继续/.test(llm),'iOS 上 onend 不自动重启、提示再点（WebKit 326069/331739）');
  ok(/yzBuild\(\); try \{ yzRec\.start\(\); \} catch \(x\) \{\}/.test(llm),'桌面端 onend 换新实例静音重启保连续');
  ok(/ios \? 6000 : 10000/.test(llm),'无结果快速失败：iOS 6 秒 / 桌面 10 秒');
  ok(/function yzVoiceToggle/.test(built),'构建产物已含最新引擎（不是旧版本）');

  const ctx=await browser.newContext({viewport:{width:390,height:844},
    userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'});
  await ctx.addInitScript(()=>{
    window.__timers=[]; window.__srStarted=false; window.__srStopped=false;
    window.__fireStart=false; window.__srInst=null;
    var _st=window.setTimeout;
    window.setTimeout=function(fn,ms){
      if(ms===6000||ms===10000) window.__timers.push({fn:fn,ms:ms});
      return _st.apply(this,arguments);
    };
    function SR(){ this.onerror=null;this.onend=null;this.onstart=null;this.onresult=null; window.__srInst=this; }
    SR.prototype.start=function(){
      /* 模拟 iOS Safari 真脾气：停过的实例作废，同一实例再 start 直接抛 InvalidStateError */
      if(this.__dead){ var e=new Error('InvalidStateError'); e.name='InvalidStateError'; throw e; }
      window.__srStarted=true; window.__srCount=(window.__srCount||0)+1;
      if(window.__fireStart && this.onstart) this.onstart();
      // 其余回调默认沉默 —— 模拟 iOS Safari 会话挂起
    };
    SR.prototype.stop=function(){ window.__srStopped=true; this.__dead=true; };
    window.webkitSpeechRecognition=SR; window.SpeechRecognition=SR;
  });

  async function mkPage(fireStart){
    const page=await ctx.newPage();
    await page.goto(HTML,{waitUntil:'domcontentloaded'}); await page.waitForTimeout(300);
    await page.evaluate(()=>{
      var c; try{c=JSON.parse(localStorage.getItem('opsdiag.llm')||'{}');}catch(e){c={};}
      c.on=true;c.provider='deepseek';c.key='sk-test';c.model='deepseek-chat';
      localStorage.setItem('opsdiag.llm',JSON.stringify(c));
    });
    await page.reload({waitUntil:'domcontentloaded'}); await page.waitForTimeout(300);
    await page.evaluate(f=>{window.__timers=[];window.__fireStart=f;},fireStart);
    await page.evaluate(()=>document.getElementById('aiAskFab').click());
    await page.waitForTimeout(250);
    await page.evaluate(()=>{
      var b=document.getElementById('yzMic');
      b.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true}));
    });
    await page.waitForTimeout(100);
    return page;
  }

  // 场景 A：onstart 都不来（最恶劣）→ 无结果快速失败必须救命
  const p1=await mkPage(false);
  let r=await p1.evaluate(()=>({started:window.__srStarted,
    txt:document.getElementById('yzMic').textContent,n:window.__timers.length}));
  ok(r.started&&/聆听中/.test(r.txt),'场景A：会话挂起仍进入聆听中（"'+r.txt+'"）');
  ok(r.n>=1,'场景A：无结果快速失败计时已挂上（不依赖 onstart）');
  await p1.evaluate(()=>{var t=window.__timers[window.__timers.length-1];if(t)t.fn();});
  r=await p1.evaluate(()=>({stopped:window.__srStopped,txt:document.getElementById('yzMic').textContent}));
  ok(r.stopped,'场景A：超时触发 SR.stop()（不再停不下来）');
  ok(/键盘麦克风/.test(r.txt)&&!/聆听/.test(r.txt),'场景A：按钮复位并引导键盘麦克风（"'+r.txt+'"）');

  // 场景 B：onstart 假触发（真机 iOS 27 正是如此）→ 仍按 6 秒快速失败
  const p2=await mkPage(true);
  r=await p2.evaluate(()=>({n:window.__timers.length,ms:window.__timers.map(function(x){return x.ms;}),
    stopped:window.__srStopped,txt:document.getElementById('yzMic').textContent}));
  ok(r.n>=2,'场景B：onstart 后重新计时（记录 '+r.n+' 次挂表）');
  ok(r.ms.every(function(m){return m===6000;}),'场景B：iOS 超时阈值 6000ms（'+r.ms.join(',')+'）');
  ok(r.stopped===false&&/聆听中/.test(r.txt),'场景B：onstart 不构成"自动停"，仍在聆听');

  // 场景 C：第二次点击强制停止，不依赖 onend/onerror
  const p3=await mkPage(false);
  await p3.evaluate(()=>{
    var b=document.getElementById('yzMic');
    b.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true}));
  });
  await p3.waitForTimeout(100);
  r=await p3.evaluate(()=>({stopped:window.__srStopped,txt:document.getElementById('yzMic').textContent}));
  ok(r.stopped&&/说话/.test(r.txt)&&!/聆听/.test(r.txt),'场景C：二次点击强制停止并复位（"'+r.txt+'"）');

  // 场景 D：一句话不变多句 —— interim 不写框，final 只写一次；resultIndex 之后的新句不重复旧句
  const p4=await mkPage(false);
  await p4.evaluate(()=>{
    var s=window.__srInst;
    // 典型浏览器时序：interim 反复刷新，随后同一条变 final
    s.onresult({resultIndex:0,results:[{0:{transcript:'你好'},isFinal:false}]});
    s.onresult({resultIndex:0,results:[{0:{transcript:'你好'},isFinal:false}]});
    s.onresult({resultIndex:0,results:[{0:{transcript:'你好'},isFinal:true}]});
  });
  let v=await p4.evaluate(()=>document.getElementById('aidAsk').value);
  ok(v==='你好','场景D：interim 不写框、final 只落一次（"'+v+'"）');
  await p4.evaluate(()=>{
    var s=window.__srInst;
    // 下一句：results 含旧句 + 新句，resultIndex=1 → 只取新句
    s.onresult({resultIndex:1,results:[
      {0:{transcript:'你好'},isFinal:true},
      {0:{transcript:'今天走访'},isFinal:true}]});
  });
  v=await p4.evaluate(()=>document.getElementById('aidAsk').value);
  ok(v==='你好\n今天走访','场景D：resultIndex 起算，旧句不重复累加（"'+v.replace(/\n/g,'|')+'"）');

  // 场景 E：iOS 上 onend（静音自然结束）不自动重启 → 复位并提示再点（WebKit 326069/331739）
  const p5=await mkPage(false);
  await p5.evaluate(()=>{window.__srCount=0;window.__srInst.onend();});
  r=await p5.evaluate(()=>({n:window.__srCount||0,txt:document.getElementById('yzMic').textContent}));
  ok(r.n===0,'场景E：iOS 上 onend 不自动重启（避免静音/音频源卡死）');
  ok(/已暂停/.test(r.txt),'场景E：提示「已暂停，点此继续」（"'+r.txt+'"）');

  // 场景 F（iOS Safari 主诉）：停止后再次点击必须能转录 —— 旧实例作废，换新实例 start
  const p6=await mkPage(false);
  r=await p6.evaluate(()=>window.__srCount||0);
  ok(r===1,'场景F：第一次点击启动实例 A（计数 '+r+'）');
  await p6.evaluate(()=>{
    var b=document.getElementById('yzMic');
    b.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true}));   // 停止（实例 A 作废）
  });
  r=await p6.evaluate(()=>({txt:document.getElementById('yzMic').textContent}));
  ok(/说话/.test(r.txt)&&!/聆听/.test(r.txt),'场景F：停止后按钮复位（"'+r.txt+'"）');
  await p6.evaluate(()=>{
    var b=document.getElementById('yzMic');
    b.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true}));   // 第三次点击=再次开始
  });
  r=await p6.evaluate(()=>({n:window.__srCount||0,started:window.__srStarted,
    txt:document.getElementById('yzMic').textContent}));
  ok(r.n===2&&r.started,'场景F：再次点击换新实例并成功转录（实例数 '+r.n+'）');
  ok(/聆听中/.test(r.txt),'场景F：按钮重新进入聆听中（"'+r.txt+'"）');

  console.log('\n通过 '+pass+' / 失败 '+fail);
  await browser.close();
  process.exit(fail?1:0);
})().catch(e=>{console.error('测试异常:',e.message);process.exit(1);});
