// Deferred source only; do not execute until the user requests validation.
import assert from 'node:assert/strict';
import test from 'node:test';
import { join } from 'node:path';
import { fauxAssistantMessage } from '@earendil-works/pi-ai';
import { scriptedFixture } from './helpers.js';
import { TemplateLibrary } from '../src/template-library.js';
import { TemplateVersions } from '../src/template-versions.js';
import { parsePackageDocument } from '../src/ports/openmaus-share/package-format.js';
import { writeShareFolder } from '../src/ports/openmaus-share/share-folder.js';
import { writeFolder } from '../src/ports/openmaus-share/folder-disk.js';
import { assistantAppearance } from '../src/assistant-appearance.js';

test('source appearance needs explicit install, retains native local edits and restores original look by reviewed rollback',async t=>{
  const f=await scriptedFixture(()=>fauxAssistantMessage('No model work requested.'));t.after(()=>f.close());
  const library=new TemplateLibrary(f.settings.dataDir),versions=new TemplateVersions(f.settings.dataDir,library,f.runtime);
  const original=parsePackageDocument({format:'openmaus.package',version:3,package:{id:'portable-look',release:'1.0.0',name:'Portable look',tagline:'Explicit visual identity.',summary:'Keep the original selected appearance.',category:'research',author:{name:'Synthetic'},license:'MIT',outcomes:['Appearance'],setupMinutes:1,requirements:{apps:[],capabilities:[]},agents:[{key:'researcher',name:'Researcher',soul:'Read original files.',appearance:{color:'green',mascotExpression:'calm'}}]}});
  const source=join(f.directory,'appearance-source');writeFolder(source,writeShareFolder(original,'department'));const first=library.preview(source);await library.add('portable-look',{folder:source,digest:first.digest});
  const installation=await library.install('portable-look',{workspace:f.workspace,requestId:'install-source-look',digest:first.digest,agents:[{key:'researcher',name:'Imported look',tools:['read'],skills:[],appearance:'source'}],skills:[]},f.runtime);
  const ref=installation.agents.researcher!,before=await f.runtime.assistants.get(ref.id);assert.equal(before.appearance?.color,'green');
  const release=structuredClone(original);release.package.release='1.1.0';release.package.agents[0]!.appearance.color='blue';writeFolder(join(f.directory,'appearance-v2'),writeShareFolder(release,'department'));const next=library.preview(join(f.directory,'appearance-v2'));await library.add('portable-look-v2',{folder:join(f.directory,'appearance-v2'),digest:next.digest});
  const target={direction:'upgrade',slug:'portable-look-v2',digest:next.digest},preview=await versions.preview(f.workspace,installation.requestId,target);
  assert(preview.changes.some(step=>step.kind==='role'&&step.patch.appearance?.color==='blue'));
  await versions.apply(f.workspace,installation.requestId,{...preview.target,revision:preview.revision,previewDigest:preview.previewDigest,requestId:'adopt-source-look-v2'});
  const updated=await f.runtime.assistants.get(ref.id);assert.equal(updated.appearance?.color,'blue');
  await f.runtime.assistants.update(ref.id,{revision:updated.revision,appearance:{color:'red'}});
  const retained=await versions.preview(f.workspace,installation.requestId,{direction:'rollback'});assert(retained.kept.some(row=>row.item==='agent:researcher:appearance'));
  const rollback=await versions.preview(f.workspace,installation.requestId,{direction:'rollback',force:['agent:researcher:appearance']});await versions.apply(f.workspace,installation.requestId,{...rollback.target,revision:rollback.revision,previewDigest:rollback.previewDigest,requestId:'restore-source-look'});
  assert.equal((await f.runtime.assistants.get(ref.id)).appearance?.color,'green');
  const unselected=await library.install('portable-look',{workspace:f.workspace,requestId:'install-without-look',digest:first.digest,agents:[{key:'researcher',name:'No imported look',tools:['read'],skills:[]}],skills:[]},f.runtime);assert.equal((await f.runtime.assistants.get(unselected.agents.researcher!.id)).appearance,undefined);
  assert.throws(()=>assistantAppearance({color:'green',avatar:{mime:'image/png',data:Buffer.from('<svg/>').toString('base64'),crop:'circle'}}));
});
