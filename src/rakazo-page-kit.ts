// Runtime build adapted from Rakazo e64d73292179 packages/page-kit/src/runtime-build.ts.
// Apache-2.0; changes and original source hashes: third_party/Rakazo/NOTICE and SOURCES.json.
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {checkPageSource} from './ports/rakazo-page-validate.js';
import {PAGE_KIT_GUIDE} from './ports/rakazo-page-guide.js';

const sourceRoot=new URL('../third_party/Rakazo/',import.meta.url);
let runtime:Promise<string>|undefined;
export function buildPageKitRuntime():Promise<string>{
  return runtime??=build({
    entryPoints:[fileURLToPath(new URL('page-kit/src/runtime.tsx',sourceRoot))],
    alias:{'@rakazo/ui-tokens':fileURLToPath(new URL('ui-tokens/src/index.ts',sourceRoot))},
    bundle:true,write:false,format:'iife',platform:'browser',target:['es2020','safari15'],minify:true,jsx:'automatic',legalComments:'eof',
    define:{'process.env.NODE_ENV':'"production"'},logLevel:'silent',
  }).then(result=>{
    const [output]=result.outputFiles;if(!output)throw new Error('The page runtime build produced no output.');return output.text;
  }).catch(error=>{runtime=undefined;throw error;});
}

export function pageKitGuide(){
  return 'Kada JSX delivery: use native write/edit to save a .jsx file, then submit and verify it as an ordinary artifact. '+
    'Imports may use react and rakazo/page. Save/read/update examples below use files and native tools in Kada; there is no model save_page tool or writable app store. The owner can explicitly retain verified artifacts as versioned pages with the pages CLI and separately enable or revoke a local bearer share link; do not invent these links or claim internet publication. '+
    'The preview remains isolated with no network, host storage or action bridge.\n\n'+PAGE_KIT_GUIDE;
}

export async function renderJsxPage(source:string){
  const checked=checkPageSource(source);
  if(!checked.ok)throw new Error(checked.errors.join('\n'));
  const code=checked.code;
  const script=(await buildPageKitRuntime()).replace(/<\/script/gi,'<\\/script');
  const boot=JSON.stringify({code,theme:'light',lang:'zh-CN',errorTitle:'页面无法显示'}).replaceAll('<','\\u003c');
  return '<div id="root"></div><script>'+script+'</script><script>window.RakazoPage.mount('+boot+');</script>';
}
