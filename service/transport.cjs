'use strict';
const https=require('node:https');
const {timingSafeEqual}=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const {connection}=require('./client.cjs');

async function bind(root){
  const {port,token}=connection(root);
  const expected=Buffer.from('Bearer '+token);
  let dispatch;
  const server=https.createServer({
    pfx:fs.readFileSync(path.join(root,'private','transport.pfx')),minVersion:'TLSv1.2',
    headersTimeout:10000,requestTimeout:15000,maxHeaderSize:4096,handshakeTimeout:10000
  },async(req,res)=>{
    res.on('error',()=>{});
    req.on('error',()=>{});
    const reply=(code,body={})=>{
      if(!res.destroyed&&!res.headersSent){
        const json=JSON.stringify(body);
        res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store','Connection':'close'});
        res.end(json);
      }
    };
    const auth=Buffer.from(req.headers.authorization||'');
    if(req.socket.remoteAddress!=='127.0.0.1'||req.method!=='POST'||req.url!=='/v1/control'||
        req.headers.host!=='127.0.0.1:'+port||req.headers.origin||req.headers['content-type']!=='application/json'||
        auth.length!==expected.length||!timingSafeEqual(auth,expected)){reply(403);return;}
    if(!dispatch){reply(503);return;}
    const length=Number(req.headers['content-length']);
    if(!Number.isSafeInteger(length)||length<=0||length>65536){reply(413);return;}
    try{
      const chunks=[];let size=0;
      for await(const part of req){size+=part.length;if(size>length)throw Error();chunks.push(part);}
      const {method,args}=JSON.parse(Buffer.concat(chunks).toString());
      if(size!==length||typeof method!=='string'||!Array.isArray(args)||args.length>3){reply(400);return;}
      const value=await dispatch(method,...args);
      reply(200,{value});
    }catch(err){reply(200,{error:err?.expose===true?err.message:'Service request failed. Check the server and its activity.'});}
  });
  server.maxConnections=48;
  await new Promise((resolve,reject)=>{
    server.once('error',reject);
    server.listen({host:'127.0.0.1',port,exclusive:true},resolve);
  });
  return {
    activate(handler){dispatch=handler;},
    close(){
      dispatch=undefined;
      const wait=new Promise(resolve=>server.close(resolve));
      server.closeAllConnections();
      return wait;
    }
  };
}
module.exports={bind};
