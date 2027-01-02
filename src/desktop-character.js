'use strict';

// An opt-in, separate, sandboxed native surface. The existing overlay remains
// the sole conversation and microphone UI; this surface consumes bounded states.
const { BrowserWindow, Menu, Tray, nativeImage, screen, powerMonitor } = require('electron');
const {createNarrator}=require('./character/narrator');
const {createGeometry}=require('./character/geometry');
const Cast = require('./cast-policy');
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
  return { hidden:v.hidden===true, pending:['daily','social'].includes(v.pending)?v.pending:'',
    pendingDate:typeof v.pendingDate==='string'?v.pendingDate:'',daily:Cast.time(v.daily),lastBrief:typeof v.lastBrief==='string'?v.lastBrief:'',social:v.social!==false, spoken:v.spoken===true, details:v.details===true, startup:v.startup===true, enabled:v.enabled===true, roam:v.roam===true, paused:v.paused===true,
    focus:v.focus===true, reduced:v.reduced===true, float:v.float!==false,
    pack:typeof v.pack==='string'&&(['custom',...Object.keys(Cast.styles),...Object.keys(Builtins)].includes(v.pack))?v.pack:'pip',
    size:Object.hasOwn(SIZES,v.size)?v.size:'medium',
    ratio:Number.isFinite(v.ratio)?Math.max(0,Math.min(1,v.ratio)):.84,
    display:Number.isInteger(v.display)?v.display:null,
    sleepAfter:[60000,180000,300000].includes(v.sleepAfter)?v.sleepAfter:180000 };
}
function createDesktopCharacter({db,overlay,dashboard,iconPath,push,settings,taskState,brief,day,openThread}){
  const stored=db.getSetting(SETTINGS,'');
  const pref=preferences(stored);
  const unavailable=require('./character/verify').invalidPacks();
  let fallback=unavailable.has(pref.pack);
  if(fallback){pref.pack='pip';db.setSetting(SETTINGS,JSON.stringify(pref));}
  if(!stored){try{const key=Legacy.loadCharacter(db)?.name?.toLowerCase();if(Object.hasOwn(Builtins,key))pref.pack=key;}catch{}}
  let win=null,tray=null,timer=null,ready=false,wanted=false,dragging=false,dragAt=0,disposed=false;
  let reducedOS=false,display=null,motion=null,perched=false,signal='idle',until=0,boundaryAt=0,wordMs=180,lastFrame='',ignore=null;
  let custom=null,mask=null;
  let home=false, firstDesktop=false, locked=false, badge=false, prompt='', lastStatus='', lastTask='', output=settings().voice_output_enabled===true;
  let mouth='',mouthAt=0;
  const narrator=createNarrator({
    onShape:value=>{
      if(signal!=='speaking')return;
      mouth=value;mouthAt=Date.now();
      if(inApp())notify();
      else if(wanted&&ready)tick();
    },
    onWord:duration=>applySignal('boundary',duration)
  });
  const geometry=createGeometry({onChange:sync});
  const social=Cast.socialClock(Date.now());
  const official=()=>Object.hasOwn(Cast.styles,pref.pack);
  function clearBadge(){
    badge=false;prompt='';pref.pending='';pref.pendingDate='';
  }
  function restoreBadge(){
    badge=official()&&pref.pendingDate===day()&&
      (pref.pending==='daily'?!!pref.daily:pref.pending==='social'&&pref.social);
    if(!badge)clearBadge();
  }
  restoreBadge();
  const inApp=()=>official() && home && !firstDesktop && !perched && !dragging &&
    alive(dashboard()) && dashboard().isFocused() && !dashboard().isMinimized() && !overlay.isVisible();
  function status(){
    return {ok:true,mouth:signal==='speaking'?mouth:'',nativeVoice:narrator.available()&&official(),fallback,canObserve:geometry.supported,geometry:geometry.enabled,geometryError:geometry.error,startup:pref.startup&&!pref.hidden,daily:pref.daily,lastBrief:pref.lastBrief,pack:pref.pack,enabled:pref.enabled,wanted,roam:pref.roam,focus:pref.focus,
      paused:pref.paused||pref.reduced,social:pref.social,spoken:pref.spoken,details:pref.details,
      owner:locked||pref.focus||geometry.value.fullscreen?'none':wanted&&!inApp()?'desktop':'dashboard',
      signal:taskState()||signal,badge,briefPending:badge&&pref.pending==='daily',output};
  }
  function notify(extra){
    const data=status(), key=JSON.stringify(data);
    if (key!==lastStatus||extra) {lastStatus=key;push({...data,...extra});}
  }
  function sync(){
    if(disposed)return;
    output=settings().voice_output_enabled===true;
    if(!output||pref.focus||locked)narrator.stop();
    if(wanted&&ready)tick();
    notify();
  }
  function checkIn(config){
    const now=Date.now(), today=day();
    const daily=Cast.briefingDue(pref.daily,pref.lastBrief,today,new Date(now));
    if(badge&&pref.pendingDate!==today){clearBadge();save();}
    if(badge&&(!daily||pref.pending==='daily'))return;
    const blocked=geometry.value.fullscreen||!official()||!wanted||locked||pref.focus||pref.paused||signal!=='idle'||
      taskState()||(!daily&&!pref.social)||overlay.isVisible()||powerMonitor.getSystemIdleTime()>150||
      ownWindows().some(w=>w.isFullScreen())||Cast.quiet(config,new Date(now));
    if(blocked||(!daily&&!social.due(now,false)))return;
    try{prompt=brief(pref.pack,daily);}catch{return;}
    if(!prompt)return;
    if(daily){
      pref.lastBrief=today;
      social.reset(now);
    }
    badge=true;pref.pending=daily?'daily':'social';pref.pendingDate=today;save();
    applySignal('notification');
    const speak=pref.spoken&&config.voice_output_enabled===true;
    notify(speak?{speak:pref.details?prompt:'Have a moment for a quick check-in?'}:null);
  }
  function openChat(){
    let greeting='';
    if(badge&&pref.pendingDate===day()){
      try{greeting=prompt||brief(pref.pack,pref.pending==='daily');}
      catch{greeting='The local brief is unavailable. You can still ask a question.';}
    }
    if(badge){clearBadge();save();}
    social.reset(Date.now());
    overlay.show({reset:!overlay.isVisible()});
    if(greeting)notify({greeting});else notify();
  }
  function lock(){narrator.stop();locked=true;prompt='';geometry.reset();sync();}
  function unlock(){locked=false;social.reset(Date.now());sync();}
  function focusChanged(){firstDesktop=false;sync();}
  function watchDashboard(w){
    for(const name of ['focus','blur','minimize','restore','hide','closed'])w.on(name,focusChanged);
  }
  powerMonitor.on('lock-screen',lock);
  powerMonitor.on('unlock-screen',unlock);
  powerMonitor.on('suspend',lock);
  powerMonitor.on('resume',unlock);

  if(dashboard())watchDashboard(dashboard());
  try{custom=Pack.parse(db.getSetting(IMPORT,''));}catch{}
  if(pref.pack==='custom'&&!custom)pref.pack='pip';
  const pack=()=>{
    if(official())return {sheet:pref.pack,clips:{}};
    if(pref.pack==='custom')return custom;
    const data=Pack.validate(Builtins[pref.pack]);
    return pref.pack==='pip'?{...data,finish:'porcelain'}:data;
  };
  const dimensions=()=>({width:Math.round(Motion.WIDTH*SIZES[pref.size]),height:Math.round(Motion.HEIGHT*SIZES[pref.size])});
  const alive=w=>w&&!w.isDestroyed();
  const save=()=>{db.setSetting(SETTINGS,JSON.stringify(pref));notify();};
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
    ready=false;ignore=null;mask=null;
    const w=new BrowserWindow({ ...dimensions(),x:p.x,y:p.y,show:false,frame:false,transparent:true,
      resizable:false,minimizable:false,maximizable:false,fullscreenable:false,skipTaskbar:true,
      hasShadow:false,alwaysOnTop:pref.float,backgroundColor:'#00000000',title:'CompanionDesk character',
      webPreferences:{preload:path.join(__dirname,'desktop-character-preload.js'),sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:true}});
    win=w;setIgnored(true);
    w.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    w.webContents.on('will-navigate', e=>e.preventDefault());
    try{w.setContentProtection(true);w.setVisibleOnAllWorkspaces(false,{visibleOnFullScreen:false});}catch{}
    w.on('closed',()=>{if(win===w){geometry.reset();win=null;ready=false;wanted=false;stopTimer();}});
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
    stopTimer();
    if(!wanted||disposed||!ready||!alive(win))return;
    // Opt-in geometry never leaves this process. Stop sampling in private states.
    const windows=ownWindows();
    const task=taskState();
    if(task!==lastTask){lastTask=task;notify();}
    const suppress=locked||inApp()||pref.focus||windows.some(w=>w.isFullScreen());
    if(suppress||pref.paused||overlay.isVisible())geometry.reset();
    else geometry.poll(Date.now());
    const external=geometry.value.bounds;
    if(suppress||geometry.value.fullscreen){if(win.isVisible())stop();notify();later(500);return;}
    if(!win.isVisible())win.showInactive();
    const now=Date.now(),cursor=screen.getCursorScreenPoint(),b=win.getBounds();
    if(dragging&&now-dragAt>1500){dragging=false;finishDrag();}
    const near=cursor.x>=b.x-12&&cursor.x<=b.x+b.width+12&&cursor.y>=b.y-12&&cursor.y<=b.y+b.height+12;
    const hit=near&&Cast.maskHit(mask,(cursor.x-b.x)/b.width,(cursor.y-b.y)/b.height);
    setIgnored(!dragging&&!hit);
    let idleMs=0;try{idleMs=powerMonitor.getSystemIdleTime()*1000;}catch{}
    expire(now);
    const reduced=pref.reduced||reducedOS||pref.paused;
    let state=task==='awaiting_approval'?task:signal==='idle'&&task?task:signal,direction=1;
    const activity=state;
    if(!dragging&&motion&&display){
      const old=motion.snapshot();
      let p=motion.step(now,{active:!reduced&&activity==='idle'&&!overlay.isVisible(),roam:pref.roam&&!perched,
        near,obstacles:windows.map(w=>w.getBounds()).concat(external?[external]:[]),idleMs,sleepAfter:pref.sleepAfter});
      if(perched){
        const dw=dashboard();
        const edge=perched==='external'?external:alive(dw)&&dw.isVisible()&&!dw.isMinimized()?dw.getBounds():null;
        const target=Motion.perch(display.workArea,edge,b.width,b.height);
        if(target){p={...target,motion:'sit',direction:1};}else{perched=false;position();p=motion?.snapshot();}
      }
      if(p){direction=p.direction||old?.direction||1;if(state==='idle')state=p.motion;if(p.x!==b.x||p.y!==b.y)win.setPosition(p.x,p.y);}
    }else if(dragging)state='sit';

    const gaze=near?Math.max(-1,Math.min(1,(cursor.x-b.x-b.width/2)/(b.width/2))):0;
    const gazeY=near?Math.max(-1,Math.min(1,(cursor.y-b.y-b.height*.4)/(b.height*.5))):0;
    const next={near,mouth:signal==='speaking'&&mouth?(now-mouthAt<240?mouth:'closed'):'',gazeY:Math.round(gazeY*4)/4,active:!reduced,state,direction,gaze:Math.round(gaze*4)/4,label:badge&&['notification','idle'].includes(activity)?'':LABELS[activity]||'',badge,reduced,
      ...(signal==='speaking'&&boundaryAt?{speechPulse:Cast.speechPulse(now-boundaryAt,wordMs)}:{})};
    const json=JSON.stringify(next);if(json!==lastFrame){send('character:frame',next);lastFrame=json;}
    later(dragging||['walk','run','jump','speaking'].includes(state)?35:near?65:160);
  }
  function show(){
    if(disposed)return {ok:false,error:'disposed'};
    firstDesktop=true;
    pref.hidden=false;pref.enabled=true;pref.focus=false;wanted=true;save();
    if(!ensure()){wanted=false;notify();return {ok:false,error:'display_too_small'};}
    makeTray();if(ready){send('character:pack',pack());tick();}
    return {ok:true};
  }
  function hide(){narrator.stop();geometry.enable(false);perched=false;wanted=false;pref.hidden=true;clearTimeout(expiry);signal='idle';until=0;prompt='';stop();save();return {ok:true};}
  function disable(){hide();pref.enabled=false;pref.startup=false;clearBadge();save();if(alive(win))win.destroy();if(tray&&!tray.isDestroyed())tray.destroy();tray=null;}
  function choose(key){narrator.stop();fallback=unavailable.has(key);pref.pack=fallback?'pip':key;mask=null;prompt='';restoreBadge();social.reset(Date.now());save();send('character:pack',pack());lastFrame='';sync();}
  function resize(size){pref.size=size;save();if(alive(win)){if(!position())hide();else if(wanted&&ready)tick();}}
  function menu(){
    return Menu.buildFromTemplate([
      {label:wanted?'Hide character':'Show character',click:()=>wanted?hide():show()},
      {label:'Open conversation',click:openChat},
      {label:'Character',submenu:[
        ...Object.keys(Cast.styles).map(k=>({enabled:!unavailable.has(k),label:k==='rin'?'Rin':'Kai',type:'radio',checked:pref.pack===k,click:()=>choose(k)})),
        ...Object.keys(Builtins).map(k=>({label:Builtins[k].name+(k==='byte'?' (2D preview)':''),type:'radio',checked:pref.pack===k,click:()=>choose(k)})),
        ...(custom?[{label:custom.name,type:'radio',checked:pref.pack==='custom',click:()=>choose('custom')}]:[]),

      ]},
      {label:'Size',submenu:Object.keys(SIZES).map(k=>({label:k,type:'radio',checked:pref.size===k,click:()=>resize(k)}))},
      {label:'Roam desktop',type:'checkbox',checked:pref.roam,click:i=>{pref.roam=i.checked;perched=false;save();}},
      {label:'Jump',enabled:wanted&&!pref.focus&&!pref.reduced&&!pref.paused&&!reducedOS,click:()=>{perched=false;motion?.jump(Date.now());}},
      {label:'Rest at preferred position',click:()=>{perched=false;position();}},
      ...(geometry.enabled?[{label:'Sit on focused window',enabled:!!Motion.perch(display?.workArea,geometry.value.bounds,dimensions().width,dimensions().height),click:()=>{perched='external';sync();}}]:[]),
      {label:'Sit on CompanionDesk window',enabled:alive(dashboard()),click:()=>{perched=true;}},
      {label:'Move to display',submenu:screen.getAllDisplays().map((d,i)=>({label:'Display '+(i+1),click:()=>{pref.display=d.id;perched=false;position({x:d.workArea.x+d.workArea.width/2,y:d.workArea.y+d.workArea.height/2});save();}}))},
      {label:'Inactivity before sleep',submenu:[60000,180000,300000].map(ms=>({label:ms/60000+' min',type:'radio',checked:pref.sleepAfter===ms,click:()=>{pref.sleepAfter=ms;save();}}))},
      {label:'Pause animation',type:'checkbox',checked:pref.paused,click:i=>{pref.paused=i.checked;save();}},
      {label:'Reduced motion',type:'checkbox',checked:pref.reduced,click:i=>{pref.reduced=i.checked;save();}},
      {label:'Always on top',type:'checkbox',checked:pref.float,click:i=>{pref.float=i.checked;save();if(alive(win))win.setAlwaysOnTop(pref.float,'floating');}},
      {label:'Focus mode (hide)',type:'checkbox',checked:pref.focus,click:i=>{pref.focus=i.checked;save();sync();}},
      {label:'Show when CompanionDesk starts',type:'checkbox',checked:pref.startup&&!pref.hidden,click:i=>{pref.startup=i.checked;if(i.checked)pref.hidden=false;save();}},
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
  let expiry;
  function expire(now){
    if(until&&now>=until&&!narrator.active){signal='idle';until=0;notify();}
  }
  function applySignal(state,durationMs){
    if(state==='boundary'){if(signal==='speaking'){boundaryAt=Date.now();wordMs=Number.isFinite(durationMs)?Math.min(540,Math.max(100,durationMs)):180;}return;}
    if(!STATES.has(state))return;
    if(state==='notification'&&['listening','thinking','working','speaking','awaiting_approval'].includes(signal))return;
    signal=state;mouth='';boundaryAt=0;clearTimeout(expiry);
    const duration=state==='idle'||state==='awaiting_approval'?0:['happy','error','notification'].includes(state)?2800:120000;
    until=duration?Date.now()+duration:0;
    if(duration)expiry=setTimeout(()=>expire(Date.now()),duration+1);
    notify();
  }
  function handle(e,p){
    if(disposed||!p||typeof p.command!=='string')return {ok:false};
    const source=overlay.getWindow();
    if(fromWindow(e,dashboard(),pathToFileURL(path.join(__dirname,'..','renderer','index.html')).href)){
      switch(p.command){
        case 'status':return status();
        case 'home':home=p.visible===true;sync();return status();
        case 'chat':openChat();return status();
        case 'select':
          if(!Object.hasOwn(Cast.styles,p.pack)&&!Object.hasOwn(Builtins,p.pack))return {ok:false};
          if(p.setup===true){
            pref.roam=true;pref.startup=true;pref.focus=false;
            choose(p.pack);return show();
          }
          choose(p.pack);return status();
        case 'enable':return show();
        case 'hide':return hide();
        case 'geometry':
          if(!geometry.supported||typeof p.value!=='boolean'||(p.value&&(!wanted||locked||pref.focus||pref.paused)))return {ok:false};
          geometry.enable(p.value);sync();return status();
        case 'daily':
          if(p.time!==''&&!Cast.time(p.time))return {ok:false};
          pref.daily=p.time;
          if(!p.time&&pref.pending==='daily')clearBadge();
          save();return status();
        case 'option':
          if(!['roam','focus','social','spoken','details','startup'].includes(p.key)||typeof p.value!=='boolean')return {ok:false};
          pref[p.key]=p.value;
          if(p.key==='startup'&&p.value)pref.hidden=false;
          if(!pref.social&&pref.pending==='social')clearBadge();
          save();sync();return status();
        default:return {ok:false};
      }
    }
    if(fromWindow(e,source,pathToFileURL(path.join(__dirname,'..','renderer','overlay.html')).href)){
      if(p.command==='status')return status();
      if(p.command==='stopRead'){narrator.stop();return {ok:true};}
      if(p.command==='read'){
        if(!overlay.isVisible()||!official()||p.pack!==pref.pack||locked||pref.focus||
           settings().voice_output_enabled!==true)return {ok:false,reason:'refused'};
        if(narrator.active)return {ok:false,reason:'busy'};
        const stop=()=>narrator.stop();
        source.once('hide',stop);source.once('closed',stop);source.webContents.once('render-process-gone',stop);
        return narrator.speak(p.text,pref.pack).finally(()=>{
          source.off('hide',stop);source.off('closed',stop);
          if(alive(source))source.webContents.off('render-process-gone',stop);
          if(signal==='speaking'&&!narrator.active)applySignal('idle');
        });
      }
      if(p.command==='expand')return {ok:openThread(p.thread)};
      if(p.command==='enable')return show();
      if(p.command==='signal'&&p.state!=='awaiting_approval'){applySignal(p.state,p.duration);return {ok:true};}
      return {ok:false};
    }
    if(!fromWindow(e,win,pathToFileURL(file).href))return {ok:false,error:'forbidden'};
    if(p.command==='ready'){ready=true;reducedOS=p.reducedMotion===true;send('character:pack',pack());if(wanted)tick();return {ok:true};}
    if(!ready||!wanted)return {ok:false};
    switch(p.command){
      case 'mask':
        if(!(p.bits instanceof Uint8Array)||p.bits.length!==1392)return {ok:false};
        mask=p.bits;break;
      case 'ask': openChat();break;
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
  function restore(){if(pref.enabled){makeTray();if(pref.startup&&!pref.hidden&&!pref.focus)show();}}
  function destroy(){narrator.stop();geometry.enable(false);disposed=true;clearTimeout(expiry);
    powerMonitor.off('lock-screen',lock);powerMonitor.off('unlock-screen',unlock);
    powerMonitor.off('suspend',lock);powerMonitor.off('resume',unlock);stop();for(const event of ['display-added','display-removed','display-metrics-changed'])screen.removeListener(event,displayChanged);if(alive(win))win.destroy();if(tray&&!tray.isDestroyed())tray.destroy();}
  return {handle,restore,destroy,signal:applySignal,sync,watchDashboard,checkIn};
}
module.exports={createDesktopCharacter,preferences};
