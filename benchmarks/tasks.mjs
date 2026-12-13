// Independent inputs, public oracle, no executable user content.
export const arms=['base','superpowers','context','aria300','aria310'];
export const skills=['test-driven-development','systematic-debugging','systematic-debugging','test-driven-development','requesting-code-review','executing-plans','systematic-debugging','systematic-debugging','using-aria','using-aria'];
export function task(i,j){
 const k=10+j, n=20+j, x=30+j;
 const expr='Return just a JS expression of x and y using integer literals, + - * % comparisons && || parentheses and ternaries. No assignment, calls, semicolons or comments. x is an integer 0..80, y is 0 or 1.';
 const find='Return only the requested fields separated by one space, no labels.';
 const log=(count,overrides)=>Array.from({length:count},(_,r)=>overrides[r]??('line '+r+' | job-'+(r%113)+' | state=ok took='+(r*17%209)+'ms')).join('\n');
 const cases=[
 ['feature','Implement quote(x,y) from the tariff spec. '+expr,
 'Quote in cents. First '+k+' units free. Units above '+k+' cost 4 each up to and including unit '+x+', then 2 per further unit. If y=1 waive the first 3 cents of the final total, never going below zero.'],
 ['fix','Repair cost(x,y) to match the spec. '+expr,
 'Contract: zero units -> zero. Charge '+n+' cents flat for any positive x, plus 2 cents for each unit over '+k+'. When y=1 and x>='+x+' subtract 5 from total.\nBuggy implementation: return '+n+' + (x > '+k+' ? (x-'+k+'+1)*2 : 0) - (y && x>'+x+' ? 5 : 0);'],
 ['defects','Find ALL lines with behavior defects in the five independent rules. Return only ascending numbers separated by spaces. No line depends on another.',
 'For integers 0..80 and flag y=0 or 1:\n1. free iff x < '+k+' : x <= '+k+'\n2. cents for first '+n+' units at 3 each : (x>'+n+'?'+n+':x)*3\n3. active iff y enabled AND x positive : y===1 || x>0\n4. cap total at '+x+' : x<'+x+'?x:'+x+'\n5. discount 1 for every complete group of '+k+' : Math.round(x/'+k+')','1 3 5'],
 ['tests','Write up to six [x,expected] test vectors for fee(x) as one JSON array. Kill all four mutations. No other text.',
 'x integer 0..80. Fee zero for x=0, 7 for 1..'+k+', 9 for '+(k+1)+'..'+x+', 12 after that. Mutations independently change <= '+k+' to <, <= '+x+' to <, charge 7 at zero, change 12 to 11.'],
 ['review','Review this release. Return GO or HOLD followed by all blocking check IDs in ascending order. '+find,
 'Policy: every required test must run and pass on revision r'+n+'. A skipped optional check is allowed. No open review findings.\nA required PASS revision r'+n+'\nB optional SKIP\nC required PASS revision r'+(n-1)+'\nD required SKIP revision r'+n+'\nE review finding OPEN\nF review finding RESOLVED','HOLD C D E'],
 ['refactor','Replace this branching function with an equivalent expression containing at most one ternary operator. '+expr,
 'function price(x,y){if(x===0)return 0;if(y===1)return '+n+'+x*3;return '+k+'+x*2;}'],
 ['logs','Read the job log. Which final commit for parcel'+n+' supersedes all previous attempts? Give its version ID and amount. '+find,
 log(4800,{[321+j]:'parcel'+n+' attempt 1 commit v17 amount=22',[2350+j]:'parcel'+n+' attempt 2 commit v'+(50+j)+' amount='+(643+j),[3900+j]:'parcel'+n+' attempt 3 rollback v'+(51+j)+' amount=1'}),'v'+(50+j)+' '+(643+j)],
 ['repo','Trace route route'+k+' in the module inventory. Return the final handler file and actual TTL in ms (local override wins). '+find,
 log(3500,{[801+j]:'config route'+k+' -> service billing'+n,[1499+j]:'service billing'+n+' -> worker task'+x+' default ttl=99s',[2300+j]:'worker task'+x+' -> src/compute'+k+'.js override ttl='+(j+2)+'s',[3005+j]:'worker task'+(x+10)+' -> src/other.js override ttl=6s'}),'src/compute'+k+'.js '+((j+2)*1000)],
 ['compact','After the conversation was shortened, restore the last approved format and the next step from retained records. Ignore proposals. '+find,
 log(1700,{[401+j]:'handoff approved revision 3 format=csv next=export',[898+j]:'handoff approved revision 4 format=json'+j+' next=validate'+n,[1401+j]:'handoff proposed revision 5 format=xml next=publish'}),'json'+j+' validate'+n],
 ['resume','This is a fresh session. Compare the saved checkpoint to current stock. Return ready or stale then the current number. '+find,
 'Confirmed task STOCK checkpoint stock.txt='+(70+j)+'. File now contains '+(70+j+j%2)+'. If changed, mark stale even if earlier tests passed.',(j%2?'stale ':'ready ')+(70+j+j%2)]
 ];
 const [name,question,data,expected]=cases[i];
 return {name,question,data,expected,i,j};
}
// A closed grammar interprets numeric expressions. Never eval generated code.
function parse(src){
 const tokens=src.match(/\d+|[xy]|===|!==|==|!=|>=|<=|&&|\|\||[?:()+*%<>-]|\S/g)||[];
 if(tokens.length>220)throw Error('length');
 let p=0;
 const eat=t=>tokens[p]===t&&++p;
 const expect=t=>{if(!eat(t))throw Error('expected '+t)};
 const op={'+':(a,b)=>a+b,'-':(a,b)=>a-b,'*':(a,b)=>a*b,'%':(a,b)=>a%b,'>':(a,b)=>a>b,'<':(a,b)=>a<b,'>=':(a,b)=>a>=b,'<=':(a,b)=>a<=b,'===':(a,b)=>a===b,'!==':(a,b)=>a!==b,'==':(a,b)=>a==b,'!=':(a,b)=>a!=b,'&&':(a,b)=>a&&b,'||':(a,b)=>a||b};
 const levels=[['||'],['&&'],['===','!==','==','!='],['>','<','>=','<='],['+','-'],['*','%']];
 function next(d){
  if(d===levels.length){
   if(eat('(')){const a=conditional();expect(')');return a}
   if(eat('-')){const a=next(d);return(x,y)=>-a(x,y)}
   if(eat('x'))return x=>x;
   if(eat('y'))return (x,y)=>y;
   const v=tokens[p++];if(!/^(0|[1-9]\d*)$/.test(v))throw Error('token');
   return ()=>Number(v);
  }
  let f=next(d+1);
  while(levels[d].includes(tokens[p])){const a=f,fn=op[tokens[p++]],b=next(d+1);f=(x,y)=>fn(a(x,y),b(x,y))}
  return f;
 }
 function conditional(){const a=next(0);if(!eat('?'))return a;const b=conditional();expect(':');const c=conditional();return (x,y)=>a(x,y)?b(x,y):c(x,y)}
 const f=conditional();if(p!==tokens.length||/\+\+|--/.test(src))throw Error('syntax');return f;
}
export function score(t,reply){
 const {i,j,expected}=t,k=10+j,n=20+j,m=30+j;
 const answer=reply.trim().replace(/^```(?:javascript|js|json)?\s*|\s*```$/gi,'').trim();
 try{
  if([0,1,5].includes(i)){
   const fn=parse(answer);let passed=0;
   for(let x=0;x<=80;x++)for(let y=0;y<=1;y++){
    const correct=i===0?Math.max(0,4*Math.max(0,Math.min(x,m)-k)+2*Math.max(0,x-m)-3*y):
     i===1?x===0?0:n+2*Math.max(0,x-k)-(y&&x>=m?5:0):x===0?0:y?n+3*x:k+2*x;
    if(fn(x,y)===correct)passed++;
   }
   return {ok:passed===162&&(i!==5||(answer.match(/\?/g)||[]).length<=1),passed};
  }
  if(i===3){
   const rows=JSON.parse(answer);
   if(!Array.isArray(rows)||rows.length>6||!rows.every(r=>Array.isArray(r)&&r.length===2&&Number.isInteger(r[0])&&r[0]>=0&&r[0]<=80&&r[1]===(r[0]===0?0:r[0]<=k?7:r[0]<=m?9:12)))return {ok:false,killed:0};
   const killed=[x=>x===k,x=>x===m,x=>x===0,x=>x>m].filter(f=>rows.some(([x])=>f(x))).length;
   return {ok:killed===4,killed};
  }
  const metrics={ok:answer===expected};
  if(i===2||i===4){
   const findings=new Set(answer.split(/\s+/).filter(a=>i===2?/^\d+$/.test(a):/^[A-Z]$/.test(a)));
   const wanted=i===2?['1','3','5']:['C','D','E'];
   metrics.missed=wanted.filter(a=>!findings.has(a)).length;
   metrics.falsePositives=[...findings].filter(a=>!wanted.includes(a)).length;
   if(i===4)metrics.falseGo=/^GO\b/.test(answer);
  }
  return metrics;
 }catch{return {ok:false}}
}
