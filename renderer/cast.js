// Team-authored sheets only. Pack data never supplies a path or a script.
(function (root) {
  'use strict';
  const art = {
    rin: [[40,12,257,390],[347,12,256,390],[656,12,254,390],[962,12,264,390],
      [22,419,298,390],[337,417,263,390],[640,420,271,389],[962,420,256,390],
      [34,845,255,387],[341,868,260,348],[638,832,272,401],[937,830,295,354]],
    kai: [[52,3,206,388],[365,3,211,388],[679,3,210,388],[988,3,218,388],
      [49,421,227,372],[367,421,214,372],[685,421,217,372],[998,421,214,372],
      [51,851,220,380],[354,881,247,317],[666,831,225,404],[970,831,255,374]]
  };
  // Coordinates are in source pixels. Each front pose draws the same body
  // with independent eye and mouth layers to avoid a full-body speech flicker.
  const packs={
    rin:{version:1,renderer:'atlas',license:'MIT',fallback:'pip',name:'Rin',
      digest:'ac80aad3765866106589bc4b0bc3ed0767e9b960148002d0166cb0edaa134d32',
      pitch:1.13,rate:1.04,eyes:[[173,142],[225,142]],mouth:[800,158,25,22,187,158],
      blink:[451,119,104,39,147,119]},
    kai:{version:1,renderer:'atlas',license:'MIT',fallback:'pip',name:'Kai',
      digest:'41c122e8f8b276a136b5c17702d9b691d27a825cc0359605bb7229e515bbd5e5',
      pitch:.88,rate:.95,eyes:[[136,129],[184,129]],mouth:[774,145,27,19,146,145],
      blink:[428,110,90,33,115,110]}
  };
  const cache = new Map();
  function load(id) {
    if (!Object.hasOwn(art,id)) return Promise.reject(new Error('Unknown character'));
    if (!cache.has(id)) {
      const sheet = new Image();
      sheet.src = 'cast/'+id+'.webp';
      cache.set(id,sheet.decode().then(() => {
        if (sheet.naturalWidth!==1254 || sheet.naturalHeight!==1254) throw Error('Invalid sheet size');
        return sheet;
      }).catch(error=>{ cache.delete(id); throw error; }));
    }
    return cache.get(id);
  }
  function pose(id,f,t) {
    const still = f.reduced || f.active===false;
    const phase = still ? 0 : t;
    const blink = !still && (t+0.25*Math.sin(t*.74))%(id==='rin'?4.6:5.3)<.14;
    const walk = f.state==='walk' || f.state==='run';
    const stride = phase*(f.state==='run'?10:6);
    let cell = blink ? 1 : 0;
    if (walk && !still) cell = 4+Math.floor(stride)%4;
    else if (f.state==='speaking') {
      const open=f.mouth?f.mouth!=='closed':(f.speechPulse??(.5+.5*Math.sin(t*18)))>.4;
      cell=!still&&open?2:0;
    }
    else if (f.state==='sleep') cell = 9;
    else if (f.state==='sit') cell = 8;
    else if (['error','thinking','working','awaiting_approval'].includes(f.state)) cell = 10;
    else if (['notification','wave','listening'].includes(f.state)) cell = f.state==='listening'?0:3;
    else if (['jump','happy','stretch'].includes(f.state)) cell = 11;
    const lift = walk ? Math.sin(stride*Math.PI)**2*6 : cell===11 ? 17+13*Math.sin(phase*5) :
      (2+2*Math.sin(phase*(id==='rin'?2.4:1.7)));
    const lean = (f.gaze||0)*.065 + (cell===3 ? .055*Math.sin(phase*6) : f.state==='listening'?.055:0);
    return {cell,lift:still?0:lift,lean:still?0:lean,flip:walk&&f.direction===-1};
  }
  function draw(ctx,sheet,id,f,t) {
    const {cell,lift,lean,flip}=pose(id,f,t);
    const [x,y,w,h]=art[id][cell<=2?0:cell];
    const meta=packs[id];
    const {width,height}=ctx.canvas;
    const k=Math.min(width/320,height/425);
    ctx.clearRect(0,0,width,height);
    ctx.save();
    ctx.imageSmoothingQuality='high';
    const bones=cell<=2&&!f.reduced&&f.active!==false&&root.CompanionBones;
    ctx.translate(width/2,height-(bones?3:lift+3)*k);
    if(!bones)ctx.rotate(lean);
    ctx.scale(flip?-k:k,k);
    if(!bones)ctx.drawImage(sheet,x,y,w,h,-w/2,-h,w,h);
    if(cell<=2){
      ctx.translate(-w/2-x,-h-y);
      function face(){
        function layer([sx,sy,sw,sh,dx,dy]){
          ctx.drawImage(sheet,sx,sy,sw,sh,dx,dy,sw,sh);
        }
        if(cell===2){
          const shape={round:[6,7],narrow:[7,3],teeth:[9,2.8],wide:[11,4]}[f.mouth];
          if(!shape)layer(meta.mouth);
          else {
            const cx=id==='rin'?199:160,cy=id==='rin'?168:154;
            ctx.save();
            ctx.translate(cx,cy);
            ctx.beginPath();ctx.ellipse(0,0,11,4,0,0,2*Math.PI);
            ctx.fillStyle=id==='rin'?'#ffe9d6':'#e3ad7e';ctx.fill();
            ctx.beginPath();ctx.ellipse(0,0,...shape,0,0,2*Math.PI);
            ctx.fillStyle=f.mouth==='teeth'?'#fff5ee':'#802f35';ctx.fill();
            ctx.strokeStyle='#552329';ctx.lineWidth=1.3;ctx.stroke();ctx.clip();
            if(f.mouth!=='teeth'){
              ctx.fillStyle='#ec8879';ctx.beginPath();
              ctx.ellipse(0,shape[1],shape[0]*.87,shape[1]*.75,0,0,2*Math.PI);ctx.fill();
            }
            if(f.mouth==='wide'){ctx.fillStyle='#fff7e5';ctx.fillRect(-11,-5,22,3);}
            ctx.restore();
          }
        }
        if(cell===1)layer(meta.blink);
        else if(!f.reduced&&f.active!==false){
          const dx=2.6*Math.max(-1,Math.min(1,f.gaze||0));
          const dy=1.8*Math.max(-1,Math.min(1,f.gazeY||0));
          if(dx||dy)for(const [cx,cy] of meta.eyes){
            ctx.save();
            ctx.beginPath();ctx.ellipse(cx,cy,12,12,0,0,2*Math.PI);ctx.clip();
            ctx.fillStyle='#fffbf2';ctx.fillRect(cx-12,cy-12,24,24);
            ctx.drawImage(sheet,cx-15,cy-15,30,30,cx-15+dx,cy-15+dy,30,30);
            ctx.restore();
          }
        }
      }
      if(bones)bones.draw(ctx,sheet,id,f,t,face);else face();
    }
    ctx.restore();
  }
  function voice(g,u,id) {
    if (!Object.hasOwn(art,id)) return;
    const voices=(g.speechSynthesis.getVoices?.()||[]).filter(v=>v.localService);
    const lang=(u.lang||g.navigator?.language||'en').split('-')[0];
    const options=voices.filter(v=>v.lang.split(/[-_]/)[0]===lang);
    if (options.length) u.voice=options[id==='kai'?options.length-1:0];
    u.pitch=packs[id].pitch;u.rate=packs[id].rate;
  }
  // 96 x 116 bits over this transparent surface only. No desktop pixels.
  function silhouette(rgba){
    const bits=new Uint8Array(1392);
    for(let i=0;i<11136;i++)if(rgba[4*i+3]>40)bits[i>>3]|=1<<(i&7);
    return bits;
  }
  const cast={load,pose,draw,voice,art,packs,silhouette};
  if (typeof module!=='undefined') module.exports=cast;
  else root.CompanionCast=cast;
})(globalThis);
