import test from 'node:test';
import assert from 'node:assert/strict';
import Client from '../src/api/open.js';

globalThis.MessageError = Error;
const events = {};
globalThis.gopeed = {
  events: { onResolve(fn){ events.resolve = fn; },onStart(){},onError(){} },
  settings:{ refreshToken:'fixture' },
  storage:{ get(){return 'fixture';} },
  info:{ identity:'test' },
  logger:{ debug(){} },
};
await import('../src/index.js');
const item = (fs_id,path,isdir=0) => ({fs_id,path,server_filename:path.split('/').pop(),isdir,size:10});
const dirs = {
  '/a b': [item(1,'/a b/one'),item(2,'/a b/folder',1),item(3,'/a b/skip',1)],
  '/a b/folder':[item(4,'/a b/folder/a&b',1)],
  '/a b/folder/a&b':[item(5,'/a b/folder/a&b/sub',1)],
  '/a b/folder/a&b/sub':[item(6,'/a b/folder/a&b/sub/x')]
};
const calls=[];
globalThis.fetch = async url => {
  const dir = new URL(url).searchParams.get('dir');
  calls.push(dir);
  assert.ok(dirs[dir]);
  return {text:async()=>JSON.stringify({errno:0,list:dirs[dir]})};
};
async function resolve(items,selection='') {
  calls.length=0;
  const ctx={req:{url:'https://pan.baidu.com/disk/main#/index?path=%2Fa%20b&foo=1',browser:{anchor:{id:Array.isArray(items)?'selected':'item'}},labels:{items:JSON.stringify(items),selection}}};
  await events.resolve(ctx);
  return ctx.res.files;
}
test('one file by name never walks other entries',async()=>{
  const files=await resolve({name:'one'});
  assert.deepEqual(calls,['/a b']);
  assert.equal(files[0].req.labels.fid,'1');
});
test('selected mixed rows, deep folders, deduplication and relative paths',async()=>{
  const files=await resolve([{id:'1'},{id:'2'},{name:'folder'}],'已选中3个文件/文件夹');
  assert.deepEqual(files.map(f=>f.path),['','folder/a&b/sub']);
  assert.deepEqual(calls,Object.keys(dirs));
});
test('stale IDs, missing names and incomplete virtual selections fail closed',async()=>{
  await assert.rejects(resolve({id:'999',name:'one'}));
  await assert.rejects(resolve({name:'missing'}));
  await assert.rejects(resolve([{id:'1'}],'已选中5个文件/文件夹'));
  assert.deepEqual(calls,[]);
});
test('pagination and numeric IDs beyond JS precision',async()=>{
  const client=new Client('','','fixture');
  const previous=globalThis.fetch;
  try {
    globalThis.fetch=async url=>({text:async()=> new URL(url).searchParams.get('start')==='0'
      ? JSON.stringify({errno:0,list:Array.from({length:200},(_,i)=>item(i,'/'+i))})
      : '{"errno":0,"list":[{"fs_id":9007199254740993,"path":"/big","server_filename":"big"}]}'});
    const files=await client.selectedFiles('/',[{id:'9007199254740993'}]);
    assert.equal(files[0].fs_id,'9007199254740993');
  } finally {globalThis.fetch=previous;}
});
