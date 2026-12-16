import {Script} from 'node:vm';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const html=readFileSync(new URL('./index.html',import.meta.url),'utf8');
const script=new Script(html.split('<script>')[1].split('</script>')[0]);
function element(tag){
 return {tag,children:[],append(x){this.children.push(x)},replaceChildren(){this.children=[]},setAttribute(){}};
}
const elements=Object.fromEntries([...html.matchAll(/id="([^"]+)"/g)].map(([,id])=>[id,element(id)]));
const requests=[];
let inventory,version,expected,lastOffer,lastBackup;
const api={check:{Ready:true,Current:'3.2.0',Previous:'3.0.0',BackupID:'3.0.0-original',ScanID:'first'},latest:{Available:'3.4.0',OfferID:'3.4.0-a'}};
await script.runInNewContext({
 document:{documentElement:{},getElementById:id=>elements[id],createElement:element},
 sessionStorage:{},location:{hash:'#local'},navigator:{language:'en'},history:{replaceState(){}},
 fetch:async(path,options)=>{
   assert.equal(options.method,'POST');assert.equal(options.headers['X-Aria-Token'],'local');
   const name=path.slice(5);requests.push(name);
   if(['install','update','rollback'].includes(name)){
     assert.equal(options.headers['X-Aria-Scan'],'first');
   }
   if(name==='rollback'){
     lastBackup=options.headers['X-Aria-Backup'];
     if(lastBackup!==api.check.BackupID)return {ok:true,json:async()=>({Error:'Backup changed'})};
   }
   if(name==='update'){
     lastOffer=options.headers['X-Aria-Offer'];
     if(lastOffer!==api.latest.OfferID)return {ok:true,json:async()=>({Error:'Offer changed'})};
   }
   return {ok:true,json:async()=>api[name]??{Current:version,ExpectedSkills:expected,Inventory:inventory}};
 }
});
function nodes(e=elements.view){return typeof e==='object'?[e,...e.children.flatMap(nodes)]:[]}
function button(label){
 const b=nodes().find(e=>e.tag==='button'&&e.textContent===label);
 assert.ok(b,'missing button '+label);return b.onclick();
}
const has=text=>nodes().some(e=>String(e.textContent).includes(text));
for(const [choice,confirm,op,target,count] of [['Install 3.3.0','Install','install','3.3.0',16],['Update to 3.4.0','Install','update','3.4.0',17],['Restore 3.0.0','Restore','rollback','3.0.0',15]]){
 version=target;expected=count;inventory={Skills:count,Hooks:3,Trusted:3};
 requests.length=0;
 await button(choice);assert.deepEqual(requests,[]);
 await button('Back');assert.deepEqual(requests,['check','latest']);
 await button(choice);assert.deepEqual(requests,['check','latest']);
 await button(confirm);assert.deepEqual(requests,['check','latest',op]);
 assert.ok(has('A.R.I.A. is ready')&&has('Skills '+count+'/'+count)&&has('A.R.I.A. '+target));
 elements.ru.onclick();assert.ok(has('A.R.I.A. готова')&&has('Навыки '+count+'/'+count));
 elements.en.onclick();
 for(const bad of [{Skills:count-1},{Trusted:2},{Hooks:2}]){
   inventory={Skills:count,Trusted:3,Hooks:3,...bad};
   await button('Check again');assert.ok(has('Finish in Codex')&&!has('is ready'));
 }
 inventory={Skills:count,Trusted:3,Hooks:3};
 await button('Start over');
}
await button('Restore 3.0.0');
api.check={...api.check,Previous:'3.2.0',BackupID:'3.2.0-other',ScanID:'second'};
await button('Restore');
assert.equal(lastBackup,'3.0.0-original');
assert.ok(has('Setup interrupted')&&has('Backup changed'));
api.check.ScanID='first';
await button('Check again');
await button('Update to 3.4.0');
api.latest={Available:'3.5.0',OfferID:'3.5.0-b'};
await button('Install');
assert.equal(lastOffer,'3.4.0-a');
assert.ok(has('Setup interrupted')&&has('Offer changed'));
console.log('Wizard: confirm, cancel, install, update, rollback and readiness in both languages');
