import { basename, extname, join } from 'node:path';
import { Readable } from 'node:stream';
import { setTimeout } from 'node:timers/promises';
import type { Config, DomesticChannelConfig } from './config.js';
import { hash, readChannelBytes, TransportError, withPairedChannel, type ChannelAction,type ChannelDocument, type ChannelName, type PairedState } from './paired-channel.js';
import { attachmentLimit } from './remote.js';
import { redactCredentials,SerialQueue } from './util.js';
import { domesticRoutes,routedDomesticMessage,feishuMediaType,dingTalkMediaType,wecomMediaType, type DomesticMedia, type DomesticMessage } from './ports/nanobot-channels.js';
import { feishuOutgoing } from './ports/nanobot-feishu-outbound.js';
import { larkActionCard,larkCardMessage } from './ports/lark-card-actions.js';
import { feishuSemanticParts } from './ports/feishu-semantic-parts.js';
import { dingTalkUploadPayload } from './ports/nanobot-dingtalk-upload.js';

export type DomesticChannel = 'feishu' | 'dingtalk' | 'wecom';
const names = { feishu: 'Feishu', dingtalk: 'DingTalk', wecom: 'WeCom' } as const;
type DomesticState = PairedState & { appId: string; userId: string; inbox: Record<string, DomesticMessage>; handled: Record<string, true> };
export type DomesticAdapter = {
  start(receive: (message: DomesticMessage) => Promise<void>, fail: () => void): Promise<void>;
  stop(): void;
  text(text: string, sendId: string,routeId?:string): Promise<string>;
  action?(text:string,action:ChannelAction,sendId:string,routeId?:string):Promise<string>;
  file(name: string, bytes: ArrayBuffer, sendId: string,routeId?:string): Promise<string>;
  document(messageId: string, media: DomesticMedia): Promise<ChannelDocument | undefined>;
};

// nanobot wecom/runtime.py:_sanitize_filename; adapt its result to the existing Windows upload boundary.
function filename(value: string) {
  const name = Array.from(basename(value.replaceAll('\\', '/')).replace(/[^\p{L}\p{N}_.()[\]（）【】-]+/gu, '_').replace(/^[._ ]+|[._ ]+$/g, '')).slice(0, 40).join('') || 'attachment';
  return /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:[ .]|$)/i.test(name) ? '_' + name : name;
}
export function domesticDocument(name:string,bytes:Buffer):ChannelDocument{
  const prefix=bytes.subarray(0,12).toString('hex');
  const mime=prefix.startsWith('89504e470d0a1a0a')?'image/png':prefix.startsWith('ffd8ff')?'image/jpeg':prefix.startsWith('47494638')?'image/gif':prefix.startsWith('52494646')&&bytes.toString('ascii',8,12)==='WEBP'?'image/webp':prefix.startsWith('255044462d')?'application/pdf':undefined;
  return {name:filename(name),bytes,...(mime?{mime}:{})};
}
function mediaUrl(value: string, channel: DomesticChannel) {
  const url = URL.parse(value), hosts = channel === 'wecom' ? ['qq.com', 'qpic.cn', 'weixin.qq.com'] : ['dingtalk.com', 'alicdn.com', 'aliyuncs.com'];
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.port || !hosts.some(host => url.hostname === host || url.hostname.endsWith('.' + host))) throw new TransportError(names[channel], 400);
  return url;
}

async function openDomesticAdapter(channel: DomesticChannel, settings: DomesticChannelConfig, secret: string, signal: AbortSignal,
  log: (line: string) => void): Promise<DomesticAdapter> {
  const name = names[channel];
  const routes=domesticRoutes(settings);
  function destination(routeId?:string){const selected=routeId===undefined&&routes.length===1?routes[0]:routes.find(route=>route.id===routeId);if(!selected)throw new TransportError(name,400);return {recipient:selected.settings.group?.chatId??selected.settings.userId,group:!!selected.settings.group,scoped:selected.id!=='private'};}
  const logger = { debug() {}, info() {}, trace() {}, warn() { log(name + ' SDK warning.'); }, error() { log(name + ' SDK error.'); } };
  async function request(url: string | URL, init?: RequestInit) {
    let response: Response;
    try { response = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(25_000)]) }); }
    catch { throw new TransportError(name); }
    if (!response.ok) throw new TransportError(name, response.status);
    return response;
  }
  if (channel === 'feishu') {
    const lark = await import('@larksuiteoapi/node-sdk');
    const http = lark.defaultHttpInstance.create({ timeout: 25_000, signal, maxRedirects: 0 });
    // Preserve the SDK's $return_headers contract while bounding this connector's own requests.
    http.interceptors.response.use(response => (response.config as { $return_headers?: boolean }).$return_headers
      ? { data: response.data, headers: response.headers } : response.data);
    // Axios types retain the raw response even after the SDK's unwrapping interceptor.
    const httpInstance = http as unknown as NonNullable<ConstructorParameters<typeof lark.WSClient>[0]['httpInstance']>;
    const client = new lark.Client({ appId: settings.appId, appSecret: secret, logger, httpInstance });
    let failed = () => {};
    const socket = new lark.WSClient({ appId: settings.appId, appSecret: secret, logger, httpInstance,
      handshakeTimeoutMs: 15_000, onError: () => failed() });
    async function post(type: string, content: object, sendId: string,routeId?:string) {
      const {recipient,group,scoped}=destination(routeId);
      const result = await client.im.message.create({ params: { receive_id_type: group ? 'chat_id' : 'open_id' }, data: {
        receive_id: recipient, msg_type: type, content: JSON.stringify(content), uuid: (scoped ? hash(JSON.stringify([recipient, sendId])) : sendId).slice(0, 50),
      } });
      if (result.code !== 0 || !result.data?.message_id) throw new TransportError(name, result.code === 99991663 ? 401 : 400);
      return result.data.message_id;
    }
    return {
      async start(receive, fail) {
        failed = fail;
        const dispatcher = new lark.EventDispatcher({ logger }).register({ 'im.message.receive_v1': async (data: unknown) => {
          const message = routedDomesticMessage(channel,data,settings);
          if (message) await receive(message).catch(() => { fail(); throw new TransportError(name); });
        },'card.action.trigger':async(data:unknown)=>{
          if(!data||typeof data!=='object'||Array.isArray(data))return {toast:{type:'error',content:'原卡片动作格式不可用。'}};
          const normalized=lark.normalizeCardAction(data as Parameters<typeof lark.normalizeCardAction>[0]);
          const message=normalized?larkCardMessage(normalized,settings):undefined;
          if(!message)return {toast:{type:'error',content:'此原卡片动作不可用，请回到获授权的原对话。'}};
          await receive(message).catch(()=>{fail();throw new TransportError(name);});
          return {toast:{type:'info',content:'请看原对话中的原请求处理结果。'}};
        } });
        await socket.start({ eventDispatcher: dispatcher });
      },
      stop() { socket.close({ force: true }); },
      async text(text, sendId,routeId) {let delivered:string|undefined;const parts=feishuOutgoing(text);for(let index=0;index<parts.length;index++){const part=parts[index]!;delivered=await post(part.type,part.content,index===0?sendId:hash(JSON.stringify([sendId,'feishu-part',index])),routeId);}if(!delivered)throw new TransportError(name,400);return delivered;},
      action(text,action,sendId,routeId){const selected=routeId??(routes.length===1?routes[0]!.id:undefined);if(!selected)throw new TransportError(name,400);return post('interactive',larkActionCard(text,action,sendId,selected),sendId,selected);},
      async file(path, bytes, sendId,routeId) {
        const type=feishuMediaType(path);
        if(type.messageType==='image'){
          const uploaded=await client.im.image.create({data:{image_type:'message',image:Buffer.from(bytes)}});
          if(!uploaded?.image_key)throw new TransportError(name,400);
          return post('image',{image_key:uploaded.image_key},sendId,routeId);
        }
        const uploaded = await client.im.file.create({ data: { file_type: type.fileType, file_name: basename(path), file: Buffer.from(bytes) } });
        if (!uploaded?.file_key) throw new TransportError(name, 400);
        return post(type.messageType, { file_key: uploaded.file_key }, sendId,routeId);
      },
      async document(messageId, media) {
        if (media.channel !== 'feishu') throw new TransportError(name, 400);
        const result = await client.im.messageResource.get({ path: { message_id: messageId, file_key: media.key }, params: { type: media.type } });
        const stream = result.getReadableStream();
        const abort = () => stream.destroy(); signal.addEventListener('abort', abort, { once: true });
        try {
          const bytes = await readChannelBytes(new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>), name);
          return bytes ? domesticDocument(media.name,bytes) : undefined;
        } finally { signal.removeEventListener('abort', abort); stream.destroy(); }
      },
    };
  }
  if (channel === 'dingtalk') {
    const { DWClient, TOPIC_ROBOT } = await import('dingtalk-stream');
    const client = new DWClient({ clientId: settings.appId, clientSecret: secret, debug: false, keepAlive: true });
    let access: { token: string; expiresAt: number } | undefined;
    async function token() {
      if (access && Date.now() < access.expiresAt) return access.token;
      const response = await request('https://api.dingtalk.com/v1.0/oauth2/accessToken', { method: 'POST',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ appKey: settings.appId, appSecret: secret }) });
      const data = await response.json() as { accessToken?: string; expireIn?: number };
      if (!data.accessToken || !Number.isFinite(data.expireIn) || data.expireIn! <= 0) throw new TransportError(name, 401);
      access = { token: data.accessToken, expiresAt: Date.now() + Math.max(0, data.expireIn! - 60) * 1000 };
      return access.token;
    }
    // nanobot DingTalkChannel._send_batch_message selects the original group or private API.
    async function send(msgKey: string, msgParam: object, sendId: string,routeId?:string) {
      const {recipient,group}=destination(routeId);
      const response = await request('https://api.dingtalk.com/v1.0/robot/' + (group ? 'groupMessages/send' : 'oToMessages/batchSend'), { method: 'POST',
        headers: { 'x-acs-dingtalk-access-token': await token(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ robotCode: settings.appId, ...(group ? { openConversationId: recipient } : { userIds: [recipient] }), msgKey, msgParam: JSON.stringify(msgParam) }) });
      const result = await response.json() as { processQueryKey?: string; invalidStaffIdList?: string[]; flowControlledStaffIdList?: string[] };
      if (!result.processQueryKey || result.invalidStaffIdList?.length || result.flowControlledStaffIdList?.length) throw new TransportError(name, 400);
      return sendId;
    }
    return {
      async start(receive, fail) {
        client.registerCallbackListener(TOPIC_ROBOT, event => {
          void (async () => {
            let data: unknown; try { data = JSON.parse(event.data); } catch { throw new TransportError(name, 400); }
            const message = routedDomesticMessage(channel,data,settings);
            if (message) await receive(message);
            client.socketCallBackResponse(event.headers.messageId, { status: 'SUCCESS', message: 'OK' });
          })().catch(() => fail());
        });
        await client.connect();
        if (!client.connected) { client.disconnect(); throw new TransportError(name); }
      },
      stop() { client.disconnect(); },
      text(text, sendId,routeId) { return send('sampleMarkdown', { text, title: 'Kada' }, sendId,routeId); },
      async file(path, bytes, sendId,routeId) {
        const type=dingTalkMediaType(path),payload=dingTalkUploadPayload(path,bytes);
        const form = new FormData(); form.append('media', new Blob([payload.data], {type:payload.contentType??'application/octet-stream'}), payload.filename);
        const url = new URL('https://oapi.dingtalk.com/media/upload'); url.searchParams.set('access_token', await token()); url.searchParams.set('type', type);
        const uploaded = await (await request(url, { method: 'POST', body: form })).json() as { errcode?: number; media_id?: string };
        if (uploaded.errcode !== 0 || !uploaded.media_id) throw new TransportError(name, 400);
        if(type==='image')return send('sampleImageMsg',{photoURL:uploaded.media_id},sendId,routeId);
        return send('sampleFile', { mediaId: uploaded.media_id, fileName: payload.filename, fileType: extname(payload.filename).slice(1).toLowerCase() || 'bin' }, sendId,routeId);
      },
      async document(_messageId, media) {
        if (media.channel !== 'dingtalk') throw new TransportError(name, 400);
        const result = await (await request('https://api.dingtalk.com/v1.0/robot/messageFiles/download', { method: 'POST',
          headers: { 'x-acs-dingtalk-access-token': await token(), 'Content-Type': 'application/json' },
          body: JSON.stringify({ downloadCode: media.downloadCode, robotCode: settings.appId }) })).json() as { downloadUrl?: string };
        if (!result.downloadUrl) throw new TransportError(name, 400);
        const bytes = await readChannelBytes(await request(mediaUrl(result.downloadUrl, channel)), name);
        return bytes ? domesticDocument(media.name,bytes) : undefined;
      },
    };
  }
  const { WSClient, decryptFile, WSAuthFailureError, WSReconnectExhaustedError } = await import('@wecom/aibot-node-sdk');
  const client = new WSClient({ botId: settings.appId, secret, logger, requestTimeout: 25_000 });
  return {
    async start(receive, fail) {
      client.on('message', frame => {
        const message = routedDomesticMessage(channel,frame.body,settings);
        if (message) void receive(message).catch(() => fail());
      });
      client.on('error', error => { if (error instanceof WSAuthFailureError || error instanceof WSReconnectExhaustedError) fail(); });
      client.connect();
    },
    stop() { client.disconnect(); },
    async text(text, sendId,routeId) {
      const result = await client.sendMessage(destination(routeId).recipient, { msgtype: 'markdown', markdown: { content: text } });
      if (result.errcode !== 0) throw new TransportError(name, 400);
      return sendId;
    },
    async file(path, bytes, sendId,routeId) {
      const type=wecomMediaType(path),uploaded = await client.uploadMedia(Buffer.from(bytes), { type, filename: basename(path) });
      if(!uploaded.media_id||uploaded.type!==type)throw new TransportError(name,400);
      const result = await client.sendMediaMessage(destination(routeId).recipient, type, uploaded.media_id);
      if (result.errcode !== 0) throw new TransportError(name, 400);
      return sendId;
    },
    async document(_messageId, media) {
      if (media.channel !== 'wecom') throw new TransportError(name, 400);
      // Use the SDK's actual AES implementation, with the existing capped, redirect-free download path.
      const encrypted = await readChannelBytes(await request(mediaUrl(media.url, channel)), name);
      if (!encrypted) return;
      const bytes = media.aesKey ? decryptFile(encrypted, media.aesKey) : encrypted;
      return bytes.length <= attachmentLimit ? domesticDocument(media.name,bytes) : undefined;
    },
  };
}

export function createDomesticAdapterMux(adapter:DomesticAdapter,routeIds:readonly string[],signal:AbortSignal,name:ChannelName) {
  const receivers=new Map<string,{receive:(message:DomesticMessage)=>Promise<void>;fail:()=>void}>();
  const enabled=new Set(routeIds);
  let ready:Promise<void>|undefined,resolveReady:(()=>void)|undefined,rejectReady:((error:unknown)=>void)|undefined,started=false;
  const abort=()=>rejectReady?.(new TransportError(name));signal.addEventListener('abort',abort,{once:true});
  function startConnection(){
    if(signal.aborted||started||!enabled.size||receivers.size!==enabled.size)return;started=true;
    void Promise.resolve().then(()=>adapter.start(async message=>{
      if(signal.aborted)return;
      const destination=message.routeId??(routeIds.length===1?routeIds[0]:undefined);
      if(destination&&!enabled.has(destination))return;
      const receiver=destination?receivers.get(destination):undefined;
      if(!receiver)throw new TransportError(name,400);
      await receiver.receive(message);
    },()=>{for(const receiver of receivers.values())receiver.fail();})).then(()=>resolveReady!(),error=>rejectReady!(error));
  }
  function route(id:string):DomesticAdapter {
    if(!routeIds.includes(id))throw new TransportError(name,400);
    return {
      async start(receive,fail){
        signal.throwIfAborted();
        if(receivers.has(id))throw new TransportError(name,409);
        ready??=new Promise<void>((resolve,reject)=>{resolveReady=resolve;rejectReady=reject;});
        receivers.set(id,{receive,fail});
        startConnection();
        await ready;
      },
      stop(){receivers.delete(id);},
      text(text,sendId){return adapter.text(text,sendId,id);},
      ...(adapter.action?{action(text:string,action:ChannelAction,sendId:string){return adapter.action!(text,action,sendId,id);}}:{}),
      file(path,bytes,sendId){return adapter.file(path,bytes,sendId,id);},
      document(messageId,media){return adapter.document(messageId,media);},
    };
  }
  return {route,unavailable(id:string){enabled.delete(id);receivers.delete(id);startConnection();},dispose(){signal.removeEventListener('abort',abort);}};
}

export async function runDomesticChannel(config: Config, channel: DomesticChannel, signal: AbortSignal, options: {
  log?: (line: string) => void;
  openAdapter?: typeof openDomesticAdapter;
} = {}) {
  const settings = config[channel];
  if (!settings) throw new Error('Configure ' + channel + ' before starting its connector.');
  const secret=process.env[settings.secretEnv]?.trim(),routes=domesticRoutes(settings),log=options.log??console.warn;
  if(!secret)throw new Error('Provide the configured platform secret environment variable.');
  const prepared=routes.map(route=>{const pairingToken=process.env[route.settings.pairingTokenEnv]?.trim();if(!pairingToken||!/^[A-Za-z0-9_-]{43}$/.test(pairingToken))throw new Error('Provide every configured group/private Kada pairing token environment variable.');return {...route,pairingToken};});
  const controller=new AbortController(),activeSignal=AbortSignal.any([signal,controller.signal]);
  const adapter=await (options.openAdapter??openDomesticAdapter)(channel,settings,secret,activeSignal,log),mux=createDomesticAdapterMux(adapter,routes.map(route=>route.id),activeSignal,names[channel]);
  const runs=prepared.map(route=>runDomesticRoute(config,channel,route.settings,activeSignal,mux.route(route.id),log,secret,route.pairingToken).catch(error=>{
    mux.unavailable(route.id);if(!activeSignal.aborted)log(names[channel]+' route '+hash(route.id).slice(0,12)+' stopped; original pending state retained.');throw error;
  }));
  try{const results=await Promise.allSettled(runs);if(!signal.aborted&&results.some(row=>row.status==='rejected'))throw new TransportError(names[channel]);}
  finally{controller.abort();mux.dispose();adapter.stop();}
}

async function runDomesticRoute(config:Config,channel:DomesticChannel,settings:DomesticChannelConfig,signal:AbortSignal,adapter:DomesticAdapter,log:(line:string)=>void,secret:string,pairingToken:string) {
  const name: ChannelName = names[channel];
  const assistantChatTaskId=settings.group?.assistantChatTaskId??settings.assistantChatTaskId;
  // Existing unpinned private/group state names stay stable; new private pins retain a separate original scope.
  const identity = hash(JSON.stringify([settings.appId, settings.userId, pairingToken,
    ...(settings.group ? [settings.group.chatId, settings.group.assistantChatTaskId] : settings.assistantChatTaskId?['private-assistant',settings.assistantChatTaskId]:[])])), prefix = channel + '-' + identity.slice(0, 12) + '-';
  async function platform<T>(run: () => Promise<T>) {
    try { return await run(); } catch (error) { if (error instanceof TransportError) throw error; throw new TransportError(name); }
  }
  await withPairedChannel<DomesticState>(config, signal, { pairingToken, prefix, log,
    ...(assistantChatTaskId ? { assistantChatTaskId } : {}),
    file: join(config.dataDir, channel, identity + '.json'),
    initial: peer => ({ peer, appId: settings.appId, userId: settings.userId, current: prefix + 'initial', open: [], outbox: {}, inbox: {}, handled: {} }),
    transport: { name, secrets: [secret], commandPrefix: '/', textLimit: 2200, textActions: true,
      ...(channel==='feishu'?{splitter:{id:'feishu-blocks-v1',split:feishuSemanticParts}}:{}),
      sendText(text, action, sendId) {
        const instruction = action === 'confirm' ? '\n\n/confirm ' + sendId : action === 'answer' ? '\n\n/answer ' + sendId + ' <答复内容>' : '';
        return platform(() => adapter.text(text + instruction, sendId));
      },
      ...(adapter.action?{sendAction(text:string,action:ChannelAction,sendId:string){const shown=action.kind==='answer'?{...action,options:action.options?.map(option=>redactCredentials([secret,pairingToken].reduce((value,key)=>value.replaceAll(key,'[credential]'),option)))}:action;return platform(()=>adapter.action!(text,shown,sendId));}}:{}),
      sendFile(path, bytes, sendId) { return platform(() => adapter.file(path, bytes, sendId)); },
    },
  }, async (state, relay) => {
    if (state.appId !== settings.appId || state.userId !== settings.userId) throw new Error('The original channel identity changed.');
    const turns = new SerialQueue(); let failure = false;
    const stop = () => adapter.stop(); signal.addEventListener('abort', stop, { once: true });
    try {
      signal.throwIfAborted();
      await platform(() => adapter.start(message => turns.run(async () => {
        if (signal.aborted || state.handled[message.id] || state.inbox[message.id]) return;
        state.inbox[message.id] = message; await relay.save();
      }), () => { failure = true; }));
      while (!signal.aborted) {
        if (failure) throw new TransportError(name);
        await turns.run(async () => {
          for (const message of Object.values(state.inbox)) {
            if(message.cardAction&&(channel!=='feishu'||message.senderId!==settings.userId||message.cardAction.routeId!==message.routeId||message.media.length||!message.replyTo)){
              state.handled[message.id]=true;delete state.inbox[message.id];await relay.save();continue;
            }
            if (settings.group && (!message.senderId || !settings.group.allowedUserIds.includes(message.senderId) ||
              message.senderId !== settings.userId && /^\s*\/(?:confirm|answer|join|organizations)(?:\s|$)/.test(message.text))) {
              state.handled[message.id] = true; delete state.inbox[message.id]; await relay.save(); continue;
            }
            const text = settings.group && !message.cardAction&&!message.text.trimStart().startsWith('/') ? '[' + name + ' 群聊成员 ' + message.senderId + ']\n' + message.text : message.text;
            await relay.consume({ id: hash(message.id), text, replyTo: message.replyTo,...(message.cardAction?{replyKey:message.cardAction.sendId,cardAction:message.cardAction}:{}),
              documents: message.media.map(media => () => platform(() => adapter.document(message.id, media))) });
            state.handled[message.id] = true; delete state.inbox[message.id]; await relay.save();
          }
          await relay.sync();
        });
        await setTimeout(500, undefined, { signal });
      }
    } catch (error) { if (!signal.aborted) throw error; }
    finally { signal.removeEventListener('abort', stop); stop(); await turns.run(async () => {}); }
  });
}
