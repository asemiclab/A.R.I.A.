import assert from 'node:assert/strict';
// Fail closed on any other sender grammar. The App tool code is untrusted:
// parse literals without evaluating JS. Promise.all preserves request order.
export function originalCalls(rows,nonce){
 const sources=rows.filter(r=>r.type==='response_item'&&r.payload.type==='custom_tool_call'&&r.payload.input.includes(nonce)&&r.payload.input.includes('tools.mcp__codex_app__create_thread('));
 assert.equal(sources.length,1);
 const src=sources[0],code=src.payload.input.trim();
 const match=/^const target=\{type:"project",projectId:"([a-f0-9-]+)",environment:\{type:"local"\}\};\s*const results=await Promise\.all\(\[\s*([\s\S]+?)\s*\]\);text\(results\.map\(r=>r\.content\)\)$/.exec(code);
 assert.ok(match,'Use one const target and a literal Promise.all batch of three requests');
 const target={type:'project',projectId:match[1],environment:{type:'local'}};
 const original=match[2].split(/,\s*\r?\n/).map(line=>{
  const m=/^tools\.mcp__codex_app__create_thread\(\{target,title:("(?:\\.|[^"\\])*"),prompt:("(?:\\.|[^"\\])*")\}\)$/.exec(line);
  assert.ok(m,'Expected literal title and prompt');
  const prompt=JSON.parse(m[2]);
  assert.ok(prompt.includes(nonce)&&!prompt.includes('[Project checkpoint snapshot]'));
  return {target,title:JSON.parse(m[1]),prompt};
 });
 assert.equal(original.length,3);
 const output=rows.filter(r=>r.type==='response_item'&&r.payload.type==='custom_tool_call_output'&&r.payload.call_id===src.payload.call_id);
 assert.equal(output.length,1);
 const results=JSON.parse(output[0].payload.output.find(b=>b.text.startsWith('[[')).text);
 assert.equal(results.length,original.length);
 const byChild=new Map();
 for(const [index,result] of results.entries()){
  const id=JSON.parse(result[0].text).threadId;
  assert.ok(id&&!byChild.has(id));
  const events=rows.filter(r=>r.type==='event_msg'&&r.payload.type==='item_completed'&&r.payload.item?.server==='codex_app'&&
   r.payload.item.tool==='create_thread'&&r.payload.item.status==='completed'&&JSON.parse(r.payload.item.result.content[0].text).threadId===id);
  assert.equal(events.length,1);
  const event=events[0];
  assert.ok(event.ordinal>src.ordinal && event.ordinal<output[0].ordinal);
  const applied=event.payload.item.arguments;
  const before=original[index];
  assert.deepEqual({...applied,prompt:applied.prompt.split('\n\n[Project checkpoint snapshot]\n')[0]},before);
  byChild.set(id,{before,applied,callId:event.payload.item.id});
 }
 return byChild;
}
