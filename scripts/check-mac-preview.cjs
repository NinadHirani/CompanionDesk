'use strict';
// Only operate on an ephemeral runner, never an existing personal profile.
const assert=require('node:assert/strict');
const { _electron }=require('playwright-core');
const os=require('node:os');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function check(){
  assert.ok(process.env.GITHUB_ACTIONS==='true'&&process.platform==='darwin');
  const start=Date.now();
  const app=await _electron.launch({executablePath:process.argv[2],args:['--staging'],timeout:60000});
  try{
    const errors=[];
    const get=async name=>{
      for(let n=0;n<240;n++){
        const page=app.windows().find(p=>p.url().endsWith('/'+name+'.html'));
        if(page){page.on('pageerror',e=>errors.push(e.message));return page;}
        await sleep(100);
      }
      throw Error('Missing '+name);
    };
    const page=await get('index');
    await page.waitForSelector('#cd-setup-gate',{timeout:30000});
    console.log('SETUP_MS',Date.now()-start,os.arch(),os.cpus()[0].model,Math.round(os.totalmem()/1048576));
    // This runner does not install a user model or access any recording device.
    await page.evaluate(()=>window.UI.setupGate.closeGate());
    await page.click('.cast-initial [data-pack=kai]');
    await page.click('#ob-finish');await page.click('#ob-finish');
    const avatar=await get('desktop-character');
    await avatar.waitForSelector('#rig');
    await avatar.waitForFunction(()=>window.CompanionBones&&document.getElementById('rig').getContext('2d').getImageData(0,0,100,150).data.some(v=>v>0));
    console.log('CHARACTER_MS',Date.now()-start);
    const call=(command,p={})=>page.evaluate(p=>window.companiondesk.character_desktop(p),{command,...p});
    const status=await call('status');
    assert.equal(status.pack,'kai');assert.equal(status.output,false);assert.equal(status.geometry,false);
    await call('option',{key:'roam',value:false});
    if(await page.isVisible('#scene-toggle'))await page.click('#scene-toggle');
    const sample=()=>app.evaluate(({app,BrowserWindow})=>{
      const metrics=app.getAppMetrics();
      return {
        windows:BrowserWindow.getAllWindows().length,processes:metrics.length,
        cpu:Math.round(metrics.reduce((s,m)=>s+m.cpu.percentCPUUsage,0)*100)/100,
        workingSetMiB:Math.round(metrics.reduce((s,m)=>s+m.memory.workingSetSize,0)/1024),
        gpuProcessMiB:Math.round((metrics.find(m=>m.type==='GPU')?.memory.workingSetSize||0)/1024),
        gpu:app.getGPUFeatureStatus().gpu_compositing
      };
    });
    for(const mode of ['idle','focus','hidden']){
      if(mode==='focus')await call('option',{key:'focus',value:true});
      if(mode==='hidden')await call('hide');
      await sleep(2500);await sample();
      for(let i=0;i<4;i++){await sleep(1500);console.log('MEASURE',mode,JSON.stringify(await sample()));}
    }
    assert.deepEqual(errors,[]);
  }finally{await app.close();}
}
check().catch(e=>{console.error(e);process.exitCode=1;});
