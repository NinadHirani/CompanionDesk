'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {packs,art}=require('../../renderer/cast');
function invalidPacks(read=fs.readFileSync){
  const invalid=new Set();
  for(const [id,meta] of Object.entries(packs)){
    try{
      const bytes=read(path.join(__dirname,'../../renderer/cast',id+'.webp'));
      if(meta.version!==1||meta.renderer!=='atlas'||!meta.license||art[id]?.length!==12||
         createHash('sha256').update(bytes).digest('hex')!==meta.digest)invalid.add(id);
    }catch{invalid.add(id);}
  }
  return invalid;
}
module.exports={invalidPacks};
