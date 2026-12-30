'use strict';
const {contextBridge,ipcRenderer}=require('electron');
async function invoke(name,...args){
  const {value,error}=await ipcRenderer.invoke('lwc:'+name,...args);
  if(error)throw new Error(error);
  return value;
}
contextBridge.exposeInMainWorld('tower',{
  startupStatus:()=>invoke('startupStatus'),setStartup:value=>invoke('setStartup',value),
  readiness:()=>invoke('readiness'),profiles:()=>invoke('profiles'),installer:()=>invoke('installer'),join:id=>invoke('join',id),
  watch:(id,op,value)=>invoke('watch',id,op,value),
  control:()=>invoke('control'),saveControl:body=>invoke('saveControl',body),
  discord:()=>invoke('discord'),saveDiscord:body=>invoke('saveDiscord',body),
  mods:(id,operation,params)=>invoke('mods',id,operation,params),
  checkPlugin:code=>invoke('checkPlugin',code),
  library:()=>invoke('library'),folder:id=>invoke('folder',id),
  fleet:()=>invoke('fleet'),detail:id=>invoke('detail',id),act:data=>invoke('action',data),tray:idle=>invoke('tray',idle===true)
});
