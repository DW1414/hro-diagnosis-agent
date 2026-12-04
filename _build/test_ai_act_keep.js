/* AI 改写不得砍掉措施卡关键动作（RPA 等子系统动作）· 源码守卫 */
const fs=require('fs'),path=require('path');
const s=fs.readFileSync(path.join(__dirname,'05_llm.js'),'utf8');
let pass=0,fail=0;
function ok(c,m){ if(c){pass++;console.log('  PASS '+m);}else{fail++;console.log('  FAIL '+m);} }
ok(/关键子系统动作/.test(s),'提示词要求保留关键子系统动作（RPA/自动化等）');
ok(/RPA 自动拉考勤/.test(s),'提示词举了钉钉考勤 RPA 闭环的具体例子');
ok(/不得整体省略|必须体现在行动项里/.test(s),'关键动作不得省略');
ok(/每个问题可对应多条行动项/.test(s) && /不设条数上限/.test(s),'一个问题可对应多条act、不设条数上限');
ok(/按措施卡步骤拆分/.test(s),'多条act按措施卡步骤拆分');
ok(/≤80 字为软约束/.test(s),'单条act放宽到80字软约束');
ok(/完整度优先/.test(s) && /宁可稍长也不能丢动作/.test(s),'act完整度优先、不砍动作');
ok(/关键步骤：/.test(s) && /String\(c\.st/.test(s),'weak候选卡携带步骤st（RPA所在字段）');
console.log('通过 '+pass+' / 失败 '+fail);
process.exit(fail?1:0);
