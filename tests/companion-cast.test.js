'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const cast=require('../renderer/cast');
const policy=require('../src/cast-policy');
const Motion=require('../src/desktop-character-motion');

test('team atlas cells stay inside packaged WebP and cover the complete gait',()=>{
  for(const id of ['rin','kai']){
    const data=fs.readFileSync(path.join(__dirname,'../renderer/cast',id+'.webp'));
    assert.equal(data.toString('ascii',8,12),'WEBP');
    assert.equal(data.toString('ascii',12,16),'VP8X');
    const width=data.readUIntLE(24,3)+1,height=data.readUIntLE(27,3)+1;
    assert.equal(width,1254);assert.equal(height,1254);
    assert.equal(cast.art[id].length,12);
    for(const [x,y,w,h] of cast.art[id])assert.ok(x>=0&&y>=0&&x+w<=width&&y+h<=height);
    assert.deepEqual([0,1,2,3].map(n=>cast.pose(id,{state:'walk'},n/6).cell),[4,5,6,7]);
    assert.equal(cast.pose(id,{state:'walk',direction:-1},1).flip,true);
  }
});
test('facial and activity poses follow actual states and speech boundaries',()=>{
  for(const id of ['rin','kai']){
    for(const [state,cell] of Object.entries({thinking:10,sit:8,sleep:9,notification:3,happy:11,awaiting_approval:10})){
      assert.equal(cast.pose(id,{state},1).cell,cell);
    }
    assert.equal(cast.pose(id,{state:'speaking',speechPulse:1},1).cell,2);
    assert.equal(cast.pose(id,{state:'speaking',speechPulse:0},1).cell,0);
    for(const state of ['idle','run','speaking','notification','jump']){
      const f={state,reduced:true,gaze:1};
      assert.deepEqual(cast.pose(id,f,3),cast.pose(id,f,9));
    }
  }
});
test('voice presets select local voices and preserve language',()=>{
  const g={navigator:{language:'en-GB'},speechSynthesis:{getVoices:()=>[
    {localService:false,lang:'en-US'}, {localService:true,lang:'en-US'},
    {localService:true,lang:'en-GB'}, {localService:true,lang:'it-IT'}]}};
  const a={},b={};cast.voice(g,a,'rin');cast.voice(g,b,'kai');
  assert.ok(a.voice.localService&&b.voice.localService);
  assert.equal(a.voice.lang,'en-US');assert.equal(b.voice.lang,'en-GB');assert.ok(a.pitch>b.pitch);
});
test('only trusted presentation metadata affects local tone',()=>{
  let pack='rin';
  const db={getSetting:key=>{assert.equal(key,'desktop_character_v2');return JSON.stringify({pack,personality:'untrusted text'});}};
  assert.match(policy.style(db),/Rin/);pack='kai';assert.match(policy.style(db),/Kai/);
  pack='__proto__';assert.equal(policy.style(db),'');
  assert.equal(policy.style({getSetting:()=>'{'}),'');
});
test('friendly prompts wait, respect suppression and back off after silence',()=>{
  const c=policy.socialClock(0),period=1800000;
  assert.equal(c.due(period-1,false),false);
  assert.equal(c.due(period,true),false);
  assert.equal(c.due(period,false),true);
  assert.equal(c.due(2*period,false),true);
  assert.equal(c.due(3*period,false),false);
  assert.equal(c.due(4*period,false),false);
  c.reset(4*period);assert.equal(c.due(5*period,false),true);
});
test('quiet hours wrap midnight and include the start time',()=>{
  const date=(hour)=>new Date(2026,11,31,hour,0);
  for(const hour of [22,23,0,8])assert.equal(policy.quiet({},date(hour)),true);
  assert.equal(policy.quiet({},date(9)),false);
  assert.equal(policy.quiet({proactive_quiet_enabled:false},date(23)),false);
});
test('briefing opt-in, time validation, missed time and restart deduplication',()=>{
  const due=(at,last='',h=9)=>policy.briefingDue(at,last,'2027-01-02',new Date(2027,0,2,h,1));
  for(const v of ['',null,'29:34','13:60','8:00',{}])assert.equal(due(v),false);
  assert.equal(due('09:00'),true);assert.equal(due('10:00'),false);
  assert.equal(due('09:00','2027-01-02'),false);assert.equal(due('09:00','2027-01-01',14),true);
  assert.equal(due('09:00','2027-01-03'),false);
});
test('only painted pixels and active controls intercept a pointer',()=>{
  const data=new Uint8ClampedArray(96*116*4);
  const alpha=(x,y,a)=>data[(96*y+x)*4+3]=a;
  alpha(48,58,255);alpha(16,110,180);alpha(54,38,20);
  const bits=cast.silhouette(data);
  assert.equal(policy.maskHit(bits,.5,.5),true);
  assert.equal(policy.maskHit(bits,16/96,110/116),true);
  assert.equal(policy.maskHit(bits,54/96,38/116),false);
  assert.equal(policy.maskHit(bits,47/96,.5),false);
  for(const n of [-1,1,NaN,Infinity])assert.equal(policy.maskHit(bits,n,.5),false);
  for(const bad of [[],null,new Uint8Array(4)])assert.equal(policy.maskHit(bad,.5,.5),false);
});
test('roaming visits multiple destinations, sleeps and stays in bounds across mixed displays',()=>{
  const area={x:-1600,y:-800,width:1500,height:960};
  const m=Motion.createMotion({area});
  const stops=new Set();
  for(let t=0;t<=180000;t+=70){
    const pose=m.step(t,{roam:true});assert.ok(pose.x>=-1600&&pose.x<=-292);
    if(pose.motion==='sit')stops.add(pose.x);
  }
  assert.ok(stops.size>4);
  assert.deepEqual(m.place({x:0,y:0,width:160,height:100}),null);
});
test('landscape pauses and reduces cadence without accumulating hidden time',async()=>{
  const {clock,cadence,ripple,birdPose}=await import('../ui/alpine-motion.mjs');
  const live={visible:true};
  for(const off of [{hidden:true},{visible:false},{paused:true},{reduced:true}])assert.equal(cadence({...live,...off}),0);
  assert.equal(cadence(live),20);assert.equal(cadence({...live,idle:true}),8);assert.equal(cadence({...live,compact:true}),12);
  for(let i=0;i<6;i++)assert.ok(Object.values(birdPose(i,10000)).every(Number.isFinite));
  for(let row=0;row<168;row++)assert.ok(Math.abs(ripple(row,1000))<16);
  let now=0,frame=null,timer=null;
  const env={performance:{now:()=>now},requestAnimationFrame:fn=>frame=fn,cancelAnimationFrame:()=>frame=null,
    setTimeout:fn=>timer=fn,clearTimeout:()=>timer=null};
  const out=[],c=clock(env,v=>out.push(v));
  c.set(20);const first=frame;c.set(20);assert.equal(frame,first);
  frame(50);c.set(0);assert.equal(timer,null);now=999000;c.set(20);frame(now+50);
  assert.deepEqual(out,[.05,.1]);timer();c.set(0);assert.equal(frame,null);
});
test('a damaged team asset fails verification independently and missing assets fail closed',()=>{
  const {invalidPacks}=require('../src/character/verify');
  assert.deepEqual([...invalidPacks()],[]);
  assert.deepEqual([...invalidPacks(file=>file.endsWith('rin.webp')?Buffer.from('damaged'):fs.readFileSync(file))],['rin']);
  assert.equal(invalidPacks(()=>{throw Error('missing');}).size,2);
});
test('word timings vary with rate, stay bounded, and close the mouth in pauses',()=>{
  const {wordDuration}=require('../renderer/speech-output');
  const t=wordDuration({charIndex:3},'Hi companion',1);
  assert.equal(t,425);
  assert.ok(t>wordDuration({charLength:9},'companion',1.25));
  assert.equal(wordDuration({charLength:500},'a'),540);
  assert.ok(policy.speechPulse(60,180)>.5);
  assert.equal(policy.speechPulse(180,180),0);assert.equal(policy.speechPulse(700,180),0);
});
test('focused edges must intersect the selected display',()=>{
  const area={x:-1680,y:0,width:1680,height:960};
  assert.equal(Motion.perch(area,{x:5,y:300,width:300,height:180}),null);
  assert.ok(Motion.perch(area,{x:-720,y:310,width:300,height:180}));
});
test('a pre-existing overlap permits escape but prevents walking deeper into a window',()=>{
  const area={x:0,y:0,width:1400,height:900};
  const motion=Motion.createMotion({area});
  const {x,y}=motion.snapshot();
  const result=motion.step(8100,{roam:true,obstacles:[{x:x-400,y,width:415,height:220}]});
  assert.equal(result.x,x);assert.equal(result.motion,'sit');
});
