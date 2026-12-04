/* 手机端保存专项：速览按钮常驻可视区 + 微信守卫 + 普通浏览器放行 */
const { chromium } = require('playwright-core');
const path=require('path');
const EDGE='C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
let pass=0,fail=0;
function ok(c,m){if(c){pass++;console.log('  PASS '+m);}else{fail++;console.log('  FAIL '+m);}}
(async()=>{
  const browser=await chromium.launch({executablePath:EDGE,headless:true,args:['--no-sandbox']});
  // 1) 三种手机视口：按钮常驻可视区
  for(const vp of [{w:390,h:844,n:'iPhone'},{w:360,h:740,n:'Android'},{w:393,h:873,n:'HarmonyOS'}]){
    const ctx=await browser.newContext({viewport:{width:vp.w,height:vp.h},isMobile:true,hasTouch:true});
    const page=await ctx.newPage();
    await page.goto('file://'+path.resolve(__dirname,'..','ops-diagnosis-agent.html'),{waitUntil:'domcontentloaded'});
    await page.waitForTimeout(400);
    // 直接注入速览卡DOM测布局（不依赖诊断）
    await page.evaluate(()=>{
      const ov=document.getElementById('leadOv'),card=document.getElementById('leadCard');
      ov.classList.add('on');
      card.innerHTML='<div style="height:900px">内容占位</div>'+
        '<div class="leadBtns"><button class="btn gold">存网页</button><button class="btn">导出 PDF</button><button class="btn">存图片</button></div>';
    });
    const m=await page.evaluate(()=>{
      const card=document.getElementById('leadCard'),btns=card.querySelector('.leadBtns');
      const cr=card.getBoundingClientRect(),br=btns.getBoundingClientRect();
      return {inView:br.bottom<=cr.bottom+2&&br.top>=cr.top-2,sticky:getComputedStyle(btns).position==='sticky'};
    });
    ok(m.inView&&m.sticky,vp.n+' 手机视口按钮常驻可视区（sticky）');
    await ctx.close();
  }
  // 2) 微信UA：守卫提示，不触发下载
  {
    const ctx=await browser.newContext({userAgent:'Mozilla/5.0 (iPhone) MicroMessenger/8.0.40',viewport:{width:390,height:844},isMobile:true});
    const page=await ctx.newPage();
    await page.goto('file://'+path.resolve(__dirname,'..','ops-diagnosis-agent.html'),{waitUntil:'domcontentloaded'});
    await page.waitForTimeout(400);
    let dlEvt=false;
    page.on('download',()=>dlEvt=true);
    await page.evaluate(()=>{ window.__diag.dl('x.html','<b>x</b>','text/html'); });
    const tip=await page.evaluate(()=>document.getElementById('toast').textContent);
    ok(/在浏览器打开/.test(tip),'微信UA保存时弹出「在浏览器打开」引导');
    ok(!dlEvt,'微信UA下不触发下载');
    await ctx.close();
  }
  // 3) 普通UA：守卫放行
  {
    const ctx=await browser.newContext({userAgent:'Mozilla/5.0 (Linux; Android 14) Chrome/120.0',viewport:{width:390,height:844},isMobile:true,acceptDownloads:true});
    const page=await ctx.newPage();
    await page.goto('file://'+path.resolve(__dirname,'..','ops-diagnosis-agent.html'),{waitUntil:'domcontentloaded'});
    await page.waitForTimeout(400);
    const guard=await page.evaluate(()=>({inWx:window.__diag.inWeixin(),pass:window.__diag.saveGuard()}));
    ok(!guard.inWx&&guard.pass,'普通安卓Chrome UA守卫放行');
    await ctx.close();
  }
  console.log('\n通过 '+pass+' / 失败 '+fail);
  await browser.close();
  process.exit(fail?1:0);
})().catch(e=>{console.error('测试异常:',e.message);process.exit(1);});
