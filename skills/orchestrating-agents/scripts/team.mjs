import {ensure,fields,id,text,hash} from '../../verification-before-completion/scripts/contract.mjs';

export const library=['manager','monitor','product-analyst','architect','developer','ui-ux-designer',
 'qa','code-reviewer','security-reviewer','devops','technical-writer'];
const required=['manager','monitor'];
export function validateTeam(t){
 fields(t,['schemaVersion','libraryVersion','teamId','teamVersion','roles','specializations'],'team');
 ensure(t.schemaVersion===1&&t.libraryVersion==='1.0.0','INCOMPATIBLE_LIBRARY');
 id(t.teamId);
 ensure(typeof t.teamVersion==='string'&&/^\d+\.\d+\.\d+$/.test(t.teamVersion),'INVALID_VERSION');
 ensure(Array.isArray(t.roles)&&Array.isArray(t.specializations),'INVALID_TEAM');
 const names=new Set(t.roles);
 ensure(names.size===t.roles.length&&t.roles.every(r=>library.includes(r))&&required.every(r=>names.has(r))
  && (names.has('qa')||names.has('code-reviewer')),'MISSING_OR_DUPLICATE_ROLE');
 for(const s of t.specializations){
   fields(s,['id','base','focus'],'specialization');
   ensure(/^[a-z][a-z0-9-]*$/.test(id(s.id))&&!names.has(s.id)&&!library.includes(s.id),'RESERVED_ROLE');
   ensure(library.includes(s.base)&&!required.includes(s.base),'UNSUPPORTED_BASE');
   text(s.focus,'focus'); names.add(s.id);
 }
 return t;
}
export function base(t,r){
 return t.roles.includes(r)?r:t.specializations.find(s=>s.id===r)?.base;
}
const matches=[
 ['frontend',/react|frontend|фронтенд|интерфейс|веб-форм|\bvue\b|\bangular\b/iu,'UI'],
 ['backend',/backend|б[эе]кенд|fastapi|postgres|серверн|\bapi\b|\bsql\b/iu,'Server and data'],
 ['gis',/геодан|геометр|maplibre|postgis|\bgis\b/iu,'Spatial data'],
 ['audio',/speech|аудио|распознаван.+реч/iu,'Audio'],
 ['architect',/архитектур|architecture/iu],
 ['devops',/сборк|docker|deploy/iu],
 ['ui-ux-designer',/макет|ux design/iu],
 ['technical-writer',/руководств|user guide/iu],
 ['product-analyst',/требован|requirements/iu],
 ['security-reviewer',/разграничен|авторизац|access control/iu],
 ['code-reviewer',/ревью|code review/iu]
];
export function propose(projectId,documents){
 ensure(Array.isArray(documents)&&documents.length>0,'DOCUMENTS_REQUIRED');
 const roles=['manager','monitor','qa'],specializations=[],gaps=[],sources={};
 for(const r of roles)sources[r]=['core:coordination-and-independent-checks'];
 for(const d of documents){
   const source=text(d.source,'source'),content=text(d.text,'text');
   let found=false;
   for(const [role,re,focus] of matches)if(re.test(content)){
     found=true;
     if(!sources[role]){
       if(focus)specializations.push({id:role,base:'developer',focus});
       else roles.push(role);
       sources[role]=[];
     }
     sources[role].push(source);
   }
   if(!found||/unknown|неизвест|не определ|уточнить|TODO/iu.test(content))gaps.push({source,reason:'NEEDS_CLARIFICATION'});
 }
 const team=validateTeam({schemaVersion:1,teamId:projectId,teamVersion:'1.0.0',libraryVersion:'1.0.0',roles,specializations});
 return {team,sources,gaps,teamDigest:hash(team),proposalOnly:true};
}
export function bind(state,input,detach,active){
 const team=detach?null:validateTeam(input.team);
 const key=team&&team.teamId+'@'+team.teamVersion;
 const digest=team?hash(team):null;
 if(team)ensure(!state.versions[key]||state.versions[key]===digest,'VERSION_CONTENT_CHANGED');
 if(state.digest===digest&&!state.pending)return;
 ensure(input.expectedRevision===state.revision,'STALE_TEAM_REVISION');
 if(active.length){
   state.pending={team};state.mode='paused';return;
 }
 delete state.chats;
 state.analysis=null;
 if(team&&input.documents){
   const {sources,gaps}=propose(state.projectId,input.documents);
   for(const role of Object.keys(sources))if(!base(team,role))
     gaps.push({role,reason:'NOT_SELECTED',sources:sources[role]});
   state.analysis={sources,gaps};
 }
 if(team)state.versions[key]=digest;
 state.team=team;state.digest=digest;state.revision++;
 state.mode='idle';state.run=null;state.pending=null;
}
export function overview(s){
 return {team:s.team,analysis:s.analysis,teamDigest:s.digest,revision:s.revision,library,libraryVersion:'1.0.0',
  switchPending:!!s.pending,mode:s.mode};
}
