'use strict';
const path=require('node:path');
const {spawn}=require('node:child_process');
const helper=path.join(__dirname,'../../helpers/macos/character-speech')
  .replace(/app\.asar([/\\])/,'app.asar.unpacked$1');
const shapes=new Set(['closed','narrow','wide','teeth','round','open']);

// The animation channel never carries utterance text. Only a visible, trusted
// overlay may request readout. It sends plain text privately via stdin.
function createNarrator({launch=spawn,platform=process.platform,onShape,onWord}){
  let active=null,unsupported=false;
  function available(){return platform==='darwin'&&!unsupported;}
  function stop(){active?.finish('stopped');}
  function speak(text,pack){
    if(active||!['rin','kai'].includes(pack)||typeof text!=='string'||!text.trim()||text.length>4000)
      return Promise.resolve({ok:false,reason:'refused'});
    if(!available())return Promise.resolve({ok:false,reason:'unavailable'});
    return new Promise(resolve=>{
      let child;
      try{child=launch(helper,[],{stdio:['pipe','pipe','ignore']});}
      catch{resolve({ok:false,reason:'unavailable'});return;}
      let started=false,pending='',timer,complete=false;
      const session={finish(reason){
        if(active!==session)return;
        active=null;clearTimeout(timer);
        if(reason!=='done'&&child.exitCode==null)child.kill();
        resolve({ok:reason==='done',reason});
      }};
      active=session;
      function fail(){session.finish(started?'failed':'unavailable');}
      function line(value){
        if(value==='start'){started=true;clearTimeout(timer);timer=setTimeout(fail,300000);}
        else if(value==='unavailable'&&!started){unsupported=true;fail();}
        else if(value==='done'&&started)complete=true;
        else if(started&&shapes.has(value))onShape(value);
        else if(started&&/^word [0-9]{1,2}$/.test(value))onWord(Math.min(540,65+40*Number(value.slice(5))));
        else session.finish('failed');
      }
      timer=setTimeout(fail,7000);
      child.on('error',fail);child.stdin.on('error',fail);child.stdout.on('error',fail);
      child.on('close',code=>{
        if(complete&&code===0)session.finish('done');
        else fail();
      });
      child.stdout.setEncoding('utf8');
      child.stdout.on('data',chunk=>{
        if(active!==session)return;
        pending+=chunk;
        const lines=pending.split('\n');pending=lines.pop();
        if(pending.length>32||lines.length>512)return session.finish('failed');
        for(const item of lines)if(active===session)line(item);
      });
      child.stdin.end(JSON.stringify({text,pack}));
    });
  }
  return {stop,speak,available,get active(){return !!active;}};
}
module.exports={createNarrator};
