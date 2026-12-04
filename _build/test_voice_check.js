/* 语音自检页「三轮连测」判定逻辑专项：
   ① 3 轮都出字 → 判定「可用」；② 只有第 1 轮出字 → 判定「只能用一次」（iOS 27 WebKit 326069 场景）；
   ③ 0 轮且 service-not-allowed → 判定「不可用」并点明容器原因。 */
const { chromium } = require('playwright-core');
const path=require('path');
let pass=0,fail=0;
function ok(c,m){if(c){pass++;console.log('  PASS '+m);}else{fail++;console.log('  FAIL '+m);}}
const EDGE='C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PAGE='file://'+path.resolve(__dirname,'..','docs','voice-check.html');

(async()=>{
  const browser=await chromium.launch({executablePath:EDGE,headless:true,args:['--no-sandbox']});

  async function run(mode){
    const ctx=await browser.newContext();
    await ctx.addInitScript((m)=>{
      window.__mode=m; window.__round=0;
      function SR(){ this.onerror=null;this.onend=null;this.onstart=null;this.onresult=null;this.onspeechstart=null; }
      SR.prototype.start=function(){
        window.__round++;
        var me=this, r=window.__round;
        setTimeout(function(){ if(me.onstart) me.onstart(); },5);
        if(window.__mode==='deny'){
          setTimeout(function(){ if(me.onerror) me.onerror({error:'service-not-allowed'}); },200);
        } else if(window.__mode==='all'||r===1){
          setTimeout(function(){
            if(me.onresult) me.onresult({resultIndex:0,results:[{0:{transcript:'测试'+(r)},isFinal:true}]});
          },300);
        }
      };
      SR.prototype.stop=function(){};
      window.SpeechRecognition=SR; window.webkitSpeechRecognition=SR;
    }, mode);
    const page=await ctx.newPage();
    await page.goto(PAGE,{waitUntil:'domcontentloaded'});
    await page.click('#go');
    await page.waitForTimeout(16500);
    const r=await page.evaluate(()=>({v:document.getElementById('verdict').className,
      txt:document.getElementById('verdict').textContent||'',
      os:document.getElementById('os').textContent}));
    await ctx.close();
    return r;
  }

  let r=await run('all');
  ok(/good/.test(r.v)&&/可用/.test(r.txt),'三轮都出字 → 判定「实时语音可用」（"'+r.txt.slice(0,28)+'…"）');
  ok(r.os&&r.os!=='—','系统平台含版本被解析（"'+r.os+'"）');

  r=await run('first');
  ok(/warn/.test(r.v)&&/只能用一次/.test(r.txt),'仅第 1 轮出字 → 判定「只能用一次」（"'+r.txt.slice(0,30)+'…"）');
  ok(/326069/.test(r.txt),'判定文案点名 WebKit 326069（让用户知道是系统 bug 不是程序）');

  r=await run('deny');
  ok(/bad/.test(r.v)&&/不可用/.test(r.txt),'全轮失败 → 判定「实时语音不可用」');
  ok(/service-not-allowed|容器/.test(r.txt),'不可用原因点明容器未开放语音服务');

  console.log('\n通过 '+pass+' / 失败 '+fail);
  await browser.close();
  process.exit(fail?1:0);
})().catch(e=>{console.error('测试异常:',e.message);process.exit(1);});
