// Test the real debug WebView in a disposable emulator. ADB forwarding is
// loopback-only, and only the isolated staging package can be installed.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
const pkg='app.companiondesk.assistant.staging';
const activity=pkg+'/app.companiondesk.assistant.MainActivity';
const shell=(...args)=>execFileSync('adb',args,{encoding:'utf8',timeout:180000}).trim();
const devices=shell('devices').split('\n').slice(1).filter(line=>/\sdevice$/.test(line)).map(line=>line.split(/\s/)[0]);
assert.equal(devices.length,1,'Exactly one disposable emulator required');
assert.ok(devices[0].startsWith('emulator-'),'Physical phones are not allowed in this test');
const adb=(...args)=>shell('-s',devices[0],...args);
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label,timeout=90000){
  const end=Date.now()+timeout;let last;
  while(Date.now()<end){
    try{const value=await fn();if(value)return value;}catch(error){last=error.message;}
    await pause(750);
  }
  throw Error(label+(last?': '+last:''));
}
async function attach(){
  const pid=await until(()=>adb('shell','pidof',pkg).split(' ')[0],'staging process not found');
  assert.match(pid,/^\d+$/);
  const port=adb('forward','tcp:0','localabstract:webview_devtools_remote_'+pid);
  assert.match(port,/^\d+$/);
  let socket;
  try{
    const target=await until(async()=>{
      const res=await fetch('http://127.0.0.1:'+port+'/json/list',{signal:AbortSignal.timeout(1500)});
      const targets=await res.json();
      return targets.find(t=>t.type==='page' && t.webSocketDebuggerUrl);
    },'debug WebView target unavailable');
    const address=new URL(target.webSocketDebuggerUrl);address.hostname='127.0.0.1';address.port=port;
    socket=new WebSocket(address);
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('WebView socket open timeout')),10000);
      socket.addEventListener('open',()=>{clearTimeout(timer);resolve();},{once:true});
      socket.addEventListener('error',()=>{clearTimeout(timer);reject(Error('WebView socket failed'));},{once:true});
    });
    let id=0;
    const send=(method,params={})=>new Promise((resolve,reject)=>{
      const requestId=++id;
      const onMessage=event=>{const data=JSON.parse(event.data);if(data.id!==requestId)return;
        clearTimeout(timer);socket.removeEventListener('message',onMessage);
        data.error?reject(Error(data.error.message)):resolve(data.result);};
      const timer=setTimeout(()=>{socket.removeEventListener('message',onMessage);reject(Error(method+' timeout'));},10000);
      socket.addEventListener('message',onMessage);socket.send(JSON.stringify({id:requestId,method,params}));
    });
    const evaluate=async expression=>{
      const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
      if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);
      return r.result.value;
    };
    return {evaluate,close(){socket.close();adb('forward','--remove','tcp:'+port);}};
  }catch(e){socket?.close();adb('forward','--remove','tcp:'+port);throw e;}
}
let client;
try{
  adb('install',process.argv[2]);
  adb('shell','svc','wifi','disable');adb('shell','svc','data','disable');
  adb('shell','am','start','-W','-n',activity);
  client=await attach();
  const visibleAsk="document.title === 'CompanionDesk' && !!window.companiondesk && !document.querySelector('#view-ask').hidden && document.querySelector('#ask-input').getBoundingClientRect().height > 0";
  await until(()=>client.evaluate(visibleAsk),'mobile Ask screen did not render');
  console.log('PASS real Android WebView opened the offline Ask screen; desktop-only onboarding is skipped');
  await client.evaluate("document.querySelector('[data-view=today]').click()");
  await until(()=>client.evaluate("!document.querySelector('#view-today').hidden && document.querySelector('#dl-title').getBoundingClientRect().height > 0"),'Today view did not appear');
  await client.evaluate("(()=>{const d=new Date();d.setDate(d.getDate()+1);const iso=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');const name=document.querySelector('#dl-title');const date=document.querySelector('#dl-date');name.value='Synthetic Android deadline';date.value=iso;name.dispatchEvent(new Event('input',{bubbles:true}));date.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('#dl-add').click();return true})()");
  await until(()=>client.evaluate("document.querySelector('#dl-msg').textContent === 'Added.' && document.querySelector('#due-list').textContent.includes('Synthetic Android deadline')"),'synthetic task did not persist in Today view');
  console.log('PASS created a synthetic local deadline with network disabled');
  client.close();client=null;
  adb('shell','am','force-stop',pkg);adb('shell','am','start','-W','-n',activity);
  client=await attach();
  await until(()=>client.evaluate(visibleAsk),'Ask did not render after relaunch');
  await client.evaluate("document.querySelector('[data-view=today]').click()");
  await until(()=>client.evaluate("document.querySelector('#due-list').textContent.includes('Synthetic Android deadline')"),'deadline not recovered after restart');
  console.log('PASS synthetic deadline survived Android force-stop and relaunch');
}catch(e){
  if(client){try{console.error('Synthetic screen diagnostics:',await client.evaluate("JSON.stringify({title:document.title,visibleViews:[...document.querySelectorAll('.view:not([hidden])')].map(x=>x.id),status:document.querySelector('#dl-msg')?.textContent,bridge:typeof window.companiondesk})"));}catch{}}
  throw e;
}finally{client?.close();}
