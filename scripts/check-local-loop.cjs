'use strict';
// Explicit integration check. Reads a synthetic raw speech sample only. Uses
// in-memory SQLite and a temporary profile, with no connector or cloud key.
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const assert=require('node:assert/strict');
const voice=require('../src/voice');
const {createAi}=require('../src/ai');
const personal=require('../src/personal');
const history=require('../src/chat-history');
const LocalDb=require('../src/db');

async function verify(file,model){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cd-voice-loop-'));
  try{
    const pcm=fs.readFileSync(file);
    const started=Date.now();
    const result=await voice.transcribe({pcm},{run:async options=>{
      console.log('Local Whisper backend',options.cpuOnly?'CPU fallback':'default');
      try{return await require('../src/whisper').transcribe(options);}
      catch(error){
        console.error('Whisper process exited',error.code,error.signal,error.killed,Date.now()-started,'ms');
        throw error;
      }
    }});
    assert.equal(result.ok,true,result.error);
    assert.match(result.text,/capital|france/i);
    console.log('Whisper transcribed the synthetic test question',result.text);
    const db=await LocalDb.open();
    const ai=createAi({ollamaUrl:'http://127.0.0.1:11434',localModel:model,cloudEnabled:false});
    const context={db,ai,meFile:path.join(dir,'me.md')};
    const conversation_id=history.createConversation(db,{now:new Date().toISOString()}).conversation.id;
    const fact={section:'Constraints',text:'Prefer short answers'};
    personal.addMemory(context,fact);
    for(const pack of ['rin','kai']){
      db.setSetting('desktop_character_v2',JSON.stringify({pack}));
      const prompt=pack==='rin'?result.text:'What country is that city in? Answer briefly.';
      let chunks=0;
      const answer=await personal.ask(context,{conversation_id,prompt},new Date().toISOString().slice(0,10),{
        model,onToken:()=>{chunks++;},
      });
      assert.ok(answer.ok,answer.error);assert.ok(answer.saved);assert.ok(chunks>0);
      console.log(pack,model,chunks,'stream chunks',answer.answer.slice(0,200));
      if(pack==='rin')assert.match(answer.answer,/Paris/i);
    }
    assert.equal(history.getMessages(db,conversation_id).messages.length,4);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
verify(process.argv[2],process.argv[3]||'qwen2.5:0.5b').catch(error=>{console.error(error);process.exitCode=1;});
