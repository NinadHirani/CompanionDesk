'use strict';

// An opt-in, separate, sandboxed native surface. The existing overlay remains
// the sole conversation and microphone UI; this surface consumes bounded states.
const { BrowserWindow, Menu, Tray, nativeImage, screen, powerMonitor, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const Pack = require('./character-pack');
const Legacy = require('./character');
const Builtins = require('./character-pack-builtins');
const Motion = require('./desktop-character-motion');
const SETTINGS = 'desktop_character_v2', IMPORT = 'desktop_character_pack_v1';
const SIZES = { small: .8, medium: 1, large: 1.25 };
const LABELS = { listening:'Listening', thinking:'Thinking…', working:'Working…', speaking:'Speaking', happy:'Done', error:'Something went wrong', awaiting_approval:'Approval needed', notification:'New reminder' };
const STATES = new Set(['idle', ...Object.keys(LABELS)]);
const file = path.join(__dirname,'..','renderer','desktop-character.html');
function preferences(raw){
  let v={};try{v=JSON.parse(raw)||{};}catch{}
  return { startup:v.startup===true, enabled:v.enabled===true, roam:v.roam===true, paused:v.paused===true,
    focus:v.focus===true, reduced:v.reduced===true, float:v.float!==false,
    pack:typeof v.pack==='string'&&(['custom',...Object.keys(Builtins)].includes(v.pack))?v.pack:'pip',
    size:Object.hasOwn(SIZES,v.size)?v.size:'medium',
    ratio:Number.isFinite(v.ratio)?Math.max(0,Math.min(1,v.ratio)):.84,
    display:Number.isInteger(v.display)?v.display:null,
    sleepAfter:[60000,180000,300000].includes(v.sleepAfter)?v.sleepAfter:180000 };
}
function createDesktopCharacter({db,overlay,dashboard,iconPath}){
  const stored=db.getSetting(SETTINGS,'');
  const pref=preferences(stored);
  if(!stored){try{const key=Legacy.loadCharacter(db)?.name?.toLowerCase();if(Object.hasOwn(Builtins,key))pref.pack=key;}catch{}}
  let win=null,tray=null,timer=null,ready=false,wanted=false,dragging=false,dragAt=0,disposed=false;
  let reducedOS=false,display=null,motion=null,perched=false,signal='idle',until=0,boundaryAt=0,lastFrame='',ignore=null;
  let custom=null;
  try{custom=Pack.parse(db.getSetting(IMPORT,''));}catch{}
  if(pref.pack==='custom'&&!custom)pref.pack='pip';
  const pack=()=>{
    if(pref.pack==='custom')return custom;
    const data=Pack.validate(Builtins[pref.pack]);
    return pref.pack==='pip'?{...data,finish:'porcelain'}:data;
  };
  const dimensions=()=>({width:Math.round(Motion.WIDTH*SIZES[pref.size]),height:Math.round(Motion.HEIGHT*SIZES[pref.size])});
  const alive=w=>w&&!w.isDestroyed();
  const save=()=>{try{db.setSetting(SETTINGS,JSON.stringify(pref));}catch{}};
  function send(channel,value){if(ready&&alive(win)&&!win.webContents.isDestroyed())win.webContents.send(channel,value);}
  function selectDisplay(point){
    const displays=screen.getAllDisplays();
    const {width,height}=dimensions();
    const fit=d=>Motion.limits(d.workArea,width,height);
    const preferred=point?screen.getDisplayNearestPoint(point):displays.find(d=>d.id===pref.display)||screen.getPrimaryDisplay();
    return fit(preferred)?preferred:displays.find(fit)||null;
  }
  function position(point){
    const d=selectDisplay(point); if(!d)return false;
    display=d; const {width,height}=dimensions();
    motion=Motion.createMotion({area:d.workArea,width,height,ratio:pref.ratio,now:Date.now()});
    const p=motion.snapshot();if(!p)return false;
    if(alive(win))win.setBounds({x:p.x,y:p.y,width,height});
    return true;
  }
  function stopTimer(){if(timer)clearTimeout(timer);timer=null;}
  function stop(){
    stopTimer();dragging=false;lastFrame='';
    send('character:frame',{active:false,state:'idle',direction:1,gaze:0,label:'',reduced:true});
    if(alive(win))win.hide();
  }
  function ensure(){
    if(alive(win))return true;
    if(!position())return false;
    const p=motion.snapshot();
    ready=false;ignore=null;
    const w=new BrowserWindow({ ...dimensions(),x:p.x,y:p.y,show:false,frame:false,transparent:true,
      resizable:false,minimizable:false,maximizable:false,fullscreenable:false,skipTaskbar:true,
      hasShadow:false,alwaysOnTop:pref.float,backgroundColor:'#00000000',title:'CompanionDesk character',
      webPreferences:{preload:path.join(__dirname,'desktop-character-preload.js'),sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:true}});
    win=w;
    w.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    w.webContents.on('will-navigate', e=>e.preventDefault());
    try{w.setContentProtection(true);w.setVisibleOnAllWorkspaces(false,{visibleOnFullScreen:false});}catch{}
    w.on('closed',()=>{if(win===w){win=null;ready=false;wanted=false;stopTimer();}});
    w.webContents.on('render-process-gone',()=>{if(alive(w))w.destroy();});
    w.loadFile(file).catch(()=>{if(alive(w))w.destroy();});
    return true;
  }
  function setIgnored(value){
    if(!alive(win)||ignore===value)return;
    // Electron supports forwarding mouse movement on macOS and Windows.
    // On Linux toggling ignores the whole transparent surface; use polling.
    try{if(process.platform==='darwin'||process.platform==='win32')win.setIgnoreMouseEvents(value,{forward:true});else win.setIgnoreMouseEvents(value);ignore=value;}catch{}
  }
  const ownWindows=()=>[dashboard(),overlay.getWindow()].filter(w=>alive(w)&&w.isVisible()&&!w.isMinimized());
  function later(ms){stopTimer();if(wanted&&!disposed)timer=setTimeout(tick,ms);}
  function tick(){
    timer=null;
    if(!wanted||disposed||!ready||!alive(win))return;
    // Never inspect other applications or capture the screen. A focus mode
    // is also available for fullscreen applications we cannot detect.
    const windows=ownWindows();
    if(pref.focus||windows.some(w=>w.isFullScreen())){if(win.isVisible())stop();later(500);return;}
    if(!win.isVisible())win.showInactive();
    const now=Date.now(),cursor=screen.getCursorScreenPoint(),b=win.getBounds();
    if(dragging&&now-dragAt>1500){dragging=false;finishDrag();}
    const near=cursor.x>=b.x-12&&cursor.x<=b.x+b.width+12&&cursor.y>=b.y-12&&cursor.y<=b.y+b.height+12;
    const hit=cursor.x>=b.x+b.width*.08&&cursor.x<=b.x+b.width*.92&&cursor.y>=b.y+b.height*.03&&cursor.y<=b.y+b.height;
    setIgnored(!dragging&&!hit);
    let idleMs=0;try{idleMs=powerMonitor.getSystemIdleTime()*1000;}catch{}
    if(until&&now>=until){signal='idle';until=0;}
    const reduced=pref.reduced||reducedOS||pref.paused;
    let state=signal,direction=1;
    if(!dragging&&motion&&display){
      const old=motion.snapshot();
      let p=motion.step(now,{active:!reduced&&signal==='idle'&&!overlay.isVisible(),roam:pref.roam&&!perched,
        near,obstacles:windows.map(w=>w.getBounds()),idleMs,sleepAfter:pref.sleepAfter});
      if(perched){
        const dw=dashboard();
        const target=alive(dw)&&dw.isVisible()&&!dw.isMinimized()?Motion.perch(display.workArea,dw.getBounds(),b.width,b.height):null;
        if(target){p={...target,motion:'sit',direction:1};}else{perched=false;position();p=motion?.snapshot();}
      }
      if(p){direction=p.direction||old?.direction||1;if(state==='idle')state=p.motion;if(p.x!==b.x||p.y!==b.y)win.setPosition(p.x,p.y);}
    }else if(dragging)state='sit';
    const gaze=near?Math.max(-1,Math.min(1,(cursor.x-b.x-b.width/2)/(b.width/2))):0;
    const next={active:!reduced,state,direction,gaze:Math.round(gaze*4)/4,label:LABELS[signal]||'',reduced,
      ...(signal==='speaking'&&boundaryAt?{speechPulse:Math.max(0,1-(now-boundaryAt)/180)}:{})};
    const json=JSON.stringify(next);if(json!==lastFrame){send('character:frame',next);lastFrame=json;}
    later(dragging||['walk','run','jump','speaking'].includes(state)?35:near?65:160);
  }
  function show(){
    if(disposed)return {ok:false,error:'disposed'};
    pref.enabled=true;pref.focus=false;wanted=true;save();
    if(!ensure()){wanted=false;return {ok:false,error:'display_too_small'};}
    makeTray();if(ready){send('character:pack',pack());tick();}
    return {ok:true};
  }
  function hide(){wanted=false;signal='idle';until=0;stop();return {ok:true};}
  function disable(){hide();pref.enabled=false;pref.startup=false;save();if(alive(win))win.destroy();if(tray&&!tray.isDestroyed())tray.destroy();tray=null;}
  function choose(key){pref.pack=key;save();send('character:pack',pack());lastFrame='';}
  function resize(size){pref.size=size;save();if(alive(win)){if(!position())hide();else if(wanted&&ready)tick();}}
  async function importPack(){
    const result=await dialog.showOpenDialog({title:'Import character package',properties:['openFile'],filters:[{name:'Character JSON',extensions:['json']}]});
    if(result.canceled||!result.filePaths.length)return;
    try{
      const f=await fs.promises.open(result.filePaths[0],'r');
      let data;try{const stat=await f.stat();if(!stat.isFile()||stat.size>Pack.MAX_BYTES)throw Error('size');const b=Buffer.alloc(Pack.MAX_BYTES+1);const r=await f.read(b,0,b.length,0);data=Pack.parse(b.subarray(0,r.bytesRead).toString('utf8'));}finally{await f.close();}
      if(disposed)return;db.setSetting(IMPORT,JSON.stringify(data));custom=data;choose('custom');
    }catch{if(!disposed)dialog.showErrorBox('Character import failed','Choose a valid version 1 character JSON file under 128 KB.');}
  }
  function menu(){
    return Menu.buildFromTemplate([
      {label:wanted?'Hide character':'Show character',click:()=>wanted?hide():show()},
      {label:'Open conversation',click:()=>overlay.show()},
      {label:'Character',submenu:[
        ...Object.keys(Builtins).map(k=>({label:Builtins[k].name+(k==='byte'?' (2D preview)':''),type:'radio',checked:pref.pack===k,click:()=>choose(k)})),
        ...(custom?[{label:custom.name,type:'radio',checked:pref.pack==='custom',click:()=>choose('custom')}]:[]),
        {label:'Import character JSON…',click:()=>void importPack()}
      ]},
      {label:'Size',submenu:Object.keys(SIZES).map(k=>({label:k,type:'radio',checked:pref.size===k,click:()=>resize(k)}))},
      {label:'Roam desktop',type:'checkbox',checked:pref.roam,click:i=>{pref.roam=i.checked;perched=false;save();}},
      {label:'Jump',enabled:wanted&&!pref.focus&&!pref.reduced&&!pref.paused&&!reducedOS,click:()=>{perched=false;motion?.jump(Date.now());}},
      {label:'Rest at preferred position',click:()=>{perched=false;position();}},
      {label:'Sit on CompanionDesk window',enabled:alive(dashboard()),click:()=>{perched=true;}},
      {label:'Move to display',submenu:screen.getAllDisplays().map((d,i)=>({label:'Display '+(i+1),click:()=>{pref.display=d.id;perched=false;position({x:d.workArea.x+d.workArea.width/2,y:d.workArea.y+d.workArea.height/2});save();}}))},
      {label:'Inactivity before sleep',submenu:[60000,180000,300000].map(ms=>({label:ms/60000+' min',type:'radio',checked:pref.sleepAfter===ms,click:()=>{pref.sleepAfter=ms;save();}}))},
      {label:'Pause animation',type:'checkbox',checked:pref.paused,click:i=>{pref.paused=i.checked;save();}},
      {label:'Reduced motion',type:'checkbox',checked:pref.reduced,click:i=>{pref.reduced=i.checked;save();}},
      {label:'Always on top',type:'checkbox',checked:pref.float,click:i=>{pref.float=i.checked;save();if(alive(win))win.setAlwaysOnTop(pref.float,'floating');}},
      {label:'Focus mode (hide)',type:'checkbox',checked:pref.focus,click:i=>{pref.focus=i.checked;save();if(wanted&&ready)tick();}},
      {label:'Show when CompanionDesk starts',type:'checkbox',checked:pref.startup,click:i=>{pref.startup=i.checked;save();}},
      {type:'separator'},{label:'Disable desktop character',click:disable}
    ]);
  }
  function makeTray(){
    if(tray&&!tray.isDestroyed())return;
    try{
      const icon=nativeImage.createFromPath(iconPath).resize({width:18,height:18});
      if(icon.isEmpty())return;
      tray=new Tray(icon);tray.setToolTip('CompanionDesk character');
      tray.on('click',()=>tray.popUpContextMenu(menu()));
      tray.on('right-click',()=>tray.popUpContextMenu(menu()));
    }catch{tray=null;}
  }
  function finishDrag(){
    if(!alive(win))return;
    const b=win.getBounds();const d=selectDisplay({x:b.x+b.width/2,y:b.y+b.height/2});if(!d)return hide();
    const l=Motion.limits(d.workArea,b.width,b.height);
    pref.ratio=l.right===l.left?.5:Math.max(0,Math.min(1,(b.x-l.left)/(l.right-l.left)));
    pref.display=d.id;perched=false;save();position();
  }
  function fromWindow(e,w,url){
    return alive(w)&&e.sender===w.webContents&&e.senderFrame===w.webContents.mainFrame&&e.senderFrame.url===url;
  }
  function applySignal(state){
    if(state==='boundary'){if(signal==='speaking')boundaryAt=Date.now();return;}
    if(!STATES.has(state))return;
    if(state==='notification'&&['listening','thinking','working','speaking','awaiting_approval'].includes(signal))return;
    signal=state;boundaryAt=0;
    until=state==='idle'?0:['happy','error','notification','awaiting_approval'].includes(state)?Date.now()+4500:Date.now()+120000;
  }
  function handle(e,p){
    if(disposed||!p||typeof p.command!=='string')return {ok:false};
    const source=overlay.getWindow();
    if(fromWindow(e,source,pathToFileURL(path.join(__dirname,'..','renderer','overlay.html')).href)){
      if(p.command==='enable')return show();
      if(p.command==='signal'){applySignal(p.state);return {ok:true};}
      return {ok:false};
    }
    if(!fromWindow(e,win,pathToFileURL(file).href))return {ok:false,error:'forbidden'};
    if(p.command==='ready'){ready=true;reducedOS=p.reducedMotion===true;send('character:pack',pack());if(wanted)tick();return {ok:true};}
    if(!ready||!wanted)return {ok:false};
    switch(p.command){
      case 'ask': overlay.show();break;
      case 'menu': menu().popup({window:win});break;
      case 'hide': return hide();
      case 'reduceMotion': reducedOS=true;break;
      case 'normalMotion': reducedOS=false;break;
      case 'dragStart': dragging=true;dragAt=Date.now();perched=false;setIgnored(false);break;
      case 'drag':
        if(!dragging||!Number.isFinite(p.x)||!Number.isFinite(p.y))return {ok:false};
        {const c=screen.getCursorScreenPoint(),d=selectDisplay(c),b=win.getBounds();
          if(!d)return {ok:false};const l=Motion.limits(d.workArea,b.width,b.height);
          win.setPosition(Math.round(Math.max(l.left,Math.min(l.right,c.x-Math.max(0,Math.min(b.width,p.x))))),
            Math.round(Math.max(l.top,Math.min(l.floor,c.y-Math.max(0,Math.min(b.height,p.y))))));dragAt=Date.now();}
        break;
      case 'dragEnd': if(dragging){dragging=false;finishDrag();}break;
      default:return {ok:false};
    }
    return {ok:true};
  }
  function displayChanged(){if(alive(win)&&!position()){hide();}}
  for(const event of ['display-added','display-removed','display-metrics-changed'])screen.on(event,displayChanged);
  function restore(){if(pref.enabled){makeTray();if(pref.startup&&!pref.focus)show();}}
  function destroy(){disposed=true;stop();for(const event of ['display-added','display-removed','display-metrics-changed'])screen.removeListener(event,displayChanged);if(alive(win))win.destroy();if(tray&&!tray.isDestroyed())tray.destroy();}
  return {handle,restore,destroy,signal:applySignal};
}
module.exports={createDesktopCharacter,preferences};
