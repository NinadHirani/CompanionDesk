'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const Pack=require('../src/character-pack');
const Builtins=require('../src/character-pack-builtins');
const M=require('../src/desktop-character-motion');
const Rig=require('../renderer/character-rig');
const Speech=require('../renderer/speech-output');
const permissions=require('../src/permissions');

test('all original packs round-trip as data, including the mouthless Byte preview',()=>{
  for(const p of Object.values(Builtins))assert.deepEqual(Pack.parse(JSON.stringify(p)),Pack.validate(p));
  assert.equal(Builtins.byte.face,'mouthless');
});
test('pack validation refuses executable fields, unsupported clips and oversized payloads',()=>{
  assert.throws(()=>Pack.validate({...Builtins.pip,script:'alert(1)'}));
  assert.throws(()=>Pack.validate({...Builtins.pip,clips:{idle:'bad'}}));
  assert.throws(()=>Pack.parse(' '.repeat(Pack.MAX_BYTES+1)));
  assert.throws(()=>Pack.validate({...Builtins.pip,palette:{...Builtins.pip.palette,ink:'url(x)'}}));
});
test('negative origins, small work areas and window perches',()=>{
  const a={x:-1440,y:24,width:1440,height:876};
  assert.deepEqual(M.rest(a,1),{x:-192,y:668});
  assert.equal(M.rest({x:0,y:0,width:100,height:100}),null);
  const p=M.perch(a,{x:-1200,y:400,width:700,height:300});
  assert.equal(p.y,180);assert.ok(p.x>=a.x);
  assert.equal(M.perch(a,{x:-1200,y:40,width:700,height:300}),null);
});
test('motion respects bounds, jumps, sleeps and wakes without inference',()=>{
  const a={x:-1000,y:0,width:1000,height:700};
  const m=M.createMotion({area:a,now:0});
  let p=m.step(8100,{roam:true});
  assert.ok(['walk','run'].includes(p.motion));
  assert.equal(m.jump(8200),true);
  let airborne=false;
  for(let t=8235;t<10000;t+=35){p=m.step(t);airborne||=p.y<468;assert.ok(p.y>=0&&p.y<=468);assert.ok(p.x>=-1000&&p.x<=-192);}
  assert.ok(airborne);assert.equal(p.y,468);
  assert.equal(m.step(12000,{idleMs:180000}).motion,'sleep');
  assert.equal(m.step(12100,{idleMs:0}).motion,'stretch');
});
test('motion does not enter a new application obstacle',()=>{
  const a={x:0,y:0,width:1200,height:800};const m=M.createMotion({area:a,ratio:.84});
  const start=m.snapshot();const obstacle={x:start.x-40,y:start.y,width:39,height:232};
  for(let t=8100;t<14000;t+=50){const p=m.step(t,{roam:true,obstacles:[obstacle]});assert.equal(M.overlaps(p,obstacle),false);}
});
test('every supported state has finite pose and reduced motion is neutral',()=>{
  for(const state of Pack.STATES){
    const p=Rig.pose(state,1.3);assert.ok(Object.values(p).every(Number.isFinite));
    assert.deepEqual(Rig.pose(state,1.3,true),Rig.neutral);
    assert.deepEqual(Rig.blend(Rig.neutral,p,1),p);
  }
});
test('word boundary cannot outlive the actual speech session',()=>{
  let handlers, count=0;
  const s=Speech.createSpeechOutput({engine:{speak(_t,h){handlers=h;},cancel(){}},enabled:()=>true,onBoundary:()=>count++});
  assert.equal(s.start('Hello',{userInitiated:true}).ok,true);
  handlers.onBoundary();assert.equal(count,1);s.stop();handlers.onBoundary();assert.equal(count,1);
});
test('character page cannot request microphone or connect to remote services',()=>{
  const file=path.resolve(__dirname,'../renderer/desktop-character.html');
  assert.equal(permissions.requestAllowed({permission:'media',mediaTypes:['audio'],url:'file://'+file}),false);
  assert.match(fs.readFileSync(file,'utf8'),/connect-src 'none'/);
  const preload=fs.readFileSync(path.resolve(__dirname,'../src/desktop-character-preload.js'),'utf8');
  assert.doesNotMatch(preload,/screen:|voice:|ai:|memory:/);
});
