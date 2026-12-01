import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, rename, rm } from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';
import { SerialQueue } from './util.js';
import { Workspace } from './workspace.js';
import { createTeamTemplates, TEAM_TEMPLATE_SLUG } from './ports/openmaus-share/team-templates.js';
import { readFolderFromDisk, ShareError, writeFolder } from './ports/openmaus-share/folder-disk.js';
import { normalizeShareFolder, readShareFolder, writeShareFolder, type ShareFolderFiles } from './ports/openmaus-share/share-folder.js';
import { installTemplate, listTemplateInstalls, readTemplateInstall, type TemplateMutationAccess,type TemplateInstallOptions } from './template-install.js';
import type { LocalRuntime } from './runtime.js';
import { parsePackageDocument } from './ports/openmaus-share/package-format.js';
import type { TemplateScope } from './ports/openmaus-share/share-card.js';

function packageFolder(files: ShareFolderFiles) {
  const folder = readShareFolder(files);
  if (folder.kind !== 'package') throw new ShareError('Import an OpenMaus package folder containing bot.md or team.md. Legacy host manifests need conversion first.');
  const canonical = writeShareFolder(folder.document, folder.scope);
  const inventory = Object.entries(canonical).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([path, value]) => {
    const bytes = typeof value === 'string' ? Buffer.from(value) : Buffer.from(value);
    return { path, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
  });
  const digest = createHash('sha256').update(JSON.stringify(inventory)).digest('hex');
  return { ...folder, files: canonical, inventory, digest };
}
function preview(snapshot: ReturnType<typeof packageFolder>) {
  const pkg = snapshot.document.package;
  return { digest: snapshot.digest, scope: snapshot.scope, id: pkg.id, release: pkg.release, name: pkg.name, author: pkg.author,
    license: pkg.license, tagline: pkg.tagline, summary: pkg.summary, files: snapshot.inventory,
    team:pkg.team?{name:pkg.team.name,leader:pkg.team.leader}:undefined,
    agents: pkg.agents.map(({ key, name, description, skills,appearance }) => ({ key, name, description, skills: skills ?? [],appearance:{color:appearance.color,hasAvatar:!!appearance.avatar,...(appearance.avatar?{crop:appearance.avatar.crop}:{})} })),
    rooms: (pkg.rooms ?? []).map(({ key, name, members, bulletin, defaultResponder }) => ({ key, name, members, bulletin, defaultResponder })),
    skills: (pkg.skills?.entries ?? []).map(({ name, description }) => ({ name, description })),
    playbooks: (pkg.playbooks ?? []).map(({ key, name, summary, triggers }) => ({ key, name, summary, triggers })),
    routines: (pkg.routines ?? []).map(({ key, name, agent, room, runOn, schedule, durationMinutes, timeoutMinutes, overlap, continuity, runOnStartup }) =>
      ({ key, name, agent, room, runOn, schedule, durationMinutes, timeoutMinutes, overlap, continuity, runOnStartup, installStatus: 'paused' as const })),
    connections: (pkg.connections ?? []).map(({ key, label, reason, mcp }) => ({ key, label, reason, transport: mcp.transport,
      url: mcp.url, valueNames: mcp.valueNames, installStatus: 'disabled' as const })),
    presets: (pkg.presets ?? []).map(({ key, name, description, bot, skills, playbooks, seed }) => ({ key, name, description,
      botName: bot.name, hasInstructions: !!bot.soul, skills: skills ?? [], playbooks: playbooks ?? [], hasSeedMemory: !!seed,...(bot.appearance?{appearance:{color:bot.appearance.color,hasAvatar:!!bot.appearance.avatar,...(bot.appearance.avatar?{crop:bot.appearance.avatar.crop}:{})}}:{}) })),
    counts: { agents: pkg.agents.length, rooms: pkg.rooms?.length ?? 0, skills: pkg.skills?.entries.length ?? 0,
      routines: pkg.routines?.length ?? 0, playbooks: pkg.playbooks?.length ?? 0, connections: pkg.connections?.length ?? 0, presets: pkg.presets?.length ?? 0 },
    installed: false,
  };
}
function input(value: Record<string, unknown>, allowed: string[]) {
  if (Object.keys(value).some(key => !allowed.includes(key))) throw new ShareError('Provide only the displayed template operation fields.');
}
function expectedDigest(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)) throw new ShareError('Provide the exact displayed template digest.');
}
function sourceFolder(value: unknown): string {
  if (typeof value !== 'string' || !isAbsolute(value) || value.length > 8192 || value.includes('\0')) throw new ShareError('Choose an existing absolute template folder.');
  return value;
}

/** Owner-owned portable templates only; catalogue import never starts Agents, enables Skills or grants application access. */
export class TemplateLibrary {
  private changes = new SerialQueue();
  private library: ReturnType<typeof createTeamTemplates>;
  private installations = new SerialQueue();
  constructor(private readonly dataDir: string) { this.library = createTeamTemplates(join(dataDir, 'template-library')); }
  snapshotFolder(folder: unknown) { return packageFolder(readFolderFromDisk(sourceFolder(folder))); }
  preview(folder: unknown) { return preview(this.snapshotFolder(folder)); }
  previewDocument(document:unknown,scope:TemplateScope){return preview(packageFolder(writeShareFolder(parsePackageDocument(document,{trust:'file'}),scope)));}
  importDocument(slug:string,value:{document:unknown;scope:TemplateScope;digest:string;expectedDigest?:string}){
    if(!TEAM_TEMPLATE_SLUG.test(slug)||!['bot','department'].includes(value.scope))throw new ShareError('Choose an original portable template scope and local slug.');
    expectedDigest(value.digest);if(value.expectedDigest!==undefined)expectedDigest(value.expectedDigest);
    return this.changes.run(async()=>{
      const snapshot=packageFolder(writeShareFolder(parsePackageDocument(value.document,{trust:'file'}),value.scope));
      if(snapshot.digest!==value.digest)throw new ShareError('The imported document does not match the reviewed source digest.',409);
      const prior=this.library.has(slug)?packageFolder(this.library.files(slug)):undefined;
      if(prior?.digest===snapshot.digest)return {slug,...preview(snapshot),replaced:false};
      if(prior?.digest!==value.expectedDigest)throw new ShareError('The local template changed. Review its original digest before replacing it.',409);
      const result=this.library.add(slug,normalizeShareFolder(snapshot.files),{name:snapshot.document.package.name,scope:snapshot.scope,tagline:snapshot.document.package.tagline,addedBy:snapshot.document.package.author.name});
      return {...result.template,...preview(snapshot),replaced:result.replaced};
    });
  }
  install(slug: string, value: Record<string, unknown>, runtime: LocalRuntime, access?: TemplateMutationAccess,options?:TemplateInstallOptions) {
    return this.installations.run(() => installTemplate(this.dataDir, this, runtime, slug, value, access,options));
  }
  previewInstall(slug:string,value:Record<string,unknown>,runtime:LocalRuntime,options?:TemplateInstallOptions){return this.installations.run(()=>installTemplate(this.dataDir,this,runtime,slug,value,undefined,options,true));}
  installation(workspace: unknown, requestId: unknown) { return readTemplateInstall(this.dataDir, workspace, requestId); }
  installed(workspace: string) { return listTemplateInstalls(this.dataDir, workspace); }
  list(slugs?: readonly string[]) { return this.changes.run(async () => this.library.list().filter(item => slugs === undefined || slugs.includes(item.slug)).map(item => ({ ...item, ...preview(packageFolder(this.library.files(item.slug))) }))); }
  async presets() {
    return (await this.list()).flatMap(template => template.presets.map(preset => ({ slug: template.slug, digest: template.digest,
      packageId: template.id, release: template.release, license: template.license, ...preset })));
  }
  read(slug: string) {
    return this.changes.run(async () => {
      const snapshot = packageFolder(this.library.files(slug));
      return { slug, ...preview(snapshot), document: snapshot.document };
    });
  }
  add(slug: string, value: Record<string, unknown>) {
    input(value, ['folder', 'digest', 'expectedDigest']); expectedDigest(value.digest);
    if (!TEAM_TEMPLATE_SLUG.test(slug)) throw new ShareError('Use a lowercase template slug of up to 48 letters, digits or hyphens.');
    const chosen = sourceFolder(value.folder);
    return this.changes.run(async () => {
      const snapshot = packageFolder(readFolderFromDisk(chosen));
      if (snapshot.digest !== value.digest) throw new ShareError('The source template changed. Preview the current folder before saving.', 409);
      const prior = this.library.has(slug) ? packageFolder(this.library.files(slug)) : undefined;
      if (prior?.digest === snapshot.digest) return { slug, ...preview(snapshot), replaced: false };
      if (prior?.digest !== value.expectedDigest) throw new ShareError('The library template changed. Provide its current digest before replacing.', 409);
      const result = this.library.add(slug, normalizeShareFolder(snapshot.files), { name: snapshot.document.package.name,
        scope: snapshot.scope, tagline: snapshot.document.package.tagline, addedBy: snapshot.document.package.author.name });
      return { ...result.template, ...preview(snapshot), replaced: result.replaced };
    });
  }
  remove(slug: string, value: Record<string, unknown>) {
    input(value, ['digest']); expectedDigest(value.digest);
    return this.changes.run(async () => {
      const snapshot = packageFolder(this.library.files(slug));
      if (snapshot.digest !== value.digest) throw new ShareError('The library template changed. Read its current digest before removing.', 409);
      this.library.remove(slug); return { removed: true, slug, digest: snapshot.digest };
    });
  }
  export(slug: string, value: Record<string, unknown>) {
    input(value, ['workspace', 'path', 'digest']); expectedDigest(value.digest);
    const workspace = sourceFolder(value.workspace);
    if (typeof value.path !== 'string' || !value.path || value.path.includes('\0')) throw new ShareError('Choose a new destination folder inside the export workspace.');
    const path = value.path;
    return this.changes.run(async () => {
      const snapshot = packageFolder(this.library.files(slug));
      if (snapshot.digest !== value.digest) throw new ShareError('The template changed. Review the current digest before exporting.', 409);
      const target = await Workspace.open(workspace, { create: false }), destination = await target.path(path);
      const existing = await lstat(destination).catch(error => { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; });
      if (existing) {
        if (!existing.isDirectory() || packageFolder(readFolderFromDisk(destination)).digest !== snapshot.digest) throw new ShareError('The export destination already holds different files.', 409);
        return { slug, digest: snapshot.digest, path: destination };
      }
      await mkdir(dirname(destination), { recursive: true });
      const stage = await target.path(destination + '.template-' + randomUUID());
      try {
        writeFolder(stage, normalizeShareFolder(snapshot.files));
        if (packageFolder(readFolderFromDisk(stage)).digest !== snapshot.digest) throw new ShareError('The template export bytes changed.', 409);
        await target.path(destination); await rename(stage, destination);
      } finally { await rm(stage, { recursive: true, force: true }); }
      return { slug, digest: snapshot.digest, path: destination };
    });
  }
}
