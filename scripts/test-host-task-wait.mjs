import assert from 'node:assert/strict';
import {transpile} from '../src/emit.ts';
import {LuaHost} from '../src/luaHost.ts';
import {fromBytes} from '../src/lexer.ts';
const source='task.spawn(function() print("before"); task.wait(10); print("middle"); task.wait(20); print("after") end)';
assert.equal(transpile(source),transpile(source,{hostTaskWait:false}),'default emission unchanged');
const compile=async(source,options={hostTaskWait:true})=>(await import('data:text/javascript;base64,'+Buffer.from(transpile(source,options)).toString('base64'))).main;
const host=new LuaHost({web:false}),task=host.newTable();const pending=[],handles=[],errors=[];let completions=0,cancellations=0;
assert.equal(host.canAwaitTask(),false);
host.setNative(task,'spawn',args=>{const handle=host.spawnTask(args[0],[],1000,e=>errors.push(e),()=>completions++);handles.push(handle);return [handle]});
host.setNative(task,'wait',function*(args){assert.equal(host.canAwaitTask(),true,'host wait inside managed task');let resolve;const promise=new Promise(r=>{resolve=r});pending.push({delay:args[0],resolve});return yield* host.awaitFuture(host.createFuture(promise,()=>cancellations++));});
host.setGlobal('task',task);
const flush=()=>new Promise(r=>setImmediate(r));const text=()=>fromBytes(host.out.join(''));
(await compile(source))(host,[]);assert.equal(text(),'before\n');assert.deepEqual(pending.map(x=>x.delay),[10n]);assert.deepEqual(host.taskStatus(handles[0]),['waiting']);assert.equal(host.canAwaitTask(),false);
pending[0].resolve([]);await flush();assert.equal(text(),'before\nmiddle\n');assert.deepEqual(pending.map(x=>x.delay),[10n,20n]);
pending[1].resolve([]);await flush();assert.equal(text(),'before\nmiddle\nafter\n');assert.deepEqual(host.taskStatus(handles[0]),['completed']);assert.equal(completions,1);assert.deepEqual(errors,[]);
// Cancellation does not execute continuation, and releases the host future.
(await compile('task.spawn(function() task.wait(30); print("BAD") end)'))(host,[]);assert.equal(pending.length,3);assert.equal(host.cancelTask(handles[1]),true);assert.equal(cancellations,1);pending[2].resolve([]);await flush();assert.doesNotMatch(text(),/BAD/);assert.deepEqual(host.taskStatus(handles[1]),['cancelled']);assert.equal(completions,2);
// A wait outside a managed task must not allocate a future.
const before=pending.length;let rejected=false;try{(await compile('task.wait(1)'))(host,[])}catch{rejected=true}assert.equal(rejected,true);assert.equal(pending.length,before);
console.log('HOST_TASK_WAIT_OPT_IN_SUSPENSION_CANCELLATION_OK');
