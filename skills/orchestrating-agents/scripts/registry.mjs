import {createHash,randomUUID} from 'node:crypto';
import {dirname,join,resolve,parse,relative,isAbsolute} from 'node:path';
import {openSync,closeSync,fsyncSync,readFileSync,writeFileSync,renameSync,lstatSync,unlinkSync} from 'node:fs';
import {ensure,hash,id,fields} from '../../verification-before-completion/scripts/contract.mjs';

export const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const status=['Запланировано','В работе','На проверке','Принято','Заблокировано'];
const editable=['Исполнитель','Проверяющий','Статус','Фактическое начало','Фактический финиш','Блокер','Следующая проверка','Сборка','Ссылка на протокол'];
const required=['ID','Предшественники','Задача','Критерий готовности','Тест','Статус'];

// Retain each field's exact span. No round-tripping unrelated text through a serializer.
export function parseCSV(raw){
 const rows=[];let row=[],v='',start=raw.charCodeAt(0)===0xfeff?1:0,line=1,first=1,quoted=false,closed=false;
 for(let i=start;i<=raw.length;i++){
   const c=raw[i];
   if(quoted){
     ensure(c!==undefined,'UNTERMINATED_QUOTE line '+first);
     if(c==='"'){if(raw[i+1]==='"'){v+='"';i++;}else{quoted=false;closed=true;}}
     else{v+=c;if(c==='\n')line++;}
   }else if(c===';'||c==='\n'||c==='\r'||c===undefined){
     row.push({v,start,end:i});
     if(c!==';'){
       if(row.length>1||v!=='')rows.push({line:first,cells:row});
       if(c==='\r'&&raw[i+1]==='\n')i++;
       first=++line;row=[];
     }
     start=i+1;closed=false;v='';
   }else if(c==='"'&&i===start)quoted=true;
   else{ensure(!closed&&c!=='"','INVALID_QUOTE line '+line);v+=c;}
 }
 const names=rows.shift()?.cells.map(x=>x.v);
 ensure(names&&new Set(names).size===names.length&&required.every(n=>names.includes(n)),'INVALID_HEADER line 1');
 const tasks=rows.map(({line,cells})=>{
   const r=Object.fromEntries(names.map((n,i)=>[n,cells[i]?.v]));
   const label=' line '+line+' ID '+r.ID;
   ensure(names.length===cells.length&&required.filter(n=>n!=='Предшественники').every(n=>r[n]?.trim())
    &&status.includes(r['Статус']),'INVALID_ROW'+label);
   try{id(r.ID);}catch{throw Error('INVALID_ID'+label);}
   return {id:r.ID,line,goal:r['Задача'],criterion:r['Критерий готовности'],test:r['Тест'],
     after:r['Предшественники']?r['Предшественники'].split(',').map(x=>x.trim()):[],
     worker:r['Исполнитель'],reviewer:r['Проверяющий'],due:r['Согласованный срок'],status:r['Статус'],
     contract:hash(names.filter(n=>!editable.includes(n)).map(n=>[n,r[n]]))};
 });
 return {names,tasks,rows,raw};
}
export function regular(path){
 const full=resolve(path);
 let here=parse(full).root;
 for(const part of relative(here,full).split(/[\\/]/)){
   here=join(here,part);
   const item=lstatSync(here);
   ensure(!item.isSymbolicLink(),'LINKED_PATH');
 }
 const stat=lstatSync(full);
 ensure(stat.isFile()&&stat.nlink===1&&stat.size<=8*1024*1024,'UNSAFE_FILE');
 return full;
}
export function registry(path){
 const full=regular(path);
 ensure(full.toLowerCase().endsWith('.csv'),'CSV_REQUIRED');
 const bytes=readFileSync(full);
 return {...parseCSV(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes)),full,sha256:sha(bytes)};
}
export function config(input){
 if(!input)return null;
 fields(input,['path','allowWrite'],'registry');ensure(isAbsolute(input.path),'ABSOLUTE_REGISTRY_REQUIRED');
 const r=registry(input.path);
 return {path:r.full,allowWrite:input.allowWrite===true};
}
export function patchCSV(r,taskId,values){
 fields(values,editable,'patch');
 const index=r.tasks.findIndex(t=>t.id===taskId);
 ensure(index!==-1&&r.tasks.filter(t=>t.id===taskId).length===1,'UNKNOWN_OR_DUPLICATE_ID');
 const edits=Object.entries(values).map(([k,val])=>{
   const p=r.names.indexOf(k);
   ensure(p>=0&&typeof val==='string'&&val.length<=1024&&!/^[\s]*[=@+\-]|[\r\n\0]/.test(val),'INVALID_VALUE '+k);
   const cell=r.rows[index].cells[p];
   const content=('"'+val.replaceAll('"','""')+'"');
   return {...cell,content};
 });
 let changed=r.raw;
 for(const e of edits.sort((a,b)=>b.start-a.start))changed=changed.slice(0,e.start)+e.content+changed.slice(e.end);
 const check=parseCSV(changed);
 ensure(check.tasks.length===r.tasks.length&&check.tasks.every((v,i)=>v.contract===r.tasks[i].contract),'CONTRACT_CHANGED');
 for(const [k,v] of Object.entries(values))ensure(check.rows[index].cells[r.names.indexOf(k)].v===v,'WRITE_MISMATCH');
 return changed;
}
export function writeCSV(dir,path,expected,changed){
 const lock=path+'.aria-lock',temp=join(dirname(path),'.aria-'+randomUUID()+'.tmp');
 const next=sha(changed);
 writeFileSync(lock,String(process.pid),{flag:'wx',mode:0o600});
 try{
   const r=registry(path);
   if(r.sha256===next)return next;
   ensure(r.sha256===expected,'REGISTRY_CONFLICT');
   const backup=join(dir,expected+'.bak');
   if(!lstatSync(backup,{throwIfNoEntry:false}))writeFileSync(backup,r.raw,{flag:'wx',mode:0o600});
   ensure(sha(readFileSync(regular(backup)))===expected,'BACKUP_FAILED');
   const fd=openSync(temp,'wx',0o600);
   try{writeFileSync(fd,changed);fsyncSync(fd);}finally{closeSync(fd);}
   ensure(registry(path).sha256===expected,'REGISTRY_CONFLICT');
   renameSync(temp,path);
   ensure(registry(path).sha256===next,'WRITE_MISMATCH');
   return next;
 }finally{
   if(lstatSync(temp,{throwIfNoEntry:false}))unlinkSync(temp);
   unlinkSync(lock);
 }
}
