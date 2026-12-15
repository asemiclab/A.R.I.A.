// Personal team definitions are independent of project journals and plugin versions.
import {homedir} from 'node:os';
import {join,isAbsolute} from 'node:path';
import {randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {mkdirSync,lstatSync,readFileSync,readdirSync,writeFileSync,linkSync,unlinkSync} from 'node:fs';
import {id,ensure,hash} from '../../verification-before-completion/scripts/contract.mjs';
import {validateTeam} from './team.mjs';

const versionPattern=/^\d{1,32}\.\d{1,32}\.\d{1,32}$/;
const version=v=>{
 ensure(typeof v==='string'&&versionPattern.test(v),'INVALID_PROFILE_VERSION');
 return v;
};
function newest(a,b){
 const left=a.split('.'),right=b.split('.');
 for(let i=0;i<3;i++){
   const diff=BigInt(right[i])-BigInt(left[i]);
   if(diff)return diff>0n?1:-1;
 }
 return a.localeCompare(b);
}
const stat=p=>lstatSync(p,{throwIfNoEntry:false});
function folder(path,create){
 if(create)try{mkdirSync(path,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;}
 const s=stat(path);
 if(!s)return false;
 ensure(!s.isSymbolicLink()&&s.isDirectory(),'UNSAFE_PROFILE_FOLDER');
 return true;
}
function library(write=false){
 const home=process.env.CODEX_HOME||join(homedir(),'.codex');
 ensure(isAbsolute(home),'ABSOLUTE_CODEX_HOME_REQUIRED');
 if(write)mkdirSync(home,{recursive:true,mode:0o700});
 const dir=join(home,'a.r.i.a._skills');
 return folder(dir,write)?dir:null;
}
function versions(dir){
 return readdirSync(dir).filter(n=>n.endsWith('.json')).map(n=>version(n.slice(0,-5))).sort(newest);
}
function read(dir,key,v){
 const file=join(dir,version(v)+'.json'),s=stat(file);
 ensure(s,'PROFILE_NOT_FOUND');
 ensure(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1&&s.size<=2*1024*1024,'UNSAFE_PROFILE_FILE');
 const team=validateTeam(JSON.parse(readFileSync(file,'utf8')));
 ensure(team.teamId.toLowerCase()===key&&team.teamVersion===v,'PROFILE_ID_MISMATCH');
 return team;
}
export function loadProfile(profileId,profileVersion){
 const key=id(profileId).toLowerCase(),root=library();
 if(profileVersion!==undefined)version(profileVersion);
 ensure(root&&folder(join(root,key),false),'PROFILE_NOT_FOUND');
 const dir=join(root,key);
 const v=profileVersion??versions(dir)[0];
 ensure(v,'PROFILE_NOT_FOUND');
 return read(dir,key,v);
}
const metadata=team=>({profileId:team.teamId,profileVersion:team.teamVersion,teamDigest:hash(team)});
export function listProfiles(){
 const root=library(),profiles=[],invalid=[];
 if(root)for(const key of readdirSync(root).sort()){
   if(key.startsWith('.'))continue;
   try{
     const dir=join(root,id(key));
     ensure(key===key.toLowerCase()&&folder(dir,false),'INVALID_PROFILE_FOLDER');
     for(const v of versions(dir)){
       try{profiles.push(metadata(read(dir,key,v)));}
       catch{invalid.push(key+'/'+v+'.json');}
     }
   }catch{invalid.push(key);}
 }
 return {profiles,invalid};
}
export function saveProfile(value){
 const team=validateTeam(value),key=team.teamId.toLowerCase(),v=version(team.teamVersion);
 const bytes=JSON.stringify(team,null,2)+'\n';
 ensure(Buffer.byteLength(bytes)<=2*1024*1024,'PROFILE_TOO_LARGE');
 const dir=join(library(true),key);
 folder(dir,true);
 const path=join(dir,v+'.json');
 let created=false;
 if(!stat(path)){
   // Commit complete bytes without replacing another project's version.
   const tmp=join(dir,'.'+randomUUID()+'.tmp');
   writeFileSync(tmp,bytes,{flag:'wx',mode:0o600,flush:true});
   try{
     try{linkSync(tmp,path);created=true;}catch(e){if(e.code!=='EEXIST')throw e;}
   }finally{unlinkSync(tmp);}
 }
 const stored=read(dir,key,v);
 ensure(isDeepStrictEqual(stored,team),'PROFILE_VERSION_CONFLICT');
 return {...metadata(stored),created};
}
