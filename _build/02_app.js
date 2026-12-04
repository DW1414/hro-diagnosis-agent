/* ============================================================
   ops-diagnosis-agent  v2.0  应用引擎
   ① 四维子项审查 ② 100 分制评分 + K 折算 ③ 客户需求/痛点/亮点提取
   ④ 措施收敛 ⑤ 优先级排序 ⑥ 严格按走访报告模板渲染 ⑦ 管理员知识库后台
   ============================================================ */
(function(){
'use strict';

/* ---------------- 基础工具 ---------------- */
var $=function(id){return document.getElementById(id);};
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
function deep(o){return JSON.parse(JSON.stringify(o));}
function clone(o){return deep(o);}
function pad(n){return n<10?'0'+n:''+n;}
function ymd(d){var x=d?new Date(d):new Date();return x.getFullYear()+'-'+pad(x.getMonth()+1)+'-'+pad(x.getDate());}
function addDays(base,n){var d=base?new Date(base):new Date();d.setDate(d.getDate()+n);return ymd(d);}
function round1(n){return Math.round(n*10)/10;}
function uniq(a){var o={},r=[];a.forEach(function(x){if(!o[x]){o[x]=1;r.push(x);}});return r;}
/* 主人 2026-12-01 定：同一件事只说一次（速览/详细报告写作去重，《写作要求》§十三）
   归一化后比较句子主干；互相包含或关键短语重合即视为同一件事。 */
function normThing(s){
  return String(s==null?'':s)
    .replace(/^\[补充\]\s*/,'').replace(/^项目亮点[：:]\s*/,'')
    .replace(/^［成效］\s*/,'').replace(/^\[P[0-3]\]\s*/,'')
    .replace(/^\d+[\.、．]\s*/,'')
    .replace(/【[^】]*】/g,'').replace(/\[[^\]]*\]/g,'')
    .replace(/[，,。；;：:、\s\-—～~（）()「」『』“”"'！!？?]/g,'')
    .toLowerCase();
}
/* 主人 2026-12-03 定：同一模块内同义表述判为同一件事（如「客户还发来了表扬信」与
   「客户也发来了表扬信、给了书面认可和表彰」——核心事件相同、仅措辞不同）。
   这些短语是「一件事的唯一标识」，一方含另一方即合并；不跨事件误伤（如表彰 vs 投诉）。 */
var SAME_EVENT=[
  /表扬信|书面认可|书面表彰|获客户表彰|客户表彰/g,
  /零事故|全年无事故/g,
  /成册率\s*100%|制度成册/g,
  /获评优|评优展示|发表会获/g
];
function sameEvent(a,b){
  for(var i=0;i<SAME_EVENT.length;i++){
    var re=SAME_EVENT[i], ma=String(a).match(re), mb=String(b).match(re);
    if(ma&&mb) return true;
  }
  return false;
}
function sameThing(a,b){
  var x=normThing(a), y=normThing(b);
  if(!x||!y) return false;
  if(x===y) return true;
  if(x.length>=6&&y.length>=6&&(x.indexOf(y)>=0||y.indexOf(x)>=0)) return true;
  if(sameEvent(x,y)) return true;
  /* 最长公共子串：句子主干 / 关键数值短语重合也算同一件事 */
  var best=0, prev=[], cur=[], i, j;
  for(i=0;i<x.length;i++){
    cur=[];
    for(j=0;j<y.length;j++){
      if(x.charAt(i)===y.charAt(j)){ cur[j]=(prev[j-1]||0)+1; if(cur[j]>best) best=cur[j]; }
    }
    prev=cur;
  }
  return best>=Math.max(8,Math.floor(Math.min(x.length,y.length)*0.6));
}
/* 列表内去重：重复项合并到信息更完整的一条（「可放在一起说，但不要重复」） */
function dedupTexts(list){
  var out=[];
  (list||[]).forEach(function(t){
    var s=String(t==null?'':t); if(!s) return;
    var hit=-1;
    for(var i=0;i<out.length;i++){ if(sameThing(out[i],s)){ hit=i; break; } }
    if(hit<0){ out.push(s); return; }
    if(normThing(s).length>normThing(out[hit]).length) out[hit]=s;
  });
  return out;
}
/* 对象数组按 .t 去重（亮点候选）：保留原优先级/依据，只把更完整的表述合并进来 */
function dedupHl(list){
  var keep=[];
  (list||[]).forEach(function(h){
    var dup=null;
    keep.forEach(function(k){ if(!dup&&sameThing(k.t,h.t)) dup=k; });
    if(!dup){ keep.push(clone(h)); return; }
    if(normThing(h.t).length>normThing(dup.t).length) dup.t=String(h.t);
  });
  return keep;
}
function splitList(s){return String(s||'').split(/[、,，;；\n\r]+/).map(function(x){return x.trim();}).filter(Boolean);}
function inArr(a,b){for(var i=0;i<b.length;i++){if(a.indexOf(b[i])>=0)return b[i];}return null;}
function toast(m,ms){var t=$('toast');if(!t)return;t.textContent=m;t.classList.add('on');clearTimeout(t._h);t._h=setTimeout(function(){t.classList.remove('on');},ms||2200);}

/* ---------------- 知识库装载 ---------------- */
var KBKEY='opsdiag.kb.v2', LOGS='opsdiag.kb.log';
var KB=null, KBDirty=false;
function loadKB(){
  try{
    var s=localStorage.getItem(KBKEY);
    if(s){
      var o=JSON.parse(s);
      if(o&&o.meta&&o.score&&o.aspects){
        /* 旧版本知识库补齐新增节点（判定标准 / 独立评价项 / 覆盖度判定 / 布局 / 写作要求 / 管理员密钥） */
        var seed=window.__KB_SEED__||{};
        ['cover','layout','guide','rules','evals','files','mdState','hints'].forEach(function(k){ if(o[k]==null&&seed[k]!=null) o[k]=deep(seed[k]); });
        if(seed.cfg){ for(var c in seed.cfg){ if(o.cfg&&o.cfg[c]===undefined) o.cfg[c]=seed.cfg[c]; } }
        /* 布局迁移（2026-10-22）：覆盖度移出报告，满意度评价块入报告 */
        if(o.layout&&o.layout.report){
          o.layout.report=o.layout.report.filter(function(b){return b.id!=='secCover';});
          var hasEv=o.layout.report.some(function(b){return b.id==='secEval';});
          if(!hasEv){
            var evDef=(seed.layout&&seed.layout.report||[]).filter(function(b){return b.id==='secEval';})[0]||{id:'secEval',name:'模块二 · 满意度评价（客户 / 员工独立评价项）',on:true};
            var at=1; o.layout.report.splice(at,0,deep(evDef));
          }
        }
        return o;
      }
    }
  }catch(e){}
  return deep(window.__KB_SEED__);
}
function saveKB(silent){
  try{
    localStorage.setItem(KBKEY,JSON.stringify(KB));
    try{
      var lg=JSON.parse(localStorage.getItem(LOGS)||'[]');
      lg.unshift({t:ymd(),v:KB.meta.ver,n:(KB.log&&KB.log[0]&&KB.log[0].m)||'后台更新'});
      localStorage.setItem(LOGS,JSON.stringify(lg.slice(0,50)));
    }catch(e){}
    KBDirty=false; if(!silent) toast('知识库已保存到本机（v'+KB.meta.ver+'）');
    paintVer(); return true;
  }catch(e){ toast('保存失败：'+e.message); return false; }
}
/* ---------------- 管理员密钥：只存哈希，源码与导出文档均不出现明文 ----------------
   主人 2026-11-06 定（甲方案）：adminKey 不落明文。用同步 SHA-256（不依赖 crypto.subtle，
   file:// 与 jsdom 环境同样可用），32 位 FNV 只用于访问门禁，密钥校验用 SHA-256 更强。 */
function _rotr(x,n){ return ((x>>>n)|(x<<(32-n)))>>>0; }
function sha256hex(str){
  var K=[0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
         0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
         0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
         0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
         0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
         0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
         0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
         0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
  var H=[0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
  var bytes=[],i,c;
  for(i=0;i<str.length;i++){
    c=str.charCodeAt(i);
    if(c<0x80) bytes.push(c);
    else if(c<0x800) bytes.push(0xc0|(c>>6),0x80|(c&63));
    else if(c>=0xd800&&c<0xdc00&&i+1<str.length){
      var c2=str.charCodeAt(++i),cp=0x10000+((c-0xd800)<<10)+(c2-0xdc00);
      bytes.push(0xf0|(cp>>18),0x80|((cp>>12)&63),0x80|((cp>>6)&63),0x80|(cp&63));
    } else bytes.push(0xe0|(c>>12),0x80|((c>>6)&63),0x80|(c&63));
  }
  var len=bytes.length*8;
  bytes.push(0x80);
  while(bytes.length%64!==56) bytes.push(0);
  bytes.push(0,0,0,0,(len>>>24)&255,(len>>>16)&255,(len>>>8)&255,len&255);
  var w=new Array(64);
  for(var off=0;off<bytes.length;off+=64){
    for(i=0;i<16;i++) w[i]=((bytes[off+i*4]<<24)|(bytes[off+i*4+1]<<16)|(bytes[off+i*4+2]<<8)|bytes[off+i*4+3])>>>0;
    for(i=16;i<64;i++){
      var x=w[i-15],y=w[i-2];
      var s0=(_rotr(x,7)^_rotr(x,18)^(x>>>3))>>>0, s1=(_rotr(y,17)^_rotr(y,19)^(y>>>10))>>>0;
      w[i]=(w[i-16]+s0+w[i-7]+s1)>>>0;
    }
    var a=H[0],b=H[1],cc=H[2],d=H[3],e=H[4],f=H[5],g2=H[6],h=H[7];
    for(i=0;i<64;i++){
      var S1=(_rotr(e,6)^_rotr(e,11)^_rotr(e,25))>>>0, ch=((e&f)^((~e)&g2))>>>0;
      var t1=(h+S1+ch+K[i]+w[i])>>>0;
      var S0=(_rotr(a,2)^_rotr(a,13)^_rotr(a,22))>>>0, mj=((a&b)^(a&cc)^(b&cc))>>>0;
      var t2=(S0+mj)>>>0;
      h=g2;g2=f;f=e;e=(d+t1)>>>0;d=cc;cc=b;b=a;a=(t1+t2)>>>0;
    }
    H[0]=(H[0]+a)>>>0;H[1]=(H[1]+b)>>>0;H[2]=(H[2]+cc)>>>0;H[3]=(H[3]+d)>>>0;
    H[4]=(H[4]+e)>>>0;H[5]=(H[5]+f)>>>0;H[6]=(H[6]+g2)>>>0;H[7]=(H[7]+h)>>>0;
  }
  return H.map(function(v){ return ('00000000'+v.toString(16)).slice(-8); }).join('');
}
window.__sha256=sha256hex;
function akHash(s){ return sha256hex(String(s==null?'':s)); }
/* 旧版知识库里若存过明文 adminKey：明文一律作废并删除，密钥回落到种子哈希
   （避免把已泄露的外部口令继续当钥匙；主人 2026-11-06 确认按此处理） */
function akMigrate(){
  try{
    if(!KB||!KB.cfg) return;
    if(KB.cfg.adminKey!=null && String(KB.cfg.adminKey)!==''){
      if(!KB.cfg.adminKeyHash) KB.cfg.adminKeyHash=akHash(KB.cfg.adminKey);
      delete KB.cfg.adminKey; KBDirty=true;
    }
    if(KB.cfg.adminKeyHash!=null) KB.cfg.adminKeyHash=String(KB.cfg.adminKeyHash);
  }catch(e){}
}
/* 已退役的页面备注（主人 2026-11-06 定）：指标速填的括注与折叠标题重复，统一去掉
   已存过旧备注的浏览器启动时就地清理，避免只改种子对老用户不生效 */
var RETIRED_HINTS=['hintKpi'];
function retireHints(){
  try{
    if(!KB||!KB.hints||!Array.isArray(KB.hints.items)) return;
    var n=KB.hints.items.length;
    KB.hints.items=KB.hints.items.filter(function(x){ return x&&RETIRED_HINTS.indexOf(x.id)<0; });
    if(KB.hints.items.length!==n) KBDirty=true;
  }catch(e){}
}
function bumpVer(){
  var p=String(KB.meta.ver||'2.0.0').split('.');
  p[2]=(parseInt(p[2]||0,10)+1);
  KB.meta.ver=p.join('.');
  KB.meta.updated=ymd();
}
function paintVer(){
  var v=$('kbVer'); if(v) v.textContent='知识库 v'+(KB&&KB.meta.ver);
  try{
    var lg=JSON.parse(localStorage.getItem(LOGS)||'[]');
    if(lg.length&&KB){ /* history kept */ }
  }catch(e){}
}

/* ---------------- 索引 ---------------- */
var IDX={dims:{}, rows:{}, acts:[], kp:null};
function buildIndex(){
  IDX.dims={}; IDX.rows={};
  (KB.aspects||[]).forEach(function(a){
    (a.items||[]).forEach(function(it){ IDX.dims[it.code]={item:it,aspect:a}; });
  });
  (KB.score.rows||[]).forEach(function(r){ IDX.rows[r.id]=r; });
  IDX.acts=[];
  /* 措施卡来源优先级：知识库内 acts（MD 回写） > 旧版 ACT 常量 */
  if(KB.acts&&KB.acts.length){
    KB.acts.forEach(function(x){ if(x&&x.id&&x.act) IDX.acts.push({id:x.id,act:x.act}); });
  }else if(typeof ACT==='object'){
    for(var k in ACT){ var a=ACT[k]; IDX.acts.push({id:k,act:a}); }
  }
  IDX.kp=(KB.kp&&Object.keys(KB.kp).length)?KB.kp:((typeof KP==='object')?KP:null);
}
function dimsOf(aspect){
  var out=[];
  (KB.aspects||[]).forEach(function(a){ if(a.code===aspect) out=a.items||[]; });
  return out;
}
function aspectOf(code){
  var r=null;
  (KB.aspects||[]).forEach(function(a){ (a.items||[]).forEach(function(it){ if(it.code===code) r=a; }); });
  return r;
}
function tagShort(code){
  for(var i=0;i<KB.tags.length;i++) if(KB.tags[i].code===code) return KB.tags[i].short;
  return code;
}

/* ---------------- 文本处理 ---------------- */
var RE_SPLIT=/[\n\r。！？；;!?]+/;
function sentences(t){
  /* 主人 2026-12-02 裕龙案例定：粘贴的表格行（tab 分隔）转成自然顿号句——
     整行不再以原始 tab 文本进亮点池/概述引用；纯数字单元格（行序号「9」）剔除 */
  return String(t||'').split(RE_SPLIT).map(function(s){
    if(s.indexOf('\t')<0) return s.trim();
    return s.split('\t').map(function(c){return c.trim();}).filter(function(c){return c && !/^\d{1,2}$/.test(c);}).join('，');
  }).filter(function(s){return s.length>1;});
}
function listNums(s){
  var out=[],re=/(\d+(?:\.\d+)?)\s*(%|‰|分|万元|万|元|天|日|人|起|次|件|个|ppm|PPM)?/g,m;
  while((m=re.exec(String(s||'')))){ out.push({v:parseFloat(m[1]),unit:m[2]||'',pos:m.index,end:m.index+m[0].length}); }
  return out;
}
function inArr(a,b){for(var i=0;i<b.length;i++){if(a.indexOf(b[i])>=0)return b[i];}return null;}
function hasAny(s,arr){ return inArr(s,arr); }
/* 已闭环/已消除表述不作为负面判定（沿用 v1 RF_DONE 思路，避免误伤）
   主人 2026-12-02 裕龙案例定：补「否定词+修饰+投诉」模式——「改善为长期无质量投诉」
   里的「无质量投诉」中间隔了「质量」二字，旧规则只匹配「无投诉」导致漏网，
   客户满意度被误判「存在投诉」按最低档计分 */
var NEG_DONE=/未发生|零事故|零投诉|0事故|无事故|无投诉|已消除|已闭环|已整改|归零|降至\s*0|降到\s*0|已解决|历史曾|(?:无|未|零|杜绝)(?:质量|客户|重大|安全|有效|任何|一起|明显|较大)?(?:投诉|客诉|索赔|质量异议)/;
function isNeg(s){ if(NEG_DONE.test(s)) return null; return inArr(s,KB.extract.pain.neg); }
/* 解决「指标串台」：取紧贴指标名之后的第一个数
   2026-11-10 修两处：
   ① 相对位置/绝对位置混比 → 统一换算成绝对位置再比较；
   ② 宽泛 pattern 抢台 → pattern 按「具体→宽泛」排列，前一个取到值就不再让后面的宽泛词覆盖
      （否则「满意度」会在「员工满意度 87」被更靠前的「客户满意度 92」顶掉）。
   主人 2026-12-02 裕龙案例定，再加三道闸（根因：30 字符窗口跨行/跨段，抓到下一行表格值、
   小节标题序号「4.」「5.」、规则说明数字「占评分权重 10 分」）：
   ③ 窗口不跨行——遇到换行即截断，表格行内（tab）允许，跨行串台根除；
   ④ 跳过小节标题序号——数字后紧跟「.／、」且非小数（「4. 运营数据核校」）不算数据；
   ⑤ 跳过规则说明数字——数字前 12 字符含「权重/满分/分值」等，是判定说明不是实际数据。
   宁缺毋滥：抓不到 → 待确认，人工可补。返回 {v,unit}（调用方按期望单位取舍）。 */
function bindNumOk(T,abs,tokLen){
  var after=T.slice(abs+tokLen,abs+tokLen+4);
  if(/^\s*[.、．](?!\d)/.test(after)) return false;         /* 小节标题序号 */
  var pre=T.slice(Math.max(0,abs-12),abs);
  if(/权重|满分|分值|占评分|满分合计|目标|价位|门槛|底线|红线|要求/.test(pre)) return false; /* 规则说明/目标值/阈值数字 */
  return true;
}
function bindMetric(text,pats,opts){
  var T=String(text||''),found=null;
  var exclude=(opts&&opts.exclude)||[];
  (pats||[]).forEach(function(p){
    if(found) return;
    var best=null, i=T.indexOf(p);
    while(i>=0){
      var lineEnd=T.indexOf('\n',i); if(lineEnd<0) lineEnd=T.length;
      var seg=T.slice(i,Math.min(lineEnd,i+p.length+30));
      var nums=listNums(seg);
      var pick=null;
      var ai=seg.indexOf('实际');
      if(ai>=0){
        for(var j=0;j<nums.length;j++){ if(nums[j].pos>ai && bindNumOk(T,i+nums[j].pos,nums[j].end-nums[j].pos) && bindGapOk(T,i+p.length,i+nums[j].pos,exclude)){pick=nums[j];break;} }
      }
      if(!pick){
        for(var k=0;k<nums.length;k++){
          var n=nums[k];
          if(n.pos>=p.length && n.pos-p.length<26 && (n.unit==='%'||n.unit==='分'||n.unit==='') && bindNumOk(T,i+n.pos,n.end-n.pos) && bindGapOk(T,i+p.length,i+n.pos,exclude)){ pick=n; break; }
        }
      }
      if(pick && (!best || (pick.pos+i)<best.pos)) best={v:pick.v,unit:pick.unit,pos:pick.pos+i};
      i=T.indexOf(p,i+1);
    }
    if(best) found=best;
  });
  return found?{v:found.v,unit:found.unit}:null;
}
/* 主人 2026-12-02 裕龙案例定：间隔文字里若出现其他指标的抓取词，该数字属于别的指标，
   不许当前指标抢走（「员工满意度问卷需落地执行；业主方离职率 1.5%」的 1.5% 属离职率） */
function bindGapOk(T,gapStart,abs,exclude){
  if(!exclude||!exclude.length) return true;
  var gap=T.slice(gapStart,abs);
  for(var i=0;i<exclude.length;i++){ if(gap.indexOf(exclude[i])>=0) return false; }
  return true;
}
/* 共用指標抗串台：同名指标（如三条「推进计划达成率」）必须同时命中本方面上下文词才取值 */
function bindCtx(T,row,opts){
  var pats=row.pat||[];
  /* 2026-10-26 修复：MD 往返会把「上下文约束：—」解析成空数组 []，
     而种子里该字段是 undefined；两者语义同为「不做上下文限定」，必须走 bindMetric 全文取值，
     否则句子级过滤永远命中不了 → 指标取不到值（曾导致总分 55 掉到 18）。 */
  if(!row.ctx||!row.ctx.length) { var b0=bindMetric(T,pats,opts); return b0?b0.v:null; }
  var ss=sentences(T), scoped='';
  ss.forEach(function(s){
    if(inArr(s,pats) && inArr(s,row.ctx)) scoped+=s+'\n';
  });
  if(!scoped.trim()) return null;
  var b=bindMetric(scoped,pats,opts);
  return b?b.v:null;
}
/* 「系统 X%，实际 Y%」双值取值与展示（窗口同样不跨行，主人 2026-12-02 定） */
function bindDual(text,pats){
  var T=String(text||''), hit=null;
  (pats||[]).forEach(function(p){
    var i=T.indexOf(p);
    if(i>=0 && (!hit||i<hit)) hit=i;
  });
  if(hit==null) return null;
  var lineEnd=T.indexOf('\n',hit); if(lineEnd<0) lineEnd=T.length;
  var seg=T.slice(hit,Math.min(lineEnd,hit+40));
  var sm=seg.match(/系统[^\d]{0,3}([\d.]+)\s*%/), am=seg.match(/实际[^\d]{0,3}([\d.]+)\s*%/);
  if(sm&&am) return {sys:parseFloat(sm[1]),act:parseFloat(am[1]),v:parseFloat(am[1]),txt:'系统'+sm[1]+'%，实际'+am[1]+'%'};
  return null;
}

/* ---------------- 数值绑定统一入口（主人 2026-12-02 裕龙案例定） ----------------
   优先级：① full100 定性词（按指标名就近窗口判定，「电子签全覆盖」不再被标题序号抢先）
           ② 表格行按列绑定（Word/Excel 粘贴的「指标\t实际\t系统\t评价」四列表，
              只从实际/系统两列取数——评价列的离职率达标评语严禁取数）
           ③ 句内绑定（bindDual/bindCtx，窗口已不跨行）。
   宁缺毋滥：三层都抓不到 → 待确认，人工可补。 */
function unitOf(r){
  var t=String(r.target||'');
  return t.indexOf('%')>=0?'%':(t.indexOf('分')>=0?'分':null);
}
function cellNum(cell,exp){
  if(cell==null) return null;
  var nums=listNums(cell);
  for(var i=0;i<nums.length;i++){
    var n=nums[i];
    if(exp? n.unit===exp : (n.unit==='%'||n.unit==='分')) return n.v;
  }
  return null;
}
function grabTable(T,r){
  var exp=unitOf(r), strong=null, weak=null;
  /* 主人 2026-12-02 裕龙案例定：弱绑定（指标名出现在数据列）只认具体词，
     宽泛别名（如「满意度」⊂「员工满意度」）不允许在别的表格行里取数
     （否则「客户评价｜满意度 9 分」的 9 会被员工满意度行抢走）；行首列强绑定不受限 */
  var patsM=(r.pat||[]).filter(function(p){ return !(r.pat||[]).some(function(q){return q!==p&&q.length>p.length&&q.indexOf(p)>=0;}); });
  String(T||'').split('\n').forEach(function(line){
    if((line.match(/\t/g)||[]).length<1) return;
    var cells=line.split('\t').map(function(c){return c.trim();}).filter(Boolean);
    if(cells.length<2) return;
    var hit=-1;
    for(var ci=0;ci<cells.length;ci++){ if(hasAny(cells[ci],r.pat||[])){ hit=ci; break; } }
    if(hit<0) return;
    if(hit===0){
      /* 强绑定：指标名在行首列（真正的数据行），取「实际/系统」两列 */
      if(strong) return;
      var act=cellNum(cells[1],exp), sys=cells.length>2?cellNum(cells[2],exp):null;
      if(act!=null) strong={v:act,sys:sys,txt:'实际 '+act+(exp||'')+(sys!=null?('，系统 '+sys+(exp||'')):'')};
    }else{
      /* 弱绑定：指标名只出现在数据列（如待办表「提炼…内荐自招率 51%」），只认本列+具体词 */
      if(weak) return;
      if(!hasAny(cells[hit],patsM)) return;
      var w=cellNum(cells[hit],exp);
      if(w!=null) weak={v:w,sys:null,txt:'实际 '+w+(exp||'')+'（'+cells[hit].replace(/\s+/g,' ').slice(0,18)+'…）'};
    }
  });
  return strong||weak;
}
function qualFull100(T,r){
  var T2=String(T||''), pats=r.pat||[];
  for(var pi=0;pi<pats.length;pi++){
    var i=T2.indexOf(pats[pi]);
    while(i>=0){
      var w=T2.slice(i+pats[pi].length,i+pats[pi].length+10);
      /* 2026-12-03 主人批注：「未全覆盖」含「全覆盖」子串，否定必须前置，
         否则钉钉考勤/电子签未全覆盖被误抓成满分（集团底线红线漏判） */
      if(/未全覆盖|未覆盖/.test(w)) return {v:0,txt:'未全覆盖'};
      if(/未上线|纸质|手工台账/.test(w)) return {v:0,txt:'未使用 / 手工台账'};
      if(/全覆盖|100%覆盖|全部覆盖/.test(w)) return {v:100,txt:'全覆盖'};
      i=T2.indexOf(pats[pi],i+1);
    }
  }
  return null;
}
function extractVal(T,r){
  var T2=String(T||'');
  if(r.type==='full100'){
    var q=qualFull100(T2,r); if(q) return q;
  }
  if(!(r.pat&&r.pat.length)) return null;
  var t=grabTable(T2,r); if(t) return t;
  var d=bindDual(T2,r.pat); if(d) return {v:d.v,txt:d.txt};
  /* 跨指标排除：间隔文字里出现其他评分项的抓取词时，该数字不归本项 */
  var exclude=(typeof KB!=='undefined'&&KB.score&&KB.score.rows||[]).filter(function(x){return x.id!==r.id;})
    .reduce(function(a,x){ return a.concat(x.pat||[]); },[]);
  /* 句内绑定只用具体词；宽泛别名统一走 wideScopeBind 域限定（员工域句内的「满意度 92」归员工，
     客户评价行的「满意度 9」在域外不抢） */
  var patsM=(r.pat||[]).filter(function(p){ return !(r.pat||[]).some(function(q){return q!==p&&q.length>p.length&&q.indexOf(p)>=0;}); });
  var bv=bindCtx(T2,{pat:patsM,ctx:r.ctx},{exclude:exclude});
  if(bv!=null) return {v:bv};
  /* 主人 2026-12-02 定：宽泛别名域限定绑定——「员工关怀…满意度 92 分」在员工域句子里
     归员工满意度；「客户评价，满意度 9 分」在员工域句外，不抢（具体 pat 已先尝试且失败） */
  var wb=wideScopeBind(T2,r.pat,r.aspect,exclude);
  if(wb) return {v:wb.v,txt:'实际 '+wb.v+(unitOf(r)||'')};
  return null;
}
/* 宽泛别名（被同组更具体 pat 包含的短词）只在本维度域的句子里生效 */
function wideScopeBind(T2,pats,aspect,exclude){
  var wide=(pats||[]).filter(function(p){ return (pats||[]).some(function(q){ return q!==p&&q.length>p.length&&q.indexOf(p)>=0; }); });
  if(!wide.length||!AFF[aspect]) return null;
  var ss=sentences(T2).filter(function(s){ return hasAny(s,AFF[aspect]); });
  if(!ss.length) return null;
  return bindMetric(ss.join('\n'),wide,{exclude:exclude});
}

/* ---------------- 档位求值 ---------------- */
function evalRow(row,x){
  var t=row.type;
  if(t==='band'){
    /* 取「所有成立档位中的最高分」——兼容两类写法：
       互斥式（X＜90 / 90≤X＜100 / 100≤X）与累计式（X>80 / X>85 / X>90）均可正确取值 */
    var best=null, hit=false;
    for(var i=0;i<row.bands.length;i++){
      var b=row.bands[i]; if(!b.e) continue;
      var tf=false;
      try{ tf=!!Function('X','return ('+b.e+')')(x); }catch(e){ tf=false; }
      if(tf){ hit=true; var bv=(b.v==null?0:b.v); if(best==null||bv>best) best=bv; }
    }
    return hit?(best||0):0;
  }
  if(t==='ladder_up'){
    var L=row.ladder;
    if(x>=L.cap) return L.capScore;
    if(L.zero!=null && x===0) return L.zero;
    /* 2026-11-10 修：带起步线的阶梯（如推进计划达成率 base=55%，55% 起每 5% 得 1 分）
       原来直接用 floor(x/step) 没减 base，导致 55%~79% 一律顶到满分。 */
    var base=(L.base==null?0:Number(L.base)||0);
    var s = base>0 ? (Math.floor((x-base)/L.step)*L.per+L.per) : (Math.floor(x/L.step)*L.per);
    return Math.max(L.zero||0,Math.min(L.capScore,s));
  }
  if(t==='ladder_down'){
    var D=row.ladder;
    if(x>=D.zeroAt) return 0;
    if(x<D.capLow) return D.capScore;
    return Math.max(0,Math.min(D.capScore,Math.floor((D.zeroAt-x)/D.step)*D.per));
  }
  if(t==='full100'){ return x>=100?row.max:0; }
  if(t==='qual'||t==='qual3'){ return bandV(row,x); }
  return 0;
}
function bandV(row,lv){
  for(var i=0;i<row.bands.length;i++){ if(row.bands[i].e===String(lv)) return row.bands[i].v; }
  return row.bands.length?row.bands[row.bands.length-1].v:0;
}

/* ---------------- 流程日志 ---------------- */
var STEPS=[
 {k:'S1',n:'文本归一'},
 {k:'S2',n:'四维命中'},
 {k:'S3',n:'指标抽取'},
 {k:'S4',n:'信息提取'},
 {k:'S5',n:'评分赋分'},
 {k:'S6',n:'措施与排序'}
];
var pstate=[];
/* ---- 统一进度（2026-11-30 主人定）：六段条 / 进度环 / 三步条三套进度必须对应；
   规则 6 步映射 0–90%，AI 增强阶段 90→100% 且随 AI 实际阶段推进 ---- */
var PROG=-1;
/* 2026-12-01 主人批注「进度显示不合理，点击后直接是90%」：计算仍同步完成（R 立即可得，
   jsdom 同步读不破坏），显示层分步重放——S1–S6 逐段点亮、日志逐条落位、环平滑爬升。
   PMUTE=同步计算期静音（paintRail/pLog/pNow 只记录不上屏）；PBUF/NOWBUF=重放缓冲；
   RUNGEN=代际号（清空/重置即作废进行中的重放）；RUNBUSY=防重复点击 */
var PMUTE=false, PBUF=null, PB_STEP=-1, NOWBUF=[], RUNBUSY=false, RUNGEN=0;
/* AI 预判读（2026-12-02 主人定）：PREREAD=核验后的指认结果；PREREAD_NOTE=报告标注；
   PREREAD_MOCK=测试钩子（test_yulong D 组用，一次性消费） */
var PREREAD=null, PREREAD_NOTE='', PREREAD_MOCK=null;
function paintRail(cur){
  PB_STEP=cur;
  var pct=cur<=-1?0:(cur>=6?90:Math.round((cur+1)/7*100));
  if(PMUTE) return;             /* 同步计算阶段静音，动画阶段统一重放 */
  paintProgress(pct,cur);
}
function setAIProgress(done,total,label){
  /* AI 实际进度：done/total 阶段推进（0=起步 90%；100% 只在 aiDone(reportReady) 收尾） */
  var pct=90;
  if(done>0&&total>0) pct=90+Math.round(10*Math.min(1,done/total));
  if(pct>=100) pct=99;
  paintProgress(pct,6,label);
}
function paintProgress(pct,railCur,label){
  PROG=pct;
  /* 进度环 */
  var ring=$('pRing');
  if(ring){ var C=Math.round(2*Math.PI*26);
    ring.setAttribute('stroke-dasharray',(C*pct/100).toFixed(1)+' '+C);
    ring.classList.toggle('ai',pct>=90&&pct<100); }
  var pn=$('pPct'); if(pn) pn.textContent=pct+'%';
  var pt=$('pStepTxt');
  if(pt) pt.textContent=pct<=0?'待开始':(label||(pct>=100?'已完成 · 报告已生成':(pct>=90?'AI 增强分析中…':(railCur!=null&&railCur>=0&&railCur<6?('正在 '+STEPS[railCur].k+' '+STEPS[railCur].n):'分析中'))));
  /* 六段条 */
  var r=$('rail');
  if(r) r.innerHTML=STEPS.map(function(s,i){ return '<i class="'+(i<railCur?'done':(i===railCur?'act':''))+'"></i>'; }).join('');
  var rn=$('railNames');
  if(rn) rn.innerHTML=STEPS.map(function(s){return '<span>'+s.k+' '+s.n+'</span>';}).join('');
  /* 三步条：0 待开始 / 1 诊断中 / 2 AI 增强收尾（报告 chip act） / 3 完成 */
  var bar=$('stepBar');
  if(bar){ var ph=pct<=0?0:(pct>=100?3:(pct>=90?2:1));
    var ns=['录入','诊断','报告'],h='';
    ns.forEach(function(n,i){
      if(i) h+='<i class="stplink"></i>';
      h+='<span class="stp'+(i<ph?' done':(i===ph?' act':''))+'"><i>'+(i+1)+'</i>'+n+'</span>';
    });
    bar.innerHTML=h; }
}
function pLog(tag,txt,cls){
  pstate.push({tag:tag,txt:txt});
  if(PBUF){ PBUF.push({tag:tag,txt:txt,cls:cls,step:PB_STEP}); return; }  /* 重放缓冲：动画阶段逐条落位 */
  plogDom({tag:tag,txt:txt,cls:cls});
}
function plogDom(e){
  var w=$('plog'); if(!w) return;
  var el=document.createElement('div');
  el.className='pitem'+(e.cls?' '+e.cls:'');
  el.innerHTML='<span class="k">'+esc(e.tag)+'</span><span class="v">'+e.txt+'</span>';
  w.appendChild(el);
}
function pReset(){
  pstate=[]; var w=$('plog'); if(w) w.innerHTML='';
  var ia=$('idleArt'); if(ia) ia.style.display='none';
  paintRail(-1);
  treeMode(true);               /* 清空回到未诊断态：右侧恢复四大核心树状图 */
  RUNGEN++; RUNBUSY=false;      /* 清空/重置即作废进行中的进度重放并解除忙碌锁 */
}
function pNow(txt){
  if(PMUTE){ NOWBUF.push(txt); return; }   /* 同步计算阶段缓冲，动画阶段按步重放 */
  var n=$('jNow'); if(n) n.textContent=txt;
}
function setPill(txt){ var p=$('pillText'); if(p) p.textContent=txt; }

/* ---------------- KPI 面板 ---------------- */
var KPIV={};   // rowId -> {v:'', na:false, manual:false}
function kpiRows(){
  return (KB.score.rows||[]).filter(function(r){
    return (r.part==='P1') || (r.part==='P2'&&r.type!=='qual') || (r.part==='P3'&&r.type==='band');
  });
}
function renderKpi(){
  var box=$('kpiBox'); if(!box) return;
  var rows=kpiRows();
  box.innerHTML=rows.map(function(r){
    var st=KPIV[r.id]||{};
    var unit=(r.target||'').indexOf('%')>=0?'%':((r.target||'').indexOf('分')>=0?'分':'');
    return '<div class="row" data-rid="'+r.id+'">'
      +'<div class="nm" title="'+esc(r.hint||'')+'">'+esc((r.aspect?r.aspect+'·':'')+r.name)+'<span style="color:#8aa; font-size:11px"> 满分'+r.max+'</span></div>'
      +'<input data-k="v" value="'+esc(st.v==null?'':st.v)+'" placeholder="实际" />'
      +'<div style="font-size:12px;color:#8fd3d0;text-align:center" data-k="s">—</div>'
      +'<label class="na"><input type="checkbox" data-k="na" '+(st.na?'checked':'')+' />不适用</label>'
      +'</div>';
  }).join('');
  Array.prototype.forEach.call(box.querySelectorAll('.row'),function(row){
    var rid=row.getAttribute('data-rid');
    row.querySelector('[data-k=v]').addEventListener('input',function(){
      KPIV[rid]=KPIV[rid]||{}; KPIV[rid].v=this.value; KPIV[rid].manual=true;
      if(String(this.value).trim()!=='') KPIV[rid].na=false, row.querySelector('[data-k=na]').checked=false;
      try{
        var n=parseFloat(String(this.value).replace(/[^0-9.\-]/g,''));
        var rr=IDX.rows[rid];
        row.querySelector('[data-k=s]').textContent = isNaN(n)?'—':evalRow(rr,n);
      }catch(e){}
    });
    row.querySelector('[data-k=na]').addEventListener('change',function(){
      KPIV[rid]=KPIV[rid]||{}; KPIV[rid].na=this.checked;
      if(this.checked){ KPIV[rid].v=''; row.querySelector('[data-k=v]').value=''; }
      row.querySelector('[data-k=s]').textContent=this.checked?'N/A':'—';
      KPIDIRTY=true;   /* 2026-11-11 主人定：不自动重跑，等手动「补充信息并入重跑」 */
    });
  });
}
function grab(){
  var T=($('tx')?$('tx').value:'')+'\n'+($('tx2')?$('tx2').value:'');
  var n=0;
  kpiRows().forEach(function(r){
    if(KPIV[r.id]&&KPIV[r.id].manual) return;
    var res=extractVal(T,r);
    if(res&&res.v!=null){
      KPIV[r.id]=KPIV[r.id]||{};
      KPIV[r.id].v=String(res.v); KPIV[r.id].na=false; KPIV[r.id]._txt=res.txt||null;
      n++;
    }
  });
  renderKpi();
  toast(n?('抓取到 '+n+' 项数值，可人工修正'):'未从文本中抓到可用数值，可手工填写');
}

/* ---------------- AI 预判读 · 资格审查官（2026-12-02 主人定） ----------------
   AI 只指认、程序判分：每条 kpi 必须回原文逐字命中 ev 才采纳；维度句 / 痛点 / 亮点
   逐字核验。核验不过 → 丢弃回落正则链路（宁缺毋滥，防幻觉）。
   表格行引用经 sentences() 归一（tab→顿号）后也认，照顾语音/表格两类输入。 */
function preInT(T,s){
  s=String(s||'').trim();
  if(s.length<4) return false;
  return T.indexOf(s)>=0 || sentences(T).indexOf(s)>=0;
}
function verifyPreRead(obj,T){
  if(!obj||typeof obj!=='object') return null;
  var out={kpis:{},dims:{},pains:[],hls:[]}, nK=0,nD=0;
  var rows={}; (KB.score.rows||[]).forEach(function(r){ rows[r.id]=r; });
  (obj.kpis||[]).forEach(function(k){
    if(!k||!k.id||!rows[k.id]) return;
    var v=parseFloat(k.v);
    if(v==null||isNaN(v)) return;
    if(!preInT(T,k.ev)) return;
    out.kpis[k.id]={v:v,sys:(k.sys!=null&&!isNaN(parseFloat(k.sys)))?parseFloat(k.sys):null,ev:String(k.ev)};
    nK++;
  });
  var dimCodes={}; (KB.aspects||[]).forEach(function(a){ (a.items||[]).forEach(function(it){ dimCodes[it.code]=1; }); });
  (obj.dims||[]).forEach(function(d){
    if(!d||!d.code||!dimCodes[d.code]) return;
    var ss=(d.sents||[]).filter(function(s){ return preInT(T,s); });
    if(ss.length){ out.dims[d.code]={sents:ss}; nD++; }
  });
  (obj.pains||[]).forEach(function(p){ if(p&&preInT(T,p.t)) out.pains.push({t:p.t}); });
  (obj.hls||[]).forEach(function(h){ if(h&&preInT(T,h.t)) out.hls.push({t:h.t}); });
  var nP=out.pains.length, nH=out.hls.length;
  if(!nK&&!nD&&!nP&&!nH) return null;   /* 全部落空 → 整体回落纯程序链路 */
  out.stat={k:nK,d:nD,p:nP,h:nH};
  return out;
}

/* ---------------- Step 2：四维子项命中 ---------------- */
var POSMK=['成册','可追溯','留痕','100%','全覆盖','闭环','达标','表彰','验收','标准化','制度完善','体系完整','获奖','被采纳','借鉴','稽核通过','已量化','台账完整','0事故','零事故','零投诉','日报','周报'];
var MECMK=['建立','成立','已','有','开展','实施','每周','每日','每月','机制','制度','台账','记录','流程','管控','面试','辅导','月度','季度','上线','导入'];
function analyzeDims(T){
  var ss=sentences(T), neg=KB.extract.pain.neg, out={}, present=[];
  (KB.aspects||[]).forEach(function(a){
    (a.items||[]).forEach(function(it){
      var kws=it.kw||[], sents=[], pos=0, mec=0, ng=0, kwHit=[];
      ss.forEach(function(s){
        var hit=false,hk=null;
        for(var i=0;i<kws.length;i++){ if(s.indexOf(kws[i])>=0){hit=true;hk=kws[i];break;} }
        if(!hit) return;
        sents.push(s); kwHit.push(hk);
        if(hasAny(s,POSMK)) pos++;
        else if(hasAny(s,MECMK)) mec++;
        if(isNeg(s)) ng++;
      });
      var lv=0;
      if(sents.length){ lv = pos>0?3 : (mec>0?2 : 1); }
      out[it.code]={code:it.code,name:it.name,aspect:a.code,aspectName:a.name,
        reviews:it.reviews,signals:it.signals,tags:it.tags||[],families:it.families||[],
        hits:sents.length,pos:pos,mec:mec,neg:ng,lv:lv,sents:sents,kw:uniq(kwHit)};
      if(sents.length) present.push(it.code);
    });
  });
  /* 主人 2026-12-02 定：AI 预判读指认的子项原句并入（已过 verifyPreRead 逐字核验），
     重算 pos/mec/neg/lv——长间隔、口语化、表格串行等正则抓不到归因的，由 AI 补齐 */
  if(PREREAD && PREREAD.dims){
    (KB.aspects||[]).forEach(function(a){
      (a.items||[]).forEach(function(it){
        var ai=PREREAD.dims[it.code];
        if(!ai||!ai.sents||!ai.sents.length) return;
        var o=out[it.code]; if(!o) return;
        var was=o.hits;
        ai.sents.forEach(function(s){
          if(o.sents.indexOf(s)>=0) return;
          o.sents.push(s);
          if(hasAny(s,POSMK)) o.pos++;
          else if(hasAny(s,MECMK)) o.mec++;
          if(isNeg(s)) o.neg++;
        });
        o.hits=o.sents.length;
        if(o.hits&&!was) present.push(it.code);
        o.lv = o.hits ? (o.pos>0?3:(o.mec>0?2:1)) : 0;
      });
    });
  }
  return {map:out,present:present};
}

/* ---------------- Step 2.5：判定标准A（五维 + 红灯 + 结论） ----------------
   来源：01_RULE_问题识别与方法匹配判定标准.md v1.1。五维各 0–3 分、满分 15；
   结论：≥12 且 D3≥2 且无红灯且证据≥2 → 亮点；≤8 或命中红灯 → 不足；其余 → 待确认。
   注：这里的分数是「按文本证据估算」，用于定性并驱动措施族选择；不等于走访评分表的分值。 */
var NUMRE=/\d+(\.\d+)?\s*(%|％|个点|人|件|万元|元|万|小时|分钟|天|次|条|台|月|年)/;
function judge(it,sents){
  var txt=Array.isArray(sents)?sents.join('。'):String(sents||'');
  var R=KB.rules||{}, dims={};
  (R.fiveDims||[]).forEach(function(d){
    var hits=[];
    (d.signals||[]).forEach(function(w){ if(w&&txt.indexOf(w)>=0) hits.push(w); });
    var sc;
    if(d.code==='D1'){
      /* 覆盖率用「审查要点被文本覆盖的比例」估，比关键词计数更贴近原义 */
      var rv=(it&&it.reviews)||[], cov=0;
      rv.forEach(function(r){
        var seg=String(r).split(/[\/、,，;；\s]+/).filter(function(x){return x.length>=2;});
        for(var i=0;i<seg.length;i++){ if(txt.indexOf(seg[i])>=0){cov++;break;} }
      });
      if(rv.length){ var rt=cov/rv.length; sc = rt>=0.9?3:(rt>=0.5?2:(cov>0?1:0)); }
      else { sc = hits.length>=3?3:(hits.length===2?2:(hits.length?1:0)); }
    }else if(d.code==='D3'){
      sc = NUMRE.test(txt) ? (hits.length>=2?3:2) : (hits.length>=2?2:(hits.length?1:0));
    }else{
      sc = hits.length>=3?3:(hits.length===2?2:(hits.length?1:0));
    }
    dims[d.code]={sc:sc,hits:hits.slice(0,4)};
  });
  var total=0; for(var k in dims) total+=dims[k].sc;
  /* 红灯扫描：命中即否决；已闭环/已整改的句子不算（isNeg 识别「已完成/已闭环」类表述） */
  var rf=[];
  (R.redFlags||[]).forEach(function(f){
    (f.signals||[]).forEach(function(w){
      if(!w||txt.indexOf(w)<0) return;
      var ss=txt.split(/[。；;\n]/), bad=false;
      for(var i=0;i<ss.length;i++){ if(ss[i].indexOf(w)>=0 && !isNeg(ss[i])){ bad=true; break; } }
      if(bad && rf.indexOf(f.code)<0) rf.push(f.code);
    });
  });
  var ev=Array.isArray(sents)?sents.filter(Boolean).length:0;
  var V=R.verdict||{}, verdict='pending';
  if(rf.length) verdict='problem';
  else if(total>=(V.highlight&&V.highlight.min||12) && dims.D3.sc>=(V.highlight&&V.highlight.d3||2) && ev>=(V.highlight&&V.highlight.ev||2)) verdict='highlight';
  else if(total<=(V.problem&&V.problem.max||8)) verdict='problem';
  /* 置信度护栏：证据太少一律降级待确认 */
  var conf=Math.max(0.3,Math.min(0.95,0.45+0.08*ev+0.015*total));
  if(conf<0.60) verdict='pending';
  var weak=[];
  ['D1','D2','D3','D4','D5'].forEach(function(c){ if(dims[c]&&dims[c].sc<=1) weak.push(c); });
  weak.sort(function(a,b){return dims[a].sc-dims[b].sc;});
  return {D:dims,total:total,rf:rf,ev:ev,verdict:verdict,weak:weak,conf:Math.round(conf*100)/100};
}
/* 弱维 / 红灯 → 方法族 → 措施卡ID 池（判定标准A §5.3 优先序） */
function methodsFor(jd){
  var R=KB.rules||{}, mb=(R.methods&&R.methods.pb)||[], out=[], human=false;
  function add(code){ if(out.indexOf(code)<0) out.push(code); }
  function famOf(code){ for(var i=0;i<mb.length;i++){ if(mb[i].code===code) return mb[i]; } return null; }
  /* 1) 红灯优先 */
  var rfFams=[];
  var has=function(list){ for(var i=0;i<list.length;i++){ if(jd.rf.indexOf(list[i])>=0) return true; } return false; };
  if(has(['RF-01','RF-04','RF-05'])){ add('M-POK'); add('M-RCA'); rfFams=['M-POK','M-RCA']; }
  if(has(['RF-02','RF-08'])){ add('M-RSK'); add('M-POK'); rfFams=rfFams.concat(['M-RSK','M-POK']); }
  if(has(['RF-07'])){ add('M-DAT'); add('M-STD'); rfFams=rfFams.concat(['M-DAT','M-STD']); }
  if(has(['RF-09'])) human=true;
  /* 2) 弱维（严格按判定标准A §5.3 的优先序，不按方法卡自带的 dims 扩展，避免全库落到同一张卡） */
  var order=[['D1',['M-SOP']],['D4',['M-DAT','M-STD']],['D5',['M-DAT','M-STD']],['D2',['M-TRN','M-AUD']],['D3',['M-RCA','M-IE']]];
  order.forEach(function(p){
    if(jd.weak.indexOf(p[0])<0) return;
    p[1].forEach(add);
  });
  var byFamily={}, acts=[];
  out.forEach(function(c){
    var m=famOf(c)||(R.methods&&R.methods.hl||[]).filter(function(x){return x.code===c;})[0];
    byFamily[c]=(m&&m.acts)?m.acts.slice():[];
    byFamily[c].forEach(function(a){ if(acts.indexOf(a)<0) acts.push(a); });
  });
  return {codes:out,byFamily:byFamily,acts:acts,rfFams:rfFams,human:human};
}
function pickActIds(ids,s,fams){
  if(!ids||!ids.length) return null;
  var pool=IDX.acts.filter(function(x){return ids.indexOf(x.id)>=0;});
  if(!pool.length) return null;
  /* 同分时优先子项自身措施族（保证措施与本子项语义一致），再按卡号稳定排序 */
  pool=pool.slice().sort(function(a,b){
    var ia=fams?fams.indexOf(a.act.f):-1, ib=fams?fams.indexOf(b.act.f):-1;
    if(ia<0) ia=99; if(ib<0) ib=99;
    return (ia-ib)||(a.id<b.id?-1:1);
  });
  var best=pool[0],bs=-1;
  pool.forEach(function(x){
    var sc=0;
    String(x.act.tr||'').split(/[、,，;；\s]+/).forEach(function(w){ if(w.length>1 && s.indexOf(w)>=0) sc+=2; });
    if(fams&&fams.indexOf(x.act.f)>=0) sc+=1;
    if(sc>bs){bs=sc;best=x;}
  });
  return {act:best,score:bs};
}

/* ---------------- Step 3/5：评分 ---------------- */
function aspectLevel(aspect,dmap){
  var ds=dimsOf(aspect).filter(function(d){return d.code!=='E1'&&d.code!=='E2';});
  var tot=0,sum=0,hitn=0,posn=0;
  ds.forEach(function(d){ var m=dmap[d.code]; tot+=3; sum+=(m?m.lv:0); if(m&&m.hits){hitn++; if(m.pos>0)posn++;} });
  if(hitn===0) return {lv:0,ratio:0,hitn:hitn,posn:posn,tot:ds.length};
  var ratio=sum/tot;
  var lv = ratio>=0.55?3 : (ratio>=0.28?2 : 1);
  return {lv:lv,ratio:ratio,hitn:hitn,posn:posn,tot:ds.length};
}
function buildScore(T,dmap){
  var rowsOut=[], parts={P1:0,P2:0,P3:0,P4:0}, naSum=0, pend=[];
  (KB.score.rows||[]).forEach(function(r){
    var st=KPIV[r.id]||{}, got=null, state='TBD', actual='', sugg='', lv=null, basis=r.bands.map(function(b){return b.d;});
    var srcAuto='';
    if(r.part==='P4'){
      // 加分项由亮点驱动，见 R.hlBonus
      rowsOut.push({row:r,got:0,state:'BONUS',actual:'',sugg:'',src:''});
      return;
    }
    if(r.type==='qual'){
      var A=aspectLevel(r.aspect,dmap);
      lv=A.lv;
      if(lv===0){ state='TBD'; got=0; actual='未提及'; sugg='本次输入未涉及「'+r.aspect+'」方面，建议补充现场查验描述'; }
      else{
        state='OK'; got=bandV(r,lv);
        var names=dimsOf(r.aspect).filter(function(d){return dmap[d.code]&&dmap[d.code].hits;}).map(function(d){return d.name;});
        actual=(lv===3?'体系成熟，':(lv===2?'基本无盲区，':'存在明显盲区，'))+(names.slice(0,4).join('、')||'—');
        srcAuto='（'+r.aspect+' 方面 '+A.hitn+'/'+A.tot+' 子项有描述，其中 '+A.posn+' 项有正向记录）';
        if(lv<3) sugg=r.aspect+' 方面 '+(A.tot-A.hitn)+' 个子项未涉及，建议补充后复核';
      }
      rowsOut.push({row:r,got:got,state:state,actual:actual,sugg:sugg,src:srcAuto,lv:lv});
      return;
    }
    if(r.type==='sat3'){
      /* 主人 2026-12-02 裕龙案例定：
         ① 投诉判定先过否定/闭环检查——「改善为长期无质量投诉」不再误判为存在投诉（NEG_DONE 扩展）；
         ② 满意度只在客户域句子里取值（客户满意度/客户评价/客户侧），不再全文乱抓；
         ③ 10 分制自动归一（9 分→90），归一后仍按档位定义严格判定（90 不满足「>90」）。 */
      var honor=/表彰|表扬信|奖状|奖杯/.test(T);
      var comp=sentences(T).some(function(s){ return /投诉|客诉|索赔|异常升级/.test(s) && !NEG_DONE.test(s); });
      var cs=null, csNote='';
      (function(){
        var ss=sentences(T).filter(function(s){ return /客户满意度|客户评价|客户侧/.test(s) || (/客户/.test(s)&&/满意度/.test(s)); });
        var b=bindMetric(ss.join('\n'),['客户满意度','客户评价','满意度评分','满意度']);
        if(!b && !ss.length) b=bindMetric(T,['客户满意度','满意度评分']);
        var v=b?b.v:null, aiSat=false;
        if(v==null && PREREAD && PREREAD.kpis && PREREAD.kpis[r.id]!=null){
          /* 主人 2026-12-02 定：取数优先级 人工录入 > AI 预判读 > 文本抓取 */
          v=PREREAD.kpis[r.id].v; aiSat=true;
        }
        if(v!=null&&v>0&&v<=10){ v=v*10; csNote='（10 分制归一'+(aiSat?'·AI 预判读':'')+'）'; }
        else if(aiSat){ csNote='（AI 预判读）'; }
        cs=v;
      })();
      if(honor && cs!=null && cs>90){
        got=bandV(r,3); state='OK'; actual='满意度'+cs+csNote+'，且获客户表彰'; srcAuto='（文本抓取：表彰 + 满意度评分）';
      }else if(!comp && cs!=null && cs>90){
        got=bandV(r,2); state='OK'; actual='无投诉/升级，满意度评分 '+cs+csNote; srcAuto='（文本抓取）';
      }else if(!comp && (honor||cs!=null)){
        got=bandV(r,1); state='OK'; actual='当年无客户投诉、异常升级等问题'; srcAuto='（文本抓取）';
        sugg='满意度评分未达 >90 档（当前 '+(cs!=null?cs+csNote:'未取得')+'），建议取得客户书面评价佐证';
      }else if(comp){
        got=bandV(r,1); state='OK'; actual='当期存在客户投诉/异常升级，按最低档计分'; srcAuto='（文本抓取）';
        sugg='存在投诉/索赔记录，需先闭环并取得客户复评后再议能否上调档位';
      }else{
        got=0; state='TBD'; actual='无客户评价依据'; sugg='缺客户满意度评分与投诉记录，建议补充客户书面评价';
      }
      rowsOut.push({row:r,got:got,state:state,actual:actual,sugg:sugg,src:srcAuto});
      return;
    }
    var manual=(st.v!=null&&String(st.v).trim()!=='');
    var v=manual?parseFloat(String(st.v).replace(/[^0-9.\-]/g,'')):null;
    if(st._txt) actual=st._txt;
    var aiHit=false;
    if(!manual && PREREAD && PREREAD.kpis && PREREAD.kpis[r.id]!=null){
      /* 主人 2026-12-02 定：取数优先级 人工录入 > AI 预判读 > 表格行按列绑定 > 句内正则。
         PREREAD.kpis 已过 verifyPreRead 逐字核验（evidence 回原文命中才收） */
      var ai=PREREAD.kpis[r.id];
      v=ai.v; aiHit=true;
      actual='实际 '+ai.v+(ai.sys!=null?('，系统 '+ai.sys):'');
    }
    if(!manual && !aiHit){
      /* 主人 2026-12-02 裕龙案例定：与 grab() 共用 extractVal 统一入口
        （表格行按列绑定 → 句内绑定不跨行 → full100 定性词优先），抓不到 → 待确认 */
      var res=extractVal(T,r);
      if(res&&res.v!=null&&!isNaN(res.v)){ v=res.v; actual=res.txt||res.v; }
    }
    if(st.na){ state='NA'; got=0; actual=actual||'——'; naSum+=r.max; }
    else if(v!=null&&!isNaN(v)){
      state='OK'; got=evalRow(r,v);
      if(!actual) actual=v+(r.part==='P1'&&String(r.target).indexOf('%')>=0?'%':'');
    }else{
      state='TBD'; got=0; actual='无量化数据';
      sugg='缺「'+r.name+(r.part==='P2'?('（'+(aspectNameOf(r.aspect)||r.aspect)+'）'):'')+'」依据数据，建议补充系统口径与实际口径两个数值';
      pend.push({n:r.name+(r.part==='P2'&&r.name==='推进计划达成率'?('（'+(aspectNameOf(r.aspect)||r.aspect)+'方面）'):''), id:r.id});
    }
    rowsOut.push({row:r,got:got,state:state,actual:actual,sugg:sugg,src:(st.manual?'（人工录入）':(aiHit?'（AI 预判读）':'（文本抓取）')),v:v});
  });
  // Part 汇总
  rowsOut.forEach(function(o){
    if(o.state==='BONUS') return;
    if(o.row.part==='P4') return;
    parts[o.row.part]+=(o.got||0);
  });
  return {rows:rowsOut,parts:parts,naSum:naSum,pend:pend};
}

/* ---------------- Step 4：信息提取 ---------------- */
/* 亮点门槛（02 册 §5.2）：证据 ≥2 条可观测线索 → 亮点；1 条 → 阶段性成效；0 条 → 待确认。
   抽成顶层函数：AI 预判读并入的亮点候选走同一把尺子（2026-12-02 主人定） */
var HONOR=['表彰','表扬信','奖状','奖杯','获奖','获客户'],
    ADOPT=['借鉴','推广','复制','已在','上线','采纳'],
    SUSL=['每周','每日','常态化','固化','持续','稳定运行','机制化','定期','月度','连续'],
    SHOWL=['看板','案例','成册','展示','墙','报表','标准化','制度','宣传'];
function gateHl(h){
  var ev=0, why=[];
  if(h.num){ ev++; why.push('有量化结果'); }
  if(h.sus){ ev++; why.push('有持续机制'); }
  if(h.show){ ev++; why.push('可对外展示'); }
  if(hasAny(h.t,HONOR)){ ev+=2; why.push('获客户表彰'); }
  if(hasAny(h.t,ADOPT)){ ev++; why.push('可被复制/采纳'); }
  h.gate=ev; h.why=why;
  h.level = ev>=2 ? '亮点' : (ev===1 ? '阶段性成效' : '待确认');
  return h;
}
/* 主人 2026-12-02 定：速览卡亮点 TOP 按「主题优先档」排序（不再只看 gate 线索数）
   1 客户表彰 > 2 改善/管理提升 > 3 特色活动/关怀 > 4 领先指标 > 5 创新/标杆 > 6 未归类
   第 4 档内部再按指标优先度：利润达成率 > 招聘费占比 > 离职率 > 内荐自招率 */
var HL_TIER_PAT={
  honor:['表彰','表扬信','表扬','奖状','奖杯','获奖','获客户','锦旗','客户好评','客户认可','书面好评'],
  improve:['改善','提升','优化','降低','下降','提效','增效','减员','降本','突破','闭环','标准化','SOP','精益','管理提升','专项治理','改造','革新','规范'],
  care:['关怀','员工活动','团建','生日','慰问','帮扶','文体','暖心','工会','关爱','送温暖','活动'],
  mProfit:['利润达成率','利润达成','累计利润','利润'],
  mFee:['招聘费占比','招聘费用占比','招聘成本占比','招聘费率'],
  mTurn:['离职率','流失率','系统离职率'],
  mInner:['内荐自招率','内荐','自招','内推'],
  innov:['创新','首创','标杆','领先','借鉴','推广','复制','自动化','数字化','上线','专利']
};
/* 主人 2026-12-02 定：改善类亮点必须「达优秀」才算亮点（知识库 01 卷 D3 有效性第4档
   「指标达标且有量化收益」+ 量化参考线：线体平衡率>90%、5S≥98%、FPY≥99%、改善闭环率100%、
   提案人均≥4.6、多能工≥60% 等）。只写「提升/改善」无数字、或仅达标未优秀的降为阶段性成效，
   不进亮点 TOP。仅作用于改善类（档2），表彰/指标/关怀/创新不受此限。 */
var EXC_LINE=[
  {k:'线体平衡率',v:90,op:'>'},{k:'平衡率',v:90,op:'>'},
  {k:'5S',v:98,op:'>='},{k:'FPY',v:99,op:'>='},{k:'改善闭环率',v:100,op:'>='},
  {k:'提案',v:4.6,op:'>='},{k:'多能工',v:60,op:'>='},{k:'OTD',v:99.5,op:'>='},
  {k:'巡检覆盖',v:100,op:'>='},{k:'离职率',v:8,op:'<'},{k:'内荐自招率',v:60,op:'>='},
  {k:'招聘费',v:20,op:'<'},{k:'利润达成率',v:120,op:'>='}
];
var EXC_GAIN=['节约','节省','省约','省下','省','减员','增效','降本','收益','提升','提高','下降','降低','达成','超额','突破','个点','万元','元/','%'];
function improveIsExcellent(s){
  s=String(s||'');
  /* 结果型优秀：零事故/零投诉/全覆盖等硬成果自带优秀属性，无需数字单位 */
  if(hasAny(s,['零事故','0事故','零投诉','零伤亡','无事故','全覆盖','100%覆盖','满分','零缺陷','零返工'])) return true;
  var ns=listNums(s);
  if(!ns.length) return false;                       // 无量化 → 不算优秀
  var lineHit=false;
  for(var i=0;i<EXC_LINE.length;i++){
    var L=EXC_LINE[i];
    if(s.indexOf(L.k)<0) continue;
    lineHit=true;
    /* 取最有利的数字：改善句常有「从X提升到Y」两个值，判定看结果值（最大/最小按方向） */
    var vs=ns.map(function(n){return n.v;});
    var v=L.op==='<' ? Math.min.apply(null,vs) : Math.max.apply(null,vs);
    if(L.op==='>'  && v>L.v) return true;
    if(L.op==='>=' && v>=L.v) return true;
    if(L.op==='<'  && v<L.v) return true;
  }
  if(lineHit) return false;  /* 命中标杆线但未达线 → 明确不优秀，不再走收益兜底 */
  /* 未命中具体标杆线：要求「量化收益」——数字带 %|万元|元|点 等收益单位，
     且搭配收益词（省/节约/减员/增效/提升…），如「每周省约8000元」「效率提升30个点」。
     不再要求首个数字≥10：改善句常先出现「4-5车」等过程数，收益值在其后。 */
  var gainNum=ns.some(function(n){ return /%|‰|万元|万|元|点/.test(n.unit); });
  var reached=hasAny(s,['达标','达成','100%','全覆盖','超额','满分','优秀','标杆','领先']);
  return !!(gainNum && (reached || hasAny(s,EXC_GAIN)));
}
/* 主人 2026-12-02 定：档2 改善未达优秀线 / 档4 指标未达画像线 → 降为阶段性成效
   （不进亮点 TOP/优势栏/Part.4 加分）；表彰/关怀/创新档不受限 */
function applyExcellentGate(h){
  if(!h) return h;
  var t=hlTopicRank(h.t).tier;
  if((t===2 || t===4) && !improveIsExcellent(h.t)){
    h.level='阶段性成效';
    h.why=(h.why||[]).concat([t===4?'指标未达画像线':'改善未达优秀线']);
    h.gate=Math.min(h.gate,1);
  }
  return h;
}
function hlTopicRank(t){
  var s=String(t||'');
  /* 判断顺序：表彰 > 指标 > 关怀 > 改善 > 创新。
     具体指标名优先于通用改善动词——「内荐自招率提升至55%」应归指标档(4-3)，
     不能被「提升」抢进改善档(2)；返回 tier 仍按主人给的展示优先级编号。 */
  if(hasAny(s,HL_TIER_PAT.honor)) return {tier:1,sub:0};
  if(hasAny(s,HL_TIER_PAT.mProfit)) return {tier:4,sub:0};
  if(hasAny(s,HL_TIER_PAT.mFee)) return {tier:4,sub:1};
  if(hasAny(s,HL_TIER_PAT.mTurn)) return {tier:4,sub:2};
  if(hasAny(s,HL_TIER_PAT.mInner)) return {tier:4,sub:3};
  if(hasAny(s,HL_TIER_PAT.care)) return {tier:3,sub:0};
  if(hasAny(s,HL_TIER_PAT.improve)) return {tier:2,sub:0};
  if(hasAny(s,HL_TIER_PAT.innov)) return {tier:5,sub:0};
  return {tier:6,sub:0};
}
/* 经营背景叙述判定：讲成本上涨/需求变动/奖金支出/经营承压的来龙去脉，
   不是可提炼的「亮点」或「问题」，只是背景——不进亮点TOP/优势栏（主人 2026-12-03 定）。 */
function isBkg(s){
  var t=String(s||'');
  var lead=/甲方需求变动|需求变动(挺|比较)?频繁|招聘返费涨|返费上升|返费上涨|年终奖提高|奖金这块支出|奖金支出也多|头两个月.*承压|经营承压/.test(t);
  if(!lead) return false;
  /* 真亮点里若同时含明确成果信号（达标/获评优/零事故/表彰），仍算亮点不算背景 */
  if(/达标|获评优|零事故|表彰|表扬信|成册率\s*100%|达成率\s*\d+%/.test(t) && !/承压|扭过来|支出多/.test(t)) return false;
  return true;
}
/* 表格行标题不是亮点：如「改善案例素材提供」只是待办项标签，不得进优势栏/概述（主人 2026-12-03 截图批注） */
function isTableLabel(s){
  var t=String(s||'').trim();
  return /^(改善案例素材提供|合规亮点整理|员工满意度问卷|客户评分呈现方式|走访报告与评分核对)(?:[，,。].*)?$/.test(t);
}
function extractInfo(T,tx2){
  var needPats=KB.extract.need.pat, neg=KB.extract.pain.neg, pos=KB.extract.hl.pos;
  var ss=sentences(T), s2=sentences(tx2||'');
  var needs=[],pains=[],hls=[];
  ss.concat(s2.map(function(s){return '[补充] '+s;})).forEach(function(s){
    if(hasAny(s,needPats)) needs.push({t:s,src:s.indexOf('[补充]')===0?'项目经理补充':'走访口述'});
  });
  ss.concat(s2.map(function(s){return '[补充] '+s;})).forEach(function(s){
    var isSup=s.indexOf('[补充]')===0;
    if(isTableLabel(s)) return;
    var n=listNums(s);
    var nk=isNeg(s), pk=hasAny(s,pos);
    var isNeed=hasAny(s,needPats);
    if(nk){
      pains.push({t:s,neg:nk,src:isSup?'项目经理补充':'走访口述'});
    }else if(pk && !isNeed){
      // 客户需求/要求句不属于「已有成果」，不进亮点候选
      /* 主人 2026-12-03 定：经营背景叙述（甲方需求变动/返费涨价/奖金支出/经营承压等）
         既不是亮点也不是问题，只是成本背景——打标 bg，不进亮点TOP/优势栏，仍在数据层保留 */
      hls.push({t:s,pos:pk,num:n.length?n[0]:null,
        bg:isBkg(s),
        sus:!!hasAny(s,SUSL),show:!!hasAny(s,SHOWL),src:isSup?'项目经理补充':'走访口述'});
    }
  });
  hls.forEach(function(h){ gateHl(h); applyExcellentGate(h); });
  return {needs:needs,pains:pains,hls:hls};
}

/* ---------------- Step 6：痛点归类 + 措施收敛 + 优先级 ---------------- */
/* 主人 2026-12-02 裕龙案例定：证据归属按维度域亲和加分——命中数相同（并列）时，
   句子里含哪个域的信号词（客户/员工/现场/系统），事项就归哪个域，
   不再按知识库先后顺序默认排前（「客户评价 满意度 9 分」曾错归员工满意度不足） */
var AFF={A:['现场','车间','产线','库区','库房'],B:['员工','人员','团队','宿舍'],
         C:['客户','招聘','渠道','供应商'],D:['系统','钉钉','IT','数据']};
function mapDim(s){
  var best=null,bn=-1;
  (KB.aspects||[]).forEach(function(a){
    (a.items||[]).forEach(function(it){
      var n=0; (it.kw||[]).forEach(function(k){ if(s.indexOf(k)>=0) n++; });
      if(!n) return;
      var sc=n*10 + (hasAny(s,AFF[a.code]||[])?2:0);
      if(sc>bn){bn=sc;best={it:it,a:a};}
    });
  });
  return best;
}
function pickAct(fams,s){
  var pool=IDX.acts.filter(function(x){return fams.indexOf(x.act.f)>=0;});
  if(!pool.length) return null;
  var best=pool[0],bs=-1;
  pool.forEach(function(x){
    var sc=0;
    var tr=String(x.act.tr||'');
    // 触发词按「、/，/ 」切分后与句子比对
    tr.split(/[、,，;；\s]+/).forEach(function(w){
      if(w.length>1 && s.indexOf(w)>=0) sc+=2;
    });
    if(s.indexOf(x.act.f)>=0) sc+=1;
    if(sc>bs){bs=sc;best=x;}
  });
  return {act:best,score:bs};
}
function stars(s){
  var st=KB.priority.stars;
  for(var i=5;i>=1;i--){
    var arr=st[String(i)]; if(!arr) continue;
    if(hasAny(s,arr)) return i;
  }
  return 3;
}
function urgency(s,k){
  var u=KB.priority.urgency;
  ['高','中','低'].forEach(function(lv){
    if(hasAny(s,u[lv]||[])) { if(k.rank==null) k.rank=lv; }
  });
  return k.rank||'低';
}
/* 归并粒度：同一子维度内，若命中不同「审查要点」则拆成不同事项（如品质维度的客诉 vs SOP 缺口） */
function subKey(it,s){
  var revs=it.reviews||[];
  for(var i=0;i<revs.length;i++){
    var seg=revs[i].split(/[\/、,，;；\s]+/).filter(function(x){return x.length>=2;});
    for(var j=0;j<seg.length;j++){ if(s.indexOf(seg[j])>=0) return it.code+'#'+i; }
  }
  return it.code+'#x';
}
function sim(a,b){ // 二元组 Jaccard 相似度
  var A={},B={},i;
  for(i=0;i<a.length-1;i++) A[a.substr(i,2)]=1;
  for(i=0;i<b.length-1;i++) B[b.substr(i,2)]=1;
  var inter=0,uni=0,k;
  for(k in A){ if(B[k]) inter++; uni++; }
  for(k in B){ if(!A[k]) uni++; }
  return uni?inter/uni:0;
}
function common3(a,b){ // 共同三字片段数量
  var A={},i,c=0;
  for(i=0;i<a.length-2;i++) A[a.substr(i,3)]=1;
  for(i=0;i<b.length-2;i++) if(A[b.substr(i,3)]){ A[b.substr(i,3)]=0; c++; }
  return c;
}
function sameTopic(a,b){ return common3(a,b)>=1 || sim(a,b)>=0.22; }
function urgRank(u){ return u==='高'?0:(u==='中'?1:2); }
/* 同一子维度可能命中多条痛点：取「最重要最紧急」的一条作代表，其余留作佐证 */
function makeFix(gm,list0){
  var p=list0[0], it=gm.it, fams=it.families||[];
  /* 判定标准A：先按五维+红灯定性，再由红灯/弱维选方法族，最后在方法族给定的措施池里收敛。
     择优规则：候选方法族中，选「措施卡与本子项措施族重叠最多」的那一族（红灯命中时红灯族直通）。 */
  var jd=judge(it,list0.map(function(x){return x.t;}));
  var M=methodsFor(jd);
  var famOfAct={};
  IDX.acts.forEach(function(x){ famOfAct[x.id]=x.act.f; });
  function interOf(ids){ return (ids||[]).filter(function(id){ return fams.indexOf(famOfAct[id])>=0; }); }
  var ids=[], chosen=null, fromMethod=false, note='';
  if(!fams.length){
    note='该子项未绑定措施族';                      /* IT 应用 D1–D3 / C6：措施待补充，不硬套其他族 */
  }else if(jd.rf.length && M.rfFams.length){
    chosen=M.rfFams[0]; fromMethod=true;
    ids=interOf(M.byFamily[chosen]||[]);
    if(!ids.length){ ids=(M.byFamily[chosen]||[]).slice(); }
  }else{
    var best=null,bestN=-1;
    (M.codes||[]).forEach(function(c){
      var n=interOf(M.byFamily[c]||[]).length;
      if(n>bestN){ bestN=n; best=c; }
    });
    if(bestN>0){ chosen=best; fromMethod=true; ids=interOf(M.byFamily[best]||[]); }
    else { note='方法族与本子项措施族无交集，按子项措施族选'; }
  }
  var primary=null, alts=[];
  /* 主人 2026-12-03 定：措施匹配零触发词命中（weak）时不再硬套——
     AI 关闭留白「措施待补充」，AI 开启由 AI-2 检索知识库候选卡给建议（见 05_llm.js rwPrompt）。
     豁免：线平衡/节拍/工时问题配 IE「工序节拍实测与山积图」卡——主人确认确实需要复测。 */
  function weakExempt(act,txt){
    if(!act) return false;
    var card=act.act||act;   /* pickActIds 返回 {id,act:卡}，pickAct 返回卡本身 */
    return /工序节拍实测|山积图/.test(card.n||'') && /线平衡|平衡率|节拍|工时|作业负荷/.test(String(txt||''));
  }
  function weakOrTodo(P,txt){
    if(!P) return {todo:true,why:KB.cfg.pendingITNote};
    /* weak = 触发词零命中：方法族路径 score≤1、子项族路径 score===0 */
    var weak = (P.score!=null && P.score<=1);
    if(weak && !weakExempt(P.act,txt)) return {todo:true,act:P.act,score:P.score,weak:true,why:'零触发词命中，知识库无可信匹配；开启 AI 增强时由大模型检索知识库相关要点给出建议。'};
    return {act:P.act,score:P.score,weak:weak};
  }
  if(fromMethod){
    var Pp=pickActIds(ids,p.t,fams);
    primary=weakOrTodo(Pp,p.t);
    poolTopIds(ids,p.t,fams).forEach(function(x){ alts.push(x); });
  }else if(fams.length){
    var P2=pickAct(fams,p.t);
    primary=weakOrTodo(P2,p.t);
    poolTop(fams,p.t).forEach(function(x){ alts.push(x); });
  }else{
    primary={todo:true,why:KB.cfg.pendingITNote};   /* 措施待补充：无措施族（IT 类库缺口） */
  }
  var s=stars(p.t), u=urgency(p.t,{});
  /* 主人 2026-12-03 定：全员钉钉打卡 / 电子签全覆盖是集团底线——
     「还没正式启用 / 未覆盖」即视为未做到全员覆盖，直接 P0 + 5星 + 高紧急。
     不并入 RF-03 合规性缺失（语义不同），独立提级。 */
  var allText=list0.map(function(x){return x.t;}).join(' ');
  var bottomLine=/钉钉[打卡考勤]*(还没正式启用|还没启用|尚未启用|未启用|未覆盖|未全覆盖)|电子签(还没启用|尚未启用|未启用|未覆盖|覆盖率不足)|考勤未全覆盖/.test(allText);
  if(bottomLine){ s=5; u='高'; }
  if(jd.rf.length){ s=5; u='高'; }             /* 命中红灯：一票提级为最高优先 */
  var bucket = s>=4?'高' : (s===3?'中':'低');
  var pri=(KB.priority.matrix[u]||{})[bucket]||'P2';
  if(jd.rf.length || bottomLine) pri='P0';
  return {dim:it.code,dimName:it.name,aspect:gm.a.code,aspectName:gm.a.name,
    tags:it.tags||[],families:fams,jd:jd,methods:M.codes,methodUsed:chosen,
    fromMethod:fromMethod,pickNote:note,
    evidence:list0.map(function(x){return x.t;}),
    neg:p.neg,src:p.src,stars:s,urg:u,pri:pri,primary:primary,alts:alts,
    thing:p.t,thingShow:condense(p.t),reviews:it.reviews};
}
function poolTopIds(ids,s,fams){
  return IDX.acts.filter(function(x){return ids.indexOf(x.id)>=0;})
    .map(function(x){
      var sc=0; String(x.act.tr||'').split(/[、,，;；\s]+/).forEach(function(w){ if(w.length>1&&s.indexOf(w)>=0) sc+=2; });
      if(fams&&fams.indexOf(x.act.f)>=0) sc+=1;
      return {act:x.act,score:sc,id:x.id};
    }).sort(function(a,b){return b.score-a.score;}).slice(0,3);
}
function buildFixes(pains,dmap){
  /* 归并规则：同一子维度默认合并为一条（取「最重要最紧急」的表述作代表）。
     若同一维度内另有表述与代表句毫无共词片段、且重要度达 ★★★，说明是另一议题，单列一条。 */
  var groups=[], idx={};
  pains.forEach(function(p){
    var m=mapDim(p.t);
    if(!m) return;
    var c=m.it.code;
    if(idx[c]===undefined){ idx[c]=groups.length; groups.push({code:c,m:m,list:[]}); }
    groups[idx[c]].list.push(p);
  });
  var list=[];
  groups.forEach(function(g){
    g.list.sort(function(a,b){
      var sa=stars(a.t), sb=stars(b.t);
      if(sa!==sb) return sb-sa;
      return urgRank(urgency(a.t,{}))-urgRank(urgency(b.t,{}));
    });
    var chunks=[[g.list[0]]];
    for(var i=1;i<g.list.length;i++){
      var put=false;
      for(var j=0;j<chunks.length;j++){
        if(sameTopic(chunks[j][0].t,g.list[i].t)){ chunks[j].push(g.list[i]); put=true; break; }
      }
      if(!put){
        if(stars(g.list[i].t)>=3 || urgency(g.list[i].t,{})!=='低') chunks.push([g.list[i]]);
        else chunks[0].push(g.list[i]);
      }
    }
    chunks.forEach(function(list0){
      list.push(makeFix(g.m,list0));
    });
  });
  // 同一优先级内：星级降序 → 建议交期升序
  list.sort(function(a,b){
    if(a.pri!==b.pri) return a.pri<b.pri?-1:1;
    if(a.stars!==b.stars) return b.stars-a.stars;
    return 0;
  });
  return list;
}
function poolTop(fams,s){
  return IDX.acts.filter(function(x){return fams.indexOf(x.act.f)>=0;})
    .map(function(x){
      var sc=0; String(x.act.tr||'').split(/[、,，;；\s]+/).forEach(function(w){ if(w.length>1&&s.indexOf(w)>=0) sc+=2; });
      return {act:x.act,score:sc,id:x.id};
    }).sort(function(a,b){return b.score-a.score;}).slice(0,3);
}

/* ---------------- 总结模块收敛（模块级函数，供 run/buildEvals 共用）----------------
   优势 ≤6 条、不足 ≤6 条、重点提升/打造事项 1~4 条（不足时用真实亮点补「优势深化」，不编造） */
/* 主人 2026-12-03 定：事项描述书面化（规则兜底，AI 关闭时生效）
   口径见《项目走访报告写作要求与技巧》§十四：只去口语引导语/第一人称对话/语气词，
   抽核心分句；力度放松——不改写事实、不新增结论、不替用户归因，拿不准就保留原样。
   原始口述仍留在 f.thing / evidence / 来源字段供追溯，本函数只产出展示文案。 */
var ORAL_LEAD=[
  /^(其他情况|其他方面|其他)[：:，,]\s*/,
  /^(你好[，,]?\s*)?(我这边是|我是)[^，。；:：]{0,20}(现场负责人|项目经理|负责人)[^。]*?[。！]?\s*/,
  /^(先说|再说|下面说|接下来说)[^，。]{0,8}(这块|方面|情况)?[，:]?\s*/,
  /^(其他方面|其他情况|其他)?\s*(我)?\s*(跟你说一下|跟你说|说一下|补充个亮点|补充一下)[：:，,]?\s*/,
  /^(另外补充个亮点|补充个亮点|对了)[：:，,]?\s*/,
  /^(我想让你重点看|我重点跟你说|我重点说|我想让你|我重点讲|你帮我|麻烦你|我想请你|我要请你)[^，。:：]{0,16}[，:：]?\s*/
];
var ORAL_FILL=[
  /* 编号引导（「第一，」「二是」「三是」）——报告里改用分号并列，口语的序号去掉 */
  /^第[一二三四五六七八九十]+[，,、]/g, /^([一二三四五六七八九十])是/g,
  /这块/g, /然后/g, /其实/g, /就是说/g, /也就是说/g,
  /* 第一人称叙述 / 对话请求（ WHEREVER 出现，不只句首） */
  /我(这边是|是)[^，。；]{0,12}(现场负责人|项目经理|负责人)/g,
  /是?我(最发愁|最想让你帮忙|重点跟你说|重点说|想让你|觉得|告诉我|跟你说|说给你听)的?/g,
  /你(帮我|能否|能不能|看怎么|说一下|出出主意|捋一捋)/g,
  /麻烦你/g, /我好照着推进/g, /我先照着推进/g, /麻烦你按/g,
  /* 口语引导从句与语气词 */
  /有个[^，。；]{0,12}的事得跟你说[：:]?/g, /上次[^，。；]{0,20}(来看|过来)[^，。；]{0,10}，指出/g,
  /我想让你重点看[^。；]{0,10}/g, /我跟你说一下[：:]?/g, /跟你说一下[：:]?/g, /说给你听/g,
  /另外补充个亮点[：:]?/g, /对了[，,]?/g, /这个我觉得[^，。；]{0,8}/g,
  /我们(还)?/g, /我们的/g, /这个数/g, /这一套都/g, /这套都/g,
  /就是说/g, /反正/g,
  /* 主人 2026-12-03 图5/图6批注：口语尾巴与评价性回述 */
  /也一直在做/g, /一直[在以]/g, /这个算做得不错的[。.]?$/g, /算做得不错的[。.]?$/g,
  /这块(是|都)/g, /这些做得比较到位[。.]?$/g, /做得比较到位/g,
  /整体看/g, /整体(来)?看/g,
  /确实需要/g, /这块确实/g
];
/* 「财务核过了」这类整体口语尾巴——用整段替换而非删词，避免留「财务」残字 */
var ORAL_TAIL=[
  [/财务核过了?[，,。.]?$/g, ''],
  [/[，,、]\s*财务核过了?[，,。.]?$/g, ''],
  [/后来还放到/g, '并放到'],
  [/，\s*这个我觉得算做得不错的[。.]?$/g, '。'],
  [/，\s*算做得不错的[。.]?$/g, '。'],
  [/，\s*评价这块是认可的[。.]?$/g, '。'],
  [/，\s*评价是认可的[。.]?$/g, '。'],
  [/，\s*这块是认可的[。.]?$/g, '。']
];
/* 需要「删后补字」的固定替换（放正则数组里只剩残字，故单列） */
var ORAL_REP=[
  [/是我们的/g,'是'],[/是的标杆/g,'是标杆'],[/招聘是的/g,'招聘'],[/招聘是(?=[，,])/g,'招聘'],
  /* 主人 2026-12-03 截图批注：这些句式此前不在词表，原样透传进速览/优势栏 */
  [/客户(也)?表扬过来了?/g,'获客户表扬'],
  /* 主人 2026-12-03 定：诊断与问答不得出现以个人主观期望作为判定依据的表述。
     正则用 Unicode 转义，避免禁用说法本身留在发布源码；命中统一改为既定标准口径。 */
  [/\u8001\u677f(?:\u7ea2\u7ebf)?\u5fc3\u7406\u4ef7\u4f4d(?:\u662f)?\s*\d+\s*%\s*(?:\u4ee5\u5185|\u4ee5\u4e0a)?/g,'离职率良好/优秀标准'],
  [/\u8001\u677f[^\u3002\uff0c\uff1b]{0,10}(\u671f\u671b|\u5fc3\u7406\u7ebf|\u5e95\u7ebf)/g,'既定标准'],
  [/\u5fc3\u7406\u4ef7\u4f4d/g,'既定标准'],
  [/项目基础管理是扎实的[，,]?/g,'基础管理扎实，'],
  [/，?是标杆做法[。.]?$/g,'，具有标杆示范性。'],
  [/是标杆做法/g,'具有标杆示范性']
];
/* 主人 2026-12-03 定：表彰类亮点要说明事由（不能只写「给了书面认可和表彰」）。
   事由取稿内已有信息（客户满意度较高 / KPI 达成），不新增事实。 */
var HONOR_REASON=[
  [/^客户(也)?发来了表扬信[，,、]?给了书面认可和表彰[。.]?$/,'客户满意度较高，有书面表扬信表彰'],
  [/^客户(也)?发来了表扬信[。.]?$/,'客户满意度较高，有书面表扬信表彰'],
  [/^客户(也)?表扬过来了?[。.]?$/,'获客户表扬'],
  /* 「去年有个案例…拿了评优…展示了」是口述叙事，不是报告语言；整句改为书面结论（主人 2026-12-03 截图批注） */
  [/^精益改善[，,]?去年有个案例在.{1,30}?拿了评优[，,].{0,20}?放到(.{1,30}?)展示了[。.]?$/,function(m){return '精益改善案例获评优，并在'+m[1]+'展示';}],
  [/^去年有个案例在.{1,30}?拿了评优[，,].{0,20}?放到(.{1,30}?)展示了[。.]?$/,function(m){return '精益改善案例获评优，并在'+m[1]+'展示';}]
];
function condense(s){
  var raw=String(s==null?'':s).trim();
  for(var i=0;i<HONOR_REASON.length;i++){
    var hm=HONOR_REASON[i][0].exec(raw);
    if(hm) return (typeof HONOR_REASON[i][1]==='function')?HONOR_REASON[i][1](hm):HONOR_REASON[i][1];
  }
  var t=String(s==null?'':s)
    .replace(/^\[补充\]\s*/,'').replace(/^项目亮点[：:]\s*/,'')
    .replace(/^\d+[\.、．]\s*/,'').replace(/^[^A-Za-z0-9\u4e00-\u9fa5]+/,'').trim();
  /* 逐句去口语引导语：按句号/分号切，逐句清洗后拼回，避免误伤句子中部 */
  var parts=t.split(/(?<=[。！？；])/);
  for(var i=0;i<parts.length;i++){
    var p=parts[i];
    ORAL_LEAD.forEach(function(re){ p=p.replace(re,''); });
    ORAL_REP.forEach(function(r){ p=p.replace(r[0],r[1]); });
    ORAL_TAIL.forEach(function(r){ p=p.replace(r[0],r[1]); });
    ORAL_FILL.forEach(function(re){ p=p.replace(re,''); });
    parts[i]=p;
  }
  t=parts.join('').replace(/^[，,。；;\s]+/,'').replace(/[，,]{2,}/g,'，')
    .replace(/[，,、；;]\s*$/,'').trim();   /* 去口语尾巴后可能留悬空标点 */
  /* 二次整句映射：口语前缀（「这块我们也一直在做，去年有个案例…」）先被清掉后才符合整句模式，
     不在末尾再跑一遍就会漏改——主人 2026-12-03 截图复核发现。 */
  if(t!==raw){
    for(var j=0;j<HONOR_REASON.length;j++){
      var hm2=HONOR_REASON[j][0].exec(t);
      if(hm2) return (typeof HONOR_REASON[j][1]==='function')?HONOR_REASON[j][1](hm2):HONOR_REASON[j][1];
    }
  }
  return t||String(s||'').trim();
}
function briefTxt(s){
  var t=condense(s);
  /* 主人 2026-12-03 定：书面化后不硬截断——含关键数据的长句被 72 字砍掉会丢信息，
     违反 §十四「完整优先」。仅在极长（>120字）时兜底防表格撑爆。 */
  return t.length>120? t.slice(0,120)+'…' : t;
}
function topHl(hls,n){
  var groups=[];
  /* 主人 2026-12-03 定：优势栏先收「真亮点 / 有证据的阶段性成效」（gate≥1），
     gate=0 的纯背景陈述（如「供应商管理有评级…」）仅在够格条目不足时兜底补位。 */
  var pool=hls.filter(function(h){return !h.bg && (h.gate==null||h.gate>=1);});
  if(pool.length<n){
    var extra=hls.filter(function(h){return !h.bg && h.gate===0;});
    pool=pool.concat(extra);
  }
  pool.forEach(function(h){
    var m=mapDim(h.t);
    var key=m?m.it.code:'ZZ';
    var g=null;
    groups.forEach(function(x){ if(x.key===key) g=x; });
    if(!g){ g={key:key,dim:m?(m.a.name+'·'+m.it.name):'综合运营',items:[]}; groups.push(g); }
    g.items.push(h);
  });
  groups.forEach(function(g){ g.items.sort(function(a,b){return b.gate-a.gate;}); });
  groups.sort(function(a,b){return (b.items[0]?b.items[0].gate:0)-(a.items[0]?a.items[0].gate:0);});
  /* 主人 2026-12-01 定：优势栏同一件事只列一条；去重后不足 n 条时用后续维度组补足，不凑重复项 */
  var out=[];
  for(var gi=0;gi<groups.length&&out.length<n;gi++){
    var g=groups[gi], h=g.items[0];
    var line=(h.level==='阶段性成效'?'［成效］':'')+'【'+g.dim+'】'+briefTxt(h.t);
    var dup=false;
    out.forEach(function(o){ if(sameThing(o,line)) dup=true; });
    if(!dup) out.push(line);
  }
  return out;
}
function focusTop(F,hls,n){
  var rank={P0:0,P1:1,P2:2,P3:3};
  var fs=F.slice().sort(function(a,b){return (rank[a.pri]-rank[b.pri])||(b.stars-a.stars);});
  /* 主人 2026-12-01 定：重点提升栏只写「提升方向与动作」，不抄写不足栏的问题原文（《写作要求》§十三） */
  var out=[];
  fs.forEach(function(f){
    if(out.length>=n) return;
    var a=(f.primary&&!f.primary.todo&&f.primary.act&&f.primary.act.act)?f.primary.act.act.n:'';
    var line='['+f.pri+'] '+(a?('推进「'+a+'」'):(f.dimName+'专项提升'));
    var dup=false;
    out.forEach(function(o){ if(sameThing(o,line)) dup=true; });
    if(!dup) out.push(line);
  });
  if(out.length<n && hls.length){
    hls.forEach(function(h){
      if(out.length>=n) return;
      var line='［优势深化］将「'+briefTxt(h.t).slice(0,40)+'」经验固化为标准做法并沉淀案例';
      var dup=false;
      out.forEach(function(o){ if(sameThing(o,line)) dup=true; });
      if(!dup) out.push(line);
    });
  }
  return out;
}

/* 红灯扫描（判定标准A §3.1）：对全量输入文本扫描，不依赖痛点词是否命中 */
function scanRedFlags(T){
  var out=[], ss=String(T||'').split(/[。；;\n]/);
  ((KB.rules&&KB.rules.redFlags)||[]).forEach(function(f){
    var hit=null;
    (f.signals||[]).forEach(function(w){
      if(hit||!w) return;
      for(var i=0;i<ss.length;i++){
        if(ss[i].indexOf(w)>=0 && !isNeg(ss[i])){ hit=ss[i].trim(); break; }
      }
    });
    if(hit) out.push({code:f.code,name:f.name,sent:hit});
  });
  return out;
}

/* ---------------- 独立评价项：客户满意度 / 员工满意度 ----------------
   主人 2026-10-22 定：两项独立于四大审查维度，须结合四维判定结果 + 使用者输入 + Part.3 评分，
   在诊断报告中体现；只出等级与建议，不重复计分。 */
function evalMaxOf(id){
  var ev=(KB.evals||[]).filter(function(x){return x.id===id;})[0];
  if(!ev) return 0;
  var m=0;
  (ev.scoreItems||[]).forEach(function(sid){
    (KB.score.rows||[]).forEach(function(r){ if(r.id===sid) m+=r.max; });
  });
  return m;
}
function buildEvals(R,T){
  var out=[], txt=String(T||'');
  /* 主人 2026-12-02 裕龙案例定：投诉/争议判定先过否定/闭环检查（与 sat3 同口径），
     「长期无质量投诉」不再触发「存在投诉」→ 待改善 */
  var comp=sentences(txt).some(function(s){ return /投诉|客诉|索赔|考核扣分|异常升级/.test(s) && !NEG_DONE.test(s); });
  var honor=/表彰|表扬信|奖状|好评|书面认可|客户书面/.test(txt);
  var survey=/问卷|满意度调查|员工调查/.test(txt);
  var dispute=sentences(txt).some(function(s){ return /争议|仲裁|讨薪|欠薪|工时争议|劳资纠纷|集体/.test(s) && !NEG_DONE.test(s); });
  (KB.evals||[]).forEach(function(ev){
    var dims=[];
    (ev.dims||[]).forEach(function(c){
      var m=R.dims.map[c]; if(!m||!m.hits) return;
      dims.push({code:c,name:m.name,hits:m.hits,pos:m.pos||0,neg:m.neg||0});
    });
    /* 主人 2026-10-26 定：关键观察按与满意度相关的原文表述客观引用，不再罗列四维泛化句子 */
    var relRe=ev.id==='EV-CS'?/客户满意度|客户评价|客户评分|客户 KPI|客诉|投诉|索赔|表彰|表扬|好评|书面认可/:/员工满意度|问卷|调查|关怀|离职|争议|仲裁|欠薪|访谈/;
    var relSents=[];
    sentences(txt).forEach(function(s){ if(relRe.test(s)&&relSents.indexOf(s)<0) relSents.push(s); });
    relSents=relSents.slice(0,2);
    var got=0,max=0,pend=[];
    (ev.scoreItems||[]).forEach(function(sid){
      (R.score.rows||[]).forEach(function(o){
        if(o.row.id!==sid) return;
        max+=o.row.max;
        if(o.state==='OK') got+=(o.got||0); else pend.push(o.row.name||o.row.l1||sid);
      });
    });
    var val=bindMetric(txt, ev.id==='EV-CS'?['客户满意度','客户评分','满意度评分']:['员工满意度','员工满意度评分'],
      {exclude:(KB.score.rows||[]).filter(function(x){return true;}).reduce(function(a,x){ return a.concat(x.pat||[]).concat(ev.id==='EV-CS'?[]:['满意度评分']); },[])});
    /* 主人 2026-12-02 定：宽泛别名域限定回退（与 extractVal 同口径）——
       「员工关怀…满意度 92 分」归员工满意度；客户域句不抢 */
    if(!val && ev.id==='EV-ES'){
      var wv=wideScopeBind(txt,['员工满意度','满意度'],'B',[]);
      if(wv) val=wv;
    }
    /* 主人 2026-12-02 裕龙案例定：10 分制满意度自动归一（9 分→90），模块二档位判定同步 */
    if(val&&val.v!=null&&val.v>0&&val.v<=10) val.v=val.v*10;
    var valN=val?val.v:null;
    var lv='待确认', why=[];
    if(ev.id==='EV-CS'){
      if(comp){ lv='待改善'; why.push('输入中出现投诉 / 索赔 / 考核扣分类表述'); }
      else if(valN!=null&&valN>90&&honor){ lv='优'; why.push('满意度 '+valN+' 分，且有客户表彰 / 书面好评'); }
      else if(valN!=null&&valN>=86){ lv='良'; why.push('满意度 '+valN+' 分，无投诉索赔'); }
      else if(valN!=null){ lv='待改善'; why.push('满意度 '+valN+' 分，未达 86 分档'); }
      else if(honor){ lv='良'; why.push('无满意度数值，但有客户表彰 / 书面好评佐证'); }
      else { lv='待确认'; why.push('未提供客户满意度数值，也未见投诉或表彰表述'); }
    }else{
      if(dispute){ lv='待改善'; why.push('输入中出现薪酬 / 考勤 / 劳资争议类表述'); }
      else if(valN!=null&&valN>90&&survey){ lv='优'; why.push('员工满意度 '+valN+' 分，且问卷已落地'); }
      else if(valN!=null&&valN>=81){ lv='良'; why.push('员工满意度 '+valN+' 分，未达 90 分档'); }
      else if(valN!=null){ lv='待改善'; why.push('员工满意度 '+valN+' 分，未达 81 分档'); }
      else { lv='待确认'; why.push(survey?'有问卷调查表述但未提供评分结果':'未提供员工满意度数值与问卷结果'); }
    }
    /* 依据行：Part.3 得分 + 四维相关子项 + 输入数值 */
    var names=(ev.scoreItems||[]).map(function(sid){
      var nm=sid; (KB.score.rows||[]).forEach(function(r){ if(r.id===sid) nm=(r.l1||'')+(r.name?'·'+r.name:''); }); return nm;
    }).join('、');
    var basisLine='Part.3 '+names+'：'+(max?got+'/'+max:'—')+(pend.length?'（'+pend.join('、')+'待确认）':'')
      +'；四维相关子项 '+dims.length+' 项有描述'+(dims.length?'（'+dims.map(function(d){return d.code;}).join('/')+'）':'')
      +'；输入中'+(valN!=null?'满意度 '+valN+' 分':(ev.id==='EV-CS'?'未见客户满意度数值':'未见员工满意度数值'))
      +(comp&&ev.id==='EV-CS'?'；存在投诉 / 索赔表述':'')
      +(honor&&ev.id==='EV-CS'?'；有客户表彰 / 书面好评':'')
      +(survey&&ev.id==='EV-ES'?'；有问卷类表述':'');
    var SUG={
      '优':{'EV-CS':'保持现有响应与交付水准，把客户评价固化为季度书面动作并留档，纳入项目看板。',
            'EV-ES':'保持现有关怀与沟通机制，问卷按季度复测并公示改善项，防止满意度回落。'},
      '良':{'EV-CS':'补齐客户书面评价佐证（评价表 / 表扬信），并把客诉响应时效纳入月度看板。',
            'EV-ES':'补足问卷覆盖面并公开改善承诺兑现情况，重点稳岗对象做一对一访谈。'},
      '待改善':{'EV-CS':'先闭环投诉 / 索赔事项并取得客户复评，同步排查 A2 品质与 A4 交付子项的证据链。',
               'EV-ES':'先闭环薪酬 / 考勤争议，同步核查 B4 薪酬公示、B5 关怀分层、B7 沟通渠道三项机制。'},
      '待确认':{'EV-CS':'尚未取得客户满意度数据，请补充客户书面评价或最近一次考核得分后重跑。',
               'EV-ES':'尚未取得员工满意度数据，请落地一次问卷（覆盖率 100%）并回填评分后重跑。'}
    };
    out.push({id:ev.id,name:ev.name,lv:lv,levels:ev.levels||[],note:ev.note||'',
      basisLine:basisLine,obs:why.concat(relSents.map(function(s){return '原文：'+briefTxt(s).slice(0,60);})).slice(0,4),
      sugg:(SUG[lv]||{})[ev.id]||'', got:got, max:max, dims:dims, val:valN});
  });
  return out;
}

/* ---------------- 报告渲染 ---------------- */
var R=null;
function renderReport(){
  var d=$('doc'); if(!d) return;
  var meta=R.meta, S=R.score, P=R.parts, base=P.P1+P.P2+P.P3, K=R.K, total=R.total;
  var T=[];
  T.push('<div class="doc-in">');
  T.push('<div class="rh"><div><h3>'+esc('核心竞争力打造评分表')+'</h3><div style="font-size:12px;color:#5a6875;margin-top:3px">'+esc(meta.name||'')+'　'+esc(KB.cfg.simTag)+'</div></div>'
    +'<div class="who">项目名称：'+esc(meta.name||'—')+'<br/>管理形态：'+esc(meta.type||'—')+'<br/>评分日期：'+esc(meta.date||'—')
    +'<br/>项目人数：'+esc(meta.head||'—')+'<br/>管理配置：'+esc(meta.conf||'—')+'</div></div>');

  /* ---- 模块一：项目评分 ---- */
  var S1=[],S2=[],S3=[],S4=[];
S1.push('<div class="sec" id="secScore"><h4>模块一 · 项目评分</h4>');

  S1.push('<div style="font-size:11.5px;color:#5a6875;line-height:1.8;margin-bottom:8px">注意事项：① 所有评分条款均需出具相应佐证，依据客观事实评价赋分；② 项目有不涉及的条款不予评价，按既定分值比例赋分至总得分。</div>');

  (KB.score.parts||[]).forEach(function(pt){
    if(pt.part==='P4'){
      S1.push('<div style="margin-top:12px;font-weight:600;font-size:13px;color:#0f1720">'+esc(pt.title)+'</div>');
      S1.push('<table><thead><tr><th>'+esc(pt.colL1)+'</th><th>收益情况</th><th>可复制性</th><th>标准化程度</th><th>主要内容</th><th>达成情况</th><th class="num">得分</th><th>建议</th></tr></thead><tbody>');
      (S.rows.filter(function(o){return o.row.part==='P4';})).forEach(function(o){
        var b=(R.bonus[o.row.id]||{content:'',got:0,state:'达成'});
        S1.push('<tr'+(o.state==='BONUS'&&!b.got?' class="tbd"':'')+'>'
          +'<td>'+esc(o.row.l1)+'</td><td>—</td><td>—</td><td>—</td>'
          +'<td>'+esc(b.content||'')+'</td><td>'+esc(b.state||'')+'</td><td class="num">'+(b.got||0)+'</td>'
          +'<td>'+esc(b.sugg||'')+'</td></tr>');
      });
      S1.push('</tbody></table>');
      return;
    }
    var isP3=(pt.part==='P3');
    S1.push('<div style="margin-top:12px;font-weight:600;font-size:13px;color:#0f1720">'+esc(pt.title)+'</div>');
    S1.push('<table><thead><tr><th>'+esc(pt.colL1)+'</th>'+(isP3?'':'<th>'+esc(pt.colL2)+'</th>')
      +'<th colspan="3" style="text-align:center">'+esc(pt.colBasis)+'</th><th>目标</th><th>实际</th><th>达成情况</th><th class="num">得分</th><th>建议</th></tr></thead><tbody>');
    S.rows.filter(function(o){return o.row.part===pt.part;}).forEach(function(o){
      var cls = o.state==='NA'?' class="na"':(o.state==='TBD'?' class="tbd"':'');
      var reach = o.state==='NA'?'——':(o.state==='TBD'?'待确认':(o.got>=o.row.max?'达标':(o.got>0?'部分达成':'未达成')));
      S1.push('<tr'+cls+'>'
        +'<td>'+esc(o.row.l1||'')+'</td>'
        +(isP3?'':'<td>'+esc(o.row.name||'')+'</td>')
        +o.row.bands.map(function(b){return '<td style="font-size:11.5px;color:#5a6875">'+esc(b.d)+'<div style="color:#b98f3f;font-weight:600;margin-top:2px">'+(b.v==null?'——':b.v)+'</div></td>';}).join('')
        +'<td>'+esc(o.row.target||'—')+'</td>'
        +'<td>'+esc(o.actual||'')+(o.src?'<span style="font-size:10.5px;color:#8b96a3">'+esc(o.src)+'</span>':'')+'</td>'
        +'<td>'+esc(reach)+'</td>'
        +'<td class="num">'+(o.state==='NA'?'——':o.got)+'</td>'
        +'<td>'+esc(o.sugg||'')+'</td></tr>');
    });
    S1.push('</tbody></table>');
  });

  S1.push('<div class="totalbox">'
    +'<div class="big">总得分：'+total+'</div>'
    +'<div class="fm">'+esc(KB.cfg.totalFormula)+'　|　'+esc(KB.cfg.kFormula)+'<br/>'
    +'Part.1 '+P.P1+' + Part.2 '+P.P2+' + Part.3 '+P.P3+' = '+base+'　×　K='+K+'　+　加分 '+P.P4+'　=　'+total+'<br/>'
    +'不适用项满分合计 = '+S.naSum+'（占 K 折算）；待确认项 '+S.pend.length+' 项（按模板注意事项①不赋分）'
    +'</div></div>');
  if(S.pend.length){
    /* 主人 2026-12-02 裕龙案例定：缺口项一键折算——把待确认数值项显式标「不适用」，
       K=1+不适用满分合计/100 折算后重跑；显式点击触发，不违反 2026-11-11 不自动重跑口径 */
    S1.push('<div class="warnbox"><b>数据缺口：</b>'+esc(S.pend.map(function(x){return x.n;}).join('、'))+' 无佐证数据，已标「待确认」且不赋分。可补齐数据后重跑；若这些条款本项目确实不涉及，可点右侧按钮按「不适用」折算进 K 系数（模板注意事项②口径）'
      +'<button class="btn teal sm" id="btnNaFold" type="button" style="margin-left:10px">缺口项按不适用折算重跑</button></div>');
  }
  S1.push('</div>');

  /* ---- 模块二：总结 ---- */
  S2.push('<div class="sec" id="secSummary"><h4>模块三 · 总结（项目综合评估）</h4>');

  S2.push('<table><thead><tr><th style="width:26%">项目现状总结（核心竞争力&amp;精益）</th><th style="width:24%">核心竞争力优势</th><th style="width:24%">核心竞争力不足</th><th style="width:26%">重点提升/打造事项</th></tr></thead><tbody><tr>');
  /* 主人 2026-12-03 定：项目概述栏只写三段式结论——项目概述/核心竞争力执行概括/精益运营，
     不再列「客户需求：客户KPI100%…」等客户指标细节（那些属数据层与覆盖度面板）。 */
  S2.push('<td><b>项目概述：</b><span id="sumOverview">'+esc(R.sum.overview||'—')+'</span>'
    +'<br/><b>核心竞争力方面：</b><span id="sumAspect">'+esc(R.sum.aspect||'—')+'</span>'
    +'<br/><b>精益运营方面：</b><span id="sumLean">'+esc(R.sum.lean||'—')+'</span></td>');
  S2.push('<td id="sumHlCell">'+(R.sum.hl.length?R.sum.hl.map(function(x,i){return (i+1)+'. '+esc(x);}).join('<br/>'):'—')+'</td>');
  S2.push('<td id="sumPainCell">'+(R.sum.pain.length?R.sum.pain.map(function(x,i){return (i+1)+'. '+esc(x);}).join('<br/>'):'—')+'</td>');
  S2.push('<td>'+(R.sum.focus.length?R.sum.focus.map(function(x,i){return (i+1)+'. '+esc(x);}).join('<br/>'):'—')+'</td>');
  S2.push('</tr></tbody></table>');

  S2.push('<div style="margin-top:14px;font-weight:600;font-size:13px;color:#0f1720">整改事项清单（按最紧急、最重要优先）</div>');
  S2.push('<table><thead><tr><th style="width:8%">维度</th><th style="width:22%">事项</th><th style="width:27%">建议行动项</th><th style="width:8%">重要程度</th><th style="width:9%">责任人</th><th style="width:12%">交期</th><th style="width:7%">附图/附件</th><th style="width:7%">重要提示</th></tr></thead><tbody>');
  if(!R.fixes.length){
    S2.push('<tr><td colspan="8">本次输入未识别到明确的负面事项，建议在「项目经理补充信息」中录入项目痛点后重跑。</td></tr>');
  }
  R.fixes.forEach(function(f,i){
    var JD=f.jd||{D:{},total:0,rf:[],verdict:'problem',weak:[],conf:0};
    S2.push('<tr data-fx="'+i+'"'+(f.primary&&f.primary.todo?' class="tbd"':'')+'>');
    S2.push('<td><span class="tag'+(f.tags.length?'':' g')+'">'+esc(f.tags.length?tagShort(f.tags[0]):f.aspect+'·'+f.dim)+'</span><div style="font-size:10.5px;color:#8b96a3;margin-top:3px">'+esc(f.dim+' '+f.dimName)+'</div></td>');
    /* 主人 2026-10-26 定：判定依据明细（五维分/红灯/弱维/方法族）不在报告展示，仅在 JSON 数据里保留 */
    S2.push('<td class="fxThing">'+esc(f.thingShow||f.thing)
      +(f.evidence.length>1?'<div style="font-size:10.5px;color:#8b96a3;margin-top:3px">另有 '+(f.evidence.length-1)+' 条同类表述</div>':'')
      +'<div style="font-size:10.5px;color:#8b96a3;margin-top:3px">来源：'+esc(f.src)+'</div>'
      +'</td>');
    if(f.primary&&f.primary.todo){
      /* 主人 2026-12-03 定：weak 零触发词命中也走「措施待补充」——不硬套无关措施；
         AI 关闭留白，AI 开启由大模型检索知识库相关要点给建议 */
      S2.push('<td><b style="color:#9a6512">措施待补充</b><div style="font-size:11px;color:#8b96a3;margin-top:3px">'+esc(f.primary.why||'知识库无可信匹配，不从其他族硬套；开启 AI 增强时由大模型检索知识库相关要点给出建议。')+'</div></td>');
    }else if(f.primary&&f.primary.act){
      var a=f.primary.act.act;
      /* 主人 2026-10-26 定：ACT- 编码不在报告展示（编码仅在 JSON / MD 层保留） */
      /* 主人 2026-10-27 定：建议项标注出处——知识库命中的措施带「知识库」标签；AI 融合后由大模型结果原位替换并标「大模型」 */
      S2.push('<td><span class="srcTag kb">知识库</span><b>'+esc(a.n)+'</b>'
        +(f.primary.weak?'<span class="tag r" style="margin-left:6px">弱匹配·附参考建议</span>':'')
        +'<div style="font-size:11.5px;color:#5a6875;margin-top:3px">'+esc(a.st||'')+'</div>'
        +(a.kf?'<div style="font-size:11.5px;color:#9a6512;margin-top:3px">关键：'+esc(a.kf)+'</div>':'')
        +(a.ac?'<div style="font-size:11.5px;color:#5a6875;margin-top:3px">验收：'+esc(a.ac)+'</div>':'')
        +((f.primary.weak&&f.alts&&f.alts.length>1)
           ?'<div style="font-size:11px;color:#8b6412;margin-top:4px;background:rgba(232,197,132,.14);border-radius:6px;padding:4px 7px">参考建议（知识库内近似措施，供比对采用）：'+esc(f.alts.slice(1,3).map(function(x){return x.act.n;}).join('；'))+'</div>'
           :(f.primary.weak?'<div style="font-size:11px;color:#8b96a3;margin-top:4px">知识库内暂无更贴近的备选措施，建议人工确认改善方向</div>':''))
        +(f.alts&&f.alts.length>1&&!f.primary.weak?'<div style="font-size:11px;color:#8b96a3;margin-top:4px">备选：'+esc(f.alts.slice(1,3).map(function(x){return x.act.n;}).join(' / '))+'</div>':'')
        +'</td>');
    }else{
      S2.push('<td>—</td>');
    }
    S2.push('<td>'+'★'.repeat(f.stars)+'☆'.repeat(5-f.stars)+'</td>');
    S2.push('<td>'+esc(f.owner||'待指定')+'</td>');
    S2.push('<td>'+esc(f.due)+'<div style="font-size:10.5px;color:#8b96a3;margin-top:2px">'+esc(KB.priority.leadLabel[f.pri]||'')+'</div></td>');
    S2.push('<td>'+esc(f.att||'需图文作证')+'</td>');
    S2.push('<td>'+esc(f.tip||'')+'</td>');
    S2.push('</tr>');
  });
  S2.push('</tbody></table>');
  S2.push('<div class="warnbox"><b>优先级说明：</b>紧急度（'+esc(R.stat.uHigh+' 项高')+'）× 重要度（星级）映射为 P0–P3，逐行降序排列；P0 立即处理 / P1 本周启动 / P2 本月排期 / P3 季度规划。</div>');
  var VV=(KB.rules&&KB.rules.verdict)||{};
  S2.push('<div class="warnbox" style="margin-top:8px"><b>判定标准A（好坏标尺）：</b>'
    +'五维评分卡 D1 覆盖率 / D2 符合性 / D3 有效性 / D4 持续性 / D5 闭环性，各 0–3 分（满分 15）。'
    +esc((VV.highlight&&VV.highlight.txt)||'总分≥12且D3≥2且无红灯且证据≥2条')+' → 亮点；'
    +esc((VV.problem&&VV.problem.txt)||'总分≤8或命中红灯')+' → 不足；其余 → 待确认。'
    +'红灯 RF-01~09 命中即一票否决，并直接提为 P0。<br/>'
    +'<b>措施触发链：</b>红灯 / 弱维 → 方法族（15 族 M-xx）→ 族内措施池 → 触发词收敛 1 主 + ≤2 备；子项自带措施族仅在方法族缺位时兜底。'
    +'五维分为「按文本证据估算」，用于定性与选方法，不等于本页评分表的分值。</div>');
  /* AI 归纳总结补充容器（开启 AI 增强后由大模型回填，主人 2026-10-27 定：直接融入报告） */
  S2.push('<div id="aiSumBox"></div>');
  S2.push('</div>');

  /* ---- 模块二：满意度评价（独立评价项）----
     主人 2026-10-22 定：客户满意度 / 员工满意度独立于四大审查维度，结合四维判定结果 + 输入信息判定，在报告中体现。
     只出「等级 + 依据 + 建议」，不与 Part.3 评分表的 20 分重复计分。 */
  var S5=[];
  S5.push('<div class="sec" id="secEval"><h4>模块二 · 满意度评价（客户 / 员工 · 独立评价项）</h4>');
  S5.push('<div style="font-size:12px;color:#111;line-height:1.8;margin-bottom:8px">'
    +'本模块两项评价<b>独立于四大审查维度</b>（A 现场管理 / B 人员服务 / C 招聘能力 / D IT 应用），按「四大维度判定结果 + 使用者录入信息 + Part.3 满意度评分」综合判定，'
    +'只出评价结论与建议，<b>不重复计分</b>（客户满意度已计入 Part.3 的 '+(evalMaxOf('EV-CS'))+' 分、员工满意度已计入 Part.3 的 '+(evalMaxOf('EV-ES'))+' 分）。</div>');
  S5.push('<table><thead><tr><th style="width:11%">评价项</th><th style="width:9%">等级</th><th style="width:34%">判定依据（四维 + 输入 + Part.3）</th><th style="width:24%">关键观察</th><th style="width:22%">建议</th></tr></thead><tbody>');
  (R.evals||[]).forEach(function(ev){
    var lcls=ev.lv==='优'?' tag g':(ev.lv==='良'?' tag b':(ev.lv==='待改善'?' tag r':' tag p'));
    S5.push('<tr'+(ev.lv==='待确认'?' class="tbd"':'')+'>'
      +'<td><b>'+esc(ev.name)+'</b><div style="font-size:10.5px;color:#8b96a3;margin-top:2px">独立评价项</div></td>'
      +'<td><span class="'+lcls.trim()+'">'+esc(ev.lv)+'</span></td>'
      +'<td style="font-size:11.5px;color:#243040">'+esc(ev.basisLine||'—')+'</td>'
      +'<td style="font-size:11.5px;color:#243040">'+(ev.obs.length?ev.obs.map(function(o){return '· '+esc(o);}).join('<br/>'):'—')+'</td>'
      +'<td style="font-size:11.5px">'+esc(ev.sugg||'—')+'</td></tr>');
  });
  S5.push('</tbody></table>');
  S5.push('<div class="warnbox" style="margin-top:8px"><b>判定口径：</b>'
    +(R.evals||[]).map(function(ev){
        return '<b>'+esc(ev.name)+'</b>：'+esc((ev.levels||[]).map(function(x){return x.lv+'＝'+x.cond;}).join('；'));
      }).join('<br/>')
    +'</div>');
  S5.push('</div>');

  /* ---- 依据与落位 ----
     2026-11-30 主人定：审查依据默认折叠，「点击查看」展开；展开后导出报告才体现，不展开则导出不体现 */
  S3.push('<details id="secDimsFold" style="margin:14px 0">'
    +'<summary style="font-size:13.5px;border-left:4px solid #b98f3f;padding-left:9px;margin:8px 0;cursor:pointer;user-select:none">'
    +'审查依据（四维子项命中情况）· 点击查看 / 收起</summary>');
  S3.push('<div class="sec" id="secDims">');

  (KB.aspects||[]).forEach(function(a){
    if(a.code==='E') return;
    S3.push('<table><thead><tr><th style="width:12%">'+esc(a.code+' '+a.name)+'</th><th style="width:16%">子项</th><th style="width:30%">审查要点</th><th style="width:16%">整改标签 / 措施族</th><th style="width:26%">本次命中的表述</th></tr></thead><tbody>');
    (a.items||[]).forEach(function(it){
      var m=R.dims.map[it.code]||{hits:0,sents:[],lv:0};
      var lvtx=['未提及','有描述无机制','有机制无记录','有记录且可追溯'][m.lv]||'';
      S3.push('<tr'+(m.hits?'':' class="na"')+'>'
        +'<td class="id">'+esc(it.code)+'</td>'
        +'<td><b>'+esc(it.name)+'</b><div style="font-size:10.5px;color:#8b96a3;margin-top:2px">'+esc(lvtx)+'</div></td>'
        +'<td style="font-size:11.5px;color:#5a6875">'+esc((it.reviews||[]).join('、'))+'</td>'
        +'<td style="font-size:11.5px">'+esc((it.tags||[]).map(tagShort).join(' / ')||'—')+'<div style="font-size:10.5px;color:#8b96a3;margin-top:2px">'+esc((it.families||[]).join(' / ')||'—')+'</div></td>'
        +'<td style="font-size:11.5px;color:#243040">'+(m.sents.length?m.sents.slice(0,2).map(function(s){return '· '+esc(s.slice(0,60));}).join('<br/>'):'—')+'</td>'
        +'</tr>');
    });
    S3.push('</tbody></table>');
  });
  S3.push('</div>');
  S3.push('</details>');

    /* 按 KB.layout.report 配置的顺序与开关装配报告模块（管理员可增减排布） */
  var secMap={secScore:S1.join(''),secEval:S5.join(''),secSummary:S2.join(''),secDims:S3.join('')};
  ((KB.layout&&KB.layout.report)||[]).forEach(function(b){ if(b.on!==false&&secMap[b.id]!=null) T.push(secMap[b.id]); });

T.push('<div class="srcbox">'
    +'数据来源：走访口述 '+R.stat.c1+' 字 / 项目经理补充 '+R.stat.c2+' 字；知识库 '+esc(KB.meta.ver)+'（更新于 '+esc(KB.meta.updated)+'）。<br/>'
    +'本表评分依据客观证据自动生成，'+esc(KB.cfg.simTag)+'。<br/>'
    +'共识别待整改事项 '+R.fixes.length+' 项，提取客户需求 '+R.sum.needs.length+' 条、项目亮点 '+R.hl.length+' 条。'
    +(PREREAD_NOTE?('<br/>'+esc(PREREAD_NOTE)):'')
    +'</div>');

  T.push('</div>');
  d.innerHTML=T.join('').replace(/color:#(5a6875|8b96a3|7a8593|b98f3f)/g,'color:#111');
  /* 2026-12-04 手机端表格可读性：给每张表套横向滚动容器（幂等）。表格保持电脑端宽度比例，
     手机端不再被压成十几像素一列，改为左右滑动查看。reportHtml() 克隆 doc 故导出 HTML 同步带上。 */
  wrapTables(d);
}
function wrapTables(root){
  if(!root) return;
  Array.prototype.slice.call(root.querySelectorAll('table')).forEach(function(t){
    if(t.parentNode && t.parentNode.classList && t.parentNode.classList.contains('tblScroll')) return; /* 幂等 */
    var box=document.createElement('div'); box.className='tblScroll';
    t.parentNode.insertBefore(box,t); box.appendChild(t);
  });
}

/* ---------------- 主流程 ----------------
   主人 2026-12-02 定：AI 开启时零号入场「预判读」——AI 只指认数值与原句，
   程序 + 知识库做资格审查官（verifyPreRead 逐字回原文核验），核验通过的注入
   buildScore / analyzeDims / extractInfo 三处；AI 关闭 / 超时 / 失败 / 全落空 →
   PREREAD=null，纯程序链路照旧（降级旁路），报告标注「AI 预判读未生效」。 */
function run(){
  if(RUNBUSY){ toast('诊断进行中，请稍候…'); return; }
  var T1=($('tx').value||'').trim(), T2=($('tx2').value||'').trim();
  if(!T1 && !T2){ toast('请先录入走访口述或项目经理补充信息'); return; }
  /* 主人 2026-12-02 两条批注：①点击诊断没立刻弹到上面 → 入口即回顶部，不等预判读/分步重放结束；
     ②补入信息重跑后下方旧评分分析页面没关 → 入口无条件先藏旧报告（原来只在 aiOn 时藏，且在 runCore 里，重跑闪现）。 */
  window.scrollTo({top:0,behavior:'smooth'});
  var crHide=document.getElementById('cardReport'); if(crHide) crHide.hidden=true;
  /* 测试钩子优先（一次性消费，test_yulong D 组用）：模拟 AI 预判读返回，走同一条核验链 */
  if(PREREAD_MOCK){
    var mock=PREREAD_MOCK; PREREAD_MOCK=null;
    pReset(); treeMode(false); RUNBUSY=true;   /* 先 pReset（内部 treeMode(true)），再切诊断态：顺序反了会停在树状图 */
    pNow('AI 预判读 · 通读全文…'); paintProgress(12,0,'AI 预判读 · 通读全文…');
    var TT0=T1+'\n'+T2;
    PREREAD=verifyPreRead(mock,TT0);
    PREREAD_NOTE = PREREAD
      ? ('AI 预判读生效：采纳评分项 '+PREREAD.stat.k+' 项 / 维度句 '+PREREAD.stat.d+' 项 / 痛点 '+PREREAD.stat.p+' 条 / 亮点 '+PREREAD.stat.h+' 条（均经原文逐字核验）')
      : 'AI 预判读未生效：AI 指认均未通过原文核验，已整体回落程序链路';
    RUNBUSY=false; runCore(); return;
  }
  var llm=window.__llm;
  var useAI=!!(llm&&llm.cfg&&llm.cfg().on&&typeof llm.preRead==='function');
  if(!useAI){ PREREAD=null; PREREAD_NOTE=''; runCore(); return; }
  pReset(); treeMode(false); RUNBUSY=true;   /* 先 pReset（内部 treeMode(true)），再切诊断态：顺序反了会停在树状图 */
  pNow('AI 预判读 · 通读全文（约 10-30 秒）…');
  paintProgress(12,0,'AI 预判读 · 通读全文…');
  var TT=T1+'\n'+T2, gen=RUNGEN;
  llm.preRead(TT).then(function(pr){
    if(gen!==RUNGEN){ RUNBUSY=false; return; }   /* 中途清空/重置：作废 */
    RUNBUSY=false;
    PREREAD=verifyPreRead(pr,TT);
    PREREAD_NOTE = PREREAD
      ? ('AI 预判读生效：采纳评分项 '+PREREAD.stat.k+' 项 / 维度句 '+PREREAD.stat.d+' 项 / 痛点 '+PREREAD.stat.p+' 条 / 亮点 '+PREREAD.stat.h+' 条（均经原文逐字核验）')
      : 'AI 预判读未生效：AI 指认均未通过原文核验，已整体回落程序链路';
    runCore();
  }).catch(function(e){
    if(gen!==RUNGEN){ RUNBUSY=false; return; }
    RUNBUSY=false;
    PREREAD=null;
    PREREAD_NOTE='AI 预判读未生效'+(e&&e.code?('（'+e.code+'）'):'')+'，已回落程序链路';
    runCore();
  });
}
function runCore(){
  KPIDIRTY=false;   /* 任何一次完整诊断都会消化掉待生效标注 */
  pReset();
  treeMode(false);              /* 进入诊断态：右侧切换为进度环+判定日志（过渡动画） */
  var meta={
    name:($('mName').value||'').trim()||'未命名项目',
    type:$('mType').value, date:$('mDate').value||ymd(),
    head:($('mHead').value||'').trim()||'—',
    conf:($('mConf').value||'').trim()||'—'
  };
  var T1=($('tx').value||'').trim(), T2=($('tx2').value||'').trim(), T=T1+'\n'+T2;
  if(!T1 && !T2){ toast('请先录入走访口述或项目经理补充信息'); RUNBUSY=false; treeMode(true); return; }

  /* 同步计算开始：显示层静音，paintRail/pLog/pNow 只记录，最后统一分步重放 */
  PMUTE=true; PBUF=[]; NOWBUF=[];
  pNow('S1 文本归一…'); paintRail(0);
  pLog('S1','输入文本 '+T.length+' 字：走访口述 '+T1.length+' 字，项目经理补充 '+T2.length+' 字。', 'ok');
  if(PREREAD_NOTE) pLog('S1',PREREAD_NOTE,PREREAD?'ok':'warn');

  paintRail(1); pNow('S2 四维子项命中扫描…');
  var D=analyzeDims(T);
  var pers=D.present;
  pLog('S2','四维 '+pers.length+' 个子项命中：'+pers.map(function(c){return c;}).join('、')+ (pers.length?'':'（未识别到子维度关键词）'), pers.length?'ok':'warn');

  paintRail(2); pNow('S3 关键指标抽取…');
  renderKpi();
  pLog('S3','按 12 项可量化评分项扫描数值；已存在的手工录入优先保留。','ok');

  paintRail(3); pNow('S4 信息提取（需求/痛点/亮点）…');
  var E=extractInfo(T1,T2);
  /* 主人 2026-12-02 定：AI 预判读指认的痛点/亮点原句并入候选池（已过逐字核验），
     门槛判定、去重、措施收敛全部走程序链路 */
  if(PREREAD){
    (PREREAD.pains||[]).forEach(function(p){
      if(!p||!p.t||E.pains.some(function(x){return x.t===p.t;})) return;
      E.pains.push({t:p.t,neg:isNeg(p.t),src:'AI 预判读'});
    });
    (PREREAD.hls||[]).forEach(function(h){
      if(!h||!h.t||E.hls.some(function(x){return x.t===h.t;})) return;
      E.hls.push(applyExcellentGate(gateHl({t:h.t,pos:hasAny(h.t,KB.extract.hl.pos),
        num:(listNums(h.t).length?listNums(h.t)[0]:null),
        sus:!!hasAny(h.t,SUSL),show:!!hasAny(h.t,SHOWL),src:'AI 预判读'})));
    });
  }
  pLog('S4','客户需求 '+E.needs.length+' 条 / 项目痛点 '+E.pains.length+' 条 / 亮点候选 '+E.hls.length+' 条（门槛判定后入报告）。', E.needs.length||E.pains.length?'ok':'warn');

  paintRail(4); pNow('S5 评分赋分（100 分制 + K 折算）…');
  var S=buildScore(T,D.map);
  pLog('S5','Part.1 '+S.parts.P1+' / Part.2 '+S.parts.P2+' / Part.3 '+S.parts.P3+'；不适用满分合计 '+S.naSum+'；待确认 '+S.pend.length+' 项。','ok');

  paintRail(5); pNow('S6 痛点归类、措施收敛与优先级排序…');
  var F=buildFixes(E.pains,D.map);

  /* 红灯补录：全量文本扫描命中、但痛点提取没抓到的红灯，直接落一条 P0 整改 */
  var RFH=scanRedFlags(T);
  var rfAdded=0;
  RFH.forEach(function(r){
    var dup=F.some(function(f){
      if(f.jd.rf.indexOf(r.code)>=0) return true;
      /* 只按「同一句已被收录」去重，避免 sameTopic 把不同维度的句子误并 */
      return (f.evidence||[]).some(function(e){ return e.indexOf(r.sent)>=0 || r.sent.indexOf(e)>=0; });
    });
    if(dup) return;
    var m=mapDim(r.sent); if(!m) return;
    var nf=makeFix(m,[{t:r.sent,neg:false,src:'红灯扫描'}]);
    nf.jd=deep(nf.jd); nf.jd.rf=[r.code]; nf.jd.verdict='problem';
    nf.pri='P0'; nf.stars=5; nf.urg='高';
    nf.thing='【红灯 '+r.code+' '+r.name+'】'+r.sent;
    F.push(nf); rfAdded++;
  });
  if(rfAdded){
    F.sort(function(a,b){
      if(a.pri!==b.pri) return a.pri<b.pri?-1:1;
      if(a.stars!==b.stars) return b.stars-a.stars;
      return 0;
    });
  }
  pLog('S6','判定标准A：红灯扫描命中 '+RFH.length+' 条'+(rfAdded?'（其中 '+rfAdded+' 条由全量扫描补录为 P0）':'')+'；整改事项 '+F.length+' 项。', RFH.length?'warn':'ok');

  // 亮点 → Part.4 加分项
  var hlAll=dedupHl(E.hls.filter(function(h){return h.level==='亮点'||h.level==='阶段性成效';})
                 .sort(function(a,b){return b.gate-a.gate;}));
  /* 主人 2026-12-01 定：亮点候选按「同一件事」去重，信息更完整的一条保留；
     速览亮点 TOP、详细报告优势栏、Part.4 加分项共用这份去重后的候选 */
  // Part.4 加分项按「项目创新 / 风险预防」两类分别落位（严格对应模板两行）
  var INNOV=['创新','首创','改善','标杆','推广','借鉴','自动化','减员','库位','目视化','精益'],
      RISK=['风险','预防','隐患','预案','规避','安全','稽核','审计','合规','闭环'];
  function pickBonus(kw){
    /* 主人 2026-12-02 定：Part.4 加分只认真亮点（level=亮点），
       改善未达优秀被降为阶段性成效的不得计入加分 */
    var hit=hlAll.filter(function(h){return h.level==='亮点' && hasAny(h.t,kw);});
    return hit.length?hit[0]:null;
  }
  var bInnov=pickBonus(INNOV), bRisk=pickBonus(RISK);
  function clean(s){ return String(s).replace(/^\[补充\]\s*/,'').replace(/^项目亮点[：:]\s*/,''); }
  var bonus={}, focus=[];
  bonus['SC-P4-01']= bInnov?{content:clean(bInnov.t),got:bInnov.show?5:3,state:bInnov.show?'达成':'部分达成',
      sugg:'依据：'+bInnov.why.join(' / ')}:{content:'',got:0,state:'',sugg:'未见可计入的项目创新事项'};
  bonus['SC-P4-02']= bRisk?{content:clean(bRisk.t),got:bRisk.show?5:3,state:bRisk.show?'达成':'部分达成',
      sugg:'依据：'+bRisk.why.join(' / ')}:{content:'',got:0,state:'',sugg:'未见可计入的风险预防事项'};
  if(bInnov&&bRisk&&clean(bInnov.t)===clean(bRisk.t)) bonus['SC-P4-02']={content:'',got:0,state:'',sugg:'未单独识别到风险预防类事项'};
  var P4=0; for(var bk in bonus) P4+=bonus[bk].got||0;

  var base=S.parts.P1+S.parts.P2+S.parts.P3;
  var K=(1+S.naSum/100);
  var total=round1(round1(base*K)+P4);

  var uHigh=F.filter(function(f){return f.urg==='高';}).length;
  var due=KB.priority.lead;
  F.forEach(function(f){ f.due=addDays(meta.date,due[f.pri]||30); f.owner=ownerOf(f.thing); f.att=f.primary&&f.primary.todo?'':'需图文作证'; f.tip=tipOf(f); });

  /* 主人 2026-12-03 二次纠正：严格按《项目走访报告写作要求与技巧》§四 B3 三段式——
     项目概述={项目名}（人数/类型），{利润达成}；核心竞争力方面={优势}，{短板}；
     精益运营方面={精益改善总体评价}。不再写「7/7 子项有描述」「未见相关描述」「已有 N 项相关描述」。 */
  var profitTxt='利润达成情况待补充';
  (function(){
    for(var i=0;i<S.rows.length;i++){ var o=S.rows[i];
      if(o.row.id==='SC-P1-01'&&o.state==='OK'){
        var mn=String(o.actual||'').match(/\d+(?:\.\d+)?/);
        profitTxt=mn?('累计利润达成率 '+mn[0]+'%'+(o.got>=o.row.max?'，已达目标':'，未达目标')):'累计利润达成率待核对';
        break;
      } }
  })();
  var metaBits=(meta.name||'本项目');
  var metaTags=[meta.head,meta.type].filter(function(x){return !!x && String(x)!=='—' && String(x)!=='-';});
  if(metaTags.length) metaBits+='（'+metaTags.join('，')+'）';
  var overview=metaBits+'，'+profitTxt+'。';

  /* 只取完整短句，不为字数砍断语义（主人 2026-11-23 定：表达完整 > 精简 > 字数） */
  function keyClause(s,max){
    /* 必须先剥前缀再 condense：condense 开头会去行首标点，会把「［成效］【维度】」打残成「成效］维度】内容」 */
    var t=String(s||'');
    for(var k=0;k<3;k++){
      t=t.replace(/^［?成效］?/,'').replace(/^\[?成效\]?/,'')
         .replace(/^【[^】]*】?/,'')
         .replace(/^[^\u4e00-\u9fa5A-Za-z0-9]+/,'');
    }
    t=condense(t);
    t=t.replace(/^[^\u4e00-\u9fa5A-Za-z0-9]+/,'').replace(/[。；;]$/,'').trim();
    if(t.length<=max) return t;
    var arr=t.split(/[，,；;]/), out=arr[0]||'';
    for(var i=1;i<arr.length;i++){ if(out.length+arr[i].length+1>max) break; out+='，'+arr[i]; }
    return out||t.slice(0,max);
  }
  var advPick=topHl(hlAll,1);
  var advLine=advPick.length?keyClause(advPick[0],36):'四维管理体系总体运行平稳';
  var prank={P0:0,P1:1,P2:2,P3:3};
  var painPick=F.slice().sort(function(a,b){return (prank[a.pri]-prank[b.pri])||(b.stars-a.stars);})[0];
  var painLine=painPick?keyClause(painPick.thingShow||painPick.thing,30):'未识别突出短板';
  var aspect=advLine+'，短板为'+painLine+'。';

  var leanAll=((D.map['A6']&&D.map['A6'].sents)||[])
    .concat(hlAll.map(function(h){return h.t;}))
    .concat((E.pains||[]).map(function(p){return p.t;})).join(' ');
  var leanKeys=[];
  if(/获评优|评优|发表会|案例看板/.test(leanAll)) leanKeys.push('精益改善案例获评优并展示');
  var pm=leanAll.match(/改善提案\s*(\d+)\s*件/);
  if(pm) leanKeys.push('改善提案'+pm[1]+'件');
  var sv=leanAll.match(/减员\s*(\d+)\s*人[^，。]{0,12}?节约\s*([\d.]+)\s*万元/);
  if(sv) leanKeys.push('减员'+sv[1]+'人、月节约'+sv[2]+'万元');
  if(/改善案例尚未成册|未成册|沉淀不足/.test(leanAll)) leanKeys.push('案例成册与沉淀待完善');
  if(!leanKeys.length) leanKeys.push('精益改善成果待系统梳理与沉淀');
  var leanTxt=leanKeys.slice(0,2).join('，')+'。';



  R={
    meta:meta, dims:D, score:S, parts:{P1:S.parts.P1,P2:S.parts.P2,P3:S.parts.P3,P4:P4},
    K:Math.round(K*100)/100, total:total, bonus:bonus, fixes:F, hl:hlAll,
    pendIds:S.pend.map(function(x){return x.id;}),
    stat:{c1:T1.length,c2:T2.length,uHigh:uHigh,dimHit:pers.length},
    sum:{
      overview:overview, aspect:aspect, lean:leanTxt,
      /* 主人 2026-12-03 定：客户需求同样书面化，不照搬口述原句 */
      needs:dedupTexts(E.needs.map(function(x){return condense(x.t);})),
      hl:topHl(hlAll,6),
      pain:dedupTexts(F.map(function(f){return f.thingShow||f.thing;})).slice(0,6),
      /* 主人 2026-10-22 定：重点提升/打造事项 1~4 条均可，按优先级取 P0→P3；不足时用真实亮点补「优势深化」 */
      focus:focusTop(F,hlAll,4),
      pains:E.pains, needsRaw:E.needs
    }
  };
  /* 独立评价项：客户满意度 / 员工满意度（结合四维结果 + 输入 + Part.3 判定） */
  R.evals=buildEvals(R,T);

  R.json={
    project:meta, kb:{ver:KB.meta.ver,updated:KB.meta.updated},
    input:{oral:T1.length,supp:T2.length},
    dims_hit:pers, dims_detail:D.map,
    scores:{rows:S.rows.map(function(o){return {id:o.row.id,name:o.row.name,target:o.row.target,actual:o.actual,state:o.state,got:o.got,max:o.row.max,suggest:o.sugg};}),
            parts:{P1:S.parts.P1,P2:S.parts.P2,P3:S.parts.P3,P4:P4},base:base,K:Math.round(K*100)/100,total:total,na_sum:S.naSum,
            pending:S.pend.map(function(x){return x.n;}),pend_ids:S.pend.map(function(x){return x.id;})},
    extraction:{needs:E.needs,pains:E.pains.length,highlights:hlAll.map(function(h){return {t:h.t,level:h.level,gate:h.gate,why:h.why};})},
    fixes:F.map(function(f){return {pri:f.pri,dim:f.dim,dim_name:f.dimName,tags:f.tags.map(tagShort),stars:f.stars,urgency:f.urg,
      thing:f.thing, action:(f.primary&&f.primary.todo)?'措施待补充':((f.primary&&f.primary.act)?f.primary.act.id:'—'),
      judge:{five:{D1:f.jd.D.D1.sc,D2:f.jd.D.D2.sc,D3:f.jd.D.D3.sc,D4:f.jd.D.D4.sc,D5:f.jd.D.D5.sc},total:f.jd.total,
             red_flags:f.jd.rf,verdict:f.jd.verdict,weak:f.jd.weak,confidence:f.jd.conf,methods:f.methods,from_method:f.fromMethod},
      owner:f.owner,due:f.due};}),
    evals:(R.evals||[]).map(function(e){return {id:e.id,name:e.name,level:e.lv,basis:e.basisLine,suggest:e.sugg,part3:{got:e.got,max:e.max}};}),
    rules_ver:(KB.rules&&KB.rules.src)?KB.rules.src.join(' / '):'',
    note:KB.cfg.simTag
  };

  /* 覆盖度检查：逐条核对子项是否被输入覆盖，未覆盖项生成追问话术 */
  LAST.D=D; LAST.S=S;
  R.cover=buildCover(D,S); CV=R.cover;
  renderReport();
  renderCover();
  pLog('COVER','覆盖度 '+CV.stat.rate+'%：已覆盖 '+CV.stat.full+' / 待补充 '+CV.stat.gap+'（必须补 '+CV.stat.must+'）/ 不适用 '+CV.stat.na+' / 评分缺数 '+CV.stat.score, CV.stat.must?'warn':'ok');
  pLog('S6','整改事项 '+F.length+' 项，其中 P0 '+F.filter(function(f){return f.pri==='P0';}).length+' / P1 '+F.filter(function(f){return f.pri==='P1';}).length+' 项；IT 类 '+F.filter(function(f){return f.primary&&f.primary.todo;}).length+' 项标记为「措施待补充」。','ok');
  pLog('TOTAL','Part 合计 '+base+' × K='+(Math.round(K*100)/100)+' + 加分 '+P4+' = '+total+' 分（'+KB.cfg.simTag+'）','ok');
  paintRail(6);
  PMUTE=false;                  /* 同步计算结束，恢复显示层 */
  /* 2.4 修缮（主人 2026-11-30 定）：AI 开启时内置规则完成≠诊断完成——
     环分步爬到 90% 后停「AI 分析中」、报告区不展示，AI 融入完成才 100% 出报告。 */
  var aiOn=!!(window.__llm&&window.__llm.cfg&&window.__llm.cfg().on);
  if(aiOn){ var cr0=document.getElementById('cardReport'); if(cr0) cr0.hidden=true; }  /* 幂等：run() 入口已先藏，这里兜底（例如直接调 runCore 的测试路径） */
  /* 2026-12-01 主人批注「点击后直接是90%」：S1–S6 分步重放，每 150ms 一帧，
     环 14%→28%→43%→57%→71%→86%→90% 平滑爬升，日志按步骤逐批落位 */
  var gen=RUNGEN;
  (function replay(){
    var i=0;
    (function next(){
      if(gen!==RUNGEN) return;    /* 中途清空/重置：作废本次重放 */
      if(i>6){ finish(); return; }
      paintRail(i);
      if(NOWBUF[i]) pNow(NOWBUF[i]);
      (PBUF||[]).forEach(function(e){ if(!e.shown&&e.step<=i){ e.shown=true; plogDom(e); } });
      var w=$('plog'); if(w) w.scrollTop=w.scrollHeight;
      i++; setTimeout(next,150);
    })();
  })();
  function finish(){
    if(RUNGEN!==gen) return;
    PBUF=null;
    setPill('已生成');
    openBlk('bCover');            /* 2.4：覆盖度检查默认折叠，出结果自动展开 */
    var rt=$('rptTag'); if(rt) rt.textContent=total+' 分 · '+F.length+' 项待整改';
    if(aiOn){
      ringAI(true);
      pNow('AI 增强分析中…');
      window.scrollTo({top:0,behavior:'smooth'});
    } else {
      reportReady();
    }
    /* 主人 2026-10-27 定：AI 开关开启时，报告生成后自动执行 AI 辅助诊断（不再放散落小按钮） */
    if(window.__llm&&window.__llm.maybeAuto) window.__llm.maybeAuto();
    RUNBUSY=false;
  }
}
/* 报告完全就绪（未开 AI：run 完成即调；开 AI：aiDone 回调调）——100%、展示报告区、弹速览、滚到报告 */
function reportReady(){
  ringAI(false);
  var cr=document.getElementById('cardReport'); if(cr) cr.hidden=false;
  pNow('完成');
  if(R) showLead(R);            /* 2.4 需求③：领导版速览卡（AI 诊断完成后才给，主人 2026-11-30 定） */
  var d=$('doc');
  if(d) window.scrollTo({top:(d.getBoundingClientRect().top+window.scrollY-70),behavior:'smooth'});
}
/* 进度环 AI 态（兼容封装，统一走 paintProgress）：busy=true 停 90%「AI 分析中」脉动；false 恢复 100% 完成 */
function ringAI(busy){
  paintProgress(busy?90:100,6,busy?'AI 增强分析中…':'已完成 · 报告已生成');
}
function ownerOf(s){
  var t=String(s||'');
  /* 显式指定优先：责任人：李四 */
  var m0=t.match(/责任人[：: ]*([\u4e00-\u9fa5]{2,4})/);
  if(m0) return m0[1];
  /* 主人 2026-12-03 截图批注：「标识的布置还没落实」曾被截成责任人「布置还没」。
     否定/未完成词（还没/尚未/待/未…）与「的」结尾一律不是责任人。 */
  var ms=t.match(/[\u4e00-\u9fa5]{2,4}(?:负责|牵头|跟进|落实)/g)||[];
  for(var i=0;i<ms.length;i++){
    var m=ms[i].match(/^([\u4e00-\u9fa5]{2,4})(?:负责|牵头|跟进|落实)$/);
    if(!m) continue;
    var w=m[1];
    if(/未|没|待|尚|暂|无|难|需|应|要|拟|的$/.test(w)) continue;
    return w;
  }
  return '待指定';
}
function tipOf(f){
  if(f.urg==='高' && /限期|截止|要求/.test(f.thing)) return '客户已提出明确时限，须优先闭环';
  if(f.tags.indexOf('TAG-DT')>=0) return '需同步核对系统口径与实际口径';
  if(f.tags.indexOf('TAG-V')>=0) return '整改后须留存图文作证，便于看板展示';
  return '';
}

/* ---------------- 导出 ---------------- */
function csvOf(){
  var rows=[['Part','一级维度','名称','目标','实际','达成情况','得分','满分','建议']];
  (KB.score.parts||[]).forEach(function(pt){
    R.score.rows.filter(function(o){return o.row.part===pt.part;}).forEach(function(o){
      var reach=o.state==='NA'?'不适用':(o.state==='TBD'?'待确认':(o.got>=o.row.max?'达标':(o.got>0?'部分达成':'未达成')));
      rows.push([pt.title,o.row.l1||'',o.row.name||'',o.row.target||'',String(o.actual||'').replace(/\s+/g,' '),reach,o.state==='NA'?'N/A':o.got,o.row.max,o.sugg||'']);
    });
  });
  rows.push([]);
  rows.push(['小计','Part.1='+R.parts.P1,'Part.2='+R.parts.P2,'Part.3='+R.parts.P3,'Part.4='+R.parts.P4,'基准='+(R.parts.P1+R.parts.P2+R.parts.P3),'K='+R.K,'总得分='+R.total]);
  rows.push([]);
  rows.push(['优先级','维度','子项','标签','星级','事项','建议行动项','责任人','交期']);
  R.fixes.forEach(function(f){
    rows.push([f.pri,f.dim+' '+f.dimName,f.dimName,f.tags.map(tagShort).join('/'),'★'.repeat(f.stars),
      f.thing.replace(/\s+/g,' '),
      (f.primary&&f.primary.todo)?'措施待补充':((f.primary&&f.primary.act)?f.primary.act.act.n:'—'),
      f.owner,f.due]);
  });
  return rows.map(function(r){return r.map(function(c){return '"'+String(c==null?'':c).replace(/"/g,'""')+'"';}).join(',');}).join('\r\n');
}
/* 2026-12-04 手机端保存：能力探测尝试链（主人定：不按浏览器名拦截，先让所有浏览器都能存，
   实在存不了才提示跳转。UA 只用于兜底提示文案，绝不拦下载）。
   技术依据：iOS 第三方浏览器走 WKWebView，download/blob 受限（WebKit bug 220461），但 Web Share
   文件分享在 Safari 15+ 可用；安卓 Chromium WebView 多数能直接下载，Web Share 86+ 亦可。
   尝试顺序：
     ① 系统浏览器（桌面/Safari/原生 Chrome/华为/小米等）→ 直接 Blob 下载，零打扰；
     ② 受限容器（微信/QQ/UC/夸克/百度等）→ 先试 Web Share 文件分享，能存即存；
     ③ Web Share 不可用 → Blob 下载兜底（新版容器可能已支持）→ 同时给一次跳转引导。
   UA 关键词据 UA 解析权威表。 */
function inWeixin(){ return /MicroMessenger/i.test(navigator.userAgent||''); }
function inQuark(){ return /Quark/i.test(navigator.userAgent||''); }
function uaPlatform(){
  var ua=navigator.userAgent||'';
  if(/HarmonyOS|OpenHarmony|ArkWeb/i.test(ua)) return 'harmony';
  if(/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  if(/Android/i.test(ua)) return 'android';
  return 'other';
}
function sysBrowserName(pf){
  return pf==='ios' ? 'Safari' : pf==='harmony' ? '系统浏览器' : 'Chrome（或系统浏览器）';
}
/* 受限 App 容器 / 第三方内核：仅决定是否给兜底引导，不拦截 */
function restrictedApp(ua){
  return /MicroMessenger|wxwork|M?QQBrowser|(?:^|[\s;])QQ\/|UCBrowser|UCWEB|Quark|baidubrowser|baiduboxapp|BIDUBrowser|SogouMobileBrowser|MetaSr|360Browser|QIHU|Weibo|AlipayClient|DingTalk|Toutiao|NewsArticle|aweme|Lark|Feishu/i.test(ua);
}
/* iOS 原生 Safari：含 Safari/ 且不含第三方/容器标识 */
function isIOSSafari(ua){ return /Safari\//i.test(ua) && !restrictedApp(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua); }
/* 系统浏览器 = 用户可直接下载、无需引导的环境 */
function isSystemBrowser(ua,pf){
  if(pf==='other') return true;
  if(restrictedApp(ua)) return false;
  if(pf==='ios') return isIOSSafari(ua);   /* iOS 只有原生 Safari 算系统浏览器 */
  return true;                              /* 安卓/鸿蒙非容器：原生 Chrome / 华为 / 小米 / OPPO / vivo / 三星 */
}
/* Blob 下载（通用兜底）：所有浏览器都先试 */
function blobDownload(name,txt,type){
  var b=new Blob([txt],{type:type||'text/plain;charset=utf-8'}),u=URL.createObjectURL(b),a=document.createElement('a');
  a.href=u;a.download=name;document.body.appendChild(a);a.click();setTimeout(function(){URL.revokeObjectURL(u);a.remove();},400);
}
/* Web Share 文件分享（Safari15+/Chrome86+）：回调 'shared'|'cancel'|'no'。
   接受文本(txt)或 Blob(blob) 两种载荷；加 1200ms 超时兜底——canShare 可能误报 true、
   share() Promise 可能永不回调（部分 WebView），超时按 'no' 走下载兜底，避免保存卡死。回调只执行一次。 */
function webShareFile(name,data,type,cb){
  var fired=false;
  function done(r){ if(fired) return; fired=true; cb(r); }
  try{
    if(!navigator.share||!navigator.canShare||!window.File){ done('no'); return; }
    var f=(data instanceof Blob)
      ? new File([data],name,{type:type||data.type||'application/octet-stream'})
      : new File([data],name,{type:type||'text/plain;charset=utf-8'});
    if(!navigator.canShare({files:[f]})){ done('no'); return; }
    var timer=setTimeout(function(){ done('no'); },1200);
    navigator.share({files:[f],title:name}).then(function(){ clearTimeout(timer); done('shared'); })
      .catch(function(e){ clearTimeout(timer); done(e&&e.name==='AbortError'?'cancel':'no'); });
  }catch(e){ done('no'); }
}
/* 兜底引导：只提示，不拦截。给"系统浏览器名"便于用户照着找 */
function jumpTip(pf){
  var sys=sysBrowserName(pf);
  if(inWeixin()) toast('若没保存成功：点右上角「···」→「在浏览器打开」→用'+sys+'再存',4600);
  else toast('若没保存成功：点「分享 / 菜单」→「用'+sys+'打开」（或复制网址到'+sys+'）再存',5200);
}
/* 打印类入口：不拦截，仅受限容器给一次轻量引导 */
function saveGuard(){
  var ua=navigator.userAgent||'',pf=uaPlatform();
  if(!isSystemBrowser(ua,pf)) jumpTip(pf);
  return true;
}
/* 文件保存主入口：先试下载，实在不行才提示 */
function dl(name,txt,type){ saveBlob(name,txt,type); }
/* 通用保存入口（文本或 Blob 均可）：系统浏览器直接下载；受限容器先试 Web Share，
   失败再 Blob 下载兜底，都试过才给跳转引导。2026-12-04 图片保存也接进来。 */
function saveBlob(name,data,type){
  var ua=navigator.userAgent||'',pf=uaPlatform();
  if(isSystemBrowser(ua,pf)){ blobDownload(name,data,type); return; }
  webShareFile(name,data,type,function(r){
    if(r==='shared'||r==='cancel') return;   /* 存好了 / 用户主动取消，不打扰 */
    blobDownload(name,data,type);             /* 兜底：新版容器可能已支持 blob 下载 */
    jumpTip(pf);                             /* 都试过了，给跳转引导 */
  });
}
/* 导出种子（发版用）：把本机当前知识库序列化成 01_seed.js，交给管理员发布到云端程序
   主人 2026-11-06 定（甲方案：半自动发版）——后台改完 → 导出 → 发版 → 所有人下次打开即最新 */
function seedText(){
  var o=JSON.parse(JSON.stringify(KB));
  if(o.cfg){ delete o.cfg.adminKey; }              /* 双保险：明文密钥绝不外带 */
  o.meta=o.meta||{};
  o.meta.ver=String(o.meta.ver||'2.0.0');
  o.meta.schema=Number(o.meta.schema||1);
  o.meta.updated=ymd();
  return '/* 知识库种子 —— 由后台「导出种子（发版用）」生成 '+ymd()+'，用于发布到云端程序 */\n'
    +'window.__KB_SEED__ = '+JSON.stringify(o,null,1)+';\n';
}
function exportSeed(){
  try{
    var txt=seedText();
    dl('01_seed.js',txt,'application/javascript;charset=utf-8');
    toast('已导出 01_seed.js（v'+KB.meta.ver+'），交给管理员发版即可');
  }catch(e){ toast('导出失败：'+e.message); }
}
function reportHtml(){
  var css=Array.prototype.slice.call(document.styleSheets).length;
  /* 2026-11-30 主人定：审查依据默认折叠——只有展开状态下导出才体现，否则导出报告不包含该节 */
  var docEl=$('doc'), clone=docEl.cloneNode(true);
  var live=$('secDimsFold'), fold=clone.querySelector('#secDimsFold');
  if(fold&&live&&!live.open) fold.remove();
  return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>'+esc(R.meta.name)+' 项目运营诊断报告</title>'
   +'<style>body{font-family:"Microsoft YaHei",system-ui,sans-serif;background:#f3efe6;margin:0;padding:24px;color:#1b2430}'
   +'.wrap{max-width:1100px;margin:0 auto;background:#fffdf7;border-radius:14px;overflow:hidden;box-shadow:0 6px 24px rgba(0,0,0,.08)}'
   +'h4{font-size:13.5px;border-left:4px solid #b98f3f;padding-left:9px;margin:18px 0 8px}'
   +'/* 手机端表格横向滑动：容器可滚，表格保持 min-width，不再压缩列宽 */'
   +'.tblScroll{width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch;overscroll-behavior-x:contain}'
   +'table{width:100%;border-collapse:collapse;font-size:12.3px}@media(max-width:979px){.tblScroll table{min-width:900px}}'
   +'th,td{border:1px solid #ddd4c0;padding:7px 9px;text-align:left;vertical-align:top}'
   +'th{background:#f0e9da}td.num{text-align:center}tr.na td{color:#8b96a3;background:#f6f3ec}tr.tbd td{background:#fdf6e8}'
   +'.totalbox{border:1px solid #b98f3f;border-radius:12px;padding:12px;margin-top:10px}.big{font-size:22px;font-weight:700}'
   +'.fm{font-size:12px;color:#5a6875;margin-top:4px;font-family:Consolas,monospace}'
   +'.warnbox{border-left:4px solid #d79a3c;background:#fff8ec;padding:9px 12px;font-size:12.3px;margin-top:8px;color:#6b4e14}'
   +'.tag{font-size:10.5px;padding:2px 7px;border-radius:99px;background:#f0e9da;color:#6d5a2c}'
   +'.rh{border-bottom:2px solid #1b2430;padding:20px 24px 10px}.who{font-size:12.5px;color:#5a6875;line-height:1.7}'
   +'.srcbox{font-size:11.5px;color:#7a8593;border-top:1px dashed #ddd4c0;margin:16px 24px 0;padding:12px 0 24px;line-height:1.8}'
   +'.in{padding:0 24px 8px}@media print{body{background:#fff;padding:0}.wrap{box-shadow:none}}</style></head><body><div class="wrap">'
   +clone.innerHTML.replace(/<button class="aifix"[\s\S]*?<\/button>/g,'')+'</div></body></html>';
}

/* ---------------- 页面布局（管理员可增减与排布） ---------------- */
function applyLayout(){
  try{
    [['input','cardIn'],['proc','cardProc']].forEach(function(pair){
      var arr=(KB.layout&&KB.layout[pair[0]])||[], parent=document.getElementById(pair[1]);
      if(!parent) return;
      arr.forEach(function(b){
        var el=document.getElementById(b.id); if(!el) return;
        el.style.display=(b.on===false)?'none':'';
        parent.appendChild(el); /* 按 配置顺序 重排 DOM */
      });
      var anyOn=arr.some(function(b){return b.on!==false;});
      parent.style.display=anyOn?'':'none';
    });
  }catch(e){}
}

/* ---------------- 管理员密钥验证 ---------------- */
var adminOK=false;
function adminOpen(){
  $('modal').classList.add('on');
  if(!adminOK){ renderLock(); return; }
  $('adminState').textContent='当前 v'+KB.meta.ver+' · 更新于 '+KB.meta.updated+(KBDirty?' · 有未保存改动':'');
  adminRender();
}
function renderLock(){
  var h=$('mhead');
  if(h) Array.prototype.forEach.call(h.querySelectorAll('button'),function(b){ if(b.id!=='btnClose') b.style.display='none'; });
  $('adminState').textContent='🔒 管理员验证';
  $('mbody').innerHTML='<div class="actcard" style="max-width:420px;margin:30px auto"><div class="t">请输入管理员密钥</div>'
   +'<div class="field" style="margin-top:12px"><label>密钥</label><input id="adminKeyIn" type="password" placeholder="管理员密钥" /></div>'
   +'<div style="margin-top:10px;display:flex;gap:8px"><button class="btn teal sm" id="btnKeyGo" type="button">验证进入</button>'
   +'<button class="btn ghost sm" id="btnKeyCancel" type="button">取消</button></div>'
   +'<div style="font-size:11.5px;color:#8aa;margin-top:10px">密钥可在进入后台后于「概览与总控」页签修改。</div></div>';
  $('btnKeyGo').addEventListener('click',tryKey);
  $('btnKeyCancel').addEventListener('click',function(){ $('modal').classList.remove('on'); });
  $('adminKeyIn').addEventListener('keydown',function(e){ if(e.key==='Enter') tryKey(); });
  setTimeout(function(){ try{ $('adminKeyIn').focus(); }catch(e){} },60);
}
function tryKey(){
  var v=($('adminKeyIn').value||'').trim();
  /* 只做哈希比对：页面源码与导出文档里都没有明文密钥（主人 2026-11-06 定） */
  var okv=false;
  try{ okv=!!(v && KB.cfg && KB.cfg.adminKeyHash && akHash(v)===String(KB.cfg.adminKeyHash)); }catch(e){}
  if(okv){
    adminOK=true;
    var h=$('mhead'); if(h) Array.prototype.forEach.call(h.querySelectorAll('button'),function(b){ b.style.display=''; });
    $('adminState').textContent='当前 v'+KB.meta.ver+' · 更新于 '+KB.meta.updated;
    adminRender(); toast('管理员验证通过');
  }else{ toast('密钥不正确，无法进入后台'); }
}

/* ---------------- 知识库 MD 分卷导出 / 导入 ---------------- */
function mdVols(){
  var J=function(o){return JSON.stringify(o);};
  var SEC={};   /* 分节：id → markdown（每个分节自带 <!--KBVOL:NN--> 卷标记） */
  var vstamp='导出时间：'+ymd()+'　版本：v'+KB.meta.ver;
  /* 00 总控与标签 */
  var s0='<!--KBVOL:00-->\n# 外包项目运营诊断知识库 · 00 总控与标签\n> '+vstamp+'（可编辑后导入回写）\n\n'
   +'## 元信息\n'
  +'- 名称：'+KB.meta.name+'\n- 版本：'+KB.meta.ver+'\n- 更新日期：'+KB.meta.updated+'\n'
  +'- 免责声明：'+KB.cfg.simTag+'\n- 总分公式：'+KB.cfg.totalFormula+'\n- K折算公式：'+KB.cfg.kFormula+'\n'
  +'- 成熟度分级：'+(KB.cfg.grading?'开启':'关闭')+'\n- IT措施缺口说明：'+KB.cfg.pendingITNote+'\n'
  +'- 管理员密钥：不随文档导出（仅存哈希；需修改请在后台「概览与总控」重设）\n\n'
   +'## 整改标签（8 分类，严格使用，不可自定义）\n| 代码 | 简写 | 名称 | 颜色 |\n|---|---|---|---|\n';
  KB.tags.forEach(function(t){ s0+='| '+t.code+' | '+t.short+' | '+t.name+' | '+t.color+' |\n'; });
  SEC['00']=s0;
  /* 01 四维审查维度表 */
  var s1='<!--KBVOL:01-->\n# 外包项目运营诊断知识库 · 01 四维审查维度表\n> '+vstamp+'\n\n';
  KB.aspects.forEach(function(a){
    s1+='## '+a.code+' '+a.name+' ｜ '+(a.slogan||'')+'\n\n';
    (a.items||[]).forEach(function(it){
      s1+='### '+it.code+' '+it.name+'\n'
       +'- 审查要点：'+(it.reviews||[]).join('、')+'\n'
       +'- 证据信号：'+(it.signals||[]).join('、')+'\n'
       +'- 整改标签：'+(it.tags||[]).join('、')+'\n'
       +'- 措施族：'+(it.families||[]).join('、')+'\n'
       +'- 关键词：'+(it.kw||[]).join('、')+'\n\n';
    });
  });
  SEC['01']=s1;
  /* 02 判定与排序规则 */
  var ex=KB.extract, pr=KB.priority;
  var s2='<!--KBVOL:02-->\n# 外包项目运营诊断知识库 · 02 判定与排序规则\n> '+vstamp+'\n\n'
   +'## 客户需求提取信号\n- 信号词：'+ex.need.pat.join('、')+'\n- 落位：'+ex.need.place+'\n\n'
   +'## 项目痛点负面信号\n- 信号词：'+ex.pain.neg.join('、')+'\n- 落位：'+ex.pain.place+'\n\n'
   +'## 项目亮点成果信号\n- 信号词：'+ex.hl.pos.join('、')+'\n- 落位：'+ex.hl.place+'\n- 亮点门槛：证据≥2条（量化结果/持续机制/可展示/客户表彰）\n'
   /* 2026-12-01 增量发版：亮点侧量化参考线回写（仅作佐证不改评分），无则不输出 */
   +(ex.hl.qc?'- 量化参考线（某行业标杆实践·制造业外包，仅作佐证、不改评分）：'+ex.hl.qc+'\n':'')+'\n';
  ['高','中','低'].forEach(function(k){
    s2+='### 紧急度·'+k+'\n- 信号词：'+(pr.urgency[k]||[]).join('、')+'\n\n';
  });
  [5,4,3,2].forEach(function(k){
    s2+='### 重要度★'+k+'\n- 信号词：'+(pr.stars[String(k)]||[]).join('、')+'\n\n';
  });
  s2+='## 优先级矩阵（行=紧急度，列=重要度档）\n| 紧急度＼重要度 | 高 | 中 | 低 |\n|---|---|---|---|\n';
  ['高','中','低'].forEach(function(u){
    s2+='| '+u+' | '+(pr.matrix[u].高)+' | '+(pr.matrix[u].中)+' | '+(pr.matrix[u].低)+' |\n';
  });
  s2+='\n## 建议交期\n';
  ['P0','P1','P2','P3'].forEach(function(p){
    s2+='- '+p+'：'+pr.lead[p]+' 天 ｜ '+(pr.leadLabel[p]||'')+'\n';
  });
  SEC['02']=s2;
  /* 03 评分规则 */
  var s3='<!--KBVOL:03-->\n# 外包项目运营诊断知识库 · 03 评分规则\n> '+vstamp+'\n\n'
   +'## Part 定义\n';
  KB.score.parts.forEach(function(pt){
    s3+='- '+pt.part+' ｜ '+pt.title+' ｜ 满分 '+pt.max+' ｜ 一级列：'+(pt.colL1||'—')+' ｜ 依据列：'+(pt.colBasis||'—')+'\n';
  });
  s3+='\n## 评分项\n\n';
  KB.score.rows.forEach(function(r){
    s3+='### '+r.id+' '+(r.name||r.l1||'')+'\n'
     +'- 所属Part：'+r.part+'\n- 方面：'+(r.aspect||'')+'\n- 一级维度：'+(r.l1||'')+'\n'
     +'- 满分：'+r.max+'\n- 类型：'+r.type+'\n- 目标：'+(r.target||'')+'\n'
     +'- 取值关键词：'+(r.pat||[]).join('、')+'\n'
     +'- 上下文约束：'+((r.ctx||[]).join('、')||'—')+'\n'
     +'- 取证：'+(r.evidence===false?'否':'是')+'\n'
     +'- 备注：'+(r.hint||'—')+'\n'
     +((r.ladder)?('- 参数：'+J(r.ladder)+'\n'):'');
    (r.bands||[]).forEach(function(b,i){
      s3+='- 档位'+(i+1)+'：'+b.d+' ｜ 表达式 '+(b.e||'—')+' ｜ '+(b.v==null?'——':b.v)+'\n';
    });
    s3+='\n';
  });
  SEC['03']=s3;
  /* 04 写作要求 */
  SEC['04']='<!--KBVOL:04-->\n# 外包项目运营诊断知识库 · 04 写作要求与技巧\n> '+vstamp+'\n\n'+(KB.guide||'（空）')+'\n';
  /* 05 变更日志 */
  var s5='<!--KBVOL:05-->\n# 外包项目运营诊断知识库 · 05 变更日志\n> '+vstamp+'\n\n| 版本 | 日期 | 说明 |\n|---|---|---|\n';
  (KB.log||[]).forEach(function(l){ s5+='| '+l.v+' | '+l.d+' | '+l.m+' |\n'; });
  SEC['05']=s5;
  /* 06 覆盖度判定标准 */
  var cv=KB.cover||{};
  var s6='<!--KBVOL:06-->\n# 外包项目运营诊断知识库 · 06 判定标准B · 描述完整性（含输入覆盖度）\n> '+vstamp+'\n\n'
   +'## 判定规则\n- '+String(cv.rule||'').replace(/\n/g,'\n- ')+'\n\n'
   +'## 状态定义\n| 代码 | 名称 | 自动判定等级 lv | 是否必须补 | 说明 |\n|---|---|---|---|---|\n';
  (cv.states||[]).forEach(function(s){
    s6+='| '+s.code+' | '+s.name+' | '+(s.lv==null?'—':s.lv)+' | '+(s.must?'是':'否')+' | '+(s.note||'')+' |\n';
  });
  s6+='\n## 追问话术模板\n';
  ['MISS','DESC','MEC','FULL','NA'].forEach(function(k){
    s6+='- '+k+'：'+((cv.asks||{})[k]||'（空）')+'\n';
  });
  s6+='\n## 评分项缺数值话术\n- '+String(cv.scoreAsk||'')+'\n';
  s6+='\n## 三阶判定流程\n'
   +'1. 阶段一 适用性判定：Q1 是否属本项目业务范围？Q2 本阶段是否应开展？Q3 是否有对应标准/制度/客户要求？任一为「否」→ 输出「无」（不适用），终止。\n'
   +'2. 阶段二 执行证据判定：Q4 是否有可观测的执行证据（记录/照片/台账/系统数据）？为「否」→ 输出「未执行」，终止。\n'
   +'3. 阶段三 八要素完整性判定：逐项核对下表，缺任一项 → 「不足应补充」并列出 missing_fields；八项齐全 → 「完整」。\n'
   +'4. 安全出口：文本自相矛盾 / 关键字段无法还原 → 「证据不足，待确认」。\n'
   +'\n> 铁律：状态码与措辞一一绑定，「无」≠「未执行」；判「未执行」前必须先确认 Q3 为「是」。\n\n'
   +'## 八要素核对表\n| 要素码 | 要素名 | 缺失时的补充追问 |\n|---|---|---|\n';
  ((KB.rules&&KB.rules.eightElements)||[]).forEach(function(e){
    s6+='| '+e.code+' | '+e.name+' | '+(e.ask||'')+' |\n';
  });
  SEC['06']=s6;
  /* 07 措施卡库 */
  var s7='<!--KBVOL:07-->\n# 外包项目运营诊断知识库 · 07 措施卡库（ACT）\n> '+vstamp+'　共 '+IDX.acts.length+' 张\n\n'
   +'| 字段 | 含义 |\n|---|---|\n| 名称 | 措施卡标题 |\n| 措施族 | 与维度子项 families 对应 |\n| 分组 | 卡片分组 |\n| 周期/难度 | 预计落地周期与实施难度 |\n| 前置 | 需先完成的措施卡 |\n| 触发条件 | 什么场景用这张卡 |\n| 实施步骤 | 落地动作 |\n| 关键 | 实施关键点 |\n| 验收 | 验收标准 |\n| 不适用 | 什么情况不用 |\n\n';
  IDX.acts.forEach(function(x){
    var a=x.act;
    s7+='### '+x.id+' '+a.n+'\n'
     +'- 措施族：'+(a.f||'')+'\n- 分组：'+(a.grp||'—')+'\n- 周期：'+(a.cy||'—')+'\n- 难度：'+(a.df||'—')+'\n'
     +'- 前置：'+((a.pre&&a.pre.length)?a.pre.join('、'):'—')+'\n'
     +'- 触发条件：'+(a.tr||'—')+'\n- 实施步骤：'+(a.st||'—')+'\n- 关键：'+(a.kf||'—')+'\n'
     +'- 验收：'+(a.ac||'—')+'\n'
     /* 2026-12-01 增量发版：验收参考线回写（仅作佐证），无则不输出 */
     +(a.qc?'- 验收参考线（某行业标杆实践·制造业外包，仅作佐证）：'+a.qc+'\n':'')
     +'- 不适用：'+(a.na||'—')+'\n\n';
  });
  SEC['07']=s7;
  /* 09 判定标准A（好坏判定与措施匹配） */
  var RU=KB.rules||{};
  var s9='<!--KBVOL:09-->\n# 外包项目运营诊断知识库 · 09 判定标准A · 问题识别与方法匹配\n> '+vstamp
   +'　来源：'+((RU.src||[]).join(' / ')||'01_RULE / 02_RULE')+'\n\n'
   +'> 这是「一个事项是好还是坏」的标尺，也是措施卡的触发依据：五维打分 → 红灯扫描 → 结论阈值 → 方法族 → 措施卡。\n\n'
   +'## 五维评分卡（每维 0–3 分，满分 15；用于定性，不等于评分表分值）\n'
   +'| 维度码 | 维度名 | 0 分 | 1 分 | 2 分 | 3 分 | 证据信号词 |\n|---|---|---|---|---|---|---|\n';
  (RU.fiveDims||[]).forEach(function(d){
    var a=d.anchors||[];
    s9+='| '+d.code+' | '+d.name+' | '+(a[0]||'')+' | '+(a[1]||'')+' | '+(a[2]||'')+' | '+(a[3]||'')+' | '+((d.signals||[]).join('、'))+' |\n';
  });
  s9+='\n## 红灯清单（命中即一票否决，并直接提为 P0）\n| 红灯码 | 红灯项 | 典型证据信号 |\n|---|---|---|\n';
  (RU.redFlags||[]).forEach(function(f){ s9+='| '+f.code+' | '+f.name+' | '+((f.signals||[]).join('、'))+' |\n'; });
  var V=RU.verdict||{};
  s9+='\n## 结论判定规则\n| 结论 | 触发条件 | 输出动作 |\n|---|---|---|\n'
   +'| 亮点 highlight | '+((V.highlight&&V.highlight.txt)||'')+' | 输出优势结论 + 固化/复制方法 |\n'
   +'| 不足 problem | '+((V.problem&&V.problem.txt)||'')+' | 输出整改事项 + 改善/根因方法 |\n'
   +'| 待确认 pending | '+((V.pending&&V.pending.txt)||'')+' | 标「待确认」，不赋分、不出方法，转人工补证 |\n'
   +'\n> 边界护栏：'+((V.guard)||'')+'\n\n';
  s9+='## 亮点 → 固化 / 复制方法（5 类）\n| 方法码 | 方法名 | 适用判定特征 | 默认措施 | 验收指标 |\n|---|---|---|---|---|\n';
  ((RU.methods&&RU.methods.hl)||[]).forEach(function(m){
    s9+='| '+m.code+' | '+m.name+' | '+(m.when||'')+' | '+((m.acts||[]).join(' '))+' | '+(m.kpi||'')+' |\n';
  });
  s9+='\n## 不足 → 改善 / 根因方法（15 类 · 措施卡触发入口）\n| 方法码 | 方法名 | 触发信号 | 默认措施 | 验收指标 |\n|---|---|---|---|---|\n';
  ((RU.methods&&RU.methods.pb)||[]).forEach(function(m){
    s9+='| '+m.code+' | '+m.name+' | '+(m.when||'')+' | '+((m.acts||[]).join(' '))+' | '+(m.kpi||'')+' |\n';
  });
  s9+='\n## 方法匹配优先序\n| 命中情形 | 优先方法 |\n|---|---|\n';
  (RU.pickOrder||[]).forEach(function(o){
    s9+='| '+o.when+' | '+(((o.go||[]).join(' + '))||'强制转人工，只出「待确认」')+' |\n';
  });
  s9+='\n## 措施触发链（引擎实现口径）\n'
   +'1. 对每条痛点按其所在子项的文本证据打五维分；\n'
   +'2. 命中红灯 → 该事项直接判「不足」并提为 P0，方法族取红灯对应族；\n'
   +'3. 未命中红灯 → 取最低分维度（弱维）按上表优先序映射到方法族；\n'
   +'4. 候选方法族中，选「默认措施与本子项措施族重叠最多」的一族作为主选；\n'
   +'5. 在该族默认措施池内按触发词收敛为「首选 1 张 + 备选 ≤2 张」；\n'
   +'6. 子项未绑定措施族（如 D1–D3 IT 应用、C6）→ 填「措施待补充」，禁止硬套其他族。\n';
  SEC['09']=s9;

  /* 08 知识包（问题—根因—措施） */
  var s8='<!--KBVOL:08-->\n# 外包项目运营诊断知识库 · 08 知识包（KP：问题—根因—措施）\n> '+vstamp+'　共 '+(IDX.kp?Object.keys(IDX.kp).length:0)+' 条\n\n';
  if(IDX.kp) Object.keys(IDX.kp).forEach(function(k){
    var o=IDX.kp[k];
    s8+='### '+k+' '+o.t+'\n'
     +'- 行业：'+(o.ind||'通用')+'\n- 一级维度：'+(o.d1||'')+'\n- 二级维度：'+(o.d2||'')+'\n- 域：'+(o.dom||'')+'\n'
     +'- 问题场景：'+(o.scene||'—')+'\n- 根因：'+(o.root||'—')+'\n'
     /* 2026-12-01 增量发版：量化对照回写（仅作佐证），无则不输出 */
     +(o.qc?'- 量化对照（某行业标杆实践·制造业外包，仅作佐证）：'+o.qc+'\n':'')
     +'- 措施组合：'+((o.acts||[]).join('、')||'—')+'\n- 关键词：'+((o.kw||[]).join('、')||'—')+'\n\n';
  });
  SEC['08']=s8;

  /* 11 独立评价项（客户 / 员工满意度） */
  var s11='<!--KBVOL:11-->\n# 外包项目运营诊断知识库 · 11 独立评价项（客户 / 员工满意度）\n> '+vstamp+'\n\n';
  (KB.evals||[]).forEach(function(e){
    s11+='## '+e.id+' '+e.name+'\n'
     +'- 依据评分项：'+((e.scoreItems||[]).join('、')||'—')+'\n'
     +'- 关联子项：'+((e.dims||[]).join('、')||'—')+'\n'
     +'- 判定口径：'+(e.basis||'—')+'\n'
     +'- 备注：'+(e.note||'—')+'\n\n'
     +'| 等级 | 判定条件 |\n|---|---|\n';
    (e.levels||[]).forEach(function(l){ s11+='| '+l.lv+' | '+l.cond+' |\n'; });
    s11+='\n';
  });
  SEC['11']=s11;

  /* ---------------- 按「原始文档名」归组（主人 2026-10-22 定：名称不换，仅迭代内容） ----------------
     一个原始文档可含多个分节，分节仍以 <!--KBVOL:NN--> 标记，导入时按标记切分回写。
     文件清单 = 内置 5 个原始文档 + 使用者上传登记的自定义文件；停用的文件不再导出。 */
  var vols=[];
  mdFiles().forEach(function(f){
    var head='<!--KBFILE:'+f.name+'-->\n> 外包项目运营诊断知识库 · 原始文档：**'+f.name+'**\n'
      +'> '+vstamp+'　本文件含 '+f.vols.length+' 个分节：'+f.vols.join(' / ')+'\n'
      +'> 说明：文件名沿用原始知识库文档名，只迭代内容、不重命名；分节之间以 <!--KBVOL:NN--> 标记，可整卷导入回写。\n\n';
    var body=f.vols.map(function(id){ return SEC[id]||''; }).join('\n\n');
    vols.push([f.name, head+body]);
  });
  return vols;
}
var VOLSRC={ /* 分节 → 知识库节点（后台「MD 文件库」展示来源用） */
 '00':'meta / cfg / tags（总控与整改标签）','01':'aspects（四维 27 子项）','02':'priority / extract（排序与信号词）',
 '03':'score（17 评分项）','04':'guide（写作要求）','05':'log（变更日志）','06':'cover / 八要素（判定标准B）',
 '07':'acts（@ACTS@ 措施卡）','08':'kp（@KP@ 知识包）','09':'rules（判定标准A）','11':'evals（独立评价项）'
};
function mdFiles(){
  var BUILTIN=[
   {name:'00_INDEX_知识库总索引与AI调用规范.md', vols:['00','05'], builtin:true},
   {name:'01_RULE_问题识别与方法匹配判定标准.md', vols:['09','02','11'], builtin:true},
   {name:'02_RULE_描述完整性判定标准.md', vols:['06'], builtin:true},
   {name:'03_KNOWLEDGE_制造业外包项目运营知识库.md', vols:['01','03','07','08'], builtin:true},
   {name:'项目走访报告写作要求与技巧.md', vols:['04'], builtin:true}
  ];
  var st=KB.mdState||{};
  var list=BUILTIN.concat((KB.files||[]).map(function(f){ return {name:f.name,vols:f.vols||[],builtin:false,note:f.note||''}; }));
  return list.filter(function(f){ return !st[f.name]||st[f.name].on!==false; });
}
function mdFilesAll(){
  var BUILTIN=[
   {name:'00_INDEX_知识库总索引与AI调用规范.md', vols:['00','05'], builtin:true},
   {name:'01_RULE_问题识别与方法匹配判定标准.md', vols:['09','02','11'], builtin:true},
   {name:'02_RULE_描述完整性判定标准.md', vols:['06'], builtin:true},
   {name:'03_KNOWLEDGE_制造业外包项目运营知识库.md', vols:['01','03','07','08'], builtin:true},
   {name:'项目走访报告写作要求与技巧.md', vols:['04'], builtin:true}
  ];
  return BUILTIN.concat((KB.files||[]).map(function(f){ return {name:f.name,vols:f.vols||[],builtin:false,note:f.note||''}; }));
}
function exportMd(){
  var vols=mdVols();
  var i=0;
  (function next(){
    if(i>=vols.length){ toast('已导出 '+vols.length+' 个知识库 MD 文件'); return; }
    dl('KB_'+vols[i][0],vols[i][1],'text/markdown;charset=utf-8');
    i++; setTimeout(next,350);
  })();
}
function li1(line){ /* "- key：value" → [key,value] */
  var m=line.match(/^-\s*(.+?)：([\s\S]*)$/); return m?[m[1].trim(),m[2].trim()]:null;
}
function splitV(s){ return splitList(s); }
function parseMdVols(files,done){
  var jobs=[],pend=files.length,errs=[];
  Array.prototype.forEach.call(files,function(f){
    var fr=new FileReader();
    fr.onload=function(){
      var txt=String(fr.result||'');
      var hm=txt.match(/<!--KBFILE:([^>]+)-->/);
      var kbname=hm?String(hm[1]).trim():String(f.name).replace(/^KB_/,'');
      /* 一个文件可能含多个分节（如 03_KNOWLEDGE 含 01/03/07/08），按卷标记切分 */
      var segs=txt.split(/(?=<!--KBVOL:\d\d-->)/), found=false;
      segs.forEach(function(seg){
        var m=seg.match(/<!--KBVOL:(\d\d)-->/);
        if(m){ jobs.push({vol:m[1],name:f.name,file:kbname,txt:seg}); found=true; }
      });
      if(!found) jobs.push({vol:null,name:f.name,txt:txt});
      if(--pend===0) applyMd(jobs,errs,done);
    };
    fr.onerror=function(){ errs.push(f.name+' 读取失败'); if(--pend===0) applyMd(jobs,errs,done); };
    fr.readAsText(f);
  });
}
function applyMd(jobs,errs,done){
  var applied=[];
  jobs.forEach(function(j){
    try{
      if(!j.vol){ errs.push(j.name+'：缺少卷标记 <!--KBVOL:NN-->，已跳过'); return; }
      var t=j.txt;
      if(j.vol==='00'){
        var g=function(k){ var mm=t.match(new RegExp('-\\s*'+k+'：([\\s\\S]*)')); return mm?mm[1].split('\n')[0].trim():null; };
        if(g('名称')) KB.meta.name=g('名称');
        if(g('免责声明')) KB.cfg.simTag=g('免责声明');
        if(g('总分公式')) KB.cfg.totalFormula=g('总分公式');
        if(g('K折算公式')) KB.cfg.kFormula=g('K折算公式');
        if(g('成熟度分级')) KB.cfg.grading=/开启/.test(g('成熟度分级'));
        if(g('IT措施缺口说明')) KB.cfg.pendingITNote=g('IT措施缺口说明');
        var _ak=g('管理员密钥');
        if(_ak && !/不随文档导出|已哈希/.test(_ak)){ KB.cfg.adminKeyHash=akHash(_ak); delete KB.cfg.adminKey; }
        var tb=t.match(/## 整改标签[\s\S]*?\n\|---\|[\s\S]*?\n([\s\S]*?)(?:\n\n|$)/);
        if(tb){
          var tags=[];
          tb[1].trim().split('\n').forEach(function(r){
            var c=r.split('|').map(function(x){return x.trim();}).filter(Boolean);
            if(c.length>=4&&/^TAG-/.test(c[0])) tags.push({code:c[0],short:c[1],name:c[2],color:c[3]});
          });
          if(tags.length){ KB.tags=tags; applied.push('00 标签×'+tags.length); }
        }
        applied.push('00 总控');
      }
      if(j.vol==='01'){
        var items=[],cur=null,curIt=null;
        t.split('\n').forEach(function(line){
          var m;
          if((m=line.match(/^## ([A-E]) (.+?) ｜ (.*)$/))){ cur={code:m[1],name:m[2].trim(),slogan:m[3].trim(),items:[]}; items.push(cur); return; }
          if((m=line.match(/^### ([A-E]\d+) (.+)$/))){
            if(cur){ curIt={code:m[1],name:m[2].trim(),reviews:[],signals:[],tags:[],families:[],kw:[]}; cur.items.push(curIt); }
            return;
          }
          var kv=line.match(/^-\s*(审查要点|证据信号|整改标签|措施族|关键词)：(.*)$/);
          if(kv&&curIt){
            var v=splitV(kv[2]);
            if(kv[1]==='审查要点') curIt.reviews=v;
            else if(kv[1]==='证据信号') curIt.signals=v;
            else if(kv[1]==='整改标签') curIt.tags=v;
            else if(kv[1]==='措施族') curIt.families=v;
            else curIt.kw=v;
          }
        });
        if(items.length&&items.every(function(a){return a.items.length;})){
          KB.aspects=items; applied.push('01 四维（'+items.map(function(a){return a.code+':'+a.items.length;}).join(' ')+'）');
        }else errs.push(j.name+'：维度表解析不完整，未回写');
      }
      if(j.vol==='02'){
        var grabList=function(title){
          var mm=t.match(new RegExp('## '+title+'[\\s\\S]*?-\\s*信号词：(.*)'));
          return mm?splitV(mm[1].split('\n')[0]):null;
        };
        var needPat=grabList('客户需求提取信号'); if(needPat) KB.extract.need.pat=needPat;
        var painPat=grabList('项目痛点负面信号'); if(painPat) KB.extract.pain.neg=painPat;
        var hlPat=grabList('项目亮点成果信号'); if(hlPat) KB.extract.hl.pos=hlPat;
        /* 2026-12-01 增量发版（主人拍板③）：亮点侧量化参考线（多行缩进续行合并为一行），存 extract.hl.qc，仅作佐证不改评分 */
        var hlQc=t.match(/## 项目亮点成果信号[\s\S]*?- 量化参考线（[^）]*）：([\s\S]*?)(?=\n\n|\n## |$)/);
        if(hlQc) KB.extract.hl.qc=hlQc[1].replace(/\n\s*/g,' ').trim();
        ['高','中','低'].forEach(function(k){
          var mm=t.match(new RegExp('### 紧急度·'+k+'[\\s\\S]*?-\\s*信号词：(.*)'));
          if(mm) KB.priority.urgency[k]=splitV(mm[1].split('\n')[0]);
        });
        [5,4,3,2].forEach(function(k){
          var mm=t.match(new RegExp('### 重要度★'+k+'[\\s\\S]*?-\\s*信号词：(.*)'));
          if(mm) KB.priority.stars[String(k)]=splitV(mm[1].split('\n')[0]);
        });
        var mtx=t.match(/## 优先级矩阵[\s\S]*?\n\|---\|[\s\S]*?\n([\s\S]*?)(?:\n\n|$)/);
        if(mtx){
          mtx[1].trim().split('\n').forEach(function(r){
            var c=r.split('|').map(function(x){return x.trim();}).filter(Boolean);
            if(c.length===4&&KB.priority.matrix[c[0]]) KB.priority.matrix[c[0]]={高:c[1],中:c[2],低:c[3]};
          });
        }
        ['P0','P1','P2','P3'].forEach(function(p){
          var mm=t.match(new RegExp('-\\s*'+p+'：\\s*(\\d+)\\s*天\\s*｜\\s*(.*)'));
          if(mm){ KB.priority.lead[p]=parseInt(mm[1],10); KB.priority.leadLabel[p]=mm[2].trim(); }
        });
        applied.push('02 判定与排序');
      }
      if(j.vol==='03'){
        var rows=[],cur=null,parts=[];
        var pm=t.match(/## Part 定义\n([\s\S]*?)\n\n/);
        if(pm){ pm[1].trim().split('\n').forEach(function(line){
          var c=line.replace(/^-\s*/,'').split('｜').map(function(x){return x.trim();});
          if(c.length>=5) parts.push({part:c[0],title:c[1],max:parseFloat(c[2])||0,colL1:c[3]==='—'?'':c[3],colBasis:c[4]==='—'?'':c[4],colL2:''});
        }); }
        t.split('\n').forEach(function(line){
          var mh=line.match(/^### ((?:SC|P)-[A-Za-z0-9\-]+) ?(.*)$/);
          if(mh){ cur={id:mh[1],name:mh[2].trim(),part:'',aspect:'',l1:'',max:0,type:'band',target:'',pat:[],ctx:[],bands:[],hint:'',ladder:null}; rows.push(cur); return; }
          var kv=line.match(/^-\s*(.+?)：([\s\S]*)$/);
          if(kv&&cur){
            var k=kv[1].trim(), v=kv[2].trim();
            if(k==='所属Part') cur.part=v;
            else if(k==='方面') cur.aspect=v;
            else if(k==='一级维度') cur.l1=v;
            else if(k==='满分') cur.max=parseFloat(v)||0;
            else if(k==='类型') cur.type=v;
            else if(k==='目标') cur.target=v;
            else if(k==='取值关键词') cur.pat=splitV(v);
            else if(k==='上下文约束') cur.ctx=(v==='—'?[]:splitV(v));
            else if(k==='取证') cur.evidence=(v!=='否');
            else if(k==='备注') cur.hint=(v==='—'?'':v);
            else if(k==='参数'){ try{ cur.ladder=JSON.parse(v); }catch(e){} }
            else if(/^档位\d+/.test(k)){
              var bm=v.split('｜').map(function(x){return x.trim();});
              if(bm.length>=3){
                var vv=bm[2]==='——'?null:(parseFloat(bm[2])||0);
                var ee=bm[1].replace(/^表达式\s*/,'');
                cur.bands.push({d:bm[0],e:ee==='—'?'':ee,v:vv});
              }
            }
          }
        });
        if(rows.length&&parts.length){
          KB.score.parts=parts; KB.score.rows=rows;
          applied.push('03 评分（'+parts.length+' Part / '+rows.length+' 项）');
        }else errs.push(j.name+'：评分规则解析不完整，未回写');
      }
      if(j.vol==='04'){
        /* 宽容解析：优先认标准卷头，认不出时去掉卷标记与首个标题行整段入库（外部编辑过也能回写） */
        var g4=t.match(/# 外包项目运营诊断知识库 · 04 写作要求与技巧\n>[^\n]*\n\n([\s\S]*)$/)
             || t.match(/# 项目走访报告写作要求与技巧\n>[^\n]*\n\n([\s\S]*)$/);
        if(g4){ KB.guide=g4[1].trim(); applied.push('04 写作要求'); }
        else{
          var g4b=String(t).replace(/<!--KBVOL:04-->/,'').replace(/^[\s\S]*?#[^\n]*\n(>[^\n]*\n)?\n?/,'');
          if(g4b.trim().length>50){ KB.guide=g4b.trim(); applied.push('04 写作要求（宽容解析）'); }
          else errs.push(j.name+'：04 写作要求内容过短，未回写');
        }
      }
      if(j.vol==='06'){
        var cv={states:[],asks:{}};
        var rm=t.match(/-\s*规则[:：]?([\s\S]*?)(?:\n\n|$)/);
        var gr=t.match(/## 判定规则\n([\s\S]*?)\n\n/); if(gr) cv.rule=gr[1].replace(/^-\s*/gm,'').trim();
        var sst=t.match(/## 状态定义[\s\S]*?\n\|---\|[\s\S]*?\n([\s\S]*?)(?:\n\n|$)/);
        if(sst){
          sst[1].trim().split('\n').forEach(function(r){
            var c=r.split('|').map(function(x){return x.trim();}).filter(Boolean);
            if(c.length>=5) cv.states.push({code:c[0],name:c[1],lv:(c[2]==='—'?null:parseInt(c[2],10)),must:(c[3]==='是'),note:c[4]});
          });
        }
        ['MISS','DESC','MEC','FULL','NA'].forEach(function(k){
          var mm=t.match(new RegExp('-\\s*'+k+'：([^\\n]*)'));
          if(mm) cv.asks[k]=mm[1].trim();
        });
        var sm=t.match(/-\s*(「[^」]*」[^\n]*)/); if(sm) cv.scoreAsk=sm[1].trim();
        var eeSec=t.match(/## 八要素核对表[\s\S]*?\n\|---\|[\s\S]*?\n([\s\S]*?)(?:\n\n|$)/);
        if(eeSec){
          var ee=[];
          eeSec[1].trim().split('\n').forEach(function(r){
            var c=r.split('|').map(function(x){return x.trim();}).filter(Boolean);
            if(c.length>=2&&/^E-/.test(c[0])) ee.push({code:c[0],name:c[1],ask:c[2]||''});
          });
          if(ee.length){ KB.rules=KB.rules||{}; KB.rules.eightElements=ee; applied.push('06 八要素（'+ee.length+'）'); }
        }
        if(cv.states.length){ KB.cover=cv; applied.push('06 覆盖度判定（'+cv.states.length+' 状态）'); }
        else errs.push(j.name+'：覆盖度判定解析不完整，未回写');
      }
      if(j.vol==='09'){
        var RU=deep(KB.rules||{});
        function secOf(a,b){ var i=t.indexOf(a); if(i<0) return ''; var k=b?t.indexOf(b,i+1):-1; return t.slice(i,k<0?t.length:k); }
        function rowsOf(sec){
          var out=[];
          sec.split('\n').forEach(function(l){
            if(l.indexOf('|')!==0) return;
            var c=l.split('|').slice(1,-1).map(function(x){return x.trim();});
            if(c.length<2) return;
            if(/^[-: ]+$/.test(c[0])) return;
            if(['维度码','红灯码','方法码','命中情形','结论'].indexOf(c[0])>=0) return;
            out.push(c);
          });
          return out;
        }
        var lst=function(s){ return String(s||'').split(/[\s、,，]+/).map(function(x){return x.trim();}).filter(Boolean); };
        var fv=rowsOf(secOf('## 五维评分卡','## 红灯清单'));
        if(fv.length) RU.fiveDims=fv.map(function(c){ return {code:c[0],name:c[1],anchors:[c[2]||'',c[3]||'',c[4]||'',c[5]||''],signals:lst(c[6])}; });
        var rfw=rowsOf(secOf('## 红灯清单','## 结论判定规则'));
        if(rfw.length) RU.redFlags=rfw.map(function(c){ return {code:c[0],name:c[1],signals:lst(c[2])}; });
        var mh=rowsOf(secOf('## 亮点 → 固化','## 不足 → 改善'));
        var mbw=rowsOf(secOf('## 不足 → 改善','## 方法匹配优先序'));
        RU.methods=RU.methods||{hl:[],pb:[]};
        if(mh.length) RU.methods.hl=mh.map(function(c){ return {code:c[0],name:c[1],when:c[2]||'',acts:lst(c[3]),kpi:c[4]||''}; });
        if(mbw.length) RU.methods.pb=mbw.map(function(c){ return {code:c[0],name:c[1],when:c[2]||'',acts:lst(c[3]),kpi:c[4]||''}; });
        var po=rowsOf(secOf('## 方法匹配优先序','## 措施触发链'));
        if(po.length) RU.pickOrder=po.map(function(c){ return {when:c[0],go:(/强制转人工/.test(c[1]||'')?[]:lst(c[1])),human:/强制转人工/.test(c[1]||'')}; });
        if(fv.length||rfw.length){ KB.rules=RU; applied.push('09 判定标准A（五维 '+(RU.fiveDims||[]).length+' / 红灯 '+(RU.redFlags||[]).length+' / 方法 '+(RU.methods.hl.length+RU.methods.pb.length)+'）'); }
        else errs.push(j.name+'：判定标准A 解析不完整，未回写');
      }
      if(j.vol==='07'){
        var acts=[],cur=null;
        t.split('\n').forEach(function(line){
          var mh=line.match(/^###\s+(ACT-[A-Za-z0-9\-]+)\s*(.*)$/);
          if(mh){ cur={id:mh[1],act:{n:mh[2].trim(),f:'',grp:'',cy:'',df:'',pre:[],tr:'',st:'',kf:'',ac:'',na:''}}; acts.push(cur); return; }
          if(!cur) return;
          /* 2026-12-01 增量发版（主人拍板③）：白名单加「验收参考线」（字段名后允许括号说明），存 a.qc，仅作佐证不参与评分 */
          var mm=line.match(/^-\s*(措施族|分组|周期|难度|前置|触发条件|实施步骤|关键|验收参考线|验收|不适用)(?:（[^）]*）)?：(.*)$/);
          if(!mm) return;
          var k=mm[1], v=mm[2].trim();
          if(k==='措施族') cur.act.f=v;
          else if(k==='分组') cur.act.grp=(v==='—'?'':v);
          else if(k==='周期') cur.act.cy=(v==='—'?'':v);
          else if(k==='难度') cur.act.df=(v==='—'?'':v);
          else if(k==='前置') cur.act.pre=(v==='—'?[]:splitV(v));
          else if(k==='触发条件') cur.act.tr=(v==='—'?'':v);
          else if(k==='实施步骤') cur.act.st=(v==='—'?'':v);
          else if(k==='关键') cur.act.kf=(v==='—'?'':v);
          else if(k==='验收') cur.act.ac=(v==='—'?'':v);
          else if(k==='验收参考线') cur.act.qc=(v==='—'?'':v);
          else if(k==='不适用') cur.act.na=(v==='—'?'':v);
        });
        if(acts.length>=20){ KB.acts=acts; applied.push('07 措施卡×'+acts.length); }
        else errs.push(j.name+'：措施卡解析不完整（'+acts.length+' 张），未回写');
      }
      if(j.vol==='08'){
        var kp={},ck=null;
        t.split('\n').forEach(function(line){
          var mh=line.match(/^###\s+(KP-[A-Za-z0-9\-]+)\s*(.*)$/);
          if(mh){ ck=mh[1]; kp[ck]={t:mh[2].trim(),ind:'',d1:'',d2:'',dom:'',scene:'',root:'',acts:[],kw:[],qc:''}; return; }
          if(!ck) return;
          /* 2026-12-01 增量发版（主人拍板③）：白名单加「量化对照」（字段名后允许括号说明），存 kp.qc，仅作佐证不参与评分 */
          var mm=line.match(/^-\s*(行业|一级维度|二级维度|域|问题场景|根因|措施组合|关键词|量化对照)(?:（[^）]*）)?：(.*)$/);
          if(!mm) return;
          var k=mm[1], v=mm[2].trim();
          if(k==='行业') kp[ck].ind=v;
          else if(k==='一级维度') kp[ck].d1=v;
          else if(k==='二级维度') kp[ck].d2=v;
          else if(k==='域') kp[ck].dom=v;
          else if(k==='问题场景') kp[ck].scene=(v==='—'?'':v);
          else if(k==='根因') kp[ck].root=(v==='—'?'':v);
          else if(k==='措施组合') kp[ck].acts=(v==='—'?[]:splitV(v));
          else if(k==='关键词') kp[ck].kw=(v==='—'?[]:splitV(v));
          else if(k==='量化对照') kp[ck].qc=(v==='—'?'':v);
        });
        var nk=Object.keys(kp).length;
        if(nk>=10){ KB.kp=kp; applied.push('08 知识包×'+nk); }
        else errs.push(j.name+'：知识包解析不完整（'+nk+' 条），未回写');
      }
      if(j.vol==='05'){
        var lg=[];
        var tb5=t.match(/\|---\|[\s\S]*?\n([\s\S]*)$/);
        if(tb5){ tb5[1].trim().split('\n').forEach(function(r){
          var c=r.split('|').map(function(x){return x.trim();}).filter(Boolean);
          if(c.length>=3) lg.push({v:c[0],d:c[1],m:c[2]});
        }); }
        if(lg.length){ KB.log=lg; applied.push('05 日志×'+lg.length); }
      }
      if(j.vol==='11'){
        var EV=deep(KB.evals||[]);
        var blks=t.split(/(?=##\s+EV-)/);
        var n11=0;
        blks.forEach(function(blk){
          var hm=blk.match(/^##\s+(EV-[A-Z]+)\s+([^\n]*)/); if(!hm) return;
          var tgt=null; EV.forEach(function(e){ if(e.id===hm[1]) tgt=e; });
          if(!tgt) return;
          var kv={}; blk.split('\n').forEach(function(l){
            var mm=l.match(/^-\s*(.+?)[:：]([\s\S]*)$/); if(mm) kv[mm[1].trim()]=mm[2].trim();
          });
          if(kv['依据评分项']) tgt.scoreItems=String(kv['依据评分项']).split(/[、,，]/).map(function(x){return x.trim();}).filter(Boolean);
          if(kv['关联子项']) tgt.dims=String(kv['关联子项']).split(/[、,，]/).map(function(x){return x.trim();}).filter(Boolean);
          if(kv['判定口径']) tgt.basis=kv['判定口径'];
          if(kv['备注']) tgt.note=kv['备注'];
          var lt=blk.match(/\|---\|[\s\S]*?\n([\s\S]*?)(?:\n\n|$)/);
          if(lt){
            var lv=[];
            lt[1].trim().split('\n').forEach(function(r){
              var c=r.split('|').map(function(x){return x.trim();}).filter(Boolean);
              if(c.length>=2) lv.push({lv:c[0],cond:c[1]});
            });
            if(lv.length) tgt.levels=lv;
          }
          n11++;
        });
        if(n11){ KB.evals=EV; applied.push('11 独立评价项×'+n11); }
        else errs.push(j.name+'：独立评价项解析不完整，未回写');
      }
    }catch(e){ errs.push(j.name+'：'+e.message); }
  });
  if(applied.length){
    buildIndex(); renderKpi(); KBDirty=true; bumpVer();
    KB.log=KB.log||[]; KB.log.unshift({v:KB.meta.ver,d:KB.meta.updated,m:'MD 导入回写：'+applied.join('；')});
    applyLayout();
  }
  done(applied,errs,jobs);
}

/* ---------------- 输入覆盖度检查（主人 2026-10-19 定）----------------
   按知识库四维子项 + 判定规则（KB.cover）逐条核对输入是否覆盖：
   未提及 / 有描述无机制 → 必须补充；有机制无记录 → 建议补充；已覆盖 → 无需补；
   确认与本项目无关的，可显式标「无 / 不相关」，不计入缺口。 */
var COVERV={}, COVERX={}, CV=null, LAST={D:null,S:null}, CVSHOWALL=false;
var KPIDIRTY=false; /* 2026-11-11 主人定：标注「不适用」等不再自动重跑，置脏标记，统一由「补充信息并入重跑」触发 */
function coverDef(){ return (KB.cover)||{}; }
function stateName(code){
  var s=(coverDef().states||[]).filter(function(x){return x.code===code;})[0];
  return s?s.name:code;
}
function stateNote(code){
  var s=(coverDef().states||[]).filter(function(x){return x.code===code;})[0];
  return s?(s.note||''):'';
}
function autoState(m){
  if(!m||!m.hits) return 'MISS';
  return m.lv===3?'FULL':(m.lv===2?'MEC':'DESC');
}
function askOf(it,st){
  var A=coverDef().asks||{};
  var tpl=A[st]; if(!tpl) return '';
  return tpl.replace('{子项}',it.name||'')
            .replace('{要点}',(it.reviews||[]).join('、'))
            .replace('{信号}',(it.signals||[]).join('、'));
}
function buildCover(D,S){
  var rows=[];
  (KB.aspects||[]).forEach(function(a){
    (a.items||[]).forEach(function(it){
      var m=(D&&D.map)?(D.map[it.code]||{hits:0,sents:[],lv:0}):{hits:0,sents:[],lv:0};
      var auto=autoState(m);
      var st=COVERV[it.code]||auto;
      rows.push({code:it.code,name:it.name,aspect:a.code,aspectName:a.name,
        auto:auto,st:st,hits:m.hits||0,lv:m.lv||0,sents:(m.sents||[]).slice(0,2),
        ask:askOf(it,st)||askOf(it,auto)||''});
    });
  });
  var srows=[];
  if(S&&S.rows) S.rows.forEach(function(o){
    if(o.state==='OK'||o.state==='NA') return;
    if(o.row.part==='P4') return; /* 加分项非必填数值，不进缺数清单 */
    var tpl=coverDef().scoreAsk||'「{name}」未提供数值，请补充实际值（目标口径：{target}）';
    srows.push({id:o.row.id,name:o.row.name,part:o.row.part,max:o.row.max,target:o.row.target||'—',l1:o.row.l1||'',
      ask:String(tpl).replace('{name}',o.row.name||'').replace('{target}',o.row.target||'—')});
  });
  return {rows:rows,score:srows,stat:coverStat(rows,srows)};
}
function coverStat(rows,srows){
  var tot=rows.length,full=0,na=0,miss=0,desc=0,mec=0;
  rows.forEach(function(r){
    if(r.st==='NA') na++;
    else if(r.st==='FULL') full++;
    else if(r.st==='MISS') miss++;
    else if(r.st==='DESC') desc++;
    else mec++;
  });
  var must=rows.filter(function(r){return r.st==='MISS'||r.st==='DESC';}).length;
  var gap=rows.filter(function(r){return r.st!=='FULL'&&r.st!=='NA';}).length;
  return {tot:tot,full:full,na:na,miss:miss,desc:desc,mec:mec,gap:gap,must:must,
    score:(srows||[]).length, rate:tot?Math.round((full+na)/tot*100):0};
}
function saveCoverV(){ try{ localStorage.setItem('opsdiag.coverv',JSON.stringify(COVERV)); }catch(e){} }
function loadCoverV(){ try{ COVERV=JSON.parse(localStorage.getItem('opsdiag.coverv')||'{}')||{}; }catch(e){ COVERV={}; } }
/* 补充信息暂存：code/SC-id -> 使用者直接输入的文字，可一键并入输入框重跑诊断 */
function saveCoverX(){ try{ localStorage.setItem('opsdiag.coverx',JSON.stringify(COVERX)); }catch(e){} }
function loadCoverX(){ try{ COVERX=JSON.parse(localStorage.getItem('opsdiag.coverx')||'{}')||{}; }catch(e){ COVERX={}; } }
function supLabel(k){
  if(String(k).indexOf('SC-')===0){
    var r=(KB.score.rows||[]).filter(function(x){return x.id===k;})[0];
    if(!r) return k;
    var an=aspectNameOf(r.aspect);
    return k+' '+(r.name||r.l1||'')+(an?'（'+an+'）':'');
  }
  var it=null;
  (KB.aspects||[]).forEach(function(a){ (a.items||[]).forEach(function(x){ if(x.code===k) it=x; }); });
  return it?(k+' '+(it.name||'')):k;
}
function aspectNameOf(code){
  var a=(KB.aspects||[]).filter(function(x){return x.code===code;})[0];
  return a?(a.name||a.slogan||''):'';
}
function mergeSupplements(){
  /* 2026-11-10 修①：点按钮前先收一遍输入框实时值。
     原来只读内存里的 COVERX，输入后没触发 change（直接点按钮）时内容会丢。 */
  Array.prototype.forEach.call(document.querySelectorAll('#coverBox [data-cvx]'),function(el){
    var k=el.getAttribute('data-cvx'), v=String(el.value||'').trim();
    if(v) COVERX[k]=v; else if(COVERX[k]!=null) delete COVERX[k];
  });
  saveCoverX();
  var add=[],done=[];
  Object.keys(COVERX).forEach(function(k){
    var v=String(COVERX[k]||'').trim(); if(!v) return;
    if(String(k).indexOf('SC-')===0){
      /* 评分项补充：解析数值直接灌入人工速填通道，评分表立即可读 */
      var m=v.match(/实际[^\d]{0,4}([\d.]+)/)||v.match(/([\d.]+)\s*%/)||v.match(/[-+]?\d+(?:\.\d+)?/);
      if(m){
        var num=parseFloat(String(m[0]).replace(/[^0-9.\-]/g,''));
        if(!isNaN(num)){
          KPIV[k]=KPIV[k]||{};
          KPIV[k].v=String(num); KPIV[k].manual=true; KPIV[k].na=false; KPIV[k]._txt=null;
        }
      }
    }
    /* 2026-11-10 修②：按句拆开、逐句带子项标签再并入。
       分析是「句子含该子项关键词才计入」，整段并成一行时，答在后面的「100% 应用」
       这类句子不含「电子签」就落不到该子项上，卡片会一直弹。 */
    var label='【'+supLabel(k)+'】';
    var parts=String(v).split(/[。；;\n]+/).map(function(x){return x.trim();}).filter(function(x){return x;});
    if(!parts.length) parts=[String(v).trim()];
    parts.forEach(function(p){ add.push(label+p); });
    done.push(k);
  });
  if(!add.length){
    /* 2026-11-11 主人定：没有新补充文字，但有待生效的「不适用」等标注时，也允许手动重跑一次 */
    if(KPIDIRTY){ KPIDIRTY=false; toast('没有新补充信息，已按当前标注重新诊断'); run(); return; }
    toast('请先在待补充项下方输入补充信息'); return;
  }
  var ta=$('tx2');
  ta.value=(ta.value&&ta.value.trim()?ta.value.replace(/\s+$/,'')+'\n':'')+add.join('\n');
  done.forEach(function(k){ delete COVERX[k]; delete COVERV[k]; }); /* 补充后交回自动判定 */
  saveCoverX(); saveCoverV();
  if(typeof renderKpi==='function') renderKpi();
  toast('已并入 '+done.length+' 条补充信息，正在重新诊断…');
  run();
}
function recomputeCover(){
  CV=buildCover(LAST.D,LAST.S);
  if(R){ R.cover=CV; renderReport(); }
  renderCover();
}
function askList(){
  if(!CV) return '';
  var L=['【待补充清单】共 '+CV.stat.gap+' 个子项未覆盖、'+CV.stat.score+' 个评分项缺数值（必须补 '+CV.stat.must+' 项）：'];
  CV.rows.filter(function(r){return r.st!=='FULL'&&r.st!=='NA';}).forEach(function(r,i){
    L.push((i+1)+'. '+r.code+' '+r.name+'（'+stateName(r.st)+'）：'+r.ask);
  });
  if(CV.score.length){
    L.push('');L.push('【评分项缺数值】');
    CV.score.forEach(function(s,i){
      L.push((i+1)+'. ['+s.id+']'+(s.l1?'（'+s.l1+'）':'')+s.ask);
    });
  }
  return L.join('\n');
}
function renderCover(){
  var box=$('coverBox'); if(!box) return;
  if(!CV){
    /* 介绍文字由「页面备注」hintCover 提供（渲染在 bCover 区块顶部），这里只放按钮 */
    box.innerHTML='<div style="margin-top:8px"><button class="btn teal sm" id="btnCoverOnly" type="button">仅检查覆盖度</button></div>';
    $('btnCoverOnly').addEventListener('click',runCoverOnly);
    return;
  }
  var st=CV.stat;
  var h='<div style="display:flex;gap:6px;flex-wrap:wrap;font-size:11.5px;align-items:center">'
   +'<b style="font-size:13px">覆盖度 '+st.rate+'%</b>'
   +'<span class="tag g">已覆盖 '+st.full+'</span>'
   +'<span class="tag r">未提及 '+st.miss+'</span>'
   +'<span class="tag p">有描述无机制 '+st.desc+'</span>'
   +'<span class="tag b">有机制无记录 '+st.mec+'</span>'
   +'<span class="tag">无/不相关 '+st.na+'</span>'
   +'<span class="tag">评分缺数 '+st.score+'</span>'
   +'<label style="margin-left:auto;display:flex;align-items:center;gap:4px;cursor:pointer;font-size:11.5px;color:var(--muted)">'
   +'<input type="checkbox" id="cvShowAll" '+(CVSHOWALL?'checked':'')+' />显示全部 '+CV.rows.length+' 项</label>'
   +'</div>'
   +'<div style="height:6px;border-radius:99px;background:rgba(255,255,255,.09);margin:8px 0 10px;overflow:hidden">'
   +'<div style="height:100%;width:'+st.rate+'%;background:linear-gradient(90deg,#4fd0b8,#e8c584)"></div></div>';
  var list=CV.rows.filter(function(r){return r.st!=='FULL'&&r.st!=='NA';});
  if(CVSHOWALL) list=CV.rows.slice(); /* 主人 2026-10-26 定：可展开查看全部子项（含已覆盖） */
  h+='<div style="font-size:12px;font-weight:600;margin-bottom:6px">待补充 '+(list.length+st.score)+' 项'
   +(st.must?'（其中 <span style="color:#ff8fa3">'+st.must+' 项必须补</span>）':'')+'</div>';
  if(!list.length&&!st.score) h+='<div style="font-size:12px;color:#7fe0c8">✅ 输入已覆盖全部子项，无需补充。</div>';
  list.forEach(function(r){
    h+='<div style="border:1px solid var(--line);border-radius:10px;padding:8px 10px;margin-bottom:7px">'
     +'<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">'
     +'<span class="tag'+(r.st==='MISS'?' r':(r.st==='DESC'?' p':' b'))+'">'+esc(stateName(r.st))+'</span>'
     +'<b style="font-size:12.5px">'+esc(r.code+' '+r.name)+'</b>'
     +'<span style="font-size:11px;color:var(--muted)">'+esc(r.aspectName)+'</span>'
     +'<select data-cv="'+esc(r.code)+'" style="margin-left:auto;max-width:140px;font-size:12px">'
       +['MISS','DESC','MEC','FULL','NA'].map(function(s){
         return '<option value="'+s+'"'+(r.st===s?' selected':'')+'>'+esc(stateName(s))+'</option>'; }).join('')
     +'</select></div>'
     +'<div style="font-size:11.5px;color:#9fb0c2;margin-top:5px;line-height:1.6">'
     +((function(){
        /* 主人 2026-10-27 定：追问建议标注出处——AI 补检后显示大模型版（原知识库追问保留在提示文字中） */
        var aiA=(window.__llm&&window.__llm.aiGapFor)?window.__llm.aiGapFor(r.code):null;
        if(aiA&&aiA.ask) return '<span class="cvTag ai">大模型</span>'+esc(aiA.ask)
          +(r.ask?'<span style="color:#6f829a">（知识库原追问：'+esc(r.ask)+'）</span>':'');
        return '<span class="cvTag kb">知识库</span>'+esc(r.ask||'—');
      })())
     +'</div>'
     +'<input data-cvx="'+esc(r.code)+'" value="'+esc(COVERX[r.code]||'')+'" placeholder="直接输入补充信息（事实 / 数据 / 机制），点「补充信息并入重跑」生效"'
       +' style="width:100%;box-sizing:border-box;margin-top:6px;font-size:12px;padding:6px 9px;border-radius:9px;border:1px solid var(--line);background:rgba(255,255,255,.05);color:var(--text);outline:none"/>'
     +(r.hits?'<div style="font-size:11px;color:var(--muted);margin-top:3px">已命中 '+r.hits+' 句：'+esc((r.sents[0]||'').slice(0,40))+'</div>':'')
     +'</div>';
  });
  if(CV.score.length){
    h+='<div style="font-size:12px;font-weight:600;margin:10px 0 6px">评分项缺数值 '+CV.score.length+' 项</div>';
    CV.score.forEach(function(s){
      var an=(s.l1&&s.l1!==s.name)?'（'+s.l1+'）':'';
      h+='<div style="font-size:11.5px;color:#9fb0c2;line-height:1.6;padding:4px 0;border-bottom:1px dashed rgba(255,255,255,.08)">'
       +esc(s.id+' '+(s.name||'')+an)+'：'+esc(s.ask)+'</div>'
       +'<div style="display:flex;gap:6px;align-items:center;margin:5px 0 8px">'
       +'<input data-cvx="'+esc(s.id)+'" value="'+esc(COVERX[s.id]||'')+'" placeholder="直接输入实际值（如：实际 98%，10 月达成）"'
       +' style="flex:1;min-width:0;font-size:12px;padding:6px 9px;border-radius:9px;border:1px solid var(--line);background:rgba(255,255,255,.05);color:var(--text);outline:none"/>'
       +'<select data-kna="'+esc(s.id)+'" style="max-width:118px;font-size:11.5px">'
       +'<option value=""'+(!(KPIV[s.id]&&KPIV[s.id].na)?' selected':'')+'>标注…</option>'
       +'<option value="NA"'+(KPIV[s.id]&&KPIV[s.id].na?' selected':'')+'>无 / 不适用</option>'
       +'<option value="CLR">清除标注</option></select>'
       +'</div>';
    });
  }
  h+='<div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">'
   +'<button class="btn teal sm" id="btnMergeSup" type="button">补充信息并入重跑</button>'
   +'<button class="btn teal sm" id="btnCopyAsk" type="button">复制追问清单</button>'
   +'<button class="btn ghost sm" id="btnNaMiss" type="button">未提及项标为「无/不相关」</button>'
   +'<button class="btn ghost sm" id="btnCoverReset" type="button">重置标注</button></div>';
  box.innerHTML=h;
  var sa=box.querySelector('#cvShowAll');
  if(sa) sa.addEventListener('change',function(){ CVSHOWALL=this.checked; renderCover(); });
  /* 2026-12-04 主人批注「点未提及这条就消失了」（偶发）：原生 <select> 的 change 在鼠标按下瞬间
     就触发，若同步重建整个覆盖度 DOM，浏览器同一次点击的 mouseup/click 会落到新 DOM 的相邻卡片上，
     误把另一条改成「无/不相关 / 已覆盖」→ 那条整块消失。改为：先只记状态，等本次点击走完（宏任务
     末尾）再重建；并在期间忽略被替换掉的旧 select 事件，杜绝点击穿透。 */
  Array.prototype.forEach.call(box.querySelectorAll('[data-cv]'),function(el){
    el.addEventListener('change',function(){
      var me=this, code=me.getAttribute('data-cv'), v=me.value;
      COVERV[code]=v; saveCoverV();
      me.disabled=true;   /* 立刻锁死旧节点：即使 click 穿透也不会再改出第二个值 */
      /* 数据与 DOM 分离：CV/R.cover 同步重算（统计即时准确、测试可同步断言），
         只把 renderCover 的 DOM 重建延后到宏任务末尾，杜绝本次点击穿透到新节点。 */
      CV=buildCover(LAST.D,LAST.S);
      if(R){ R.cover=CV; }
      setTimeout(function(){ renderCover(); },0);
    });
  });
  Array.prototype.forEach.call(box.querySelectorAll('[data-cvx]'),function(el){
    el.addEventListener('change',function(){
      var k=this.getAttribute('data-cvx'), v=String(this.value||'').trim();
      if(v) COVERX[k]=v; else delete COVERX[k];
      saveCoverX();
    });
    el.addEventListener('keydown',function(e){ if(e.key==='Enter'){ e.preventDefault(); this.blur(); } });
  });
  Array.prototype.forEach.call(box.querySelectorAll('[data-kna]'),function(el){
    el.addEventListener('change',function(){
      var id=this.getAttribute('data-kna'), v=this.value;
      /* 主人 2026-12-02 定：下拉框回显当前标注状态——选「无/不适用」后保持显示该选项，
         清除后回到「标注…」；不再无条件复位，避免看起来「点了没反应」 */
      if(v==='NA'){ KPIV[id]={na:true,v:'',manual:false}; this.value='NA'; toast(id+' 已标「无/不适用」，点「补充信息并入重跑」后计入 K 折算'); }
      else if(v==='CLR'){ delete KPIV[id]; this.value=''; toast(id+' 标注已清除，点「补充信息并入重跑」后生效'); }
      /* 2026-12-03 主人批注：点回「标注…」必须能真正切回输入态。原逻辑在这里把值强行弹回 NA，
         导致「无/不适用」切不回来。现改为：切回标注时清掉 na 标记，下拉固定停在「标注…」，
         并把焦点给到旁边的实际值输入框，提示用户直接填数。 */
      else {
        if(KPIV[id]&&KPIV[id].na){ KPIV[id].na=false; KPIV[id].manual=false; }
        this.value='';
        var inp=box.querySelector('[data-cvx="'+id+'"]');
        if(inp) inp.focus();
        toast(id+' 已切回标注模式，请在左侧输入框填写实际值');
      }
      if(typeof renderKpi==='function') renderKpi();
      KPIDIRTY=true;   /* 2026-11-11 主人定：不自动重跑，等手动「补充信息并入重跑」 */
    });
  });
  $('btnMergeSup').addEventListener('click',mergeSupplements);
  /* 主人 2026-12-02 裕龙案例定：报告内「缺口项按不适用折算重跑」按钮（事件委托，
     报告 HTML 重建后仍生效）——把本次待确认数值项显式标「不适用」→ K 折算 → 重跑；
     显式点击触发，不违反 2026-11-11「不自动重跑」口径 */
  document.addEventListener('click',function(ev){
    var t=ev.target;
    if(!t||!t.id||t.id!=='btnNaFold') return;
    var ids=(R&&R.pendIds)||[];
    if(!ids.length){ toast('本次诊断没有待确认的数据缺口'); return; }
    ids.forEach(function(id){ KPIV[id]={na:true,v:'',manual:false}; });
    KPIDIRTY=true;
    toast('已把 '+ids.length+' 项缺口标「不适用」，按 K 折算重新诊断…');
    mergeSupplements();
  });
  $('btnCopyAsk').addEventListener('click',function(){
    var s=askList();
    try{
      if(navigator.clipboard&&navigator.clipboard.writeText){ navigator.clipboard.writeText(s); toast('追问清单已复制'); }
      else{ var ta=document.createElement('textarea'); ta.value=s; document.body.appendChild(ta); ta.select();
            document.execCommand('copy'); ta.remove(); toast('追问清单已复制'); }
    }catch(e){ toast('复制失败，请手动选择'); }
  });
  $('btnNaMiss').addEventListener('click',function(){
    var n=0;
    (CV.rows||[]).forEach(function(r){ if(r.st==='MISS'){ COVERV[r.code]='NA'; n++; } });
    if(!n){ toast('没有未提及项'); return; }
    saveCoverV(); recomputeCover(); toast('已将 '+n+' 项未提及标为「无/不相关」');
  });
  $('btnCoverReset').addEventListener('click',function(){
    COVERV={}; saveCoverV(); recomputeCover(); toast('标注已重置为自动判定结果');
  });
}
function runCoverOnly(){
  var t=($('tx').value||'')+'\n'+($('tx2').value||'');
  if(!t.trim()){ toast('请先输入走访口述或补充信息'); return; }
  LAST.D=analyzeDims(t);
  CV=buildCover(LAST.D,LAST.S);
  if(R) R.cover=CV;
  renderCover();
  pLog('COVER','覆盖度 '+CV.stat.rate+'%：已覆盖 '+CV.stat.full+' / 待补充 '+CV.stat.gap+'（必须补 '+CV.stat.must+'）/ 不适用 '+CV.stat.na, CV.stat.must?'warn':'ok');
}

/* ---------------- 页面备注文字（主人 2026-10-26 定：备注全部后台可增改） ----------------
   KB.hints.items = [{id, slot, text}]。区块类 slot 渲染为该区块顶部的 .hint 段落；
   特殊槽位：tx/tx2 占位语、holdTip 说话提示、bKpi 折叠标题（coverTag 小字已按主人 2026-12-02 批注删除）。 */
var HINT_SLOTS={
  bRun:'生成按钮区',bOral:'走访口述区',bSupp:'补充信息区',bCover:'覆盖度检查区',
  tx:'口述框占位语',tx2:'补充框占位语',holdTip:'说话提示',bKpi:'指标速填标题'
};
function applyHints(){
  var items=(KB.hints&&KB.hints.items)||[];
  /* 区块顶部备注容器 */
  Object.keys(HINT_SLOTS).forEach(function(b){
    if(!/^b[A-Z]/.test(b)) return;
    var blk=$(b); if(!blk) return;
    var c=blk.querySelector('.adm-hints');
    if(!c){
      c=document.createElement('div'); c.className='adm-hints'; c.setAttribute('data-slot',b);
      var h2=blk.querySelector('h2');
      if(h2&&h2.parentNode===blk) blk.insertBefore(c,h2.nextSibling); else blk.insertBefore(c,blk.firstChild);
    }
    c.setAttribute('data-slot',b);
  });
  Object.keys(HINT_SLOTS).forEach(function(b){
    if(!/^b[A-Z]/.test(b)) return;
    var c=document.querySelector('.adm-hints[data-slot="'+b+'"]')||(function(){ var blk=$(b); if(!blk) return null; var x=blk.querySelector('.adm-hints'); if(x) x.setAttribute('data-slot',b); return x; })();
    if(c) c.innerHTML='';
  });
  items.forEach(function(it){
    if(!it||!it.slot) return;
    var txt=String(it.text||'');
    if(/^b[A-Z]/.test(it.slot)){
      var c=document.querySelector('.adm-hints[data-slot="'+it.slot+'"]');
      if(c&&txt.trim()){ var d=document.createElement('div'); d.className='hint'; d.textContent=txt; c.appendChild(d); }
      return;
    }
    if(it.slot==='tx'||it.slot==='tx2'){
      /* 2026-11-11 迁移：旧默认占位语（按住说话时代）换成点击说话版；管理员自定义过的文字不动 */
      if(txt==='按下下方金色按钮说话。'){ txt='点击下方金色按钮开始说话，再点一次结束。'; }
      var e=$(it.slot); if(e) e.placeholder=txt; return;
    }
    if(it.slot==='holdTip'){ if(txt==='按住说话，松开结束。'){ txt='点击说话，再点一次结束。'; } HOLDTIP=txt||'点击说话，再点一次结束。'; var h=$('holdTip'); if(h&&!recOn&&!VOICE_FB) h.textContent=HOLDTIP; return; }
    if(it.slot==='coverTag'){ var s=$('coverTag'); if(s) s.textContent=txt; return; }
    if(it.slot==='bKpi'){ var f=$('kpiFold'); if(f){ var sm=f.querySelector('summary'); if(sm) sm.textContent=txt; } return; }
  });
}
function hintSave(msg){
  bumpVer(); KB.log=KB.log||[]; KB.log.unshift({v:KB.meta.ver,d:KB.meta.updated,m:msg||'页面备注更新'});
  saveKB(true); applyHints(); adminRender();
  toast('备注已保存并生效 · v'+KB.meta.ver);
}

/* ---------------- 管理员后台 ---------------- */
var adminTab='meta';
function adminRender(){
  var b=$('mbody');
  var tabs=[['meta','概览与总控'],['mds','MD 文件库'],['hints','页面备注'],['dims','四维子项'],['score','评分项'],['tags','整改标签'],['prio','优先级'],['rules','判定标准A'],['evals','独立评价项'],['layout','页面布局'],['guide','写作要求'],['json','原始 JSON'],['log','变更日志']];
  var h='<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px">'
    +tabs.map(function(t){return '<button class="btn sm'+(adminTab===t[0]?' teal':'')+'" data-tab="'+t[0]+'">'+t[1]+'</button>';}).join('')
    +'</div><div id="mtab"></div>';
  b.innerHTML=h;
  Array.prototype.forEach.call(b.querySelectorAll('[data-tab]'),function(el){
    el.addEventListener('click',function(){ adminTab=this.getAttribute('data-tab'); adminRender(); });
  });
  var t=$('mtab');
  if(adminTab==='meta') return tabMeta(t);
  if(adminTab==='dims') return tabDims(t);
  if(adminTab==='score') return tabScore(t);
  if(adminTab==='tags') return tabTags(t);
  if(adminTab==='prio') return tabPrio(t);
  if(adminTab==='rules') return tabRules(t);
  if(adminTab==='evals') return tabEvals(t);
  if(adminTab==='mds') return tabMds(t);
  if(adminTab==='hints') return tabHints(t);
  if(adminTab==='layout') return tabLayout(t);
  if(adminTab==='guide') return tabGuide(t);
  if(adminTab==='json') return tabJson(t);
  if(adminTab==='log') return tabLog(t);
}
/* --- 判定标准A：五维评分卡 / 红灯 / 结论阈值 / 方法族 --- */
function tabRules(t){
  var R=KB.rules||{};
  var five=(R.fiveDims||[]).map(function(d){
    return '<tr><td class="id">'+esc(d.code)+'</td><td><b>'+esc(d.name)+'</b></td>'
      +'<td style="font-size:11.5px">'+esc((d.anchors||[]).join(' ／ '))+'</td>'
      +'<td style="font-size:11px;color:#111">'+esc((d.signals||[]).join('、'))+'</td></tr>';
  }).join('');
  var rf=(R.redFlags||[]).map(function(f){
    return '<tr><td class="id">'+esc(f.code)+'</td><td><b>'+esc(f.name)+'</b></td><td style="font-size:11.5px">'+esc((f.signals||[]).join('、'))+'</td></tr>';
  }).join('');
  var mb=(R.methods&&R.methods.pb)||[], mh=(R.methods&&R.methods.hl)||[];
  var mrow=function(m,kind){
    return '<tr><td class="id">'+esc(m.code)+'</td><td><b>'+esc(m.name)+'</b><div style="font-size:10.5px;color:#8b96a3;margin-top:2px">'+esc(kind)+'</div></td>'
      +'<td style="font-size:11.5px">'+esc(m.when||'')+'</td>'
      +'<td style="font-size:11px;color:#111">'+esc((m.acts||[]).join('、'))+'</td>'
      +'<td style="font-size:11px">'+esc(m.kpi||'')+'</td></tr>';
  };
  var h='<div class="actcard"><div class="t">判定标准A · 好坏判定与措施匹配</div>'
   +'<div class="d">来源：<code>'+esc((R.src||[]).join(' / '))+'</code>。这张表就是「一个事项是好还是坏」的标尺，也是措施卡的触发依据：'
   +'<b>五维打分 → 红灯扫描 → 结论阈值 → 方法族 → 措施卡</b>。改这里会直接改变整改表的措施选择。</div></div>';

  h+='<div class="actcard" style="margin-top:10px"><div class="t">五维评分卡（各 0–3 分，满分 15）</div>'
   +'<table><thead><tr><th style="width:8%">码</th><th style="width:12%">维度</th><th style="width:46%">0 / 1 / 2 / 3 档位</th><th style="width:34%">证据信号词</th></tr></thead><tbody>'+five+'</tbody></table></div>';

  h+='<div class="actcard" style="margin-top:10px"><div class="t">红灯清单（命中即一票否决，直接提为 P0）</div>'
   +'<table><thead><tr><th style="width:10%">码</th><th style="width:34%">红灯项</th><th>证据信号词</th></tr></thead><tbody>'+rf+'</tbody></table>'
   +'<div class="d" style="margin-top:8px">结论阈值：<b>亮点</b> '+esc((R.verdict&&R.verdict.highlight&&R.verdict.highlight.txt)||'')+'；'
   +'<b>不足</b> '+esc((R.verdict&&R.verdict.problem&&R.verdict.problem.txt)||'')+'；'
   +'<b>待确认</b> '+esc((R.verdict&&R.verdict.pending&&R.verdict.pending.txt)||'')+'。</div></div>';

  h+='<div class="actcard" style="margin-top:10px"><div class="t">亮点 → 固化 / 复制方法（5 类）</div>'
   +'<table><thead><tr><th style="width:11%">码</th><th style="width:15%">方法</th><th style="width:30%">适用判定特征</th><th style="width:26%">默认措施</th><th style="width:18%">验收指标</th></tr></thead><tbody>'
   +mh.map(function(m){return mrow(m,'正向放大');}).join('')+'</tbody></table></div>';

  h+='<div class="actcard" style="margin-top:10px"><div class="t">不足 → 改善 / 根因方法（15 类 · 措施卡的触发入口）</div>'
   +'<table><thead><tr><th style="width:11%">码</th><th style="width:15%">方法</th><th style="width:30%">触发信号</th><th style="width:26%">默认措施</th><th style="width:18%">验收指标</th></tr></thead><tbody>'
   +mb.map(function(m){return mrow(m,'反向收敛');}).join('')+'</tbody></table></div>';

  h+='<div class="actcard" style="margin-top:10px"><div class="t">方法匹配优先序（判定标准A §5.3）</div>'
   +'<table><thead><tr><th style="width:34%">命中情形</th><th>优先方法</th></tr></thead><tbody>'
   +(R.pickOrder||[]).map(function(o){return '<tr><td>'+esc(o.when)+'</td><td><b>'+esc((o.go||[]).join(' + ')||'强制转人工，只出「待确认」')+'</b></td></tr>';}).join('')
   +'</tbody></table></div>';

  h+='<div class="actcard" style="margin-top:10px"><div class="t">高级编辑（JSON，改完点保存）</div>'
   +'<div class="d" style="margin-bottom:8px">非必要不建议手改。保存后版本号自增，并对之后生成的报告立即生效。</div>'
   +'<textarea id="rulesTa" rows="16" style="width:100%;font-size:11.5px;line-height:1.6;font-family:ui-monospace,Consolas,monospace">'+esc(JSON.stringify(R,null,1))+'</textarea>'
   +'<div style="margin-top:10px"><button class="btn teal sm" id="btnRulesSave" type="button">保存判定标准</button></div></div>';
  t.innerHTML=h;
  $('btnRulesSave').addEventListener('click',function(){
    try{
      var o=JSON.parse($('rulesTa').value);
      if(!o.fiveDims||!o.redFlags){ toast('缺少 fiveDims / redFlags 节点'); return; }
      KB.rules=o; KBDirty=true; bumpVer(); adminRender(); toast('判定标准已更新（v'+KB.meta.ver+'）');
    }catch(e){ toast('JSON 解析失败：'+e.message); }
  });
}
/* --- 独立评价项：客户满意度 / 员工满意度 --- */
function tabEvals(t){
  var evs=KB.evals||[];
  var h='<div class="actcard"><div class="t">独立评价项 · 客户满意度 / 员工满意度</div>'
   +'<div class="d">两项评价<b>独立于四大审查维度</b>，判定时同时看「四维相关子项命中情况 + 使用者输入 + Part.3 评分」，结果作为报告「模块二」输出；'
   +'只出等级与建议，<b>不重复计分</b>。</div></div>';
  evs.forEach(function(ev,i){
    h+='<div class="actcard" style="margin-top:10px"><div class="t">'+esc(ev.name)+'（'+esc(ev.id)+'）</div>'
     +'<div class="d" style="margin-bottom:8px">判定依据：'+esc(ev.basis||'')+'</div>'
     +'<div style="font-size:12px;margin-bottom:6px">关联评分项：<code>'+esc((ev.scoreItems||[]).join('、')||'—')+'</code>　关联子项：<code>'+esc((ev.dims||[]).join('、')||'—')+'</code></div>'
     +'<table><thead><tr><th style="width:14%">等级</th><th>判定条件</th></tr></thead><tbody>'
     +(ev.levels||[]).map(function(l){return '<tr><td><b>'+esc(l.lv)+'</b></td><td style="font-size:11.5px">'+esc(l.cond)+'</td></tr>';}).join('')
     +'</tbody></table>'
     +'<div style="font-size:11.5px;color:#111;margin-top:6px">'+esc(ev.note||'')+'</div>'
     +'<textarea id="evTa'+i+'" rows="8" style="width:100%;margin-top:8px;font-size:11.5px;font-family:ui-monospace,Consolas,monospace">'+esc(JSON.stringify(ev,null,1))+'</textarea>'
     +'<div style="margin-top:8px"><button class="btn teal sm" data-evsave="'+i+'" type="button">保存本项</button></div></div>';
  });
  t.innerHTML=h;
  Array.prototype.forEach.call(t.querySelectorAll('[data-evsave]'),function(b){
    b.addEventListener('click',function(){
      var i=parseInt(this.getAttribute('data-evsave'),10);
      try{
        var o=JSON.parse($('evTa'+i).value);
        if(!o.id||!o.levels){ toast('缺少 id / levels'); return; }
        KB.evals[i]=o; KBDirty=true; bumpVer(); adminRender(); toast('评价项已更新');
      }catch(e){ toast('JSON 解析失败：'+e.message); }
    });
  });
}
/* --- 页面布局：区块增减与排布 --- */
function tabLayout(t){
  var g=function(k){ return (KB.layout&&KB.layout[k])||[]; };
  var h='<div class="actcard"><div class="t">页面布局 · 区块增减与排布</div>'
   +'<div class="d" style="margin-bottom:10px">勾选=显示，取消勾选=隐藏；用 ↑/↓ 调整先后顺序。录入页区块改动即时生效；报告区三个模块在下次生成报告时生效。所有改动随知识库一起保存。</div></div>';
  [['input','录入页 · 左栏区块','cardIn'],['proc','录入页 · 判定过程留痕','cardProc'],['report','诊断报告 · 输出模块','doc']].forEach(function(seg){
    var arr=g(seg[0]);
    h+='<div class="actcard" style="margin-top:10px"><div class="t">'+seg[1]+'（'+arr.length+'）</div><div style="margin-top:8px">';
    arr.forEach(function(b,i){
      h+='<div style="display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px dashed rgba(255,255,255,.08)">'
       +'<input type="checkbox" id="lo_'+seg[0]+'_'+i+'" data-loon="'+seg[0]+'.'+i+'" '+(b.on===false?'':'checked')+' />'
       +'<label for="lo_'+seg[0]+'_'+i+'" style="flex:1;cursor:pointer">'+esc(b.name)+'　<code style="opacity:.5;font-size:11px">'+esc(b.id)+'</code></label>'
       +'<button class="btn ghost sm" data-lomv="'+seg[0]+'.'+i+'.-1" '+(i===0?'disabled':'')+'>↑</button>'
       +'<button class="btn ghost sm" data-lomv="'+seg[0]+'.'+i+'.1" '+(i===arr.length-1?'disabled':'')+'>↓</button>'
       +'</div>';
    });
    h+='</div></div>';
  });
  t.innerHTML=h;
  Array.prototype.forEach.call(t.querySelectorAll('[data-loon]'),function(el){
    el.addEventListener('change',function(){
      var p=this.getAttribute('data-loon').split('.'), arr=g(p[0]);
      arr[parseInt(p[1],10)].on=this.checked; KBDirty=true; applyLayout();
    });
  });
  Array.prototype.forEach.call(t.querySelectorAll('[data-lomv]'),function(el){
    el.addEventListener('click',function(){
      var p=this.getAttribute('data-lomv').split('.'), arr=g(p[0]), i=parseInt(p[1],10), d=parseInt(p[2],10), j=i+d;
      if(j<0||j>=arr.length) return;
      var tmp=arr[i]; arr[i]=arr[j]; arr[j]=tmp; KBDirty=true; applyLayout(); adminRender();
    });
  });
}
/* --- MD 文件库：看到全部调用的 MD，支持下载 / 上传替换 / 停用删除（主人 2026-10-23 定） --- */
function tabMds(t){
  var all=mdFilesAll(), st=KB.mdState||{}, live=mdFiles();
  var V=mdVols(), Vmap={}; V.forEach(function(x){ Vmap[x[0]]=x[1]; });
  var h='<div class="actcard" style="margin-bottom:10px"><div class="t">MD 文件库 · 智能体当前调用的全部知识库文档</div>'
   +'<div class="d" style="margin-bottom:10px">共 <b>'+all.length+'</b> 个文件，启用 <b>'+live.length+'</b> 个。'
   +'MD 内容由知识库<b>实时生成</b>，改完后台内容此处即可见；上传 MD 会自动按 <code>&lt;!--KBVOL:NN--&gt;</code> 分节回写对应知识节点、版本 +0.0.1 并记变更日志。'
   +'内置文件「删除」为<b>停用</b>（不再导出，可一键恢复），自定义文件删除后重新上传即可恢复。</div></div>'
   +'<div style="display:flex;gap:8px;flex-wrap:wrap;margin:0 0 12px">'
   +'<button class="btn teal sm" id="btnMdAll" type="button">下载全部 MD</button>'
   +'<button class="btn sm" id="btnMdUpNew" type="button">＋ 上传新 MD（登记为自定义文件）</button>'
   +'<input type="file" id="fileMdNew" accept=".md,.markdown,.txt" multiple style="display:none"/></div>';
  all.forEach(function(f,i){
    var off=st[f.name]&&st[f.name].on===false;
    var txt=off?'':(Vmap[f.name]||'');
    var src=(f.vols||[]).map(function(v){
      var d=String(VOLSRC[v]||'').replace('@ACTS@',(KB.acts||[]).length).replace('@KP@',KB.kp?Object.keys(KB.kp).length:0);
      return v+'→'+d;
    }).join('　｜　');
    h+='<div class="actcard" style="padding:12px 14px;margin-bottom:10px">'
     +'<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">'
     +'<b style="font-size:13px;color:#1b2430">'+esc(f.name)+'</b>'
     +'<span class="tag'+(f.builtin?'':' b')+'">'+(f.builtin?'内置原始文档':'自定义上传')+'</span>'
     +(off?'<span class="tag r">已停用</span>':'<span class="tag g">启用中</span>')
     +'<span style="margin-left:auto;display:flex;gap:6px;flex-wrap:wrap">'
     +'<button class="btn ghost sm" data-mddl="'+i+'" type="button">下载</button>'
     +'<button class="btn sm" data-mdup="'+i+'" type="button">上传替换</button>'
     +(off?'<button class="btn teal sm" data-mdres="'+i+'" type="button">恢复启用</button>'
          :'<button class="btn ghost sm" data-mddel="'+i+'" type="button">删除</button>')
     +'</span></div>'
     +'<div style="font-size:11.5px;color:#5a6472;margin-top:6px;line-height:1.7">'
     +'分节 '+((f.vols||[]).join(' / ')||'—')+'　｜　'+'字数 '+(off?'—':txt.length)+'　｜　'+(f.note?('备注：'+esc(f.note)+'　｜　'):'')
     +'对应知识节点：'+esc(src)+'</div>'
     +'<input type="file" data-mdfile="'+i+'" accept=".md,.markdown,.txt" multiple style="display:none"/></div>';
  });
  h+='<div class="actcard" style="margin-top:14px"><div class="t">发布到云端程序（半自动发版）</div>'
   +'<div style="font-size:12px;color:#9aa7b4;margin-bottom:8px">后台改完知识库 → 点下面导出 → 把得到的 <b>01_seed.js</b> 交给管理员发版 → 程序热更提示，所有人下次打开即最新。</div>'
   +'<button class="btn sm" id="btnSeed" type="button">导出种子（发版用）</button>'
   +'<span style="font-size:11.5px;color:#8b96a3;margin-left:8px">导出内容 = 本机当前知识库全量（不含明文密钥）</span></div>';
  t.innerHTML=h;
  function afterImport(applied,errs,jobs,label){
    if(applied.length){
      /* 登记自定义文件：按文件名聚拢其包含的分节 */
      (jobs||[]).forEach(function(j){
        if(!j.vol) return;
        var nm=String(j.file||j.name||'').replace(/^KB_/,'');
        if(mdFilesAll().some(function(x){ return x.name===nm; })) return;
        KB.files=KB.files||[];
        var cur=KB.files.filter(function(x){ return x.name===nm; })[0];
        if(!cur){ cur={name:nm,vols:[],note:'使用者上传登记'}; KB.files.push(cur); }
        if(cur.vols.indexOf(j.vol)<0) cur.vols.push(j.vol);
      });
      saveKB(true);   /* 版本自增已由 applyMd 完成，此处不重复 bump */
      KB.log=KB.log||[]; KB.log.unshift({v:KB.meta.ver,d:KB.meta.updated,m:(label||'MD 上传替换')+'：'+applied.join('；')});
      saveKB(true); buildIndex(); applyLayout();
      toast((label||'MD')+'回写成功：'+applied.join('、'));
    }else toast('未解析到可回写的分节：'+(errs[0]||'缺少 <!--KBVOL:NN--> 标记'));
    if(errs.length) console.warn(errs);
    adminRender();
  }
  $('btnMdAll').addEventListener('click',exportMd);
  var _sb=$('btnSeed');
  if(_sb) _sb.addEventListener('click',exportSeed);
  $('btnMdUpNew').addEventListener('click',function(){ $('fileMdNew').click(); });
  $('fileMdNew').addEventListener('change',function(){
    var fl=[]; for(var i=0;i<this.files.length;i++) fl.push(this.files[i]); /* 先拷贝，清空 value 会让 FileList 失效 */
    this.value='';
    if(!fl.length) return;
    parseMdVols(fl,function(ap,er,jobs){ afterImport(ap,er,jobs,'上传新 MD'); });
  });
  Array.prototype.forEach.call(t.querySelectorAll('[data-mddl]'),function(el){
    el.addEventListener('click',function(){
      var f=all[+this.getAttribute('data-mddl')];
      if(!f) return;
      var v=Vmap[f.name];
      if(v==null){ toast('该文件已停用，恢复后可下载'); return; }
      dl(f.name,v,'text/markdown;charset=utf-8');
    });
  });
  Array.prototype.forEach.call(t.querySelectorAll('[data-mdup]'),function(el){
    el.addEventListener('click',function(){
      var i=this.getAttribute('data-mdup');
      var fi=t.querySelector('[data-mdfile="'+i+'"]'); if(fi) fi.click();
    });
  });
  Array.prototype.forEach.call(t.querySelectorAll('[data-mdfile]'),function(el){
    el.addEventListener('change',function(){
      var i=+this.getAttribute('data-mdfile'), f=all[i];
      var fl=[]; for(var k=0;k<this.files.length;k++) fl.push(this.files[k]); /* 先拷贝再清空 */
      this.value='';
      if(!fl.length) return;
      parseMdVols(fl,function(ap,er,jobs){ afterImport(ap,er,jobs,'替换 '+f.name); });
    });
  });
  Array.prototype.forEach.call(t.querySelectorAll('[data-mddel]'),function(el){
    el.addEventListener('click',function(){
      var f=all[+this.getAttribute('data-mddel')]; if(!f) return;
      if(f.builtin){
        if(!confirm('确认停用「'+f.name+'」？\n停用后不再导出、不参与分发；内容仍在知识库中，可随时恢复。')) return;
        KB.mdState=KB.mdState||{}; KB.mdState[f.name]={on:false};
        bumpVer(); KB.log=KB.log||[]; KB.log.unshift({v:KB.meta.ver,d:KB.meta.updated,m:'MD 文件库：停用 '+f.name});
        saveKB(true); toast('已停用 '+f.name);
      }else{
        if(!confirm('确认删除自定义文件「'+f.name+'」？\n仅删除文件登记（内容不回退），重新上传即可恢复。')) return;
        KB.files=(KB.files||[]).filter(function(x){ return x.name!==f.name; });
        bumpVer(); KB.log=KB.log||[]; KB.log.unshift({v:KB.meta.ver,d:KB.meta.updated,m:'MD 文件库：删除自定义文件 '+f.name});
        saveKB(true); toast('已删除 '+f.name);
      }
      adminRender();
    });
  });
  Array.prototype.forEach.call(t.querySelectorAll('[data-mdres]'),function(el){
    el.addEventListener('click',function(){
      var f=all[+this.getAttribute('data-mdres')]; if(!f) return;
      KB.mdState=KB.mdState||{}; delete KB.mdState[f.name];
      bumpVer(); KB.log=KB.log||[]; KB.log.unshift({v:KB.meta.ver,d:KB.meta.updated,m:'MD 文件库：恢复启用 '+f.name});
      saveKB(true); toast('已恢复 '+f.name); adminRender();
    });
  });
}
/* --- 页面备注：页面上所有备注文字后台可增改删（主人 2026-10-26 定） --- */
function tabHints(t){
  var items=(KB.hints&&KB.hints.items)||[];
  var DEF={hintCover:'生成诊断后自动逐条核对子项覆盖情况；也可点下方「仅检查覆盖度」先单独跑一遍。',
           tipHold:'点击说话，再点一次结束。',
           phTx:'按下下方金色按钮说话。',
           phTx2:'录入项目经理补充的客户要求、项目痛点、项目亮点等。将用于提取「客户需求 / 项目痛点 / 项目亮点」。'};
  var h='<div class="actcard" style="margin-bottom:10px"><div class="t">页面备注 · 页面上的提示文字全部可增改</div>'
   +'<div class="d" style="margin-bottom:10px"><b>边改边生效</b>：输入框里一改，页面立刻跟着变，并自动存本机（无需手动保存）；'
   +'点「保存该条 / 保存全部」会额外升版本号并记变更日志。<b>清空文本 = 该处不显示</b>（如已删掉的「评分口径」说明）。'
   +'也可在任意区块新增自定义备注。</div></div>'
   +'<div style="display:flex;gap:8px;flex-wrap:wrap;margin:0 0 12px">'
   +'<button class="btn teal sm" id="hnAll" type="button">保存全部备注（并记录版本）</button>'
   +'<span id="hnState" style="font-size:12px;color:#4a5568;align-self:center"></span></div>'
   +'<div class="actcard" style="padding:12px 14px;margin-bottom:10px">'
   +'<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end">'
   +'<div style="flex:1;min-width:150px"><label style="font-size:11.5px;color:#5a6472;display:block;margin-bottom:4px">显示位置</label>'
   +'<select id="hnSlot" style="width:100%;font-size:12px;padding:7px 9px;border-radius:9px;border:1px solid #d8cdb4;background:#fff;color:#111">'
   +Object.keys(HINT_SLOTS).map(function(k){ return '<option value="'+k+'">'+HINT_SLOTS[k]+'</option>'; }).join('')
   +'</select></div>'
   +'<div style="flex:3;min-width:240px"><label style="font-size:11.5px;color:#5a6472;display:block;margin-bottom:4px">备注内容</label>'
   +'<input id="hnText" placeholder="输入新的备注文字，保存后显示在所选位置" style="width:100%;font-size:12.5px;padding:7px 9px;border-radius:9px;border:1px solid #d8cdb4;background:#fff;color:#111"/></div>'
   +'<button class="btn teal sm" id="hnAdd" type="button">＋ 新增备注</button>'
   +'</div></div>';
  items.forEach(function(it,i){
    var custom=/^c_/.test(it.id||'');
    h+='<div class="actcard" style="padding:12px 14px;margin-bottom:10px">'
     +'<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px">'
     +'<span class="tag'+(custom?' b':'')+'">'+(HINT_SLOTS[it.slot]||it.slot)+'</span>'
     +'<b style="font-size:12.5px;color:#1b2430">'+esc(it.id||'')+'</b>'
     +(it.text?'<span class="tag g">显示中</span>':'<span class="tag r">已隐藏（文本为空）</span>')
     +'<span style="margin-left:auto;display:flex;gap:6px">'
     +(DEF[it.id]!==undefined?'<button class="btn ghost sm" data-hndef="'+i+'" type="button">恢复默认</button>':'')
     +(custom?'<button class="btn ghost sm" data-hndel="'+i+'" type="button">删除</button>':'')
     +'</span></div>'
     +'<textarea data-hnta="'+i+'" rows="2" style="width:100%;box-sizing:border-box;font-size:12.5px;padding:8px 10px;border-radius:9px;border:1px solid #d8cdb4;background:#fff;color:#111;font-family:inherit;line-height:1.6">'+esc(it.text||'')+'</textarea>'
     +'<div style="margin-top:6px"><button class="btn teal sm" data-hnsave="'+i+'" type="button">保存该条</button></div>'
     +'</div>';
  });
  t.innerHTML=h;
  var autoT=null;
  function autoSave(){
    KB.hints=KB.hints||{}; KB.hints.items=items;
    applyHints();
    var st=$('hnState'); if(st) st.textContent='已自动保存 · '+new Date().toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
    clearTimeout(autoT);
    autoT=setTimeout(function(){ saveKB(true); /* 自动落本机，不重复升版本 */ },600);
  }
  /* 边改边生效：input 即写入知识库并回写页面 + 自动存本机 */
  Array.prototype.forEach.call(t.querySelectorAll('[data-hnta]'),function(el){
    el.addEventListener('input',function(){
      var i=+this.getAttribute('data-hnta');
      items[i].text=this.value;
      autoSave();
    });
  });
  $('hnAll').addEventListener('click',function(){
    Array.prototype.forEach.call(t.querySelectorAll('[data-hnta]'),function(el){
      var i=+el.getAttribute('data-hnta'); items[i].text=el.value;
    });
    KB.hints=KB.hints||{}; KB.hints.items=items;
    hintSave('页面备注：保存全部（'+items.length+' 条）');
    toast('全部备注已保存并记录版本 v'+KB.meta.ver);
  });
  $('hnAdd').addEventListener('click',function(){
    var slot=$('hnSlot').value, txt=($('hnText').value||'').trim();
    if(!txt){ toast('请先输入备注内容'); return; }
    items.push({id:'c_'+Date.now().toString(36),slot:slot,text:txt});
    KB.hints=KB.hints||{}; KB.hints.items=items;
    $('hnText').value='';
    hintSave('页面备注：新增「'+(HINT_SLOTS[slot]||slot)+'」备注');
  });
  Array.prototype.forEach.call(t.querySelectorAll('[data-hnsave]'),function(el){
    el.addEventListener('click',function(){
      var i=+this.getAttribute('data-hnsave'), ta=t.querySelector('[data-hnta="'+i+'"]');
      items[i].text=ta?ta.value:items[i].text;
      KB.hints=KB.hints||{}; KB.hints.items=items;
      hintSave('页面备注：修改 '+(items[i].id||'')+'（'+(HINT_SLOTS[items[i].slot]||items[i].slot)+'）');
    });
  });
  Array.prototype.forEach.call(t.querySelectorAll('[data-hndef]'),function(el){
    el.addEventListener('click',function(){
      var i=+this.getAttribute('data-hndef');
      items[i].text=DEF[items[i].id]||'';
      KB.hints=KB.hints||{}; KB.hints.items=items;
      hintSave('页面备注：恢复默认 '+(items[i].id||''));
    });
  });
  Array.prototype.forEach.call(t.querySelectorAll('[data-hndel]'),function(el){
    el.addEventListener('click',function(){
      var i=+this.getAttribute('data-hndel');
      if(!confirm('确认删除该自定义备注？')) return;
      items.splice(i,1);
      KB.hints=KB.hints||{}; KB.hints.items=items;
      hintSave('页面备注：删除自定义备注');
    });
  });
}
/* --- 写作要求 --- */
function tabGuide(t){
  var h='<div class="actcard"><div class="t">走访报告写作要求与技巧</div>'
   +'<div class="d" style="margin-bottom:10px">本段内容会作为智能体的写作约束，随知识库一起保存 / 导出（MD 卷 04）。可整段替换为你最新版的要求文档。</div>'
   +'<textarea id="guideTa" rows="18" style="width:100%;font-size:12.5px;line-height:1.7">'+esc(KB.guide||'')+'</textarea>'
   +'<div style="margin-top:10px;display:flex;gap:8px;align-items:center">'
   +'<button class="btn teal sm" id="btnGuideSave" type="button">保存写作要求</button>'
   +'<button class="btn ghost sm" id="btnGuideLoad" type="button">从 MD 文件覆盖导入</button>'
   +'<input type="file" id="fileGuide" accept=".md,.markdown,text/markdown" style="display:none" />'
   +'<span style="font-size:11.5px;opacity:.6">当前 '+((KB.guide||'').length)+' 字</span></div></div>';
  t.innerHTML=h;
  var ta=$('guideTa');
  $('btnGuideSave').addEventListener('click',function(){
    KB.guide=ta.value; KBDirty=true; bumpVer(); toast('写作要求已保存（'+KB.guide.length+' 字）');
  });
  $('btnGuideLoad').addEventListener('click',function(){ $('fileGuide').click(); });
  $('fileGuide').addEventListener('change',function(){
    var f=this.files&&this.files[0]; if(!f) return;
    var fr=new FileReader();
    fr.onload=function(){
      var txt=String(fr.result||'');
      txt=txt.replace(/^[\s\S]*?<!--KBVOL:04-->\s*/,'').replace(/^# [^\n]*\n>[^\n]*\n\n/,'');
      txt=txt.replace(/^[\s\S]*?<!--\s*AIGC[\s\S]*?-->\s*/,'');
      if(!txt.trim()){ toast('文件内容为空'); return; }
      KB.guide=txt.trim(); KBDirty=true; bumpVer(); ta.value=KB.guide;
      toast('已导入写作要求（'+KB.guide.length+' 字），请点保存');
    };
    fr.readAsText(f); this.value='';
  });
}
function ap(path,val){
  var p=path.split('.'),o=KB;
  for(var i=0;i<p.length-1;i++){ o=o[p[i]]; if(o==null) return; }
  o[p[p.length-1]]=val; KBDirty=true;
  var s=$('adminState'); if(s) s.textContent='当前 v'+KB.meta.ver+' · 有未保存改动';
}
function field(label,val,path,type){
  var id='f_'+String(path).replace(/[.\-]/g,'_');
  var attr = (type==='num')?('data-num="'+path+'"') : (type==='bv'?('data-bv="'+path+'"') : ('data-ap="'+path+'"'));
  return '<div class="field"><label>'+esc(label)+'</label>'
   +(type==='ta'
     ?'<textarea id="'+id+'" '+attr+' rows="2">'+esc(val)+'</textarea>'
     :'<input id="'+id+'" '+attr+' value="'+esc(val)+'" />')
   +'</div>';
}
function bindFields(root){
  Array.prototype.forEach.call(root.querySelectorAll('[data-ap]'),function(el){
    el.addEventListener('input',function(){ ap(this.getAttribute('data-ap'),this.value); });
    el.addEventListener('change',function(){ if(this.type==='checkbox') ap(this.getAttribute('data-ap'),this.checked); });
  });
  Array.prototype.forEach.call(root.querySelectorAll('[data-list]'),function(el){
    el.addEventListener('input',function(){
      ap(this.getAttribute('data-list'),splitList(this.value));
    });
  });
  Array.prototype.forEach.call(root.querySelectorAll('[data-num]'),function(el){
    el.addEventListener('input',function(){ var n=parseFloat(this.value); ap(this.getAttribute('data-num'),isNaN(n)?0:n); });
  });
  Array.prototype.forEach.call(root.querySelectorAll('[data-bv]'),function(el){
    el.addEventListener('input',function(){
      var raw=String(this.value).trim(), v=null;
      if(raw!==''){ var n=parseFloat(raw); v=isNaN(n)?null:n; }
      ap(this.getAttribute('data-bv'),v);
    });
  });
  Array.prototype.forEach.call(root.querySelectorAll('[data-act]'),function(el){
    el.addEventListener('click',function(){
      var a=this.getAttribute('data-act'), arg=this.getAttribute('data-arg');
      if(a==='addDim'){ var asp=this.getAttribute('data-asp'); var A=null; KB.aspects.forEach(function(x){if(x.code===asp)A=x;});
        var code=asp+(A.items.length+1);
        A.items.push({code:code,name:'新增子项',reviews:[],signals:[],tags:[],families:[],kw:[]});
        KBDirty=true; adminRender(); toast('已新增 '+code+'，请补全名称与关键词'); }
      if(a==='delDim'){ var d=this.getAttribute('data-arg'); var asp2=d.charAt(0);
        KB.aspects.forEach(function(x){ if(x.code===asp2) x.items=x.items.filter(function(i){return i.code!==d;}); });
        KBDirty=true; adminRender(); toast('已删除 '+d); }
      if(a==='addRow'){ KB.score.rows.push({id:'SC-NEW-'+(KB.score.rows.length+1),part:this.getAttribute('data-part'),aspect:'A',l1:'',name:'新评分项',max:0,type:'band',target:'',pat:[],bands:[{d:'',e:'',v:0},{d:'',e:'',v:0},{d:'',e:'',v:0}],evidence:true,hint:''});
        KBDirty=true; adminRender(); }
      if(a==='delRow'){ KB.score.rows=KB.score.rows.filter(function(r){return r.id!==this.getAttribute('data-arg');}.bind(this)); KBDirty=true; adminRender(); }
      if(a==='addTag'){ KB.tags.push({code:'TAG-NEW'+(KB.tags.length+1),short:'X-新',name:'新标签',color:'#cccccc'}); KBDirty=true; adminRender(); }
      if(a==='delTag'){ KB.tags=KB.tags.filter(function(t){return t.code!==this.getAttribute('data-arg');}.bind(this)); KBDirty=true; adminRender(); }
    });
  });
}
function tabMeta(t){
  t.innerHTML='<div class="grid">'
   +field('知识库名称',KB.meta.name,'meta.name')
   +field('版本号',KB.meta.ver,'meta.ver')
   +field('更新日期',KB.meta.updated,'meta.updated')
   +field('总分公式',KB.cfg.totalFormula,'cfg.totalFormula')
   +field('K 折算公式',KB.cfg.kFormula,'cfg.kFormula')
   +field('免责声明（印在报告上）',KB.cfg.simTag,'cfg.simTag','ta')
   +field('IT 措施缺口说明',KB.cfg.pendingITNote,'cfg.pendingITNote','ta')
   +'</div>'
   +'<div class="warnbox"><b>成熟度分级：</b>'+(KB.cfg.grading?'已启用':'当前关闭（主人 2026-10-19 确认：只输出总得分，不分级）')+'　'+esc(KB.cfg.gradingNote||'')+'</div>'
   +'<div class="warnbox"><b>四维覆盖范围：</b>'+KB.aspects.map(function(a){return a.code+' '+a.name+'（'+a.items.length+'）';}).join(' / ')
   +'　|　措施卡 '+IDX.acts.length+' 张　|　知识点 '+(IDX.kp?Object.keys(IDX.kp).length:0)+' 条</div>'
   +'<div class="actcard"><div class="t">管理员入口密钥</div>'
   +'<div style="font-size:12px;color:#9aa7b4;margin-bottom:8px">当前状态：'
   +(KB.cfg.adminKeyHash?'<b style="color:#7fd8a6">已设置（仅存 SHA-256 哈希，页面源码与导出文档里都没有明文）</b>'
                       :'<b style="color:#f0b46a">未设置</b>')
   +'</div>'
   +'<div class="field"><label>① 原密钥（身份验证，必填）</label><div style="display:flex;align-items:center;gap:8px;max-width:420px"><input id="akOld" type="password" placeholder="输入当前正在使用的管理员密钥" style="flex:1" /><span id="akOldState" style="font-size:12px;white-space:nowrap"></span></div></div>'
   +'<div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:6px;max-width:520px">'
   +'<div class="field" style="flex:1;min-width:150px"><label>② 新密钥</label><input id="akNew" type="password" placeholder="输入新密钥" /><span id="akNewState" style="font-size:11.5px;display:block;margin-top:4px;min-height:16px"></span></div>'
   +'<div class="field" style="flex:1;min-width:150px"><label>③ 确认新密钥</label><input id="akNew2" type="password" placeholder="再输入一次，须完全一致" /><span id="akNew2State" style="font-size:11.5px;display:block;margin-top:4px;min-height:16px"></span></div></div>'
   +'<div style="margin-top:8px"><button class="btn teal sm" id="akSet" type="button">保存密钥</button>'
   +'<span style="font-size:11.5px;color:#8b96a3;margin-left:8px">原密钥验证通过 + 两次新密钥一致方可保存；只留哈希，忘记只能通过 MD 导入重设</span></div></div>';
  bindFields(t);
  var _akb=$('akSet');
  if(_akb) _akb.addEventListener('click',function(){
    var vo=(($('akOld')||{}).value||'').trim(), v=($('akNew').value||'').trim(), v2=(($('akNew2')||{}).value||'').trim();
    if(KB.cfg.adminKeyHash){
      if(!vo){ toast('请先输入原密钥验证身份'); return; }
      if(akHash(vo)!==KB.cfg.adminKeyHash){ toast('原密钥验证失败，未做修改'); return; }
    }
    if(!v){ toast('未输入新密钥，未做修改'); return; }
    if(v.length<6){ toast('密钥太短，建议 8 位以上'); return; }
    if(vo && v===vo){ toast('新密钥与原密钥相同，请修改'); return; }
    if(v!==v2){ toast('两次输入的新密钥不一致，请重新输入'); $('akNew').value=''; if($('akNew2')) $('akNew2').value=''; return; }
    KB.cfg.adminKeyHash=akHash(v); delete KB.cfg.adminKey;
    KBDirty=true; saveKB(true); adminRender(); toast('原密钥验证通过，管理员密钥已更新（仅存哈希）');
  });
  function akLive(){
    var vo=(($('akOld')||{}).value||''), v=(($('akNew')||{}).value||''), v2=(($('akNew2')||{}).value||'');
    var so=$('akOldState'), s1=$('akNewState'), s2=$('akNew2State');
    var okOld=!!KB.cfg.adminKeyHash && !!vo && akHash(vo)===KB.cfg.adminKeyHash;
    if(so){ so.textContent = !vo ? '' : (okOld ? '✓ 验证正确' : '✗ 不正确');
            so.style.color = okOld ? '#7fd8a6' : '#e08585'; }
    if(s1){ s1.textContent = (v && vo && v===vo) ? '⚠ 密码一致，请修改！' : '';
            s1.style.color = '#e0a85e'; }
    if(s2){ s2.textContent = (!v2 || !v) ? '' : (v2===v ? '✓ 两次一致' : '✗ 两次不一致');
            s2.style.color = (v2 && v2===v) ? '#7fd8a6' : '#e08585'; }
  }
  ['akOld','akNew','akNew2'].forEach(function(id){ var el=$(id); if(el) el.addEventListener('input',akLive); });
  var _sb=$('btnSeed');
  if(_sb) _sb.addEventListener('click',exportSeed);
}
function tabDims(t){
  var h='';
  KB.aspects.forEach(function(a,ai){
    h+='<details class="fold" open><summary style="font-size:13px;color:#e8c584">'+esc(a.code+' · '+a.name)+'　'+esc(a.slogan||'')+'（'+a.items.length+' 项）</summary>';
    h+='<div style="margin-top:8px">'
      +field('方面码',a.code,'aspects.'+ai+'.code')
      +field('方面名',a.name,'aspects.'+ai+'.name')
      +field('评分表抬头 / 口号',a.slogan||'','aspects.'+ai+'.slogan')
      +'</div>';
    (a.items||[]).forEach(function(it,ii){
      var p='aspects.'+ai+'.items.'+ii+'.';
      h+='<div class="actcard"><div class="hd"><span class="t">'+esc(it.code+' '+it.name)+'</span>'
        +'<span class="tag">'+(it.families&&it.families.length?esc(it.families.join('/')):'无措施族')+'</span>'
        +'<button class="btn sm" data-act="delDim" data-arg="'+esc(it.code)+'">删除子项</button></div><div class="grid">'
        +field('子项码',it.code,p+'code')
        +field('名称',it.name,p+'name')
        +'</div>'
        +'<div class="grid" style="margin-top:8px">'
        +field('审查要点（换行分隔）',(it.reviews||[]).join('\n'),p+'reviews','ta')
        +field('证据信号（换行分隔）',(it.signals||[]).join('\n'),p+'signals','ta')
        +field('整改标签码（换行分隔）',(it.tags||[]).join('\n'),p+'tags','ta')
        +field('措施族（换行分隔，留空则出「措施待补充」）',(it.families||[]).join('\n'),p+'families','ta')
        +'</div>'
        +'<div class="grid" style="margin-top:8px">'
        +field('命中关键词（换行分隔）',(it.kw||[]).join('\n'),p+'kw','ta')
        +'</div></div>';
    });
    h+='<button class="btn sm teal" data-act="addDim" data-asp="'+esc(a.code)+'">+ 新增子项</button>';
    h+='</details>';
  });
  t.innerHTML=h;
  bindFields(t);
}
function tabScore(t){
  var h='';
  (KB.score.parts||[]).forEach(function(pt,pi){
    h+='<details class="fold" open><summary style="font-size:13px;color:#e8c584">'+esc(pt.title)+'（满分 '+pt.max+'）</summary>';
    h+='<div style="margin-top:8px">'
      +field('Part 码',pt.part,'score.parts.'+pi+'.part')
      +field('标题',pt.title,'score.parts.'+pi+'.title')
      +field('一级列名',pt.colL1||'','score.parts.'+pi+'.colL1')
      +field('依据列名',pt.colBasis||'','score.parts.'+pi+'.colBasis')
      +'</div>';
    (KB.score.rows||[]).forEach(function(r,ri){
      if(r.part!==pt.part) return;
      var p='score.rows.'+ri+'.';
      h+='<div class="actcard"><div class="hd"><span class="t">'+esc(r.id+' '+r.name)+'</span>'
        +'<span class="tag">'+esc(r.type)+'</span><span class="tag b">满分 '+r.max+'</span>'
        +'<span class="tag">'+esc(r.aspect||'')+'</span>'
        +'<button class="btn sm" data-act="delRow" data-arg="'+esc(r.id)+'">删除</button></div><div class="grid">'
        +field('ID',r.id,p+'id')
        +field('名称',r.name,p+'name')
        +field('一级维度/分类',r.l1||'',p+'l1')
        +field('所属方面',r.aspect||'',p+'aspect')
        +'</div><div class="grid" style="margin-top:8px">'
        +field('满分',r.max,p+'max','num')
        +field('类型（band/ladder_up/ladder_down/full100/qual/qual3/bonus）',r.type,p+'type')
        +field('目标值表述',r.target||'',p+'target')
        +field('备注 / 判定口径',r.hint||'',p+'hint','ta')
        +'</div><div class="grid" style="margin-top:8px">'
        +field('取值关键词（换行分隔）',(r.pat||[]).join('\n'),p+'pat','ta')
        +'</div>'
        +'<div style="margin-top:8px;font-size:12px;color:#c8d4e3">档位</div><div class="grid">';
      (r.bands||[]).forEach(function(b,bi){
        h+=field('档'+(bi+1)+' 描述',b.d,p+'bands.'+bi+'.d','ta')
         +field('档'+(bi+1)+' 触发表达式 X',b.e||'',p+'bands.'+bi+'.e')
         +field('档'+(bi+1)+' 分值',b.v==null?'':b.v,p+'bands.'+bi+'.v','v');
      });
      h+='</div></div>';
    });
    h+='<button class="btn sm teal" data-act="addRow" data-part="'+esc(pt.part)+'">+ 新增评分项</button></details>';
  });
  t.innerHTML=h;
  bindFields(t);
}
function tabTags(t){
  var h='<div class="grid">';
  KB.tags.forEach(function(x,i){
    h+=field('标签码',x.code,'tags.'+i+'.code')
     +field('简写（写入整改表维度列）',x.short,'tags.'+i+'.short')
     +field('名称',x.name,'tags.'+i+'.name')
     +field('颜色',x.color,'tags.'+i+'.color');
  });
  h+='</div><button class="btn sm teal" data-act="addTag">+ 新增标签</button>';
  t.innerHTML=h; bindFields(t);
}
function tabPrio(t){
  var U=KB.priority.urgency, M=KB.priority.matrix, ST=KB.priority.stars;
  var h='<div style="font-size:12.5px;color:#e8c584;margin-bottom:6px">紧急度信号词（换行分隔）</div><div class="grid">';
  ['高','中','低'].forEach(function(k){
    h+=field('紧急度 · '+k,(U[k]||[]).join('\n'),'priority.urgency.'+k,'ta');
  });
  h+='</div><div style="font-size:12.5px;color:#e8c584;margin:10px 0 6px">重要度星级信号词（五星最高）</div><div class="grid">';
  [5,4,3,2].forEach(function(k){
    h+=field('★★★★★'.slice(0,k)+'☆☆☆☆☆'.slice(0,5-k)+' 信号词',(ST[String(k)]||[]).join('\n'),'priority.stars.'+k,'ta');
  });
  h+='</div>';
  h+='<div style="font-size:12.5px;color:#e8c584;margin:10px 0 6px">优先级矩阵（行=紧急度，列=重要度档）</div>';
  h+='<table><thead><tr><th>紧急度 ＼ 重要度</th><th>高（★★★★☆–★★★★★）</th><th>中（★★★☆☆）</th><th>低（★☆☆☆☆–★★☆☆☆）</th></tr></thead><tbody>';
  ['高','中','低'].forEach(function(u){
    h+='<tr><th>'+u+'</th>';
    ['高','中','低'].forEach(function(i){
      h+='<td><select data-apx="priority.matrix.'+u+'.'+i+'">'
        +['P0','P1','P2','P3'].map(function(o){return '<option'+(M[u][i]===o?' selected':'')+'>'+o+'</option>';}).join('')
        +'</select></td>';
    });
    h+='</tr>';
  });
  h+='</tbody></table>';
  h+='<div style="font-size:12.5px;color:#e8c584;margin:10px 0 6px">建议交期（天）</div><div class="grid">';
  ['P0','P1','P2','P3'].forEach(function(p){
    h+=field(p+' 交期天数',KB.priority.lead[p],'priority.lead.'+p,'num')
      +field(p+' 文案',KB.priority.leadLabel[p]||'','priority.leadLabel.'+p);
  });
  h+='</div>';
  t.innerHTML=h;
  bindFields(t);
  Array.prototype.forEach.call(t.querySelectorAll('[data-apx]'),function(el){
    el.addEventListener('change',function(){ ap(this.getAttribute('data-apx'),this.value); });
  });
}
function tabJson(t){
  t.innerHTML='<div style="font-size:12px;color:#c8d4e3;margin-bottom:8px">直接编辑完整知识库 JSON，点「应用」校验并载入。</div>'
   +'<textarea id="rawJson" rows="22" style="width:100%;font-family:ui-monospace,Consolas,monospace;font-size:12px">'+esc(JSON.stringify(KB,null,1))+'</textarea>'
   +'<div style="margin-top:8px"><button class="btn sm gold" id="btnApplyJson">应用 JSON</button></div>';
  $('btnApplyJson').addEventListener('click',function(){
    try{
      var o=JSON.parse($('rawJson').value);
      if(!o.meta||!o.aspects||!o.score) throw new Error('缺少 meta / aspects / score 节点');
      KB=o; buildIndex(); renderKpi(); KBDirty=true;
      $('adminState').textContent='JSON 已载入（未保存）'; toast('JSON 校验通过并已载入');
    }catch(e){ toast('JSON 错误：'+e.message); }
  });
}
function tabLog(t){
  try{
    var lg=JSON.parse(localStorage.getItem(LOGS)||'[]');
    t.innerHTML='<table><thead><tr><th>日期</th><th>版本</th><th>说明</th></tr></thead><tbody>'
      +(lg.length?lg.map(function(x){return '<tr><td>'+esc(x.t)+'</td><td>'+esc(x.v)+'</td><td>'+esc(x.n)+'</td></tr>';}).join(''):'<tr><td colspan="3">暂无本地变更记录</td></tr>')
      +'</tbody></table><div style="margin-top:10px"><button class="btn sm" id="btnClrLog">清空本地日志</button></div>';
    $('btnClrLog').addEventListener('click',function(){ localStorage.removeItem(LOGS); adminRender(); });
  }catch(e){ t.innerHTML='<div class="warnbox">读取日志失败：'+esc(e.message)+'</div>'; }
}
function exportHtmlWithKb(){
  try{
    var html=document.documentElement.outerHTML;
    var json=JSON.stringify(KB,null,1);
    var rep='<script id="kb-seed">\nwindow.__KB_SEED__ = '+json+';\n<'+'/script>';
    var re=/<script id="kb-seed">[\s\S]*?<\/script>/;
    if(!re.test(html)) throw new Error('未找到 kb-seed 脚本块');
    var out=html.replace(re,rep);
    dl('ops-diagnosis-agent_v'+KB.meta.ver+'.html',out,'text/html;charset=utf-8');
    toast('已导出：含 v'+KB.meta.ver+' 知识库，可分发给所有人离线使用');
  }catch(e){ toast('导出失败：'+e.message); }
}

/* ---------------- 语音 ---------------- */
/* 2026-12-04 主人定：受限容器优先用输入法语音（点文本框调键盘麦克风），文案从简。 */
var SR=null,rec=null,recOn=false,HOLDTIP='点击说话，再点一次结束。',VOICE_FB=false,VOICE_TIP='点文本框 → 键盘麦克风说话（最快）';
/* 2026-11-11 增：错误码人话化（主人反馈「无法开启语音识别」，实测根因是麦克风权限） */
var MIC_ERR={
  network:'云识别服务连不上（Chrome 走 Google、Edge 走微软，国内网络常见）。可在 ✨ 面板配置云端语音接口，或换 Safari / iPad 使用。',
  'not-allowed':'麦克风权限被拒。',
  'audio-capture':'找不到麦克风设备：检查麦克风是否插好、是否被其他程序占用。',
  'service-not-allowed':'此浏览器实时语音不可用，请用键盘麦克风说话，或换 Safari。',
  'no-speech':'没听到声音：说话大一点声，或检查系统输入设备。',
  'aborted':'识别被中断，请重试。'
};
function isIOS(){ return /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1); }
/* showAI=true 时显示「改用 AI 录音转写」按钮（容器内实时服务不可用兜底） */
function micModalShow(title, html, showAI){
  var m=$('micModal'); if(!m) return;
  m.querySelector('#micT').textContent=title;
  m.querySelector('#micB').innerHTML=html;
  var ime=m.querySelector('#micIME'); if(ime) ime.style.display=showAI?'':'none';
  var ai=m.querySelector('#micAI'); if(ai) ai.style.display=showAI?'':'none';
  var retry=m.querySelector('#micRetry'); if(retry) retry.style.display=showAI?'none':'';
  m.classList.add('on');
}
function micModalHide(){ var m=$('micModal'); if(m) m.classList.remove('on'); }
/* 麦克风权限指引（被拒后浏览器不会再弹窗，必须教用户手动放开） */
var MIC_GUIDE='请按下面步骤放开：<br/><br/>'
  + '<b>① 浏览器</b>：点地址栏左侧的 🔒（或 🎤）图标 → 麦克风 → 允许<br/>'
  + '<b>② Windows</b>：设置 → 隐私和安全性 → 麦克风 → 允许应用访问<br/>'
  + '<b>③ 改好后</b>：点下方「我已放开，重试」';
/* 权限预检：granted 直接放行；prompt 主动触发浏览器原生授权弹窗；denied / 设备错 弹指引 */
function ensureMic(){
  return new Promise(function(res){
    if(!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia){ res(true); return; }
    if(!window.isSecureContext){
      micModalShow('无法使用麦克风','当前页面不是 https / 本地地址，浏览器禁止调用麦克风。<br/>请使用线上地址或本地打开。');
      res(false); return;
    }
    function afterPerm(st){
      navigator.mediaDevices.getUserMedia({audio:true}).then(function(s){
        s.getTracks().forEach(function(t){ t.stop(); });
        res(true);
      }).catch(function(e){
        var n=(e&&e.name)||'';
        if(n==='NotAllowedError'||n==='PermissionDeniedError'){
          micModalShow('麦克风权限未放开', MIC_GUIDE);
        } else if(n==='NotFoundError'||n==='DevicesNotFoundError'){
          micModalShow('找不到麦克风设备','没有检测到可用麦克风。请检查麦克风是否插好、是否在系统里被禁用。');
        } else if(n==='NotReadableError'||n==='TrackStartError'){
          micModalShow('麦克风被占用','麦克风正被其他程序占用（如会议 / 直播软件）。关闭占用后点「我已放开，重试」。');
        } else {
          micModalShow('麦克风打开失败','原因：'+((e&&e.name)||e.message||'未知')+'<br/>'+MIC_GUIDE);
        }
        res(false);
      });
    }
    if(navigator.permissions && navigator.permissions.query){
      navigator.permissions.query({name:'microphone'}).then(function(st){
        if(st && st.state==='denied'){
          micModalShow('麦克风权限已被拒绝','之前拒绝过，浏览器不会再弹授权窗，需要手动放开：<br/><br/>'+MIC_GUIDE);
          res(false); return;
        }
        afterPerm(st);   /* granted 直接验证；prompt 主动触发原生弹窗 */
      }).catch(function(){ afterPerm(null); });
    } else afterPerm(null);
  });
}
function initVoice(){
  SR=window.SpeechRecognition||window.webkitSpeechRecognition;
  /* 权限指引卡片（一次性注入） */
  if(!$('micModal') && document.body){
    var st=document.createElement('style');
    st.textContent=''
      +'#micModal{position:fixed;inset:0;z-index:99990;display:none;align-items:center;justify-content:center;'
      +'background:rgba(3,8,14,.6);backdrop-filter:blur(2px);padding:20px}'
      + '#micModal.on{display:flex}'
      + '.mmCard{width:min(430px,92vw);background:#0b1622;border:1px solid rgba(232,197,132,.32);border-radius:18px;'
      + 'padding:20px 22px;color:#dbe5f2;font-size:13px;line-height:1.85;box-shadow:0 20px 60px rgba(0,0,0,.5)}'
      + '.mmCard h5{margin:0 0 10px;font-size:14.5px;color:#f6e2b8}'
      + '.mmBtn{border:1px solid rgba(232,197,132,.45);background:rgba(232,197,132,.14);color:#f6e2b8;'
      + 'border-radius:10px;padding:8px 16px;font-size:12.5px;cursor:pointer}'
      + '.mmBtn:hover{background:rgba(232,197,132,.24)}'
      + '.mmBtn.gh{border-color:rgba(255,255,255,.18);background:rgba(255,255,255,.05);color:#c8d6e8}'
      + '@media print{#micModal{display:none!important}}';
    document.head.appendChild(st);
    var mm=document.createElement('div');
    mm.id='micModal';
    mm.innerHTML='<div class="mmCard"><h5 id="micT"></h5><div id="micB"></div>'
      +'<div style="display:flex;gap:9px;margin-top:16px;justify-content:flex-end;flex-wrap:wrap">'
      +'<button class="mmBtn" id="micIME" type="button" style="display:none">定位到口述框说话</button>'
      +'<button class="mmBtn" id="micAI" type="button" style="display:none">AI 录音转写</button>'
      +'<button class="mmBtn" id="micRetry" type="button">我已放开，重试</button>'
      +'<button class="mmBtn gh" id="micClose" type="button">知道了</button></div></div>';
    document.body.appendChild(mm);
    mm.querySelector('#micClose').addEventListener('click', micModalHide);
    mm.querySelector('#micRetry').addEventListener('click', function(){ micModalHide(); startRec(); });
    /* 兜底①：定位到口述框，让用户用输入法键盘麦克风（最快、系统能力） */
    mm.querySelector('#micIME').addEventListener('click', function(){
      micModalHide();
      var ta=$('tx'); if(!ta) return;
      try{ ta.focus(); ta.click(); }catch(e){}
      ta.scrollIntoView&&ta.scrollIntoView({block:'center'});
      toast('已定位口述框 → 点键盘麦克风说话');
    });
    /* 兜底②：AI 录音转写（需已配 AI） */
    mm.querySelector('#micAI').addEventListener('click', function(){
      micModalHide();
      VOICE_FB=true;
      if($('holdTip')) $('holdTip').textContent=VOICE_TIP;
      if(window.__llm&&window.__llm.sttPick) window.__llm.sttPick();
      else toast('AI 转写模块尚未就绪，请稍候或直接输入文本');
    });
  }
  if(!SR){
    /* 2026-12-04 主人定（真机实测输入法语音可用）：
       ① 本容器不暴露实时识别 API → 语音按钮不改灰；
       ② 点按钮 = 把光标定位到口述框并弹出软键盘，让用户直接点键盘麦克风说话（系统能力、最快）；
       ③ AI 录音转写降为备选（卡片按钮），文案明确区分，不冒充实时转录。 */
    VOICE_FB=true;
    /* 定位到口述框：触发 focus 弹键盘（iOS 要求同步用户手势内调用）；双事件防 iOS pointerdown 不弹键盘 */
    var focusOral=function(){
      var ta=$('tx'); if(!ta) return;
      try{ ta.focus(); ta.click(); }catch(e){}
      ta.scrollIntoView&&ta.scrollIntoView({block:'center'});
      toast('已定位口述框 → 点键盘麦克风说话');
    };
    var fired=false;
    var imeFallback=function(ev){
      if(fired) return; fired=true; setTimeout(function(){fired=false;},400);
      if(ev&&ev.preventDefault) ev.preventDefault();
      if(ev&&ev.stopPropagation) ev.stopPropagation();
      focusOral();
    };
    ['holdBtn','holdBtnM'].forEach(function(id){
      var e=$(id); if(!e) return;
      e.disabled=false; e.style.opacity=''; e.classList.remove('on');
      e.onpointerdown=imeFallback;
      e.onclick=imeFallback;
    });
    if($('holdTip')) $('holdTip').textContent=VOICE_TIP;
    return;
  }
  function build(){
    rec=new SR(); rec.lang='zh-CN'; rec.continuous=true; rec.interimResults=true;
    rec.onresult=function(e){
      var fin='',itm='';
      for(var i=e.resultIndex;i<e.results.length;i++){
        var t=e.results[i][0].transcript;
        if(e.results[i].isFinal) fin+=t; else itm+=t;
      }
      var ta=$('tx');
      if(fin){ ta.value=(ta.value?ta.value.replace(/\s*$/,'')+'\n':'')+fin; ta.scrollTop=ta.scrollHeight; count(); }
      $('liveText').textContent=itm||'正在聆听…';
    };
    rec.onerror=function(e){
      var msg=MIC_ERR[e.error]||e.error;
      if(e.error==='not-allowed') micModalShow('麦克风权限未放开', MIC_GUIDE);
      else if(e.error==='service-not-allowed'){
        /* 2026-12-04 真机确诊（iOS 夸克）：API 在、但容器没开原生语音服务。
           主人实测优先级：① 输入法自带语音输入（系统键盘、实时出字、最省事）→ ② AI 录音转写 → ③ 换 Safari。 */
        micModalShow('此浏览器实时语音不可用',
          '<b style="color:#7fe3a0">点「走访口述」框 → 键盘麦克风说话（最快）</b><br/><br/>'
          +'备选：AI 录音转写，或换 Safari。', true);
      }
      toast('语音识别出错：'+msg);
      stopRec();
    };
    rec.onend=function(){ if(recOn){ try{rec.start();}catch(x){} } else { $('live').style.display='none'; } };
  }
  function startRec(){
    if(recOn) return;
    /* ① 先跑权限预检（granted 秒过 / prompt 触发原生弹窗 / denied 弹指引），
          通过后再启动识别（iOS 例外：SR 必须在手势内同步 start，Safari 自己管理权限弹窗） */
    var go=function(){
      if(!rec) build();
      recOn=true; try{ rec.start(); }catch(e){}
      $('live').style.display='flex'; $('liveText').textContent='正在聆听…';
      ['holdBtn','holdBtnM'].forEach(function(id){var e=$(id); if(e) e.classList.add('on');});
      if($('holdTip')) $('holdTip').textContent='正在聆听…再点一次结束。';
    };
    if(isIOS()){ go(); return; }
    ensureMic().then(function(ok){ if(ok) go(); });
  }
  function stopRec(){
    recOn=false; try{ rec.stop(); }catch(e){}
    $('live').style.display='none';
    ['holdBtn','holdBtnM'].forEach(function(id){var e=$(id); if(e) e.classList.remove('on');});
    if($('holdTip')) $('holdTip').textContent=HOLDTIP;
  }
  /* 点击说话：单击开始，再击结束，可持续转录（2026-11-11 主人定：一直按着太累，自 2026-10-26 的按住模式改来） */
  function bindHold(el){
    if(!el) return;
    el.addEventListener('pointerdown',function(e){ e.preventDefault(); if(recOn){ stopRec(); } else { startRec(); } });
    el.addEventListener('contextmenu',function(e){ e.preventDefault(); });
  }
  bindHold($('holdBtn')); bindHold($('holdBtnM'));
}

/* ---------------- 交互初始化 ---------------- */
/* 主人 2026-10-26 定：去掉口述建议标签云（CHIPS），录入区保持干净 */
function count(){
  var a=$('tx'),b=$('tx2');
  if($('cc')) $('cc').textContent=(a.value||'').length+' 字';
  if($('cc2')) $('cc2').textContent=(b.value||'').length+' 字';
}
var DEMO={
 name:'某汽车零部件冲焊项目（演示）', type:'A类', head:'约 320 人', conf:'21 人（项目经理 1+行政 2+主管 3+EHS 3+班组长 10+技术员 2）',
 oral:[
  '今天走访了某汽车零部件冲焊项目现场，在册 320 人，管理配置 21 人，项目处于稳定运营期。',
  '安全方面：三级教育覆盖率 100%，特种作业持证上岗率 100%，全年零伤害、零违章；隐患排查台账每周更新，闭环率 97%。',
  '品质方面：SOP 覆盖率 88%，关键工序还有 3 份作业指导书未补齐；作业遵守度从年初 78% 提升到 91%。',
  '本月客户投诉 2 起，其中 1 起按客户判定标准整批返工，根因是外观判定标准在两个班组之间不统一。',
  '成本方面：线体平衡率 81%，距目标 85% 还差 4 个点；推行一人多机后减员 5 人，月节约 7.2 万元，改善收益已量化入账。',
  '交付模式方面：本项目为线边仓直供，节奏跟随客户产线，无独立交付考核项。',
  '目视化方面：仓库目视化库位做法被客户借鉴，已推广到客户另外两条产线。',
  '产线看板更新不及时，已连续 2 周未刷新记录。',
  '精益方面：本季度改善提案 38 件，人均 0.4 件，闭环 31 件；改善案例尚未成册，沉淀不足。',
  '人员服务方面：系统离职率 9.8%，控制在 10% 的目标线以内；在职人数与现场盘点一致，系统数据已量化核对并按周复盘。',
  '人文关怀方面：员工档案覆盖率 100%，季度家访 42 次，生日会 12 场，宿舍走访全覆盖。',
  '教育训练方面：新员工培训覆盖率 100%，多能工覆盖率 68%，认证通过率 92%。',
  '薪酬福利方面：薪酬规则全部公示并留痕，全年无薪酬争议。',
  '团队建设方面：团建活动 6 场，参与率 83%，签到与活动照片留痕归档。',
  '职业晋升方面：晋升通道制度完善，年内内部晋升 9 人，骨干留存率 91%。',
  '客户满意度评分 92，年内获客户表彰信 2 封。',
  '季度考核KPI达成率 96%，该项考核从 Q4 起正式纳入。',
  '员工管理方面：岗位说明书覆盖率 96%，考核公示率 100%；员工满意度 87 分，问卷覆盖率 76%。',
  '招聘方面：系统内荐自招率 55%，招聘费用占比 5.8%，平均到岗 6.5 天，三项指标已量化并按月复盘。',
  '用工弹性方面：淡旺季波动明显，旺季高峰单日需求上浮 45 人，调配靠共享用工与跨项目借调，调配台账完整。',
  '供应商评价按季度评级打分，汰换机制尚在建立中。',
  'IT 应用方面：钉钉考勤覆盖率 98%，考勤日报自动推送班组；两个新班组计划月底接入；电子签覆盖率 62%，一线员工推广阻力较大，已列入本月专项推进并每周跟踪。',
  '系统报表与数据日报每日自动推送管理层，异常响应有专人跟踪。',
  '应急预案每季度演练一次，重点风险已做前置预判并留痕。',
  '现场管理类推进计划达成率 81%，年度 16 项计划完成 13 项。',
  '员工服务类推进计划达成率 82%，逾期 1 项已闭环。',
  '招聘能力类推进计划本季度未纳入统计，数据待补。',
  '财务口径的累计利润达成率数据待财务核对后另行补充。'
 ].join('\n'),
 supp:[
  '客户要求：月底前完成外观判定标准统一并完成全员宣贯；下季度客诉闭环率保持 100%。',
  '客户希望：把仓库目视化库位做法整理成标准案例，在集团内其他基地推广。',
  '项目痛点：旺季用工弹性不足，主要靠临时借调兜底；电子签在一线推广阻力大；改善案例未成册。',
  '项目亮点：仓库目视化库位被客户借鉴并横向推广；年内获客户表彰信 2 封；一人多机减员 5 人、月节约 7.2 万元。'
 ].join('\n')
};
function fillDemo(){
  $('mName').value=DEMO.name; $('mType').value=DEMO.type; $('mHead').value=DEMO.head; $('mConf').value=DEMO.conf;
  /* 主人 2026-10-26 定：评分日期默认清空，由使用者自选（生成报告时空值仍按当天兜底） */  $('tx').value=DEMO.oral; $('tx2').value=DEMO.supp;
  KPIV={}; renderKpi(); count(); setPill('示例已填入');
  toast('示例已填入，点绿色 ▶ 按钮生成诊断报告');
}
function clearAll(){
  ['mName','mType','mHead','mConf','tx','tx2'].forEach(function(id){ var e=$(id); if(e) e.value=''; });
  (function(){ var md=$('mDate'); if(md){ md.value=''; md.classList.remove('filled'); } })();
  KPIV={}; COVERV={}; COVERX={}; CV=null; LAST={D:null,S:null}; KPIDIRTY=false; saveCoverV(); saveCoverX(); renderCover();
  renderKpi(); count(); pReset();
  $('doc').innerHTML='<div class="idle-art">点绿色 ▶ 按钮生成诊断报告后，这里会逐步展开：四维子项命中情况、指标抽取、评分赋分、信息提取、措施收敛、优先级排序。</div>';
  $('jNow').textContent='等待输入'; setPill('待录入'); paintRail(-1);
  var rt=$('rptTag'); if(rt) rt.textContent='';
  var cr2=document.getElementById('cardReport'); if(cr2) cr2.hidden=true;   /* 清空后回到录入态：报告区隐藏 */
}
function boot(){
  KB=loadKB(); akMigrate(); retireHints(); if(KBDirty){ saveKB(true); }   /* 旧明文密钥转哈希 + 退役备注清理 */
  buildIndex(); paintVer(); renderKpi(); count();
  $('kbVer').textContent='知识库 v'+KB.meta.ver;

  $('tx').addEventListener('input',count);
  $('tx2').addEventListener('input',count);

  /* 评分日期：未选时提示字用灰（muted），选中后值转亮色（主人 2026-10-26 定） */
  (function(){ var md=$('mDate'); if(!md) return;
    var uf=function(){ md.classList.toggle('filled',!!md.value); };
    md.addEventListener('change',uf); md.addEventListener('input',uf); uf();
  })();

  $('btnRun').addEventListener('click',run);
  $('btnRunM').addEventListener('click',run);
  $('btnDemo').addEventListener('click',fillDemo);
  $('btnDemoM').addEventListener('click',fillDemo);
  $('btnClear').addEventListener('click',clearAll);
  $('btnGrab').addEventListener('click',grab);
  $('btnKpiClear').addEventListener('click',function(){ KPIV={}; renderKpi(); toast('已清空手工指标，重跑时会重新抓取'); });
  /* 主人 2026-11-30 定：语音文件转文字入口移到「按下说话」后方（原在英仔抽屉内） */
  var bsf=$('btnSttFile');
  if(bsf) bsf.addEventListener('click',function(){ if(window.__llm&&window.__llm.sttPick) window.__llm.sttPick(); else toast('语音模块尚未就绪，请稍候'); });

  $('btnDown').addEventListener('click',function(){ if(!R){toast('请先生成报告');return;} dl((R.meta.name||'诊断报告')+'_运营诊断报告.html',reportHtml(),'text/html;charset=utf-8'); });
  $('btnPrint').addEventListener('click',function(){
    if(!R){toast('请先生成报告');return;}
    /* 2026-12-04：受限容器存不了 PDF → 存网页版（Safari 打开后打印）；系统浏览器原生打印 */
    var ua=navigator.userAgent||'',pf=uaPlatform();
    if(!isSystemBrowser(ua,pf)){
      saveBlob((R.meta.name||'诊断报告')+'_运营诊断报告.html',reportHtml(),'text/html;charset=utf-8');
      toast('已存为网页版：请用 Safari 打开后「分享→打印」生成 PDF');
      return;
    }
    window.print();
  });
  /* 主人 2026-11-30 定：复制报告 / 导出评分表 CSV / 查看判定信封 JSON 三项彻底砍掉（btnLead 速览在壳内静态第三位，ensureUI24 绑定） */

  $('btnAdmin').addEventListener('click',adminOpen);
  $('btnClose').addEventListener('click',function(){ $('modal').classList.remove('on'); });
  /* 主人 2026-10-26 定：后台头部仅保留 保存到本机 / 导出HTML / 关闭；
     MD 的导出导入收进「MD 文件库」页签，JSON 的导入收进「原始 JSON」页签（如有需要） */
  $('btnSaveKb').addEventListener('click',function(){ bumpVer(); KB.log=KB.log||[]; KB.log.unshift({v:KB.meta.ver,d:KB.meta.updated,m:'管理员后台更新'}); if(saveKB()) adminRender(); });
  $('btnExportHtml').addEventListener('click',exportHtmlWithKb);
  $('modal').addEventListener('click',function(e){ if(e.target===this) this.classList.remove('on'); });

  initVoice();
  loadCoverV(); loadCoverX(); applyLayout(); applyHints(); renderCover();
  paintRail(-1);
  ensureUI24();                 /* 2.4：三步条 / 进度环 / 折叠 / 领导速览卡骨架 + 四大核心树状图 */
}
/* ============ 2.4 UI 增强（主人 2026-11-30 定稿） ============
   ① UI 混合：录入→诊断→报告三步条 + 次要区块折叠（AI 模型接口 / AI助手 两球不动）
   ② 进度环（方案B）：放判定过程卡顶部；严禁放右下角（避免与 AI 波动 aiGlow 冲突）
   ③ 领导版 A4 速览卡（方案A）：run 完成自动弹出；存网页 / 导出 PDF / 存图片 / 转详细报告 / 退出 */
var NOLEAD='opsdiag.nolead';
var LEAD_CSS=
 '.leadCard,.leadCard *{box-sizing:border-box}'+
 /* 海报化 A4 竖版（主人 2026-11-30 定：A4 比例 210:297；2026-12-01 主人定：深蓝科技风主色调） */
 '.leadCard{width:min(660px,94vw,calc(88vh * 0.7071));aspect-ratio:210/297;color:#dce8f7;'+
 'background:linear-gradient(172deg,#0c2244 0%,#0e2a52 48%,#0a1c38 100%);'+
 'border-radius:14px;padding:0 30px 16px;font-size:12.5px;line-height:1.6;overflow-y:auto;scrollbar-width:none;'+
 'display:flex;flex-direction:column}'+
 '.leadCard::-webkit-scrollbar{display:none}'+
 '#leadOv{position:fixed;inset:0;z-index:99990;display:none;align-items:center;justify-content:center;background:rgba(3,8,16,.8);padding:20px}'+
 '#leadOv.on{display:flex}'+
 '#leadOv #leadCard{box-shadow:0 24px 60px rgba(0,0,0,.55);border:1px solid rgba(96,160,255,.35)}'+
 /* 科技风横幅：深蓝渐变 + 双侧辉光 */
 '.lpBanner{margin:0 -30px 14px;padding:14px 30px 12px;text-align:center;flex:none;position:relative;'+
 'background:linear-gradient(135deg,#0a2f6b 0%,#1153c4 52%,#0b9fd8 100%);border-bottom:1px solid rgba(120,190,255,.4);border-radius:14px 14px 0 0}'+
 '.lpBanner::after{content:"";position:absolute;inset:0;pointer-events:none;'+
 'background:radial-gradient(ellipse at 85% 20%,rgba(120,220,255,.22),transparent 55%),radial-gradient(ellipse at 12% 90%,rgba(60,130,255,.18),transparent 50%)}'+
 '.lpTag{display:block;width:fit-content;font-size:10.5px;letter-spacing:3px;color:#8fdcff;border:1px solid rgba(130,205,255,.55);border-radius:99px;padding:3px 14px;background:rgba(10,34,70,.55)}'+
 '.leadCard h1{font-size:19px;margin:9px 0 2px;color:#f2f8ff;letter-spacing:.5px;position:relative;z-index:1}'+
 '.lpMeta{color:#a9c2e2;font-size:11.5px;margin-bottom:2px;position:relative;z-index:1}'+
 '.lpMeta2{color:#8fb0d6;font-size:11px;margin-bottom:2px;position:relative;z-index:1}'+
 '.lpScoreRow{display:flex;gap:16px;align-items:stretch;border:1px solid rgba(96,160,255,.32);border-radius:12px;padding:12px 18px;margin-bottom:12px;'+
 'background:linear-gradient(140deg,rgba(23,62,118,.55),rgba(12,34,66,.55));flex-wrap:wrap}'+
 '.lpScoreBox{display:flex;flex-direction:column;justify-content:center;min-width:100px;text-align:center}'+
 '.lpScore{font-size:46px;font-weight:700;color:#5fd0ff;line-height:1.05;text-shadow:0 0 18px rgba(95,208,255,.35)}'+
 '.lpScoreLbl{font-size:11px;color:#a9c2e2;letter-spacing:2px}'+
 '.lpParts{border-collapse:collapse;font-size:11.5px;flex:1;min-width:280px}'+
 '.lpParts th,.lpParts td{border:1px solid rgba(96,160,255,.24);padding:5px 8px;text-align:center;background:rgba(9,26,52,.62);color:#cfe0f5}'+
 '.lpParts th{background:rgba(18,60,120,.8);color:#bfe0ff;font-weight:600}'+
 '.lpParts td b{color:#5fd0ff}'+
 '.lpDims{margin:0 0 10px;padding:0 2px}'+
 '.lpDim{display:flex;align-items:center;gap:10px;margin:6px 0}'+
 '.lpDimName{width:110px;font-size:12px;color:#e8f1fc;font-weight:600;flex:none}'+
 '.lpDimTrack{flex:1;height:9px;border-radius:99px;background:rgba(96,160,255,.16);overflow:hidden}'+
 '.lpDimTrack i{display:block;height:100%;background:linear-gradient(90deg,#2f7bff,#5fd0ff);border-radius:99px}'+
 '.lpDimVal{width:76px;text-align:right;font-size:11.5px;color:#a9c2e2;flex:none}'+
 '.lpFixT{font-size:13px;font-weight:700;color:#eaf3ff;margin:2px 0 5px;display:flex;align-items:center;gap:8px}'+
 '.lpFixT::before{content:"";width:14px;height:3px;border-radius:99px;background:linear-gradient(90deg,#2f7bff,#5fd0ff)}'+
 '.lpFix{margin:0;padding-left:20px;font-size:12px;color:#cfe0f5}'+
 '.lpFix li{margin:4px 0}'+
 '.lpPri{display:inline-block;font-size:10.5px;font-weight:700;color:#fff;background:#e2563f;border-radius:6px;padding:1px 7px;margin-right:6px}'+
 '.lpFoot{margin-top:auto;text-align:center;font-size:10.5px;color:#8fa6c4;border-top:1px dashed rgba(96,160,255,.3);padding-top:7px;flex:none}'+
 '.leadOpt{font-size:11.5px;color:#a9c2e2;margin-top:10px;flex:none}'+
 '.leadOpt label{display:flex;align-items:center;gap:6px;cursor:pointer}'+
 /* 2026-12-04 手机端保存按钮不可见修复：卡片内容超高需滚动，按钮原本排在滚动区最底，
    手机无可见滚动条（scrollbar-width:none）导致用户根本找不到按钮。改为 sticky 粘在滚动容器底部，
    内容再长按钮也常驻可视区；加渐变底衬防止文字透出。 */
 '.leadBtns{display:flex;gap:8px;flex-wrap:wrap;margin-top:auto;flex:none;position:sticky;bottom:-16px;z-index:6;background:linear-gradient(180deg,rgba(10,28,56,0) 0%,rgba(10,28,56,.96) 20%);padding:10px 0 4px}'+
 /* 按钮：深蓝浮层上亮字深底（导出图片时按钮行隐藏，海报干净） */
 '.leadBtns .btn{color:#dce8f7;border:1px solid rgba(120,170,240,.45);background:rgba(14,36,70,.9);padding:6px 12px;font-size:12px}'+
 '.leadBtns .btn:hover{border-color:#5fd0ff;color:#5fd0ff}'+
 '.leadBtns .btn.ghost{color:#8fa6c4;background:rgba(14,36,70,.6);border-color:rgba(120,170,240,.25)}'+
 '.leadBtns .btn.gold{color:#06251c;border-color:transparent;background:linear-gradient(135deg,#57e6c0,#8ff2d9)}';
var PRINT_CSS=
 '@media print{'+
 'body.leadPrint{background:#fff}'+
 'body.leadPrint>*:not(#leadOv){display:none!important}'+
 'body.leadPrint #leadOv{position:static;display:block;padding:0;background:#fff}'+
 'body.leadPrint #leadOv #leadCard{box-shadow:none;width:100%;max-width:none;aspect-ratio:auto;overflow:visible;padding:0 10px}'+
 /* 打印走浅色版：深蓝底浏览器默认不打印背景，强制浅色重映射保证 PDF 可读 */
 'body.leadPrint #leadOv #leadCard{background:#fff!important;color:#1c2733}'+
 'body.leadPrint .leadCard h1{color:#111}body.leadPrint .lpMeta,body.leadPrint .lpMeta2{color:#4a5563}'+
 'body.leadPrint .lpBanner{background:#e8f1fc!important}body.leadPrint .lpBanner::after{display:none}'+
 'body.leadPrint .lpTag{color:#1153c4;border-color:#9cc4f0;background:#fff}'+
 'body.leadPrint .lpScore{color:#1153c4;text-shadow:none}body.leadPrint .lpScoreLbl,body.leadPrint .lpDimVal{color:#4a5563}'+
 'body.leadPrint .lpParts th{background:#e4edf8;color:#173a63}body.leadPrint .lpParts td{background:#fff;color:#1c2733}'+
 'body.leadPrint .lpParts th,body.leadPrint .lpParts td{border-color:#c4d4e6}'+
 'body.leadPrint .lpDimName,body.leadPrint .lpFixT{color:#111}body.leadPrint .lpFix{color:#222}'+
 'body.leadPrint .lpDimTrack{background:#e5ecf5}body.leadPrint .lpDimTrack i{background:#2f7bff}'+
 'body.leadPrint .lpFoot{color:#666;border-color:#c4d4e6}'+
 '.leadBtns,.leadOpt{display:none!important}}';
function makeFold(id,open){
  var blk=$(id); if(!blk||blk.dataset.folded) return;
  var h=blk.querySelector('h2'); if(!h) return;
  blk.dataset.folded='1';
  var body=document.createElement('div'); body.className='blkBody';
  while(h.nextSibling) body.appendChild(h.nextSibling);
  blk.appendChild(body);
  h.classList.add('blkFold');
  function set(o){ body.style.display=o?'':'none'; h.classList.toggle('closed',!o); }
  set(open);
  h.addEventListener('click',function(){ set(body.style.display==='none'); });
}
function openBlk(id){
  var blk=$(id); if(!blk) return;
  var b=blk.querySelector('.blkBody'); if(b) b.style.display='';
  var h=blk.querySelector('h2'); if(h) h.classList.remove('closed');
}
/* 2026-11-30 主人定：进度统一由 paintProgress 驱动（paintRail / setAIProgress 两个入口），
   ringPaint / stepPaint 保留为兼容薄封装 */
function ringPaint(cur){ paintRail(cur); }
function stepPaint(cur){ paintRail(cur); }
function ensureUI24(){
  if($('stepBar')) return;
  var st=document.createElement('style'); st.id='st24';
  st.textContent='#stepBar{display:flex;align-items:center;gap:8px;margin:10px 0 2px;flex-wrap:wrap}'+
    '#stepBar .stp{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--muted);padding:4px 12px;border-radius:99px;border:1px solid var(--line);background:rgba(255,255,255,.04)}'+
    '#stepBar .stp i{font-style:normal;width:16px;height:16px;line-height:16px;text-align:center;border-radius:50%;font-size:10.5px;background:rgba(255,255,255,.08);color:var(--text)}'+
    '#stepBar .stp.act{color:var(--gold2);border-color:var(--gold)}#stepBar .stp.act i{background:var(--gold);color:#1b2430}'+
    '#stepBar .stp.done{color:var(--teal)}#stepBar .stp.done i{background:var(--teal);color:#06231e}'+
    '#stepBar .stplink{width:22px;height:1px;background:var(--line);display:inline-block}'+
    '.blkFold{cursor:pointer;user-select:none}.blkFold:hover{color:var(--gold2)}'+
    '.blkFold::after{content:"收起 ▴";font-size:11px;color:var(--muted);font-weight:400;margin-left:8px}'+
    '.blkFold.closed::after{content:"展开 ▾"}'+
    '#pRingWrap{display:flex;align-items:center;gap:12px;margin:2px 0 12px}'+
    '#pRingWrap svg{flex:none}#pRingBg{fill:none;stroke:rgba(255,255,255,.08);stroke-width:6}'+
    '#pRing{fill:none;stroke:var(--gold);stroke-width:6;stroke-linecap:round;transition:stroke-dasharray .4s}'+
    '#pPct{fill:var(--gold2);font-size:13px;font-weight:600}'+
    '#pStepTxt{font-size:12.5px;color:var(--muted)}'+
    /* ---- 核心竞争力框架树状图（未诊断态右侧展示；真·树：主干+分支+叶子连线） ---- */
    '#coreTree{position:relative;border:1px solid var(--line);border-radius:14px;padding:13px 14px 8px;overflow:auto;'+
    'flex:1 1 auto;min-height:0;'+   /* 宽屏下撑满判定过程卡剩余高度（下拉对齐，主人 2026-12-01 批注） */
    'transition:max-height .5s ease,opacity .45s ease,transform .45s ease,border-width .45s,padding .45s;'+
    'background:linear-gradient(to top,rgba(79,240,210,.10),rgba(232,197,132,.06) 42%,rgba(126,179,255,.05))}'+
    /* 主人 2026-12-01 批注「渐变绿拉到下面这个位置」：宽屏不给树设限高，让 flex 撑满判定过程卡，
       底部 ::after 渐变绿随容器落到卡片底部（不再断在「其他加分项」一行）；窄屏仍限 660 + 内部滚动 */
    '@media(max-width:979px){#coreTree{max-height:660px}}'+
    '#coreTree::after{content:"";position:absolute;left:0;right:0;bottom:0;height:64px;pointer-events:none;'+
    'background:linear-gradient(to top,rgba(79,240,210,.16),transparent)}'+
    '#coreTree.off{max-height:0;opacity:0;transform:translateY(-10px);padding-top:0;padding-bottom:0;border-width:0;pointer-events:none}'+
    '.ctRoot{display:block;width:fit-content;font-size:12.5px;font-weight:700;color:#061018;'+
    'background:linear-gradient(135deg,#e8c584,#f6e2b8);border-radius:10px;padding:5px 13px;position:relative;z-index:1}'+
    '.ctRoot::after{content:"";position:absolute;left:7px;top:100%;height:9px;border-left:1px solid rgba(232,197,132,.6)}'+
    '.ctBranch{position:relative;padding-left:18px}'+
    '.ctBranch::before{content:"";position:absolute;left:0;top:0;height:100%;border-left:1px solid rgba(232,197,132,.55)}'+
    '.ctBranch:last-child::before{height:24px}'+
    '.ctFold{list-style:none;margin:0;padding:0}'+
    '.ctFold>summary{list-style:none;cursor:pointer;user-select:none}'+
    '.ctFold>summary::-webkit-details-marker{display:none}'+
    '.ctDim{position:relative;display:flex;align-items:baseline;gap:8px;padding:4px 11px;margin:3px 0 0;'+
    'border:1px solid rgba(232,197,132,.30);border-radius:10px;background:rgba(232,197,132,.08);z-index:1}'+
    '.ctDim::before{content:"";position:absolute;left:-18px;top:50%;width:18px;border-top:1px solid rgba(232,197,132,.55)}'+
    '.ctDim::after{content:"";position:absolute;left:-19px;top:50%;width:5px;height:5px;border-radius:50%;'+
    'background:#e8c584;transform:translate(-50%,-50%)}'+
    '.ctDim b{font-size:12.5px;color:var(--gold2);font-weight:600}'+
    '.ctDim b::before{content:"▸";color:var(--gold);font-size:10px;margin-right:6px;display:inline-block;transition:transform .2s}'+
    '.ctFold[open] .ctDim b::before{transform:rotate(90deg)}'+
    '.ctDim i{font-style:normal;font-size:10.5px;color:var(--muted);margin-left:auto;flex:none}'+
    '.ctLeaves{padding-left:14px;margin-bottom:1px}'+
    /* 2026-12-01 主人定：二级维度这一层也要能往下点——原生 details 折叠，展开显示该维度已有的说明（不新增内容） */
    '.ctLeafFold{position:relative;list-style:none;margin:0;padding:0}'+
    '.ctLeafFold>summary{list-style:none;cursor:pointer;user-select:none}'+
    '.ctLeafFold>summary::-webkit-details-marker{display:none}'+
    '.ctLeafFold::before{content:"";position:absolute;left:0;top:0;height:100%;border-left:1px solid rgba(126,179,255,.45)}'+
    '.ctLeafFold:last-child::before{height:10px}'+
    '.ctLeaf{position:relative;font-size:11.5px;color:var(--text);padding:1px 0 1px 14px;z-index:1}'+
    '.ctLeaf::after{content:"";position:absolute;left:0;top:50%;width:14px;border-top:1px solid rgba(126,179,255,.45)}'+
    '.ctDot{position:absolute;left:12px;top:50%;width:4px;height:4px;border-radius:50%;background:#7eb3ff;transform:translate(-50%,-50%)}'+
    '.ctLeaf b{font-weight:500}'+
    '.ctLeaf b::before{content:"▸";color:#7eb3ff;font-size:9px;margin-right:5px;display:inline-block;transition:transform .2s}'+
    '.ctLeafFold[open] .ctLeaf b::before{transform:rotate(90deg)}'+
    '.ctLeaf em{font-style:normal;font-size:10.5px;color:var(--muted);margin-left:6px}'+
    '.ctLeafDesc{margin:3px 0 7px 14px;padding:6px 10px;font-size:10.5px;line-height:1.55;color:var(--muted);'+
    'background:rgba(126,179,255,.07);border-left:2px solid rgba(126,179,255,.4);border-radius:0 8px 8px 0;position:relative;z-index:1}'+
    /* 2026-12-01 主人定：三级展开展示《项目执行与考核范围》原文编号列表 */
    '.ctLeafTitle{font-size:9.5px;font-weight:600;color:#7eb3ff;letter-spacing:.5px;margin-bottom:3px}'+
    '.ctScope{margin:2px 0 0;padding-left:17px;list-style:decimal outside}'+
    '.ctScope li{margin:1.5px 0;font-size:10px;line-height:1.5;color:var(--muted)}'+
    '.ctScope li::marker{color:#7eb3ff;font-weight:600}'+
    '#pRingWrap,#plog{transition:opacity .4s ease,transform .4s ease}'+
    /* idle 态进度环彻底不占位（否则树底部到卡片底部留一条 70px 空白，渐变绿拉不下去） */
    '#pRingWrap.off{display:none;opacity:0;transform:translateY(8px);pointer-events:none}'+
    '#plog.off{display:none}'+
    '#pRing.ai{animation:pulse 1.4s infinite}'+
    LEAD_CSS+PRINT_CSS;
  document.head.appendChild(st);
  /* 三步条：journey 之后 */
  var jy=document.querySelector('.journey');
  if(jy&&!$('stepBar')){
    var sb=document.createElement('div'); sb.id='stepBar';
    jy.parentNode.insertBefore(sb,jy.nextSibling);
  }
  /* 进度环：判定过程卡顶部（h2 之后），严禁右下角 */
  var bp=$('bProc');
  if(bp&&!$('pRingWrap')){
    var rw=document.createElement('div'); rw.id='pRingWrap';
    rw.innerHTML='<svg viewBox="0 0 64 64" width="58" height="58" role="img" aria-label="诊断进度">'+
      '<circle id="pRingBg" cx="32" cy="32" r="26"/>'+
      '<circle id="pRing" cx="32" cy="32" r="26" transform="rotate(-90 32 32)" stroke-dasharray="0 999"/>'+
      '<text id="pPct" x="32" y="36" text-anchor="middle">0%</text></svg>'+
      '<div id="pStepTxt">待开始</div>';
    var h2=bp.querySelector('h2');
    if(h2&&h2.parentNode===bp) bp.insertBefore(rw,h2.nextSibling); else bp.insertBefore(rw,bp.firstChild);
  }
  /* 折叠：补充信息 / 覆盖度检查（关键指标本就是 details） */
  makeFold('bSupp',false); makeFold('bCover',false);
  /* 领导速览卡浮层骨架 */
  if(!$('leadOv')){
    var ov=document.createElement('div'); ov.id='leadOv';
    ov.innerHTML='<div id="leadCard" class="leadCard"></div>';
    document.body.appendChild(ov);
  }
  /* 报告工具栏「速览」按钮：壳内静态第三位，这里只绑事件 */
  var lb=$('btnLead');
  if(lb&&!lb.dataset.bound){
    lb.dataset.bound='1';
    lb.addEventListener('click',function(){ if(!R){toast('请先生成报告');return;} showLead(R,true); });
  }
  /* ---- 核心竞争力框架分级树（未诊断态右侧展示，2026-11-30 主人定） ----
     数据来源：《00-核心竞争力打造流程》首页框架（4 大维度 + 20 二级维度 + 权重），
     标题上移到判定过程卡 h2 行、树内不再放说明文字；非评分项、不含具体项目数据 */
  if(!$('coreTree')){
    /* 2026-12-01 主人纠正：三级展开显示 Excel《00-核心竞争力打造流程》Sheet1
       E 列「项目执行与考核范围」原文逐条编号，不是知识库卷01的审查要点。
       逐字来源：_kb_intake/00-核心竞争力打造流程_全文转写.md §二 主框架表（E 列，行 5–21）；
       序号由 ol 生成、条目仅去掉原文「1、」前缀与末尾「；」以外的部分一律不改，零编造。
       行 21 加分项原文三条合写，按二级维度拆为 风险预防 / 项目创新 / 客户表彰 各一条。 */
    var CORE=[
      {n:'极致的现场管理（SQCDV+α）', w:'35', d:'用最专业的业务能力，打造极致的现场，给现场最佳的外包管理体验',
       kids:[['安全管理（Safety）','全面细致、分层设计；将安全要求融入常态化管理',[
         '安全制度体系建设、安全管理组织架构设定；','定期安全教育、安全培训；','现场日常安全巡查与点检；',
         '现场安全风险评估、排查与应急预案设定；','自主实施或配合客户进行安全演练；','客户安全管理KPI指标达成；']],
             ['品质管理（Quality）','以近乎苛责的态度对待每一个质量要求，让每一个动作标准、每一件产品达标',[
         '（生产）质量目标设定；','（生产）质量过程控制、（生产）质量异常处理；','（生产）客诉处理、（生产）质量问题改善；',
         '（运营服务）质量沟通、（运营服务）质量客户评价；','客户质量目标达成、质量要求KPI达成；']],
             ['成本管理（Cost）','用最精细的成本管理，为每一分投入创造价值',[
         '项目成本规划、项目预算管理；','项目运营成本过程控制；','生产效率提升，产能提升，人均产值提升；',
         '内部管理效率提升、管理成本降低；','定期成本分析、成本决算复盘；']],
             ['交付管理（Delivery）','100%极速响应、100%交付达成',[
         '明确客户交付验收标准、交付目标设定；','交付进度管控；','交付未达成应急预案；',
         '客户（产品）交付目标达成、交付KPI达成；']],
             ['目视化管理（Visual）','好的管理，一眼可见',[
         '项目标准管理制度搭建、标准化管理台账；','现场运营公告看板、现场运营数据（状态）看板；',
         '现场5S、生产作业环境管理；','员工工作状态、仪容仪表管理，良好精神风貌；']],
             ['精益服务（α）','永远为 1% 的进步努力',[
         '（生产）现场持续精益改善；','运营流程改善，服务流程改善；','开展项目全员参与的改善活动；','承担客户赋予的更多管理职责；']]]},
      {n:'无敌的外包铁军（HEART+Δ）', w:'35', d:'以最走心的人文关怀，搭建无敌的铁军，给员工家一般的温暖',
       kids:[['人文关怀（Humanistic Care）','好的团队，从走心的关怀开始',[
         '日常员工关系维护、走心员工关怀；','组织特色员工活动；','集体住宿员工生活关怀、基层核心员工生活关怀；',
         '定期员工家访、员工情况深度了解；','设置项目关怀基金，员工家庭、生活重大变故关怀；']],
             ['教育训练（Education & Training）','不仅做筛选，还要做培养，让优秀的员工从项目上成长',[
         '员工入职培训，三级教育培训；','配合客户完成指定培训；','风险、安全、质量等定期预防性教育；',
         '在岗技能培训，多能工培养；','为员工提供职业教育、学历深造机会；']],
             ['纪律规范（Attitude）','立得住规矩、守得住底线，用高素养赢得信赖',[
         '项目员工手册制定；','员工纪律规范，员工权益定期教育宣导；','员工现场工作纪律管理；',
         '反腐败反贿赂、个人职业操守、道德行为规范定期教育；']],
             ['薪酬福利（Reward & Salary）','准时、准确、有特色，让员工有安家的底气与成长的动力',[
         '创造条件实施阶梯薪资、弹性薪资；','实施员工绩效考核，实施绩效薪酬体系；','特色、走心员工福利；精选节假日福利；',
         '定期开展评优表彰并发放激励；']],
             ['团队建设（Team Building）','拒绝内耗、团队向心，以文化建设团队',[
         '团队组织架构搭建、岗位职责明确；','团队文化建设、团队融合；','集团文化在项目中贯彻；',
         '定期团队内部会议（日会、周会、月会、交接班会）；']],
             ['职业晋升（Δ）','好的工作不止有钱，也有前途',[
         '员工管理能力针对性培养；','提供基层员工至班组长晋升机会；','定期考察班组长管理能力，晋升管理层；',
         '基层管理干部项目间调动、交叉学习；']]]},
      {n:'卓越的招聘交付', w:'20', d:'用最高效的多元招聘，提供卓越的交付，让项目保持优秀的竞争力',
       kids:[['自招能力','最可靠的供应商，是团队自己',[
         '建立项目人才库、项目员工（离职）蓄水池；','自招团队培训与能力提升；','创新招聘形式；']],
             ['招聘成本','将招聘视为生产的一环，永远可以精益求精',[
         '招聘成本控制目标设定；','定期招聘成本复盘；','招聘降本措施落实；','招聘供应渠道管理，优胜劣汰；']],
             ['招聘速度','标准、规范、有温度，把经验写进流程',[
         '制定客户招聘需求响应与派单机制；','标准招聘SOP；','渠道、院校供应商定期维护；',
         '客户（招聘）交付目标达成、招聘速度相关KPI达成；']]]},
      {n:'领先的IT系统', w:'10', d:'用最前沿的数字化工具，借助领先的系统，赋能项目快而精的管理',
       kids:[['数据闭环','用数智化重塑数据体系，让管理更科学（未达标则评星一票否决）',[
         '完全落实集团IT功能部署要求（考勤、电子签等）；','系统与数据操作及时、完整、准确，达成数据闭环；']]]},
      {n:'其他加分项', w:'5', d:'运营中的额外贡献',
       kids:[['风险预防','发现经营风险，避免更大损失',[
         '风险预防：在项目运营中发现客户经营风险，避免公司遭受更大损失；']],
             ['项目创新','总结运用创新性的工具方法、流程制度、政策机制',[
         '项目创新：在运营中总结运用创新性的工具方法、流程制度、政策机制等；']],
             ['客户表彰','获得书面表彰或供应商评价奖项/奖牌',[
         '客户表彰：运营期间获得客户书面表彰，或客户供应商评价奖项/奖牌；']]]}
    ];
    var ct=document.createElement('div'); ct.id='coreTree';
    var h='<div class="ctRoot">核心竞争力体系</div>';
    h+='<div class="ctTreeWrap">';
    CORE.forEach(function(c){
      /* 2026-12-01 主人定：默认收起，点击一级维度展开下一级（details 原生折叠，保留树形连线） */
      h+='<div class="ctBranch"><details class="ctFold"><summary class="ctDim" title="'+esc(c.d)+'"><b>'+esc(c.n)+'</b><i>权重 '+esc(c.w)+' · '+c.kids.length+' 项</i></summary>'
        +'<div class="ctLeaves">';
    c.kids.forEach(function(k){
      var scope=k[2]||[], body;
      if(scope.length){
        body='<div class="ctLeafTitle">项目执行与考核范围</div><ol class="ctScope">'
          +scope.map(function(s){ return '<li>'+esc(s)+'</li>'; }).join('')+'</ol>';
      } else body=esc(k[1]);   /* 降级：无考核范围原文时显示框架首页二级理念 */
      h+='<details class="ctLeafFold"><summary class="ctLeaf"><i class="ctDot"></i><b>'+esc(k[0])+'</b></summary>'
        +'<div class="ctLeafDesc">'+body+'</div></details>';
    });
      h+='</div></details></div>';
    });
    h+='</div>';
    h+='<div style="font-size:10.5px;color:var(--muted);padding:5px 2px 2px;line-height:1.55;position:relative;z-index:1">'
      +'关键数据指标：客户满意度 / 客户考核KPI达成 / 员工满意度 / 离职率 / 内荐率 / 项目自招率 / 招聘费占比<br/>'
      +'一票否决：数据闭环执行缺失 · 发生严重风控事件 · 反腐审计不合格</div>';
    ct.innerHTML=h;
    var bp2=$('bProc');
    var h22=bp2&&bp2.querySelector('h2');
    if(bp2&&h22) bp2.insertBefore(ct,h22.nextSibling); else if(bp2) bp2.insertBefore(ct,bp2.firstChild);
  }
  treeMode(true);               /* 初始为未诊断态：树状图展示 */
  paintRail(-1);
}
/* 未诊断 ↔ 诊断中 右侧内容切换（过渡动画自然：树状图 max-height 收起 + 渐隐）
   标题联动（2026-11-30 主人定）：未诊断显示「核心竞争力四大维度」，开始诊断切回「判定过程」 */
function treeMode(idle){
  var ct=$('coreTree'), pw=$('pRingWrap'), pl=$('plog'), ia=$('idleArt');
  if(ct){ ct.classList.toggle('off',!idle); }
  if(pw){ pw.classList.toggle('off',idle); }
  if(pl){ pl.classList.toggle('off',idle); }
  if(ia) ia.style.display='none';   /* 空态指引文字由树状图取代 */
  var bp=$('bProc'), h2=bp&&bp.querySelector('h2');
  /* 2026-12-01 主人定：标题右侧小字删除，两态都只留纯标题 */
  if(h2) h2.innerHTML=idle?'核心竞争力四大维度':'判定过程';
}
/* ---- 领导版 A4 速览卡 ---- */
function leadAgg(R){
  var kb=(window.__diag&&window.__diag.getKB)?window.__diag.getKB():{};
  var names={}; (kb.aspects||[]).forEach(function(a){ names[a.code]=a.name; });
  var agg={},order=[];
  (R.score.rows||[]).forEach(function(o){
    var code=(o.row&&o.row.aspect)||'—';
    if(!agg[code]){ agg[code]={g:0,m:0}; order.push(code); }
    if(o.state==='NA') return;
    agg[code].g+=(o.got||0); agg[code].m+=(o.row.max||0);
  });
  return order.map(function(c){ return {code:c,name:names[c]||c,g:Math.round(agg[c].g*10)/10,m:Math.round(agg[c].m*10)/10}; });
}
function leadInner(R){
  var m=R.meta||{};
  var P=R.parts||{};
  var base=Math.round(((P.P1||0)+(P.P2||0)+(P.P3||0))*100)/100;
  var dims=leadAgg(R);
  /* 主人 2026-12-01 定：速览两条 TOP 列表内部先做「同一件事」去重，不足 3 条用后续候选补足，不凑重复项 */
  /* 亮点 TOP3（2026-11-30 主人定：速览卡增加亮点描述）；R.hl 为门槛判定后的亮点候选 */
  /* 主人 2026-12-02 定：亮点 TOP 按主题优先档排序（客户表彰 > 改善/管理提升 > 特色活动/关怀
     > 领先指标[利润达成率>招聘费占比>离职率>内荐自招率] > 创新/标杆）；同档保持原 gate 降序 + 出现顺序 */
  var hls=dedupTexts((R.hl||[]).filter(function(x){
      if(x.bg) return false;   /* 经营背景叙述不进亮点TOP（主人 2026-12-03 定） */
      return x.level==='亮点'||x.level==='阶段性成效';
    })
    /* 主人 2026-12-03 定：AI 开启时优先用 AI 书面化 brief；未连接/未返回则回落规则路径 */
    .map(function(x){return x.aiBrief?String(x.aiBrief):String(x.t||'').replace(/^\[补充\]\s*/,'').replace(/^项目亮点[：:]\s*/,'');}))
    .sort(function(a,b){
      var ra=hlTopicRank(a), rb=hlTopicRank(b);
      if(ra.tier!==rb.tier) return ra.tier-rb.tier;
      if(ra.sub!==rb.sub) return ra.sub-rb.sub;
      return 0;
    }).slice(0,3);
  var fx=[], fxSeen=[];
  (R.fixes||[]).forEach(function(f){
    if(fx.length>=3) return;
    var t=String(f.thing||''), dup=false;
    fxSeen.forEach(function(x){ if(sameThing(x,t)) dup=true; });
    hls.forEach(function(x){ if(sameThing(x,t)) dup=true; });
    if(dup) return;
    fxSeen.push(t); fx.push(f);
  });
  var h='';
  /* 海报头：横幅（标签靠左，文案改「诊断速览」——2026-11-30 主人定） */
  h+='<div class="lpBanner"><div class="lpTag">诊断速览</div>';
  h+='<h1>'+esc(m.name||'未命名项目')+'</h1>';
  var metaBits=[];
  if(m.type&&m.type!=='—') metaBits.push('管理形态 '+m.type);
  if(m.head&&m.head!=='—') metaBits.push('人数 '+m.head);
  if(m.date) metaBits.push('评分日期 '+m.date);
  /* 2026-12-01 主人定：元信息拆两行——第一行 管理形态/人数/评分日期，「配置 …」单起一行；空值（—）不占位 */
  h+='<div class="lpMeta">'+esc(metaBits.join(' · ')||'')+'</div>';
  if(m.conf&&m.conf!=='—') h+='<div class="lpMeta2">'+esc('配置 '+m.conf)+'</div>';
  h+='</div>';
  h+='<div class="lpScoreRow">'+
     '<div class="lpScoreBox"><span class="lpScore">'+R.total+'</span><span class="lpScoreLbl">综合得分</span></div>'+
     /* 2026-12-01 主人定：Part.1/2/3 直接写中文名（关键指标/现场查验/满意度评价） */
     '<table class="lpParts"><tr><th>关键指标</th><th>现场查验</th><th>满意度评价</th><th>合计</th><th>系数 K</th><th>加分</th><th>总分</th></tr>'+
     '<tr><td>'+P.P1+'</td><td>'+P.P2+'</td><td>'+P.P3+'</td><td>'+base+'</td><td>× '+R.K+'</td><td>+'+P.P4+'</td><td><b>'+R.total+'</b></td></tr></table>'+
     '</div>';
  h+='<div class="lpDims">'+dims.map(function(d){
    var p=d.m?Math.round(d.g/d.m*100):0;
    return '<div class="lpDim"><span class="lpDimName">'+esc(d.name||d.code)+'</span>'+
      '<span class="lpDimTrack"><i style="width:'+p+'%"></i></span>'+
      '<span class="lpDimVal">'+d.g+' / '+d.m+'</span></div>';
  }).join('')+'</div>';
  if(hls.length){
    h+='<div class="lpFixT">亮点 TOP '+hls.length+'</div><ol class="lpFix lpHl">';
    hls.forEach(function(x){
      /* 主人 2026-12-03 定：速览卡亮点同样书面化（此前只对详细报告生效，速览仍是口语原句） */
      h+='<li>'+esc(condense(String(x||'')))+'</li>';
    });
    h+='</ol>';
  }
  if(fx.length){
    h+='<div class="lpFixT">重点整改 TOP '+fx.length+'</div><ol class="lpFix">';
    fx.forEach(function(f){
      /* 主人 2026-12-03 定：速览卡「重点整改」只列事项，不附措施（措施在详细报告看） */
      h+='<li><span class="lpPri">'+esc(f.pri||'')+'</span>'+esc(f.thingShow||f.thing||'')+'</li>';
    });
    h+='</ol>';
  }
  h+='<div class="lpFoot">AI运营专家智能体 · 详细判定过程与整改清单见完整报告</div>';
  return h;
}
function leadDocHtml(R){
  var m=R.meta||{};
  var nm=(m.name||'诊断报告')+'_领导速览';
  return '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<title>'+esc(nm)+'</title><style>body{background:#0b1e3a;margin:0;padding:24px;display:flex;justify-content:center}'+LEAD_CSS+'</style></head>'+
    '<body><div class="leadCard">'+leadInner(R)+'</div></body></html>';
}
function loadH2C(ok,fail){
  if(window.html2canvas) return ok();
  var s=document.createElement('script');
  s.src='https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js';
  s.onload=ok; s.onerror=fail;
  document.head.appendChild(s);
}
function leadImg(R){
  /* 2026-12-04：图片保存接能力探测链（saveBlob 内部处理受限容器 Web Share + 提示），不再单独 saveGuard */
  loadH2C(function(){
    var card=$('leadCard');
    /* 2026-12-01 主人定：导出图片不完整修缮——卡片为 A4 比例 + 内部滚动，内容超高时
       html2canvas 只截到可视区（顶部横幅被滚出）。截图前临时解除高度约束并归零滚动，
       隐藏选项/按钮行使海报干净，截完立即恢复现场 */
    var bak={ar:card.style.aspectRatio,h:card.style.height,mh:card.style.maxHeight,ov:card.style.overflow};
    card.style.aspectRatio='auto'; card.style.height='auto'; card.style.maxHeight='none'; card.style.overflow='visible';
    card.scrollTop=0;
    var opt=card.querySelector('.leadOpt'), btns=card.querySelector('.leadBtns');
    if(opt) opt.style.display='none';
    if(btns) btns.style.display='none';
    var restore=function(){
      card.style.aspectRatio=bak.ar; card.style.height=bak.h; card.style.maxHeight=bak.mh; card.style.overflow=bak.ov;
      if(opt) opt.style.display='';
      if(btns) btns.style.display='';
    };
    window.html2canvas(card,{scale:2,backgroundColor:'#0b1e3a'}).then(function(cv){
      restore();
      cv.toBlob(function(b){
        if(!b){ toast('图片生成失败，可改用「导出 PDF」'); return; }
        var iname=(R.meta.name||'诊断报告')+'_领导速览.png';
        var ua=navigator.userAgent||'',pf=uaPlatform();
        saveBlob(iname,b,'image/png');
        if(isSystemBrowser(ua,pf)) toast('速览卡图片已保存');
        else toast('正在保存速览卡图片：请在弹出的面板选「存储到文件/图像」');
      },'image/png');
    },function(){
      restore();
      toast('图片渲染失败，可改用「导出 PDF」');
    });
  },function(){
    toast('图片组件加载失败（网络受限），可改用「导出 PDF」');
  });
}
function showLead(R,force){
  if(!R) return;
  if(!force&&localStorage.getItem(NOLEAD)){ toast('领导速览已设为不自动弹出，可点报告工具栏「速览」再次打开'); return; }
  var ov=$('leadOv'); if(!ov) return;
  var card=$('leadCard'); if(!card) return;
  card.innerHTML=leadInner(R)+
    '<div class="leadOpt"><label><input type="checkbox" id="leadNoMore" '+(localStorage.getItem(NOLEAD)?'checked':'')+' style="width:auto" /> 下次生成后不再自动弹出</label></div>'+
    '<div class="leadBtns">'+
    '<button class="btn gold" id="leadHtml" type="button">存网页</button>'+
    '<button class="btn" id="leadPdf" type="button">导出 PDF</button>'+
    '<button class="btn" id="leadImg2" type="button">存图片</button>'+
    '<button class="btn" id="leadDetail" type="button">转详细报告</button>'+
    '<button class="btn ghost" id="leadClose" type="button">退出</button>'+
    '</div>';
  ov.classList.add('on');
  $('leadNoMore').addEventListener('change',function(){
    if(this.checked) localStorage.setItem(NOLEAD,'1'); else localStorage.removeItem(NOLEAD);
  });
  $('leadClose').onclick=function(){ ov.classList.remove('on'); document.body.classList.remove('leadPrint'); };
  $('leadDetail').onclick=function(){
    ov.classList.remove('on');
    var d=$('doc');
    if(d) window.scrollTo({top:(d.getBoundingClientRect().top+window.scrollY-70),behavior:'smooth'});
  };
  $('leadHtml').onclick=function(){ dl((R.meta.name||'诊断报告')+'_领导速览.html',leadDocHtml(R),'text/html;charset=utf-8'); };
  $('leadPdf').onclick=function(){
    /* 2026-12-04 主人定：受限容器（微信/夸克等）存不了 PDF → 改存网页版，在 Safari 打开后打印成 PDF；
       系统浏览器保持原生打印。 */
    var ua=navigator.userAgent||'',pf=uaPlatform();
    if(!isSystemBrowser(ua,pf)){
      saveBlob((R.meta.name||'诊断报告')+'_领导速览.html',leadDocHtml(R),'text/html;charset=utf-8');
      toast('已存为网页版：请用 Safari 打开后「分享→打印」生成 PDF');
      return;
    }
    document.body.classList.add('leadPrint');
    var done=function(){ document.body.classList.remove('leadPrint'); window.removeEventListener('afterprint',done); };
    window.addEventListener('afterprint',done);
    window.print();
    setTimeout(done,1500);
  };
  $('leadImg2').onclick=function(){ leadImg(R); };
}
if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',boot); else boot();
window.__diag={run:run,runCore:runCore,getKB:function(){return KB;},getR:function(){return R;},extractVal:extractVal,mdVols:mdVols,applyMd:applyMd,applyLayout:applyLayout,reportHtml:reportHtml,
  condense:condense,briefTxt:briefTxt,sameThing:sameThing,ownerOf:ownerOf,  /* AI-2 书面化改写复用同一套判定，避免两套口径 */
  /* AI 预判读（2026-12-02 主人定）：prereadInject=测试钩子（一次性，下次 run() 走同一条核验链）；
     getPreread=读取核验结果与标注；verifyPreRead=资格审查官本体 */
  prereadInject:function(o){ PREREAD_MOCK=o; },
  getPreread:function(){ return {pr:PREREAD,note:PREREAD_NOTE}; },
  verifyPreRead:verifyPreRead,
  kpiClear:function(){ KPIV={}; if(typeof renderKpi==='function') renderKpi(); },   /* 调试/测试口：清空人工录入与不适用标注 */
  hlTopicRank:hlTopicRank, improveIsExcellent:improveIsExcellent, applyExcellentGate:applyExcellentGate, listNums:listNums,  /* 2026-12-02 主人定：亮点主题优先档 + 改善优秀门槛，供回归测试 */
  condense:condense,  /* 2026-12-03 主人定：事项描述书面化（规则兜底），供回归测试 */
  leadInner:leadInner,       /* 2026-12-02 调试口：速览卡 HTML，供亮点 TOP 排序验证 */
  seedText:seedText, akHash:akHash, akMigrate:akMigrate,
  buildCover:function(){return buildCover(LAST.D,LAST.S);},askList:askList,coverStat:function(){return CV?CV.stat:null;},
  dirty:function(){return KPIDIRTY;},   /* 2026-11-11 调试口：读取待生效标注脏标记 */
  judge:judge,methodsFor:methodsFor,scanRedFlags:scanRedFlags,buildEvals:buildEvals,
  /* 2026-10-27 新增：供 AI 增强模块（05_llm.js）调用的接口 */
  toast:toast,esc:esc,renderCover:renderCover,
  aiDone:reportReady,           /* 2.4：AI 融入完成/失败回调 → 环 100%、展示报告、弹速览（主人 2026-11-30 定） */
  aiProgress:setAIProgress,     /* 2026-11-30 主人定：AI 实际进度回传（90→99% 随阶段推进），与规则进度对应 */
  cover:function(){return CV;},coverRows:function(){return CV?CV.rows:[];},coverX:function(){return COVERX;},
  coverXSet:function(k,v){ if(v) COVERX[k]=v; else delete COVERX[k]; saveCoverX(); },
  mergeSupplements:mergeSupplements,
  fixes:function(){return R?R.fixes:[];},evals:function(){return R?R.evals:[];},
  kpi:function(){return R?R.score.rows:[];},
  input:function(){ return {name:($('mName')||{}).value||'', type:($('mType')||{}).value||'',
    date:($('mDate')||{}).value||'', oral:($('tx')||{}).value||'', supp:($('tx2')||{}).value||''}; },
  rawText:function(){ return (($('tx')||{}).value||'')+'\n'+(($('tx2')||{}).value||''); },
  meta:function(){ return R?R.meta:{}; },
  /* 2026-12-04 手机端保存专项测试口：内部函数暴露给自动化不污染业务，供 test_mobile_save.js 调用 */
  dl:dl, inWeixin:inWeixin, inQuark:inQuark, uaPlatform:uaPlatform,
  restrictedApp:restrictedApp, isIOSSafari:isIOSSafari, isSystemBrowser:isSystemBrowser,
  blobDownload:blobDownload, webShareFile:webShareFile, jumpTip:jumpTip, saveBlob:saveBlob,
  saveGuard:saveGuard, wrapTables:wrapTables,
  voiceFb:function(){ return {fb:VOICE_FB, tip:VOICE_TIP, hasSR:!!SR}; } };
})();
