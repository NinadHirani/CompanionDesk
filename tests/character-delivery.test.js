'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const screen=Object.assign(new EventEmitter(),{
  getAllDisplays:()=>[{id:1,workArea:{x:0,y:0,width:1024,height:768}}],
  getPrimaryDisplay:()=>screen.getAllDisplays()[0]
});
const powerMonitor=Object.assign(new EventEmitter(),{getSystemIdleTime:()=>0});
class FakeWindow extends EventEmitter{
  constructor(){
    super();this.webContents=Object.assign(new EventEmitter(),{setWindowOpenHandler(){}});
  }
  loadFile(){return Promise.resolve();}
  isDestroyed(){return false;}
  hide(){}
  destroy(){this.emit('closed');}
}
const electron=require.resolve('electron');
const saved=require.cache[electron];
require.cache[electron]={loaded:true,exports:{BrowserWindow:FakeWindow,powerMonitor,screen}};
const {createDesktopCharacter}=require('../src/desktop-character');
if(saved)require.cache[electron]=saved;
else delete require.cache[electron];

function profile(){
  const values=new Map([['desktop_character_v2',JSON.stringify({pack:'rin',enabled:true,startup:true,daily:'00:00'})]]);
  const db={getSetting:(key,fallback)=>values.get(key)||fallback,setSetting:(key,value)=>values.set(key,value)};
  const events=[];
  const frame={url:pathToFileURL(path.resolve(__dirname,'../renderer/index.html')).href};
  const parent=Object.assign(new EventEmitter(),{isVisible:()=>false,isDestroyed:()=>false,webContents:{mainFrame:frame}});
  const context={db,day:()=> '2027-01-02',overlay:{getWindow:()=>null,isVisible:()=>false,show(){}},
    settings:()=>({}),taskState:()=>'',dashboard:()=>parent,push:e=>events.push(e),brief:()=> 'private brief'};
  function start(){
    const host=createDesktopCharacter({...context,taskState:()=>context.taskState(),brief:()=>context.brief()});
    host.restore();
    const call=(command,opts={})=>host.handle({sender:parent.webContents,senderFrame:frame},{command,...opts});
    return {host,call};
  }
  return {start,events,values,context};
}

const config={proactive_quiet_enabled:false};
test('daily badge respects lock, focus and quiet hours, survives restart, and opens once without autoplay',()=>{
  const {start,events,values}=profile();
  const first=start();
  try{
    const {host,call}=first;
    powerMonitor.emit('lock-screen');host.checkIn(config);
    powerMonitor.emit('unlock-screen');
    call('option',{key:'focus',value:true});host.checkIn(config);
    call('option',{key:'focus',value:false});
    host.checkIn({proactive_quiet_start:'00:00',proactive_quiet_end:'00:00'});
    assert.equal(call('status').badge,false);
    host.checkIn(config);assert.equal(call('status').badge,true);
    assert.ok(events.every(e=>!e.speak&&!e.greeting));
    assert.doesNotMatch(values.get('desktop_character_v2'),/private brief/);
  }finally{first.host.destroy();}
  const {host,call}=start();
  try{
    assert.equal(call('status').badge,true);
    call('select',{pack:'kai'});call('chat');call('chat');host.checkIn(config);
    assert.equal(call('status').badge,false);
    assert.equal(events.filter(e=>e.greeting==='private brief').length,1);
  }finally{host.destroy();}
  assert.equal(powerMonitor.listenerCount('lock-screen'),0);
  assert.equal(screen.listenerCount('display-added'),0);
});
test('failed source leaves a brief retryable and spoken opt-in conceals details',()=>{
  const {start,events,context}=profile();
  const {host,call}=start();
  try{
    call('option',{key:'spoken',value:true});
    context.taskState=()=> 'awaiting_approval';
    const settings={...config,voice_output_enabled:true};
    host.checkIn(settings);assert.equal(call('status').badge,false);
    context.taskState=()=>'';context.brief=()=>{throw Error('offline');};
    host.checkIn(settings);assert.equal(call('status').lastBrief,'');
    context.brief=()=> 'confidential';
    host.checkIn(settings);host.checkIn(settings);
    assert.deepEqual(events.filter(e=>e.speak).map(e=>e.speak),['Have a moment for a quick check-in?']);
  }finally{host.destroy();}
});
