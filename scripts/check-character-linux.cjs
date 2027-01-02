'use strict';
if(process.platform!=="linux")throw Error("This isolated profile harness targets Linux only.");
// Integration harness. Isolated test profile, loopback Ollama protocol fixture, no inference.
const {_electron}=require('playwright');
const path=require('node:path'),assert=require('node:assert/strict'),fs=require('node:fs');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const requests=[];
let slow=false;
const server=require('node:http').createServer(async(req,res)=>{
 let data='';for await(const chunk of req)data+=chunk;
 if(req.url==='/api/chat'){
   requests.push(JSON.parse(data));
   const line=(content,done=false)=>JSON.stringify({message:{role:'assistant',content},done})+'\n';
   res.write(line('Fixture '));
   await sleep(slow?2400:120);
   return res.end(line('reply '+requests.length,true));
 }
 res.end(JSON.stringify({version:'0.12.0',models:[{name:'llama3.2:latest'},{name:'gemma3:4b'}],capabilities:['completion','vision']}));
});
(async()=>{
 const root=process.cwd(),folder=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'cast-test-'));
 const oldFact={section:'Constraints',text:'Prefer indigo windows'};
 const newFact={section:'Constraints',text:'Prefer silver windows'};
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 for(const restart of [false,true]){
 const app=await _electron.launch({cwd:root,executablePath:require('electron'),args:[root,'--staging','--no-sandbox','--ozone-platform=headless','--ozone-override-screen-size=1600,1000','--enable-unsafe-swiftshader','--use-angle=swiftshader'],env:{...process.env,OLLAMA_URL:'http://127.0.0.1:'+server.address().port,XDG_CONFIG_HOME:folder,XDG_CACHE_HOME:folder+'/cache'},timeout:50000});
 try{
 const errors=[];
 const get=async name=>{for(let i=0;i<200;i++){const w=app.windows().find(w=>w.url().endsWith('/'+name+'.html'));if(w){w.on('pageerror',e=>errors.push(e.message));w.setDefaultTimeout(12000);return w}await sleep(125)}throw Error(name)};
 const page=await get('index');
 await page.waitForFunction(()=>window.companiondesk?.character_desktop!==undefined);
 const call=(method,arg)=>page.evaluate(([m,p])=>window.companiondesk[m](p),[method,arg]);
 const cast=(command,fields={})=>call('character_desktop',{command,...fields});
 const mem=async()=>JSON.stringify((await call('memory_list')).items);
 await page.waitForFunction(()=>!!window.UI?.setupGate);
 if(restart){
   const status=await cast('status');console.log('restart',status);
   assert.equal(status.pack,'kai');assert.equal(status.wanted,false);assert.equal(status.startup,false);
   await cast('select',{pack:'rin'});
   assert.ok((await mem()).includes(newFact.text));assert.ok(!(await mem()).includes(oldFact.text));
   await call('memory_forget',newFact);await cast('select',{pack:'kai'});
   assert.ok(!(await mem()).includes(newFact.text));
   assert.deepEqual(errors,[]);console.log('RESTART PASS');continue;
 }
 await page.waitForSelector('.cast-initial [data-pack=rin]');
 await sleep(700);
 if(await page.isVisible('#cd-setup-gate'))await page.evaluate(()=>window.UI.setupGate.closeGate());
 await page.click('.cast-initial [data-pack=rin]');await page.click('#ob-finish');await page.click('#ob-finish');
 const c=await get('desktop-character');
 await c.waitForSelector('#rig');await sleep(400);
 assert.equal((await cast('status')).output,false);
 assert.equal(await c.evaluate(async()=>(await window.desktopCharacter.command('mask',{bits:new Uint8Array(1)})).ok),false);
 assert.equal(await c.evaluate(async()=>(await window.desktopCharacter.command('mask',{bits:new Uint8Array(1392)})).ok),true);
 await cast('select',{pack:'rin'});
 assert.ok((await call('memory_add',oldFact)).ok);
 await cast('chat');const o=await get('overlay');
 await o.check('#ov-keep');
 async function ask(question){
   await o.fill('#ov-input',question);await o.press('#ov-input','Enter');
   await o.waitForFunction(()=>!document.querySelector('#ov-input').disabled);
   console.log('answer',await o.innerText('#ov-answer'),await o.innerText('#ov-hint'));
   assert.match(await o.innerText('#ov-answer'),/Fixture reply/);
 }
 await ask('first test');await cast('select',{pack:'kai'});
 await ask('second test');
 assert.ok(JSON.stringify(requests.at(-1)).includes('Fixture reply 1'));
 assert.ok(JSON.stringify(requests.at(-1)).includes(oldFact.text));
 await call('memory_forget',oldFact);await call('memory_add',newFact);
 await o.click('#ov-expand');
 await page.waitForFunction(()=>!!document.getElementById('ask-conv').value);
 await page.waitForFunction(()=>document.body.innerText.includes('Fixture reply 2'));
 console.log('THREAD PASS');
 await cast('chat');await o.waitForFunction(()=>!document.querySelector('#ov-keep').checked);
 slow=true;await o.fill('#ov-input','stop this');await o.press('#ov-input','Enter');
 await o.waitForFunction(()=>document.querySelector('#ov-answer').textContent.includes('Fixture'));
 await o.click('#ov-stop');await o.click('#ov-close');await cast('chat');
 await sleep(2650);assert.equal(await o.innerText('#ov-answer'),'');await o.click('#ov-close');
 console.log('CANCEL PASS');
 const metrics=()=>app.evaluate(({BrowserWindow,app,ipcMain,powerMonitor})=>({
   windows:BrowserWindow.getAllWindows().length,locks:powerMonitor.listenerCount('lock-screen'),
   ipc:ipcMain.eventNames().length,processes:app.getAppMetrics().length,
   rssMiB:Math.round(app.getAppMetrics().reduce((sum,m)=>sum+m.memory.workingSetSize,0)/1024)
 }));
 const before=await metrics();console.log('before',before);
 await page.evaluate(async()=>{
   const api=window.companiondesk;
   for(let i=0;i<100;i++){
    for(const op of [{command:'select',pack:i%2?'kai':'rin'},{command:'hide'},{command:'enable'}]){
     if(!(await api.character_desktop(op)).ok)throw Error('cycle '+i);
    }
    await api.overlay_show();await api.overlay_hide();
    await new Promise(r=>setTimeout(r,18));
   }
 });
 await sleep(1600);const after=await metrics();console.log('after 100',after);
 for(const key of ['windows','locks','ipc'])assert.equal(before[key],after[key]);
 assert.equal(requests.length,3);assert.deepEqual(errors,[]);
 await cast('hide');console.log('100 CYCLES PASS');
 } finally{await app.close()}
 }
 fs.rmSync(folder,{recursive:true,force:true});
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>server.close());
