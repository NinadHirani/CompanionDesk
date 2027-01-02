'use strict';
const {execFileSync}=require('node:child_process');
const fs=require('node:fs');
const path=require('node:path');
module.exports=function buildGeometry(){
  if(process.platform!=='darwin')return;
  const dir=path.resolve(__dirname,'../helpers/macos');
  const source=path.join(dir,'WindowGeometry.swift');
  const dest=path.join(dir,'window-geometry');
  if(fs.existsSync(dest)&&fs.statSync(dest).mtimeMs>=fs.statSync(source).mtimeMs)return;
  const temp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'cd-geometry-'));
  try{
    const parts=['arm64','x86_64'].map(arch=>{
      const out=path.join(temp,arch);
      execFileSync('xcrun',['swiftc','-O','-target',arch+'-apple-macosx12.0',source,'-o',out]);
      return out;
    });
    execFileSync('xcrun',['lipo','-create',...parts,'-output',dest]);
    fs.chmodSync(dest,0o755);
  }finally{fs.rmSync(temp,{recursive:true,force:true});}
};
