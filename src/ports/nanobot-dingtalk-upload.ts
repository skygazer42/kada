// Adapted from HKUDS/nanobot@7379c99f71413bdf13bc6644d5a478fda6be990b (MIT).
// DingTalkChannel._zip_bytes/_normalize_upload_payload; source and license: third_party/nanobot/DELIVERY-COMPLETION-SOURCES.json.
import { basename, extname, parse } from 'node:path';
import { crc32, deflateRawSync } from 'node:zlib';

function zipBytes(filename: string, data: ArrayBuffer) {
  const name = Buffer.from(filename || 'attachment.bin'), bytes = Buffer.from(data);
  const compressed = deflateRawSync(bytes), checksum = crc32(bytes), now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  // shortcut: one file under the existing attachment cap; use ZIP64 if that cap ever exceeds 4 GiB.
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(0x0800, 6);
  local.writeUInt16LE(8, 8);
  local.writeUInt16LE(time, 10);
  local.writeUInt16LE(date, 12);
  local.writeUInt32LE(checksum, 14);
  local.writeUInt32LE(compressed.length, 18);
  local.writeUInt32LE(bytes.length, 22);
  local.writeUInt16LE(name.length, 26);

  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(0x0314, 4);
  local.copy(central, 6, 4, 30);
  central.writeUInt32LE(0o600 << 16, 38);

  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + name.length, 12);
  end.writeUInt32LE(local.length + name.length + compressed.length, 16);
  const archive = Buffer.concat([local, name, compressed, central, name, end]);
  return { data: Uint8Array.from(archive).buffer, filename: (parse(filename).name || 'attachment') + '.zip', contentType: 'application/zip' };
}

export function dingTalkUploadPayload(path: string, data: ArrayBuffer, contentType?: string) {
  const filename = basename(path);
  if (['.htm', '.html'].includes(extname(filename).toLowerCase()) || contentType === 'text/html') return zipBytes(filename, data);
  return { data, filename, contentType };
}
