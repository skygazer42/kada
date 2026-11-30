// Ported from milind-soni/OpenMausBot@3aec210054cdbafec0701100796335f0de1a5b8e (Apache-2.0).
// Source and changes: third_party/OpenMausBot/SHARE-SOURCES.json.
import {lstatSync,mkdirSync,readFileSync,readdirSync,realpathSync,writeFileSync} from "node:fs";
import {dirname,isAbsolute,join,relative,resolve,sep} from "node:path";
import {isShareFolderPath,isSkillFilePath,SHARE_FOLDER_MAX_BYTES,SHARE_FOLDER_MAX_FILES,MANIFEST_NAMES,namedFolderFiles,type ShareFolderFiles} from "./share-folder.js";
export class ShareError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function inside(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

/** Reads a template folder from disk. Security: the chosen folder is resolved once, only paths the reader opens are
 * looked at, nothing that is a link is followed, every file must resolve inside the folder, and the file count and
 * bytes are capped before anything is read. */
export function readFolderFromDisk(chosen: string): ShareFolderFiles {
  let root: string;
  try {
    root = realpathSync(resolve(chosen));
  } catch {
    throw new ShareError("That folder can't be opened.", 404);
  }
  if (!lstatSync(root).isDirectory()) throw new ShareError("Choose a folder, not a file.");
  const files: ShareFolderFiles = {};
  let total = 0, count = 0;
  const take = (rel: string) => {
    const full = join(root, rel);
    let stat;
    try {
      stat = lstatSync(full);
    } catch {
      return;
    }
    if (!stat.isFile()) return;
    if (!inside(root, realpathSync(full))) return;
    if (++count > SHARE_FOLDER_MAX_FILES) throw new ShareError("This folder has too many files to be a template.");
    total += stat.size;
    if (total > SHARE_FOLDER_MAX_BYTES) throw new ShareError("This folder is larger than 4 MB.", 413);
    const bytes = readFileSync(full);
    files[rel.split(sep).join("/")] = /\.(md|json)$/.test(rel) ? bytes.toString("utf8") : new Uint8Array(bytes);
  };
  const directories = (rel: string) => {
    try {
      return readdirSync(join(root, rel), { withFileTypes: true }).filter((entry) => entry.isDirectory() && !entry.name.startsWith(".")).map((entry) => entry.name);
    } catch {
      return [];
    }
  };
  const list = (rel: string) => {
    try {
      return readdirSync(join(root, rel), { withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => entry.name);
    } catch {
      return [];
    }
  };
  const collect = (prefix: string) => {
    for (const name of list(prefix)) if (isShareFolderPath(name)) take(join(prefix, name));
    if (directories(prefix).includes("skills")) {
      for (const skill of directories(join(prefix, "skills")).slice(0, SHARE_FOLDER_MAX_FILES)) {
        if (isShareFolderPath(`skills/${skill}/SKILL.md`)) take(join(prefix, "skills", skill, "SKILL.md"));
      }
    }
    if (directories(prefix).includes("avatars")) {
      for (const name of list(join(prefix, "avatars")).slice(0, SHARE_FOLDER_MAX_FILES)) {
        if (isShareFolderPath(`avatars/${name}`)) take(join(prefix, "avatars", name));
      }
    }
    const manifest = [MANIFEST_NAMES.bot, MANIFEST_NAMES.department].map((name) => files[prefix ? `${prefix}/${name}` : name]).find((value) => typeof value === "string");
    let named: string[] = [];
    try {
      named = typeof manifest === "string" ? namedFolderFiles(manifest) : [];
    } catch {
      // The folder reader refuses a manifest it can't read, in its own words.
    }
    for (const path of named) if (isSkillFilePath(path)) take(join(prefix, ...path.split("/")));
  };
  collect("");
  if (!Object.keys(files).some((path) => !path.includes("/"))) {
    const below = directories("").filter((name) => name !== "skills" && name !== "avatars");
    if (below.length === 1) collect(below[0]!);
  }
  return files;
}

export function writeFolder(dir: string, files: Record<string, string | Uint8Array>): void {
  mkdirSync(dir, { recursive: true });
  for (const [path, value] of Object.entries(files)) {
    const target = join(dir, ...path.split("/"));
    if (!inside(dir, target)) continue;
    mkdirSync(join(target, ".."), { recursive: true });
    writeFileSync(target, value);
  }
}

/** The package a folder holds, re-checked: refused when an edit put a key- or password-shaped value back in. */
