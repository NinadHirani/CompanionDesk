'use strict';
(function(){
  const api=window.desktopCharacter,rig=window.CompanionRig;
  const canvas=document.getElementById('rig'),ctx=canvas.getContext('2d');
  const character=document.getElementById('character'),bubble=document.getElementById('bubble');
  if(!api||!rig||!ctx)return;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let sheet=null,selection=0,pack=null,frame={state:'idle',direction:1,gaze:0,active:false},current={...rig.neutral};
  let timer=0,raf=0,last=0,drag=null,dragPending=false;
  function stop(){clearTimeout(timer);timer=0;if(raf)cancelAnimationFrame(raf);raf=0;last=0;}
  function size(){
    const dpr=Math.min(devicePixelRatio||1,2);
    const w=Math.max(1,Math.round(canvas.clientWidth*dpr)),h=Math.max(1,Math.round(canvas.clientHeight*dpr));
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
  }
  function schedule(){if(!timer&&!raf&&!document.hidden&&pack)raf=requestAnimationFrame(draw);}
  const sample=document.createElement('canvas');
  sample.width=96;sample.height=116;
  const sampler=sample.getContext('2d',{willReadFrequently:true});
  const targets=Array.from(document.querySelectorAll('#controls button,#cast-dot'));
  let lastMask=null, sampledAt=0;
  function updateHitArea(now){
    if(lastMask&&(!frame.near||now-sampledAt<75))return;
    sampledAt=now;
    const scaleX=96/innerWidth,scaleY=116/innerHeight;
    const r=canvas.getBoundingClientRect();
    sampler.clearRect(0,0,96,116);
    sampler.drawImage(canvas,r.left*scaleX,r.top*scaleY,r.width*scaleX,r.height*scaleY);
    for(const el of targets){
      if(el.hidden||(!frame.near&&el.id!=='cast-dot'))continue;
      const b=el.getBoundingClientRect();
      sampler.fillRect(b.left*scaleX,b.top*scaleY,b.width*scaleX,b.height*scaleY);
    }
    const bits=window.CompanionCast.silhouette(sampler.getImageData(0,0,96,116).data);
    if(!lastMask||bits.some((v,i)=>v!==lastMask[i]))command('mask',{bits});
    lastMask=bits;
  }
  function draw(now){
    raf=0;if(document.hidden||!pack)return;
    size();
    const motion=['walk','run','jump','speaking','working','happy','stretch'].includes(frame.state);
    const reduceMotion=reduced.matches||frame.reduced;
    const target=rig.pose(pack.clips[frame.state]||frame.state,now/1000,reduceMotion);
    current=rig.blend(current,target,reduceMotion||!last||!frame.active?1:.35);
    if(sheet)window.CompanionCast.draw(ctx,sheet,pack.sheet,{...frame,reduced:reduceMotion},now/1000);
    else rig.render(ctx,pack,current,frame);
    updateHitArea(now);
    last=now;
    if(frame.active&&!reduceMotion)timer=setTimeout(()=>{timer=0;schedule();},motion?30:65);
  }
  function command(name,data){return api.command(name,data).catch(()=>({ok:false}));}
  const unsubs=[api.onPack(async value=>{
    const request=++selection;
    let bitmap=null;
    if(value.sheet){
      try{bitmap=await window.CompanionCast.load(value.sheet);}
      catch{bubble.textContent='Character unavailable';bubble.hidden=false;return;}
    }
    if(request!==selection)return;
    lastMask=null;pack=value;sheet=bitmap;stop();schedule();
  }),api.onFrame(value=>{
    const changed=frame.active!==value.active;
    if(frame.near!==value.near||frame.badge!==value.badge||changed)lastMask=null;
    document.body.classList.toggle('near',!!value.near);
    frame=value;document.getElementById('cast-dot').hidden=!value.badge;bubble.textContent=value.label||'';bubble.hidden=!value.label;
    if(changed)stop();
    schedule();
  })];
  for(const [id,name] of [['ask','ask'],['menu','menu'],['hide','hide']])document.getElementById(id).addEventListener('click',()=>command(name));
  character.addEventListener('contextmenu',e=>{e.preventDefault();command('menu');});
  // Keyboard clicks use the native button's click; pointer activation is
  // handled separately so dragging never launches the chat overlay.
  character.addEventListener('click',e=>{if(e.detail===0)command('ask');});
  character.addEventListener('pointerdown',e=>{
    if(e.button!==0||drag)return;
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,sx:e.screenX,sy:e.screenY,moved:false};
    character.setPointerCapture(e.pointerId);
  });
  character.addEventListener('pointermove',e=>{
    if(!drag||e.pointerId!==drag.id)return;
    if(!drag.moved&&Math.hypot(e.screenX-drag.sx,e.screenY-drag.sy)>5){drag.moved=true;drag.ready=command('dragStart');}
    if(drag.moved&&!dragPending){dragPending=true;const d=drag;d.ready.then(()=>drag===d?command('drag',{x:d.x,y:d.y}):null).finally(()=>{dragPending=false;});}
  });
  function end(e){
    if(!drag||e.pointerId!==drag.id)return;
    const d=drag;drag=null;
    if(d.moved)d.ready.then(()=>command('dragEnd'));
    else if(e.type==='pointerup')command('ask');
  }
  for(const name of ['pointerup','pointercancel','lostpointercapture'])character.addEventListener(name,end);
  document.addEventListener('visibilitychange',()=>document.hidden?stop():schedule());
  window.addEventListener('resize',()=>{lastMask=null;stop();schedule();});
  reduced.addEventListener('change',()=>{command(reduced.matches?'reduceMotion':'normalMotion');stop();schedule();});
  window.addEventListener('pagehide',()=>{stop();unsubs.forEach(off=>off());});
  command('ready',{reducedMotion:reduced.matches});
})();
