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
    else if (f.state==='speaking') cell = !still && (f.speechPulse ?? (.5+.5*Math.sin(t*18)))>.4 ? 2 : 0;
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
    const [x,y,w,h]=art[id][cell];
    const {width,height}=ctx.canvas;
    const k=Math.min(width/320,height/425);
    ctx.clearRect(0,0,width,height);
    ctx.save();
    ctx.imageSmoothingQuality='high';
    ctx.translate(width/2,height-(lift+3)*k);
    ctx.rotate(lean);
    ctx.scale(flip?-k:k,k);
    ctx.drawImage(sheet,x,y,w,h,-w/2,-h,w,h);
    ctx.restore();
  }
  function voice(g,u,id) {
    if (!Object.hasOwn(art,id)) return;
    const voices=(g.speechSynthesis.getVoices?.()||[]).filter(v=>v.localService);
    const lang=(u.lang||g.navigator?.language||'en').split('-')[0];
    const options=voices.filter(v=>v.lang.split(/[-_]/)[0]===lang);
    if (options.length) u.voice=options[id==='kai'?options.length-1:0];
    u.pitch=id==='rin'?1.13:.88;
    u.rate=id==='rin'?1.04:.95;
  }
  const cast={load,pose,draw,voice,art};
  if (typeof module!=='undefined') module.exports=cast;
  else root.CompanionCast=cast;
})(globalThis);
