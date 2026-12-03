/* AI-2 weak 措施建议验证：确认 weak 事项的 prompt 带知识库候选卡，AI 建议写入报告
   运行：node _build/test_ai_weak.js */
const fs=require('fs'),path=require('path'),{JSDOM}=require('jsdom');
const html=fs.readFileSync(path.join(__dirname,'..','ops-diagnosis-agent.html'),'utf8');
const T=fs.readFileSync(path.join(__dirname,'_gudewei_v2_input.txt'),'utf8');
let pass=0,fail=0;
function ck(n,v,e){if(v){pass++;console.log('PASS '+n)}else{fail++;console.log('FAIL '+n+' '+(e||''))}}
function wait(ms){return new Promise(r=>setTimeout(r,ms))}
(async()=>{
 const dom=new JSDOM(html,{runScripts:'dangerously',pretendToBeVisual:true,url:'http://localhost/',beforeParse:function(w){
   w.localStorage.setItem('opsdiag.gate',JSON.stringify({v:2877810214,t:Date.now()}));
   w.localStorage.setItem('opsdiag.llm',JSON.stringify({on:false,pid:'deepseek',base:'http://127.0.0.1:8787/v1',key:'sk-test',model:'deepseek-chat',temp:0.3,timeout:60,mask:true}));
  }});
 const w=dom.window,D=w.document;
 w.scrollTo=()=>{};w.HTMLElement.prototype.scrollIntoView=function(){};w.URL.createObjectURL=()=>'blob:';w.URL.revokeObjectURL=()=>{};
 let prompts=[];
 w.fetch=function(url,opt){const b=String(opt&&opt.body||'');
  if(b.indexOf('整改事项清单')>=0){prompts.push(b);
   // 从 prompt 里解析事项序号
   const ids=[...b.matchAll(/【事项 (\d+)】/g)].map(m=>Number(m[1]));
   const fixes=ids.map(i=>({i,items:[{act:'AI建议动作'+i,accept:'AI验收'+i}]}));
   return Promise.resolve({ok:true,json:()=>Promise.resolve({choices:[{message:{content:JSON.stringify({fixes,summary:'AI综合评估补充'})}}]})});
  }
  if(b.indexOf('覆盖度')>=0||b.indexOf('缺口')>=0) return Promise.resolve({ok:true,json:()=>Promise.resolve({choices:[{message:{content:JSON.stringify({items:[]})}}]})});
  return Promise.resolve({ok:true,json:()=>Promise.resolve({choices:[{message:{content:'{}'}}]})});
 };
 await wait(600);
 const llm=w.__llm;
 ck('AI模块加载',!!llm&&!!llm.maybeAuto);
 // 开 AI
 const fab=D.getElementById('aiFab');if(fab) fab.dispatchEvent(new w.MouseEvent('click',{bubbles:true}));
 await wait(200);
 const aiOn=D.getElementById('aiOn');if(aiOn){aiOn.checked=true;aiOn.dispatchEvent(new w.Event('change',{bubbles:true}));}
 D.getElementById('mName').value='固德威项目';
 D.getElementById('mType').value=(D.getElementById('mType').options[1]||{}).value||'';
 D.getElementById('tx').value=T;D.getElementById('tx2').value='';
 D.getElementById('btnRun').dispatchEvent(new w.MouseEvent('click',{bubbles:true}));
 await wait(2600);
 ck('AI-2 prompt已发出',prompts.length>0,'prompts='+prompts.length);
 if(prompts.length){
  const p=prompts[0];
  ck('prompt含「措施待补充」',p.indexOf('措施待补充')>=0);
  ck('prompt含知识库候选措施卡',p.indexOf('知识库同族候选措施卡')>=0);
  ck('候选卡含培训相关卡',/分层培训体系|SOP 纳入新人培训/.test(p));
  ck('候选卡不含硬套工时卡作为唯一选项',!/工序节拍实测/.test(p.split('【事项 19】')[1]||''));
 }
 const doc=D.getElementById('doc')||D.body;
 ck('报告写入AI建议动作',/AI建议动作/.test(doc.textContent));
 ck('报告标注大模型出处',doc.querySelectorAll('.srcTag.ai').length>0);
 console.log('\n通过 '+pass+' / 失败 '+fail);
 process.exit(fail?1:0);
})();
