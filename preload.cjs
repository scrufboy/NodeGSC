'use strict';
const {contextBridge,ipcRenderer}=require('electron');
async function invoke(name,...args){
  const {value,error}=await ipcRenderer.invoke('lwc:'+name,...args);
  if(error)throw new Error(error);
  return value;
}
contextBridge.exposeInMainWorld('tower',{
  readiness:()=>invoke('readiness'),profiles:()=>invoke('profiles'),installer:()=>invoke('installer'),join:id=>invoke('join',id),
  library:()=>invoke('library'),folder:id=>invoke('folder',id),
  fleet:()=>invoke('fleet'),detail:id=>invoke('detail',id),act:data=>invoke('action',data),tray:()=>invoke('tray')
});
