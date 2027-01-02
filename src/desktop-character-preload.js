'use strict';
const {contextBridge,ipcRenderer}=require('electron');
const commands=new Set(['ready','mask','ask','menu','hide','dragStart','drag','dragEnd','reduceMotion','normalMotion']);
function listen(channel,callback){
  if(typeof callback!=='function')return ()=>{};
  const listener=(_e,data)=>callback(data);ipcRenderer.on(channel,listener);return ()=>ipcRenderer.removeListener(channel,listener);
}
contextBridge.exposeInMainWorld('desktopCharacter',{
  command:(command,data)=>commands.has(command)?ipcRenderer.invoke('character:desktop',{
    command,...(command==='mask'?{bits:data?.bits}:command==='drag'?{x:data?.x,y:data?.y}:command==='ready'?{reducedMotion:data?.reducedMotion===true}:{})
  }):Promise.resolve({ok:false}),
  onFrame:callback=>listen('character:frame',callback),
  onPack:callback=>listen('character:pack',callback),
});
