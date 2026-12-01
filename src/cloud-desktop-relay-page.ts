// noVNC core/websock.js raw-channel API on the original Codync encrypted Portal request transport.
// Fixed sources/licenses: third_party/OpenMausBot/NATIVE-DESKTOP-RELAY-SOURCES.json.
export const cloudDesktopRelayScript=String.raw`(()=>{
  const secret='__KADA_NATIVE_DESKTOP_SECRET__',pending=new Map();let next=0;
  window.kadaDesktopReply=value=>{if(!value||!Number.isSafeInteger(value.id))return;const request=pending.get(value.id);if(!request)return;pending.delete(value.id);clearTimeout(request.timeout);if(value.ok===true)request.resolve(value.value);else request.reject(new Error(value.error||'原中继画面请求未确认。'));};
  function rpc(action,body={}){
    if(pending.size>=8)return Promise.reject(new Error('原画面请求队列已满。'));
    const id=++next;return new Promise((resolve,reject)=>{const timeout=setTimeout(()=>{pending.delete(id);reject(new Error('原中继画面响应未知；没有重放输入。'));},65000);pending.set(id,{resolve,reject,timeout});const value=JSON.stringify({id,secret,action,body});
      try{if(window.KadaDesktop)window.KadaDesktop.postMessage(value);else if(window.webkit?.messageHandlers?.kadaDesktop)window.webkit.messageHandlers.kadaDesktop.postMessage(value);else throw new Error('原生中继桥尚未连接。');}catch(error){pending.delete(id);clearTimeout(timeout);reject(error);}
    });
  }
  const encode=bytes=>{let text='';for(let start=0;start<bytes.length;start+=8192)text+=String.fromCharCode(...bytes.subarray(start,start+8192));return btoa(text);};
  const decode=text=>{if(typeof text!=='string'||text.length>87384)throw new Error('原画面数据超过上限。');const raw=atob(text),bytes=new Uint8Array(raw.length);if(bytes.length>65536)throw new Error('原画面分段超过上限。');for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);return bytes;};
  class RelaySocket extends EventTarget{
    constructor(value){super();if(!value||!/^[A-Za-z0-9_-]{43}$/.test(value.relayId)||value.closed!==false)throw new Error('原中继流已经结束，请明确重连。');this.relayId=value.relayId;this.readyState=1;this.binaryType='arraybuffer';this.bufferedAmount=0;this.protocol='';this.onopen=null;this.onmessage=null;this.onerror=null;this.onclose=null;this.cursor=0;this.sequence=0;this.writer=Promise.resolve();queueMicrotask(()=>{if(this.readyState===1){this.emit('open');void this.read();}});}
    emit(type,data){const handler=this['on'+type],event=type==='message'?new MessageEvent('message',{data}):type==='close'?new CloseEvent('close',{code:1000,reason:'Original relay ended',wasClean:true}):new Event(type);this.dispatchEvent(event);if(handler)handler.call(this,event);}
    send(data){if(this.readyState!==1)throw new Error('原中继画面已结束。');if(typeof data==='string')throw new Error('原中继只接受 RFB 字节。');const bytes=new Uint8Array(data instanceof ArrayBuffer?data:data.buffer,data instanceof ArrayBuffer?0:data.byteOffset,data instanceof ArrayBuffer?data.byteLength:data.byteLength).slice();
      if(bytes.length>256*1024||this.bufferedAmount+bytes.length>1024*1024){this.fail();throw new Error('原画面输入队列已满。');}
      const sequence=++this.sequence;this.bufferedAmount+=bytes.length;this.writer=this.writer.then(async()=>{if(this.readyState!==1)return;const ack=await rpc('write',{relayId:this.relayId,sequence,data:encode(bytes)});if(!ack||ack.relayId!==this.relayId||ack.sequence!==sequence||ack.accepted!==true)throw new Error('原输入回执未匹配。');}).then(()=>{this.bufferedAmount-=bytes.length;},()=>{this.bufferedAmount-=bytes.length;this.fail();});
    }
    async read(){try{while(this.readyState===1){const value=await rpc('read',{relayId:this.relayId,cursor:this.cursor});if(this.readyState!==1)return;if(!value||value.relayId!==this.relayId||!Array.isArray(value.frames)||value.frames.length>2048||!Number.isSafeInteger(value.cursor)||typeof value.closed!=='boolean')throw new Error('原画面分段回执无效。');let cursor=this.cursor,total=0;
        for(const frame of value.frames){if(frame.sequence!==cursor+1||typeof frame.binary!=='boolean')throw new Error('原画面分段顺序已变化。');const bytes=decode(frame.data);total+=bytes.length;if(total>512*1024)throw new Error('原画面批次超过上限。');this.emit('message',frame.binary?bytes.buffer:new TextDecoder('utf-8',{fatal:true}).decode(bytes));cursor=frame.sequence;if(this.readyState!==1)return;}
        if(cursor!==value.cursor)throw new Error('原画面游标无效。');this.cursor=cursor;if(value.closed){this.end();return;}
      }}catch{this.fail();}}
    fail(){if(this.readyState!==1)return;this.emit('error');this.close();}
    end(){if(this.readyState===3)return;this.readyState=3;this.emit('close');}
    close(){if(this.readyState===3)return;this.end();void rpc('stream-close',{relayId:this.relayId}).catch(()=>{});}
  }
  return {id:secret,rpc,socket:value=>new RelaySocket(value)};
})()`;
