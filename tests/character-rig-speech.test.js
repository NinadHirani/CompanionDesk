'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {PassThrough}=require('node:stream');
const {EventEmitter}=require('node:events');
const {rigs,solve}=require('../renderer/cast-rig');
const cast=require('../renderer/cast');
const {createNarrator}=require('../src/character/narrator');
const {localEngine}=require('../renderer/speech-output');
const {configureMac,verifyMac}=require('../scripts/mac-distribution');

test('front poses articulate rigid links with lag and freeze under reduced motion',()=>{
  for(const id of ['rin','kai']){
    const rig=rigs[id];
    assert.equal(Object.keys(rig.parts).length,16);
    assert.equal(rig.arms.length,2);assert.equal(rig.legs.length,2);
    const rest=solve(id,{state:'idle'},1);
    const talk=solve(id,{state:'speaking'},1.05,rest);
    assert.notEqual(talk.neck,talk.spine);
    assert.notEqual(talk.leftElbow,talk.leftShoulder);
    assert.notEqual(talk.leftWrist,talk.leftElbow);
    assert.notEqual(talk.tuft,talk.hair);
    const listen=solve(id,{state:'listening'},1.06,talk);
    assert.ok(Math.abs(listen.neck-talk.neck)<1);
    for(const f of [{reduced:true},{active:false}]){
      for(const [key,v] of Object.entries(solve(id,{...f,state:'speaking'},2,talk)))
        if(key!=='time'&&key!=='id')assert.equal(v,0);
    }
  }
});
test('phoneme mouth state overrides word timing, reduced motion suppresses both',()=>{
  for(const mouth of ['closed','narrow','open','round','wide','teeth']){
    const f={state:'speaking',mouth,speechPulse:mouth==='closed'?1:0};
    assert.equal(cast.pose('rin',f,1).cell,mouth==='closed'?0:2);
    assert.equal(cast.pose('kai',{...f,reduced:true},1).cell,0);
  }
});
function fake(){
  const children=[],events=[];
  const narrator=createNarrator({platform:'darwin',onShape:s=>events.push(s),onWord:t=>events.push(t),
    launch:(file,args)=>{
      assert.match(file,/character-speech$/);assert.deepEqual(args,[]);
      const child=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough(),kill(){this.killed=true;}});
      children.push(child);return child;
    }});
  return {narrator,children,events};
}
test('speech uses stdin, accepts only bounded events and tears down on interruption',async()=>{
  const {narrator,children,events}=fake();
  assert.equal((await narrator.speak('x'.repeat(4001),'rin')).reason,'refused');
  assert.equal((await narrator.speak('secret','custom')).reason,'refused');
  const first=narrator.speak('private','kai');
  const child=children[0];assert.equal(JSON.parse(child.stdin.read()).text,'private');
  assert.equal((await narrator.speak('other','rin')).reason,'refused');
  child.stdout.write('start\nword 6\nrou');child.stdout.write('nd\nclosed\n');
  narrator.stop();assert.equal((await first).reason,'stopped');assert.ok(child.killed);
  const next=narrator.speak('another','rin');
  child.stdout.write('wide\n');child.emit('close',1);
  children[1].stdout.write('start\nopen\ndone\n');children[1].emit('close',0);
  assert.deepEqual(events,[305,'round','closed','open']);
  assert.ok((await next).ok);assert.equal(narrator.active,false);
});
test('speech rejects malformed output and uses fallback only before audio starts',async()=>{
  const {narrator,children}=fake();
  const task=narrator.speak('text','kai');
  children[0].stdout.write('start\nunexpected\n');assert.equal((await task).reason,'failed');
  const missing=narrator.speak('text','rin');
  children[1].stdout.write('unavailable\n');assert.equal((await missing).reason,'unavailable');
  assert.equal(narrator.available(),false);
  let finish,spoken=0,errors=0;
  const engine=localEngine({web:{speak(){spoken++;},cancel(){}},invoke:p=>p.command==='read'?new Promise(r=>{finish=r;}):Promise.resolve(),
    profile:()=>({nativeVoice:true,pack:'rin'}),language:'en-IN'});
  const handlers={onError(){errors++;}};
  engine.speak('test',handlers);engine.cancel();finish({reason:'unavailable'});await Promise.resolve();
  assert.equal(spoken,0);
  engine.speak('test',handlers);finish({reason:'failed'});await Promise.resolve();assert.equal(errors,1);
  engine.speak('test',handlers);finish({reason:'unavailable'});await Promise.resolve();assert.equal(spoken,1);
});
test('Mac release credentials must be complete and never go into packaged metadata',async()=>{
  const config={mac:{identity:null}};
  assert.equal(configureMac(config,{}),false);assert.equal(config.mac.identity,null);
  assert.throws(()=>configureMac(config,{REQUIRE_MAC_NOTARIZATION:'true'}),/Incomplete/);
  assert.throws(()=>configureMac(config,{CSC_LINK:'partial'}),/Incomplete/);
  const env={CSC_LINK:'fixture',CSC_KEY_PASSWORD:'fixture',APPLE_ID:'fixture',APPLE_APP_SPECIFIC_PASSWORD:'fixture',APPLE_TEAM_ID:'ABC1234567'};
  assert.throws(()=>configureMac(config,{...env,GITHUB_EVENT_NAME:'pull_request'}),/trusted/);
  assert.ok(configureMac(config,env));assert.ok(config.forceCodeSigning&&config.mac.notarize);
  assert.equal(config.extraMetadata.companiondeskSigning,'developer-id');
  assert.doesNotMatch(JSON.stringify(config),/fixture/);
  const seen=[];verifyMac('/test.app',(cmd,args)=>seen.push([cmd,...args]));
  assert.equal(seen.length,3);assert.ok(seen.every(a=>a.at(-1)==='/test.app'));
  assert.throws(()=>verifyMac('/test.app',()=>{throw Error('invalid');}),/invalid/);
});
