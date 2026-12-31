'use strict';

const net = require('node:net');
const {execFile} = require('node:child_process');
const {promisify} = require('node:util');
const path = require('node:path');
const {randomInt} = require('node:crypto');
const {TextDecoder} = require('node:util');

function packet(id,type,text) {
  const body=Buffer.from(text,'utf8');
  const bytes=Buffer.alloc(body.length+14);
  bytes.writeInt32LE(bytes.length-4);
  bytes.writeInt32LE(id,4);
  bytes.writeInt32LE(type,8);
  body.copy(bytes,12);
  return bytes;
}

// Only a listener owned by the tracked game can receive its credentials.
async function ownsListener(pid,port) {
  if(process.platform!=='win32'||!Number.isInteger(pid)||pid<=0)return false;
  const ps=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
  const query='[Console]::Write([int](@(Get-NetTCPConnection -State Listen -LocalPort '+port+
    ' -ErrorAction SilentlyContinue | Where-Object { $_.OwningProcess -eq '+pid+
    " -and $_.LocalAddress -in '127.0.0.1','0.0.0.0' }).Count -eq 1))";
  const {stdout}=await promisify(execFile)(ps,['-NoProfile','-NonInteractive','-Command',query],
    {windowsHide:true,timeout:5000,maxBuffer:1024});
  return stdout==='1';
}

async function rcon(server,endpoint,line,{verify=ownsListener,authorized=()=>true}={}) {
  const {port,password}=endpoint;
  if(!server.running||!Number.isSafeInteger(server.pid)||!Number.isInteger(port)||port<1024||port>65535||
     typeof password!=='string'||!/^[\x21-\x7e]{8,128}$/.test(password)||
     typeof line!=='string'||!line.trim()||Buffer.byteLength(line)>400||/[\x00-\x1f\x7f]/.test(line)||
     !await verify(server.pid,port)||!authorized())throw Error('RCON unavailable');
  return new Promise((resolve,reject)=>{
    const socket=net.createConnection({host:'127.0.0.1',port});
    const auth=randomInt(1,2147483644),command=auth+1,marker=auth+2;
    let accepted=false,received=false,buffer=Buffer.alloc(0),reply='',finished=false;
    const limit=setTimeout(()=>finish(false),8000);
    function finish(ok) {
      if(finished)return;
      finished=true;
      clearTimeout(limit);
      socket.destroy();
      if(!ok||!authorized())return reject(Error('RCON unavailable'));
      const text=reply.replaceAll(password,'[hidden]').replace(/[\x00-\x09\x0b-\x1f\x7f]/g,'').replace(/[\x60@]/g,' ');
      resolve(text.slice(0,1600)||'Command acknowledged.');
    }
    socket.once('error',()=>finish(false));
    socket.once('close',()=>finish(false));
    socket.once('connect',()=>authorized()?socket.write(packet(auth,3,password)):finish(false));
    socket.on('data',chunk=>{
      if(finished)return;
      buffer=Buffer.concat([buffer,chunk]);
      if(buffer.length>65536)return finish(false);
      while(buffer.length>=4){
        const size=buffer.readInt32LE();
        if(size<10||size>4096)return finish(false);
        if(buffer.length<size+4)return;
        const frame=buffer.subarray(0,size+4);
        buffer=buffer.subarray(size+4);
        if(frame[size+2]||frame[size+3])return finish(false);
        const id=frame.readInt32LE(4),type=frame.readInt32LE(8);
        if(!accepted){
          if(id!==auth)return finish(false);
          if(type===0)continue;
          if(type!==2||!authorized())return finish(false);
          accepted=true;
          socket.write(Buffer.concat([packet(command,2,line),packet(marker,0,'')]));
        }else if(id===marker&&type===0){
          return finish(received);
        }else{
          if(id!==command||type!==0)return finish(false);
          received=true;
          reply+=new TextDecoder().decode(frame.subarray(12,size+2));
          if(reply.length>32768)return finish(false);
        }
      }
    });
  });
}
module.exports={rcon};
