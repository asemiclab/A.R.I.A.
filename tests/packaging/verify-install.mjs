import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {cpSync,lstatSync,readFileSync,readdirSync,realpathSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');

function inventory(root){
  assert.equal(realpathSync(root),resolve(root));
  const entries=[];
  function visit(path,name){
    const stat=lstatSync(path);
    assert.ok(!stat.isSymbolicLink(),'Unexpected link');
    if(stat.isDirectory()){
      entries.push([name+'/','directory']);
      for(const child of readdirSync(path).sort()){
        visit(join(path,child),name?name+'/'+child:child);
      }
    }else{
      assert.ok(stat.isFile()&&stat.nlink===1,'Expected single regular file');
      entries.push([name,sha(readFileSync(path))]);
    }
  }
  visit(root,'');
  return entries;
}

// Compare all entries including the manifest itself, hidden files and empty
// directories. The ZIP payload has not yet received any test harness.
export function verifyInstallation(payload,installed,scratch){
  const expected=inventory(payload);
  const files=expected.filter(([,type])=>type!=='directory');
  assert.equal(files.length,56);
  assert.ok(files.every(([p])=>!/(^|\/)(profiles|a\.r\.i\.a\._skills|\.aria-private)(\/|$)/i.test(p)));
  const lines=readFileSync(join(payload,'SHA256SUMS'),'utf8').trimEnd().split(/\r?\n/);
  assert.deepEqual(lines.sort(),files.filter(([p])=>p!=='SHA256SUMS').map(([p,h])=>h+'  '+p).sort());
  const compare=path=>assert.deepEqual(inventory(path),expected,'Installed tree differs from ZIP');
  compare(installed);
  if(scratch){
    const copy=join(scratch,'installation-control');
    cpSync(installed,copy,{recursive:true,errorOnExist:true,force:false});
    compare(copy);
    writeFileSync(join(copy,'SHA256SUMS'),'invalid');
    assert.throws(()=>compare(copy),/Installed tree differs/);
    cpSync(join(payload,'SHA256SUMS'),join(copy,'SHA256SUMS'));
    compare(copy);
    writeFileSync(join(copy,'skills','.leftover.mjs'),'',{flag:'wx'});
    assert.throws(()=>compare(copy),/Installed tree differs/);
  }
}
