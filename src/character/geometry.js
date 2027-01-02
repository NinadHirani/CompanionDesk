'use strict';
const path=require('node:path');
const {spawn}=require('node:child_process');
const executable=path.join(__dirname,'../../helpers/macos/window-geometry').replace(/app\.asar([/\\])/,'app.asar.unpacked$1');

function parse(value){
  if(value?.error==='permission')return {error:'permission'};
  const {x,y,width,height,fullscreen}=value||{};
  const valid=[x,y,width,height].every(n=>Number.isFinite(n)&&Math.abs(n)<100000)&&width>=1&&height>=1;
  return {fullscreen:fullscreen===true,bounds:valid?{x,y,width,height}:null};
}

// Only the main process calls poll, while explicitly enabled for this session.
// Never accept executable paths or request strings from a renderer.
function createGeometry({platform=process.platform,launch=spawn,onChange=()=>{}}={}){
  const supported=platform==='darwin';
  let enabled=false,child=null,deadline=null,next=0,error='',current=parse({});
  function reset(){
    const old=child;child=null;clearTimeout(deadline);deadline=null;
    next=0;current=parse({});old?.kill();
  }
  function fail(reason){
    enabled=false;error=reason;reset();onChange();
  }
  function enable(value){
    reset();error='';enabled=supported&&value===true;
    return enabled;
  }
  function poll(now){
    if(!enabled||deadline||now<next)return;
    if(!child){
      try{child=launch(executable,[],{stdio:['pipe','pipe','ignore']});}
      catch{return fail('unavailable');}
      const worker=child;
      const lost=()=>{if(child===worker)fail('unavailable');};
      worker.on('error',lost);worker.on('exit',lost);worker.stdin.on('error',lost);
      let pending='';
      worker.stdout.setEncoding('utf8');
      worker.stdout.on('data',chunk=>{
        if(worker!==child||!deadline)return;
        pending+=chunk;
        if(pending.length>512)return lost();
        if(!pending.includes('\n'))return;
        clearTimeout(deadline);deadline=null;
        let result;
        try{result=parse(JSON.parse(pending));}catch{return lost();}
        pending='';
        if(result.error)return fail(result.error);
        const changed=current.fullscreen!==result.fullscreen||!!current.bounds!==!!result.bounds;
        current=result;
        if(changed)onChange();
      });
    }
    next=now+850;
    deadline=setTimeout(()=>fail('timeout'),2200);
    child.stdin.write('bounds\n');
  }
  return {supported,enable,poll,reset,get value(){return current;},get enabled(){return enabled;},get error(){return error;}};
}
module.exports={createGeometry,parse};
