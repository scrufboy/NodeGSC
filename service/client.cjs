'use strict';
// A private loopback endpoint. Only the desktop main process sees the
// controller token. The local trust anchor is created during installation.
const fs=require('node:fs');
const path=require('node:path');
const https=require('node:https');
function serviceRoot(){
  if(process.platform!=='win32'||!process.env.ProgramData)throw Error('Windows service storage unavailable.');
  return path.join(process.env.ProgramData,'NodeGSC');
}
function connection(root){
  const name=path.join(root,'connection.json');
  const info=fs.lstatSync(name);
  if(!info.isFile()||info.nlink!==1||info.size>32768||fs.realpathSync.native(name)!==name)throw Error('Check the service installation.');
  const {port,token,ca}=JSON.parse(fs.readFileSync(name,'utf8').replace(/^\uFEFF/,''));
  if(!Number.isSafeInteger(port)||port<1024||port>65535||!/^[a-f0-9]{64}$/.test(token)||
      typeof ca!=='string'||!ca.includes('BEGIN CERTIFICATE'))throw Error('Check the service credentials.');
  return {port,token,ca};
}
function client(root){
  return async function call(method,...args){
    const {port,token,ca}=connection(root);
    const payload=Buffer.from(JSON.stringify({method,args}));
    if(payload.length>65536)throw Error('Request too large.');
    return new Promise((resolve,reject)=>{
      const req=https.request({host:'127.0.0.1',port,path:'/v1/control',method:'POST',
        agent:false,ca,rejectUnauthorized:true,minVersion:'TLSv1.2',
        headers:{'Content-Type':'application/json','Content-Length':payload.length,
          Authorization:'Bearer '+token}},res=>{
        if(res.statusCode!==200){res.resume();reject(Error('Service unavailable.'));return;}
        const parts=[];let size=0;
        res.on('error',reject);
        res.on('data',b=>{size+=b.length;if(size>16*1024*1024)res.destroy(Error('Response too large.'));else parts.push(b);});
        res.on('end',()=>{
          try{
            const result=JSON.parse(Buffer.concat(parts).toString());
            if(result.error)reject(Object.assign(Error(result.error),{expose:true}));
            else resolve(result.value);
          }catch{reject(Error('Invalid service reply.'));}
        });
      });
      req.on('error',()=>reject(Error('Cannot reach the Windows service.')));
      req.setTimeout(method==='action'?3600000:30000,()=>req.destroy(Error('Service response timed out.')));
      req.end(payload);
    });
  };
}
module.exports={serviceRoot,connection,client,call:(...args)=>client(serviceRoot())(...args)};
