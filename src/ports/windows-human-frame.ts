import { createHash,randomBytes } from 'node:crypto';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { windowsDesktopObservation } from './windows-desktop.js';

// Original Windows-MCP snapshot PNG/coordinate metadata and input.py are retained under third_party/WindowsMCP.
const point=z.number().finite().min(0).max(1),amount=z.number().int().min(1).max(10);
export const windowsHumanInputSchema=z.discriminatedUnion('kind',[
  z.object({kind:z.literal('click'),x:point,y:point,button:z.enum(['left','right']),count:z.union([z.literal(1),z.literal(2)])}).strict(),
  z.object({kind:z.literal('drag'),x:point,y:point,toX:point,toY:point}).strict(),
  z.object({kind:z.literal('type'),x:point,y:point,text:z.string().max(4000),pressEnter:z.boolean()}).strict(),
  z.object({kind:z.literal('scroll'),x:point,y:point,direction:z.enum(['up','down','left','right']),amount}).strict(),
  z.object({kind:z.literal('shortcut'),keys:z.string().min(1).max(100).regex(/^[A-Za-z0-9_+ -]+$/)}).strict(),
]);
export type WindowsHumanInput=z.output<typeof windowsHumanInputSchema>;
export type WindowsHumanFrame=ReturnType<typeof windowsHumanFrame>;
export function windowsHumanFrame(result:CallToolResult){
  if(!windowsDesktopObservation('Screenshot',result,{use_annotation:false}).fresh)throw new Error('The original Windows screenshot is unconfirmed.');
  const image=result.content.find(part=>part.type==='image'&&part.mimeType==='image/png');if(!image||image.type!=='image'||image.data.length>12*1024*1024||image.data.length%4!==0||!/^[A-Za-z0-9+/]*={0,2}$/.test(image.data))throw new Error('The original Windows screenshot must be a bounded PNG.');
  const bytes=Buffer.from(image.data,'base64');if(bytes.length<33||bytes.length>8*1024*1024||bytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||bytes.toString('ascii',12,16)!=='IHDR')throw new Error('The original Windows PNG header is invalid.');
  const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20);if(!width||!height||width>32768||height>32768||width*height>25_000_000)throw new Error('The original Windows frame dimensions are invalid.');
  const description=result.content.filter(part=>part.type==='text').map(part=>part.text).join('\n');if(description.length>262144)throw new Error('The original Windows frame metadata exceeds its bound.');
  const scaleMatch=/Screenshot Coordinate Scale:\s*([0-9]+(?:\.[0-9]+)?)/.exec(description),scale=scaleMatch?Number(scaleMatch[1]):1;
  const originMatch=/Screenshot Origin:\s*\((-?\d+),\s*(-?\d+)\)/.exec(description)??/then add \((-?\d+),\s*(-?\d+)\)/.exec(description),origin=originMatch?[Number(originMatch[1]),Number(originMatch[2])]:[0,0];
  if(!Number.isFinite(scale)||scale<1||scale>100||origin.some(value=>!Number.isSafeInteger(value)||Math.abs(value)>1_000_000)||scaleMatch===null&&!description.includes('Screenshot Size:'))throw new Error('The original Windows screenshot calibration is unavailable.');
  return {id:createHash('sha256').update(randomBytes(32)).digest('hex'),mimeType:'image/png' as const,data:image.data,width,height,description,scale,origin:origin as [number,number]};
}
export function windowsHumanCommand(frame:WindowsHumanFrame,raw:unknown){const input=windowsHumanInputSchema.parse(raw),location=(x:number,y:number)=>[frame.origin[0]+Math.round(Math.min(frame.width-1,Math.floor(x*frame.width))*frame.scale),frame.origin[1]+Math.round(Math.min(frame.height-1,Math.floor(y*frame.height))*frame.scale)];
  switch(input.kind){
    case 'click':return {name:'Click',arguments:{loc:location(input.x,input.y),button:input.button,clicks:input.count}};
    case 'drag':return {name:'Move',arguments:{loc:location(input.toX,input.toY),from_loc:location(input.x,input.y),drag:true,duration:0.5}};
    case 'type':return {name:'Type',arguments:{loc:location(input.x,input.y),text:input.text,clear:false,press_enter:input.pressEnter}};
    case 'scroll':return {name:'Scroll',arguments:{loc:location(input.x,input.y),direction:input.direction,type:['left','right'].includes(input.direction)?'horizontal':'vertical',wheel_times:input.amount}};
    case 'shortcut':return {name:'Shortcut',arguments:{shortcut:input.keys}};
  }
}
