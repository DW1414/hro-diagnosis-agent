/* 手机端保存专项（2026-12-04 能力探测版，主人定：不按浏览器名拦截，先让所有浏览器都能存）
   策略：① 系统浏览器直接 Blob 下载零打扰；② 受限容器先试 Web Share 存文件，
   ③ 失败再 Blob 兜底 + 跳转提示。UA 只用于兜底提示，绝不拦截。 */
const { chromium } = require('playwright-core');
const path=require('path');
const EDGE='C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
let pass=0,fail=0;
function ok(c,m){if(c){pass++;console.log('  PASS '+m);}else{fail++;console.log('  FAIL '+m);}}

const UA={
  iosSafari:'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  androidChrome:'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36',
  harmonyBrowser:'Mozilla/5.0 (Linux; Android 12; HarmonyOS 4.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/112.0 Mobile Safari/537.36 HuaweiBrowser/13.0'
};
const CONTAINERS=[
  ['微信','MicroMessenger/8.0.40'],['QQ浏览器','MQQBrowser/15.3'],['QQ内置',' QQ/8.9.50'],
  ['UC浏览器','UCBrowser/16.4.2.1293'],['夸克','Quark/6.8.0'],['百度App','baiduboxapp/13.51.0.10'],
  ['搜狗','SogouMobileBrowser/5.5.0'],['360','360Browser/13.0'],['微博','Weibo__8.4.0'],
  ['支付宝','AlipayClient/10.5.0'],['钉钉','DingTalk/7.0.0']
];
const SYS_NAME={ios:'Safari',android:'Chrome',harmony:'系统浏览器'};

async function newPage(browser,ua){
  const ctx=await browser.newContext({userAgent:ua,viewport:{width:390,height:844},isMobile:true,acceptDownloads:true});
  const page=await ctx.newPage();
  await page.goto('file://'+path.resolve(__dirname,'..','ops-diagnosis-agent.html'),{waitUntil:'domcontentloaded'});
  await page.waitForTimeout(260);
  return {ctx,page};
}
function mix(base,token){ return base.replace('Safari/', token+' Safari/'); }
async function clickedDl(page){
  let dlEvt=false;
  const onDl=()=>dlEvt=true;
  page.on('download',onDl);
  await page.evaluate(()=>window.__diag.dl('x.html','<b>x</b>','text/html'));
  await page.waitForTimeout(1500);  /* 等 Web Share 超时兜底（1200ms）走完 */
  page.off('download',onDl);
  return dlEvt;
}

(async()=>{
  const browser=await chromium.launch({executablePath:EDGE,headless:true,args:['--no-sandbox']});

  // 1) 三种手机视口：速览按钮常驻可视区
  for(const vp of [{w:390,h:844,n:'iPhone'},{w:360,h:740,n:'Android'},{w:393,h:873,n:'HarmonyOS'}]){
    const ctx=await browser.newContext({viewport:{width:vp.w,height:vp.h},isMobile:true,hasTouch:true});
    const page=await ctx.newPage();
    await page.goto('file://'+path.resolve(__dirname,'..','ops-diagnosis-agent.html'),{waitUntil:'domcontentloaded'});
    await page.waitForTimeout(260);
    await page.evaluate(()=>{
      const card=document.getElementById('leadCard');
      document.getElementById('leadOv').classList.add('on');
      card.innerHTML='<div style="height:900px">内容占位</div><div class="leadBtns"><button class="btn gold">存网页</button><button class="btn">导出 PDF</button></div>';
    });
    const m=await page.evaluate(()=>{
      const card=document.getElementById('leadCard'),btns=card.querySelector('.leadBtns');
      const cr=card.getBoundingClientRect(),br=btns.getBoundingClientRect();
      return {inView:br.bottom<=cr.bottom+2&&br.top>=cr.top-2,sticky:getComputedStyle(btns).position==='sticky'};
    });
    ok(m.inView&&m.sticky,vp.n+' 按钮常驻可视区');
    await ctx.close();
  }

  // 2) 平台判定：鸿蒙优先；系统浏览器判定
  {
    const {ctx,page}=await newPage(browser,UA.harmonyBrowser);
    const r=await page.evaluate(()=>({
      pf:window.__diag.uaPlatform(),
      sys:window.__diag.isSystemBrowser(navigator.userAgent,window.__diag.uaPlatform())
    }));
    ok(r.pf==='harmony'&&r.sys,'鸿蒙UA优先判 harmony 且视为系统浏览器');
    await ctx.close();
  }

  // 3) 系统浏览器：直接触发 Blob 下载、零打扰（saveGuard 不弹提示）
  for(const [pf,ua] of [['ios',UA.iosSafari],['android',UA.androidChrome],['harmony',UA.harmonyBrowser]]){
    const {ctx,page}=await newPage(browser,ua);
    const dlEvt=await clickedDl(page);
    const tip=await page.evaluate(()=>document.getElementById('toast').classList.contains('on')?document.getElementById('toast').textContent:'');
    ok(dlEvt,pf+' 系统浏览器直接触发下载');
    ok(!/若没保存成功/.test(tip),pf+' 系统浏览器零打扰（无跳转提示）');
    await ctx.close();
  }

  // 4) iOS 第三方：先试 Web Share（Edge 无 share → 回落 Blob 下载）+ 提示 Safari；绝不 return false
  for(const [name,token] of CONTAINERS){
    const {ctx,page}=await newPage(browser,mix(UA.iosSafari,token));
    const dlEvt=await clickedDl(page);
    const tip=await page.evaluate(()=>document.getElementById('toast').textContent);
    const guard=await page.evaluate(()=>window.__diag.saveGuard());
    ok(dlEvt&&/Safari/.test(tip)&&guard===true,'iOS '+name+'：Blob兜底下载 + 提示Safari + 不拦截');
    await ctx.close();
  }

  // 5) 安卓容器：Blob 下载兜底 + 提示 Chrome + 不拦截
  for(const [name,token] of CONTAINERS){
    const {ctx,page}=await newPage(browser,mix(UA.androidChrome,token));
    const dlEvt=await clickedDl(page);
    const tip=await page.evaluate(()=>document.getElementById('toast').textContent);
    ok(dlEvt&&/Chrome/.test(tip),'安卓 '+name+'：Blob兜底下载 + 提示Chrome');
    await ctx.close();
  }

  // 6) 鸿蒙容器：兜底下载 + 提示系统浏览器
  for(const [name,token] of CONTAINERS.slice(0,6)){
    const {ctx,page}=await newPage(browser,mix(UA.harmonyBrowser,token));
    const dlEvt=await clickedDl(page);
    const tip=await page.evaluate(()=>document.getElementById('toast').textContent);
    ok(dlEvt&&/系统浏览器/.test(tip),'鸿蒙 '+name+'：兜底下载 + 提示系统浏览器');
    await ctx.close();
  }

  // 7) 图片保存接能力探测链（saveBlob + Blob 载荷）：系统浏览器直接下载，受限容器 Web Share/兜底
  {
    const {ctx,page}=await newPage(browser,UA.iosSafari);
    let dlEvt=false; page.on('download',()=>dlEvt=true);
    await page.evaluate(()=>{
      const b=new Blob([new Uint8Array([137,80,78,71])],{type:'image/png'});
      window.__diag.saveBlob('x.png',b,'image/png');
    });
    await page.waitForTimeout(400);
    ok(dlEvt,'iOS Safari 图片直接下载');
    await ctx.close();
  }
  {
    const {ctx,page}=await newPage(browser,mix(UA.iosSafari,'Quark/6.8.0'));
    let dlEvt=false; page.on('download',()=>dlEvt=true);
    await page.evaluate(()=>{
      const b=new Blob([new Uint8Array([137,80,78,71])],{type:'image/png'});
      window.__diag.saveBlob('x.png',b,'image/png');
    });
    await page.waitForTimeout(1500);
    const tip=await page.evaluate(()=>document.getElementById('toast').textContent);
    ok(dlEvt,'iOS 夸克 图片兜底下载（不再点了没反应）');
    await ctx.close();
  }

  // 8) 导出PDF按钮：受限容器改走存网页版（源码守卫：PDF handler 内 isSystemBrowser 分流 + 存网页提示）
  {
    const src=require('fs').readFileSync(path.resolve(__dirname,'02_app.js'),'utf8');
    const leadPdf=src.slice(src.indexOf("$('leadPdf').onclick"),src.indexOf("$('leadImg2').onclick"));
    const btnPrint=src.slice(src.indexOf("$('btnPrint').addEventListener"),src.indexOf("$('btnPrint').addEventListener")+600);
    ok(/isSystemBrowser/.test(leadPdf)&&/saveBlob/.test(leadPdf)&&/text\/html/.test(leadPdf),
      '速览导出PDF：受限容器分流存网页版');
    ok(/打印.*生成 PDF|打印.*PDF|生成 PDF/.test(leadPdf),'速览导出PDF：提示 Safari 打印成 PDF');
    ok(/isSystemBrowser/.test(btnPrint)&&/saveBlob/.test(btnPrint),'报告导出PDF：受限容器同样分流存网页');
  }

  console.log('\n通过 '+pass+' / 失败 '+fail);
  await browser.close();
  process.exit(fail?1:0);
})().catch(e=>{console.error('测试异常:',e.message);process.exit(1);});
