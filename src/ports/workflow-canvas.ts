// Extracted from Suparagent@f2ae9d0f5cc40e9acca9133be1b7abe9cb9af4fc (Apache-2.0).
// WorkflowCanvas.tsx: handleZoom, handleFitToScreen, pointer drag/resize and curve geometry.
// Hook/state/DOM adapters and bounded native metadata: third_party/Suparagent/WORKFLOW-SOURCES.json.
export type CanvasPoint = { x: number; y: number };
export const canvasShapeKinds=['rectangle','circle','diamond','triangle','inverted','oval','star'] as const;
export const canvasFontSizes=['small','medium','large','h1'] as const;
type CanvasAnnotationBox=CanvasPoint & {id:string;text:string;width:number;height:number};
export type CanvasAnnotation = CanvasAnnotationBox & (
  {type:'note'|'section'} | {type:'shape';shape:typeof canvasShapeKinds[number];color?:string} |
  {type:'text';font_size?:typeof canvasFontSizes[number];color?:string} | {type:'draw';points:CanvasPoint[];color:string});
export type WorkflowCanvas = { positions: CanvasPoint[]; viewport: CanvasPoint & { zoom: number }; annotations: CanvasAnnotation[] };

export const workflowCanvasGeometryScript = String.raw`
const wfAnnotationSizes={
  note:{defaultWidth:240,defaultHeight:240,minWidth:160,maxWidth:640,minHeight:140,maxHeight:640},
  section:{defaultWidth:500,defaultHeight:340,minWidth:260,maxWidth:1600,minHeight:180,maxHeight:1200},
  shape:{defaultWidth:208,defaultHeight:128,minWidth:48,maxWidth:960,minHeight:48,maxHeight:960},
  text:{defaultWidth:280,defaultHeight:70,minWidth:160,maxWidth:800,minHeight:40,maxHeight:400},
  draw:{minWidth:1,maxWidth:200000,minHeight:1,maxHeight:200000}
};
const wfShapeSizes={rectangle:{width:208,height:128},circle:{width:144,height:144},diamond:{width:160,height:160},triangle:{width:160,height:144},inverted:{width:160,height:144},oval:{width:208,height:128},star:{width:160,height:152}};
const wfStarPoints=Array.from({length:10},(_,index)=>{const reach=index%2===0?1:0.4,angle=-Math.PI/2+(index*Math.PI)/5;return (50+50*reach*Math.cos(angle)).toFixed(1)+','+(55+55*reach*Math.sin(angle)).toFixed(1);}).join(' ');
const wfShapePolygons={diamond:'50,0 100,50 50,100 0,50',triangle:'50,0 100,100 0,100',inverted:'0,0 100,0 50,100',star:wfStarPoints};
const wfFontSizes={small:12,medium:14,large:18,h1:24};
function wfStrokePath(points){const path=points.map((p,index)=>(index===0?'M ':'L ')+p.x+' '+p.y).join(' ');return points.length===1?path+' L '+points[0].x+' '+points[0].y:path;}
function wfStrokeAnnotation(stroke){
  const x=Math.min(...stroke.points.map(p=>p.x)),y=Math.min(...stroke.points.map(p=>p.y));
  const width=Math.max(1,Math.max(...stroke.points.map(p=>p.x))-x),height=Math.max(1,Math.max(...stroke.points.map(p=>p.y))-y);
  return {id:stroke.id,type:'draw',text:'',x,y,width,height,color:stroke.color,points:stroke.points.map(p=>({x:(p.x-x)/width,y:(p.y-y)/height}))};
}
// shortcut: donor eraser hits sampled points; use segment intersection if sparse imported strokes need continuous hit testing.
function wfEraseDrawings(annotations,point){return annotations.filter(item=>item.type!=='draw'||!item.points.some(p=>Math.hypot(item.x+p.x*item.width-point.x,item.y+p.y*item.height-point.y)<22));}
function wfWorldPoint(x,y,view){return {x:(x-view.x)/view.zoom,y:(y-view.y)/view.zoom};}
function wfZoomAt(view,delta,mouseX,mouseY){
  const nextZoom=Math.min(2.0,Math.max(0.25,Math.round((view.zoom+delta)*100)/100));
  return {x:mouseX-(mouseX-view.x)*(nextZoom/view.zoom),y:mouseY-(mouseY-view.y)*(nextZoom/view.zoom),zoom:nextZoom};
}
function wfFitView(items,clientW,clientH){
  if(!items.length)return {x:0,y:0,zoom:1};
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  items.forEach(pos=>{if(pos.x<minX)minX=pos.x;if(pos.y<minY)minY=pos.y;if(pos.x+pos.width>maxX)maxX=pos.x+pos.width;if(pos.y+pos.height>maxY)maxY=pos.y+pos.height;});
  const boxW=Math.max(100,maxX-minX),boxH=Math.max(100,maxY-minY),padding=120;
  const scaleX=(clientW-padding*2)/boxW,scaleY=(clientH-padding*2)/boxH;
  const targetZoom=Math.round(Math.min(1.2,Math.max(0.35,Math.min(scaleX,scaleY)))*100)/100;
  return {x:Math.round(clientW/2-(minX+boxW/2)*targetZoom),y:Math.round(clientH/2-(minY+boxH/2)*targetZoom),zoom:targetZoom};
}
function wfResizeAnnotation(start,dx,dy){
  const cfg=wfAnnotationSizes[start.type];
  return {width:Math.round(Math.min(cfg.maxWidth,Math.max(cfg.minWidth,start.width+dx))),height:Math.round(Math.min(cfg.maxHeight,Math.max(cfg.minHeight,start.height+dy)))};
}
function wfCurvePath(x1,y1,x2,y2){
  const dx=x2-x1,dy=y2-y1;let cx1,cy1,cx2,cy2;
  if(dx>=0){const cx=Math.max(40,dx*0.5);cx1=x1+cx;cy1=y1;cx2=x2-cx;cy2=y2;}
  else{const cx=Math.max(50,Math.min(180,Math.abs(dx)*0.6)),cy=Math.abs(dy)<40?40:Math.min(100,Math.abs(dy)*0.4),signY=dy>=0?1:-1;cx1=x1+cx;cy1=y1+cy*signY;cx2=x2-cx;cy2=y2-cy*signY;}
  return 'M '+x1+' '+y1+' C '+cx1+' '+cy1+', '+cx2+' '+cy2+', '+x2+' '+y2;
}
`;
