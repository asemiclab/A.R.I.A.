import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,measure,rollup,validate} from './output-volume.mjs';

test('sum every reply including framing and UTF-8 bytes, preserve losses',()=>{
 const r=measure('a','аб',['а','б\n']);
 assert.equal(r.raw,4);
 assert.equal(r.sent,5);
 assert.equal(r.savedPct,-25);
 assert.equal(r.calls,2);
});
test('report median of ratios separately from byte-weighted totals',()=>{
 const result=rollup([measure('a','x'.repeat(100),['1234567890']),measure('b','xx',['xx'])]);
 assert.equal(result.medianPct,45);
 assert.equal(result.raw,102);
 assert.equal(result.sent,12);
 assert.ok(result.savedPct>88&&result.savedPct<89);
});
test('each requested record must appear in its own response and retain the answer',()=>{
 const {raw,records}=fixture('build',65536);
 assert.equal(records.length,3);
 assert.ok(raw.startsWith(records[0].line)&&raw.endsWith(records[2].line+'\n'));
 assert.ok(raw.slice(25000,40000).includes(records[1].line));
 const good=records.map(r=>({hits:[{text:r.line}],literalMatches:1}));
 validate(good,records);
 assert.throws(()=>validate(good.toReversed(),records));
 assert.throws(()=>validate(good.slice(1),records));
 good[1].hits[0].text=records[1].key;
 assert.throws(()=>validate(good,records));
});
