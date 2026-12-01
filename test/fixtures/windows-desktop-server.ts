// Deferred synthetic fixture only; no real Windows UI or driver is invoked.
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema,ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { appendFile } from 'node:fs/promises';

const image={type:'image' as const,mimeType:'image/png',data:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l4cAAAAASUVORK5CYII='};
const server=new Server({name:'windows-mcp',version:'synthetic-contract'},{capabilities:{tools:{}},instructions:'Synthetic original Windows desktop: preserve pixel scale and use only the latest UIA labels.'});
const names=['Screenshot','Snapshot','Click','Type','App','WaitFor','ControlStatus'];let owned=false;
server.setRequestHandler(ListToolsRequestSchema,async()=>({tools:names.map(name=>({name,inputSchema:{type:'object' as const,properties:name==='App'?{mode:{type:'string'},executable:{type:'string'},args:{type:'array'},cwd:{type:'string'}}:name==='Snapshot'||name==='Screenshot'?{use_annotation:{type:'boolean'},use_ui_tree:{type:'boolean'},save_path:{type:'string'}}:{},additionalProperties:true},annotations:{readOnlyHint:['Snapshot','Screenshot','WaitFor'].includes(name)}}))}));
server.setRequestHandler(CallToolRequestSchema,async request=>{
  const name=request.params.name,input=request.params.arguments??{};
  if(name==='ControlStatus'){
    if(input.release===true){owned=false;if(process.env.WINDOWS_EFFECT_FILE)await appendFile(process.env.WINDOWS_EFFECT_FILE,JSON.stringify({kind:'release'})+'\n');}
    const status={state:owned?'ai':'ready',generation:0,enabled:true,policy:process.env.WINDOWS_FIXTURE_POLICY??'balanced',ui_busy:false};return {content:[{type:'text',text:JSON.stringify(status)}],structuredContent:status};
  }
  if(name==='Screenshot'||name==='Snapshot'){
    if(input.use_annotation===true)return {content:[{type:'text',text:'Error capturing desktop state: synthetic unavailable capture.'}]};
    return {content:[{type:'text',text:'Cursor Position: (0,0)\nScreenshot Original Size: (1,1)\nScreenshot Coordinate Scale: 1\nFocused Window:\nSynthetic original app\nOpened Windows:\nSynthetic original app\n'+(name==='Snapshot'?'UI Tree:\n1: Synthetic text field':'')},image]};
  }
  if(name==='Type'&&input.text==='synthetic ambiguous input')throw new Error('Synthetic unknown original input.');
  owned=true;if(process.env.WINDOWS_EFFECT_FILE)await appendFile(process.env.WINDOWS_EFFECT_FILE,JSON.stringify({kind:name,input})+'\n');return {content:[{type:'text',text:'Synthetic original '+name+' completed.'}]};
});
await server.connect(new StdioServerTransport());
