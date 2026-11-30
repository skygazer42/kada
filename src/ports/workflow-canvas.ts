// Extracted from Suparagent@f2ae9d0f5cc40e9acca9133be1b7abe9cb9af4fc (Apache-2.0).
// WorkflowCanvas.tsx: handleZoom, handleFitToScreen, pointer drag/resize and curve geometry.
// Hook/state/DOM adapters and bounded native metadata: third_party/Suparagent/WORKFLOW-SOURCES.json.
export type CanvasPoint = { x: number; y: number };
export type CanvasAnnotation = CanvasPoint & { id: string; type: 'note' | 'section'; text: string; width: number; height: number };
export type WorkflowCanvas = { positions: CanvasPoint[]; viewport: CanvasPoint & { zoom: number }; annotations: CanvasAnnotation[] };

export const workflowCanvasGeometryScript = String.raw`
const wfAnnotationSizes={
  note:{defaultWidth:240,defaultHeight:240,minWidth:160,maxWidth:640,minHeight:140,maxHeight:640},
  section:{defaultWidth:500,defaultHeight:340,minWidth:260,maxWidth:1600,minHeight:180,maxHeight:1200}
};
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
