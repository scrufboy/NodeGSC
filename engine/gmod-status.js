'use strict';
const {stripVTControlCharacters}=require('node:util');

// Only use a fresh response to a private status command for a local display.
// The response may contain client identities. Return only the human count.
function countPlayers(raw,game){
  if(typeof raw!=='string'||raw.length>65536||!game||game.map!=='gm_construct')return null;
  const text=stripVTControlCharacters(raw);
  const address='127.0.0.1:'+game.port;
  const h=text.search(/hostname\s*:\s*/i);
  if(h<0)return null;
  const status=text.slice(h);
  const name=status.replace(/^hostname\s*:\s*/i,'');
  const at=status.indexOf(address);
  if(!name.startsWith(game.name)||/[\w.-]/.test(name[game.name.length]||'')||
     at<0||/\d/.test(status[at+address.length]||'')||!/\bmap\s*:\s*gm_construct\b/i.test(status))return null;
  const matches=Array.from(status.matchAll(/\bplayers\s*:\s*(\d{1,3})\s+(?:humans?|players?)\b[^\r\n]{0,80}?\b(\d{1,3})\s+max\b/gi));
  if(matches.length!==1||Number(matches[0][2])!==game.slots||Number(matches[0][1])>game.slots)return null;
  return Number(matches[0][1]);
}

function monitor(terminal,game){
  let request;
  const finish=use=>{
    const r=request;
    if(!r)return;
    request=null;
    clearTimeout(r.timer);
    r.resolve(use?countPlayers(r.raw,game):null);
    r.raw='';
  };
  return {
    read(){
      if(request)return Promise.resolve(null);
      return new Promise(resolve=>{
        request={resolve,raw:'',timer:setTimeout(()=>finish(true),1600)};
        try{terminal.write('status\r');}catch{finish(false);}
      });
    },
    swallow(data){
      if(!request)return false;
      if(request.raw.length<=65536)request.raw+=data.slice(0,65537-request.raw.length);
      return true;
    },
    cancel(){finish(false);}
  };
}
module.exports={countPlayers,monitor};
