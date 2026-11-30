import { randomBytes } from 'node:crypto';
import type { IncomingMessage,ServerResponse } from 'node:http';
import { defineExtension,defineTool,section } from '@earendil-works/pi-durable';
import {Type} from '@earendil-works/pi-ai';
import { ArtifactError,artifactTarget } from './artifacts.js';
import type { TaskStatus } from './client.js';
import { kadaWebTheme } from './web-theme.js';
import { Workspace } from './workspace.js';
import {pageKitGuide,renderJsxPage} from './rakazo-page-kit.js';

export const pageArtifactExtension=(jsx=false)=>defineExtension({name:'local_page_delivery',tools:jsx?[defineTool({
  name:'page_kit_help',description:'Read the original JSX page-kit component, chart, form and layout guide only when creating a requested interactive page. Native files, original verification and isolated preview remain the delivery mechanism.',
  parameters:Type.Object({},{additionalProperties:false}),replay:'safe',execute:async()=>({output:[{type:'text' as const,text:await pageKitGuide()}]}),
})]:[],sections:[section('page_delivery',()=>
  'For a requested interactive report, dashboard, comparison or tracker, use native write/edit to create or update a self-contained .html or .htm file up to 1 MiB, then submit that file with the original task delivery. Read before editing and inspect actual bytes before retrying an interrupted write. Keep data from the originally permitted sources inline; inline CSS/JavaScript and data images can drive local filters, tabs and calculations. The isolated local preview has no network, external scripts/fonts, host storage, form submission, popups, downloads or application bridge. Controls can change this page only and grant no actions or permissions. Verify real rendering and interactions when a browser is available; file checks alone do not prove page behavior. After any edit, re-submit/re-verify before offering a new preview. The owner opens the verified file using /preview and its artifact number; do not invent preview URLs or claim a local HTML file is publicly shared.'+
  (jsx?' For JSX pages up to 256 KiB, call page_kit_help on demand and use the original component library. Default-export a React component in a .jsx file and deliver it through the same native files and verification. The imported kit provides UI only; no extra permissions or server execution.':''))]} );

const lifetimeMs=10*60_000;
const escapeHtml=(value:string)=>value.replace(/[&<>"']/g,character=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]!));
const pageCsp="sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data: blob:; connect-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'";
const guard=`<script>for(const name of ['RTCPeerConnection','webkitRTCPeerConnection'])Object.defineProperty(globalThis,name,{value:undefined,writable:false,configurable:false});document.addEventListener('click',event=>{const link=event.target instanceof Element?event.target.closest('a[href]'):null;if(link){event.preventDefault();const href=link.getAttribute('href')||'';if(href.startsWith('#'))location.hash=href;}},true);document.addEventListener('submit',event=>event.preventDefault(),true);</script>`;

function previewShell(name: string, token: string) {
  const title = escapeHtml(name);
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title} · Kada</title>
  <style>
    ${kadaWebTheme}
    main { display: grid; grid-template-rows: auto minmax(240px, 1fr); min-height: 320px;
      height: calc(100dvh - 2 * var(--window-gutter)); overflow: hidden; }
    iframe { display: block; width: 100%; height: 100%; border: 0; background: white; }
  </style>
</head>
<body class="kada-desktop">
  <main class="kada-window">
    <header class="kada-titlebar"><h1>${title}</h1><p>已验收的页面快照 · 此预览链接 10 分钟内有效</p></header>
    <iframe title="交付页面" sandbox="allow-scripts" referrerpolicy="no-referrer" src="/page-preview/${token}/document"></iframe>
  </main>
</body>
</html>`;
}

export function createPagePreviews(origin:string) {
  const host=new URL(origin).host,snapshots=new Map<string,{name:string;source:string;expiresAt:number;available?:()=>Promise<boolean>}>();
  async function issueSource(name:string,text:string,jsx:boolean,available?:()=>Promise<boolean>) {
    if(!text.trim()||Buffer.byteLength(text)>(jsx?256*1024:1_048_576))throw new ArtifactError(400,'Choose a nonblank page within the original preview limits.');
    let source=text;
    if(jsx)try{source=await renderJsxPage(text);}catch(error){throw new ArtifactError(400,'The JSX page could not compile: '+(error as Error).message);}
    const now=Date.now();for(const [token,snapshot]of snapshots)if(snapshot.expiresAt<=now)snapshots.delete(token);
    while(snapshots.size>=16)snapshots.delete(snapshots.keys().next().value!);
    const token=randomBytes(24).toString('base64url'),expiresAt=now+lifetimeMs;snapshots.set(token,{name,source,expiresAt,...(available?{available}:{})});
    return {url:origin+'/page-preview/'+token,expiresAt};
  }
  async function issue(status:TaskStatus,index:number,deliveryId?:string) {
    const artifact=await artifactTarget(status,index,deliveryId);
    const jsx=/\.jsx$/i.test(artifact.name);
    if(artifact.kind!=='file'||!(/\.html?$/i.test(artifact.name)||jsx)||artifact.bytes>(jsx?256*1024:1_048_576))throw new ArtifactError(400,'Choose a verified HTML file up to 1 MiB or JSX file up to 256 KiB.');
    const {file,text}=await(await Workspace.open(artifact.workspace,{create:false})).readSnapshot(artifact.path);
    if(file.sha256!==artifact.sha256)throw new ArtifactError(409,'This artifact changed after verification.');
    if(!text.trim())throw new ArtifactError(400,'Choose a nonblank HTML page.');
    return issueSource(artifact.name,text,jsx);
  }
  async function handle(request:IncomingMessage,response:ServerResponse,url:URL) {
    const match=/^\/page-preview\/([A-Za-z0-9_-]{32})(\/document)?$/.exec(url.pathname);if(!match)return false;
    const snapshot=snapshots.get(match[1]!),document=!!match[2];
    if(!snapshot||snapshot.expiresAt<=Date.now()||request.method!=='GET'||request.headers.host!==host||document&&(request.headers['sec-fetch-dest']!=='iframe'||request.headers['sec-fetch-site']!=='same-origin')||snapshot.available&&!await snapshot.available()) {
      response.writeHead(404,{'Cache-Control':'no-store'});response.end('This page preview is unavailable. Open it again from Kada.');return true;
    }
    response.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-DNS-Prefetch-Control':'off',
      'Permissions-Policy':'camera=(), microphone=(), geolocation=(), display-capture=(), clipboard-read=(), clipboard-write=(), payment=(), usb=(), serial=()',
      'Content-Security-Policy':document?pageCsp:"default-src 'none'; style-src 'unsafe-inline'; frame-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'"});
    response.end(document ? '<!doctype html><meta charset="utf-8">' + guard + snapshot.source : previewShell(snapshot.name, match[1]!));
    return true;
  }
  return {issue,issueSource,handle};
}
