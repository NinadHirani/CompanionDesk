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
  const sha='74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db';
  // Only the throwaway staging UID can read this copy. Never touch a real device.
  adb('push',process.env.RUNNER_TEMP+'/phone.gguf','/data/local/tmp/phone.gguf');
  adb('shell','run-as',pkg,'mkdir','-p','no_backup');
  adb('shell','cat /data/local/tmp/phone.gguf | run-as '+pkg+' sh -c "cat > no_backup/qwen-'+sha+'.gguf"');
  adb('shell','rm','/data/local/tmp/phone.gguf');
  adb('shell','svc','wifi','disable');adb('shell','svc','data','disable');
  adb('shell','am','start','-W','-n',activity);
  client=await attach();
  const visibleAsk="document.title === 'CompanionDesk' && !!window.companiondesk && !document.querySelector('#view-ask').hidden && document.querySelector('#ask-input').getBoundingClientRect().height > 0";
  await until(()=>client.evaluate(visibleAsk),'mobile Ask screen did not render');
  const run=expression=>client.evaluate(expression);
  assert.equal(await run("typeof window.Phone"),"object","native bridge did not start");
  assert.equal(await run("Phone.model.status().then(s=>s.ready)"),true,"offline model not loaded");
  assert.equal(await run("Phone.controls.state().then(s=>s.floating)"),false);
  assert.equal(await run("document.getElementById('phone-speak').checked"),false);
  assert.equal(await run("window.companiondesk.memory_add({text:'Prefer indigo windows',section:'Preferences'}).then(r=>r.ok)"),true);
  await run("document.querySelector('.cast-gallery [data-pack=kai]').click()");
  assert.equal(await run("Phone.selected()"),"kai");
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
  assert.equal(await run("Phone.selected()"),"kai");
  await run("document.querySelector('.cast-gallery [data-pack=rin]').click()");
  assert.equal(await run("window.companiondesk.memory_list().then(r=>r.items.some(i=>i.text==='Prefer indigo windows'))"),true);
  await run("document.querySelector('[data-view=ask]').click()");
  await run(`(()=>{
    window.parts=0; window.companiondesk.on('ai:token',()=>window.parts++);
    window.reply=null;
    window.companiondesk.ai_ask({prompt:'What is the capital of France? Answer with just the city.',request_id:'check'}).then(r=>window.reply=r);
  })()`);
  const reply=await until(()=>run('window.reply'),'local generation timeout',180000);
  console.log('Offline answer',JSON.stringify(reply).slice(0,180));
  assert.equal(reply.ok,true); assert.match(reply.answer,/Paris/i); assert.ok(await run("window.parts > 0"));
  console.log('PASS CPU inference and streamed tokens without network');
  await run(`(()=>{window.reply=null;window.companiondesk.ai_ask({prompt:'List the numbers from one to one hundred',request_id:'stop'}).then(r=>window.reply=r)})()`);
  await until(()=>run("Phone.model.status().then(s=>s.busy)"),'inference never started');
  await run("window.companiondesk.ai_cancel({request_id:'stop'})");
  assert.equal((await until(()=>run('window.reply'),'cancel did not settle')).error,'canceled');
  console.log('PASS interrupted reply');
  await run("Phone.model.remove()");
  assert.equal(await run("Phone.model.status().then(s=>s.ready)"),false);
  assert.equal(await run("Phone.controls.floating({pack:'rin',enabled:true}).then(()=>false,()=>true)"),true);
  adb('shell','appops','set',pkg,'SYSTEM_ALERT_WINDOW','allow');
  adb('shell','pm','grant',pkg,'android.permission.POST_NOTIFICATIONS');
  await run("Phone.controls.floating({pack:'rin',enabled:true})");
  await until(()=>run("Phone.controls.state().then(s=>s.floating)"),'service not started');
  adb('shell','input','keyevent','KEYCODE_HOME');
  const floating=()=>adb('shell','dumpsys','window','windows').includes('CompanionDesk character');
  await until(floating,'overlay not found');
  adb('shell','am','start','-W','-n',activity);
  await until(()=>!floating(),'duplicate overlay when in app');
  await run("Phone.controls.floating({enabled:false})");
  await until(()=>run("Phone.controls.state().then(s=>!s.floating)"),'service not stopped');
  console.log('PASS overlay denied by default, granted, shown, hidden in app and stopped');
}catch(e){
  if(client){try{console.error('Synthetic screen diagnostics:',await client.evaluate("JSON.stringify({title:document.title,visibleViews:[...document.querySelectorAll('.view:not([hidden])')].map(x=>x.id),status:document.querySelector('#dl-msg')?.textContent,bridge:typeof window.companiondesk})"));}catch{}}
  throw e;
}finally{client?.close();}
