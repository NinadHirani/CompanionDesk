'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {PassThrough}=require('node:stream');
const {parse,createGeometry}=require('../src/character/geometry');
const data={x:-1400,y:23,width:900,height:700,fullscreen:true};
test('geometry strips extraneous data, invalid bounds and non-boolean fullscreen',()=>{
  const {fullscreen,...bounds}=data;
  assert.deepEqual(parse({...data,title:'private',pid:10}),{bounds,fullscreen});
  assert.deepEqual(parse({...data,height:Infinity,fullscreen:1}),{bounds:null,fullscreen:false});
  assert.equal(parse(null).bounds,null);
});
function fixture(platform='darwin'){
  const workers=[];
  const client=createGeometry({platform,launch:()=>{
    const worker=Object.assign(new EventEmitter(),{stdout:new PassThrough(),stdin:new PassThrough(),kill(){this.killed=true;}});
    workers.push(worker);return worker;
  }});
  return {client,workers};
}
test('native helper is off by default and unavailable on unsupported platforms',()=>{
  for(const platform of ['linux','win32','darwin']){
    const {client,workers}=fixture(platform);client.poll(0);
    if(platform!=='darwin'){client.enable(true);client.poll(10);}
    assert.equal(workers.length,0);
  }
});
test('bounds are rate limited and stale responses cannot restore access after revocation',()=>{
  const {client,workers}=fixture();
  client.enable(true);client.poll(0);client.poll(10);client.poll(1100);
  const first=workers[0];
  assert.equal(first.stdin.read().toString(),'bounds\n');
  first.stdout.write(JSON.stringify(data));assert.equal(client.value.bounds,null);
  first.stdout.write('\n');assert.equal(client.value.fullscreen,true);
  client.poll(500);assert.equal(first.stdin.read(),null);
  client.poll(1000);client.enable(false);assert.ok(first.killed);
  first.stdout.write(JSON.stringify(data)+'\n');
  assert.equal(client.value.bounds,null);
  client.enable(true);client.poll(2000);
  workers[1].stdout.write('{"error":"permission"}\n');
  assert.equal(client.enabled,false);assert.equal(client.error,'permission');
  client.poll(3000);assert.equal(workers.length,2);
});
test('invalid helper output or termination stops sampling and clears cached geometry',()=>{
  for(const event of ['data','exit','error']){
    const {client,workers}=fixture();client.enable(true);client.poll(0);
    if(event==='data')workers[0].stdout.write('x'.repeat(513));
    else workers[0].emit(event);
    assert.equal(client.enabled,false);assert.ok(workers[0].killed);
    assert.equal(client.value.bounds,null);
  }
});
