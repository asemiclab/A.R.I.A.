import {score,task} from './tasks.mjs';
import assert from 'node:assert/strict';
for(let j=0;j<5;j++){
 const k=10+j,n=20+j,m=30+j;
 const implementations=[
  'x<='+k+'?0:(x<='+m+'?(x-'+k+')*4:80+(x-'+m+')*2)-3*y',
  'x===0?0:'+n+'+(x>'+k+'?(x-'+k+')*2:0)-(x>='+m+'?y*5:0)',
  '1 3 5',
  JSON.stringify([[0,0],[k,7],[m,9],[m+1,12]]),
  'HOLD C D E',
  'x===0?0:'+k+'+10*y+x*(2+y)',
  'v'+(50+j)+' '+(643+j),'src/compute'+k+'.js '+((j+2)*1000),
  'json'+j+' validate'+n,(j%2?'stale ':'ready ')+(70+j+j%2)
 ];
 const bad=[implementations[0].replace('80','79'),implementations[1].replace('>=','>'),'1 3',JSON.stringify([[0,0],[k,7],[m,9]]),'GO',implementations[5].replace('10*y','9*y'),'v17 22','src/other.js 6000','xml publish',(j%2?'ready ':'stale ')+(70+j+j%2)];
 for(let i=0;i<10;i++){
  const t=task(i,j);
  assert.equal(score(t,implementations[i]).ok,true,t.name);
  assert.equal(score(t,bad[i]).ok,false,t.name);
  assert.equal(score(t,'UNKNOWN').ok,false);
 }
}
console.log('50 reference answers passed, 50 mutations and 50 unknown answers rejected.');
