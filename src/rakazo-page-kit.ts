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
    'Imports may use react and rakazo/page. Save/read/update examples below use files and native tools in Kada; there is no model save_page tool. The owner can explicitly retain verified artifacts as versioned pages through the pages CLI or the workbench Pages entry, enable page-scoped mutable data, and separately choose private/people/link visibility. Do not invent links or claim internet publication. '+
    'Ordinary artifact previews have no persistent store. Only saved pages with owner-enabled data expose globalThis.kadaPageData: read() resolves {revision,value,updatedAt}; write(revision,nextValue,requestId) resolves the committed revision, using the exact last-read revision and a stable UUID retained across retry. Respect writable before offering edits; public links always read-only and read data only when owner enabled publicRead. Use React useEffect to load, retain a draft separately, save only on user action and show failures without discarding the draft. subscribe(onValue,onRefused?) follows observed data revision changes over the same authorised page read, sharing one read loop for all listeners and returning an unsubscribe function. Use useEffect(()=>store.subscribe(s=>{setValue(s.value);setRevision(s.revision)},e=>setError(e.message)),[store]); keep draft state separate and never replace unsaved input from a subscription callback. A terminal access/version/policy refusal stops following; unsubscribe on unmount. Reads retry transient failures, but write is never automatically replayed, rebased or merged. A version or policy change requires reopening. Values are strict JSON up to 256 KiB. No other file, model, network or host-action API exists. Example: useEffect(()=>{const store=globalThis.kadaPageData;if(store)store.read().then(s=>{setValue(s.value);setRevision(s.revision)}).catch(e=>setError(e.message))},[]); save uses await globalThis.kadaPageData.write(revision,draft,stableRequestId). '+
    'The preview remains isolated with no network, general host storage or action bridge.\n\n'+PAGE_KIT_GUIDE;
}

export async function renderJsxPage(source:string){
  const checked=checkPageSource(source);
  if(!checked.ok)throw new Error(checked.errors.join('\n'));
  const code=checked.code;
  const script=(await buildPageKitRuntime()).replace(/<\/script/gi,'<\\/script');
  const boot=JSON.stringify({code,theme:'light',lang:'zh-CN',errorTitle:'页面无法显示'}).replaceAll('<','\\u003c');
  return '<div id="root"></div><script>'+script+'</script><script>window.RakazoPage.mount('+boot+');</script>';
}
