// Uncompressed ZIP, UTF-8 names. Keep each file as its own Blob part.
const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  let x = i;
  for (let bit = 0; bit < 8; bit++) x = (x >>> 1) ^ ((x & 1) ? 0xedb88320 : 0);
  return x >>> 0;
});

export function zipChecksum(bytes:Uint8Array) {
  let crc=0xffffffff;
  for (const byte of bytes) crc=(crc>>>8)^crcTable[(crc^byte)&255];
  return (~crc)>>>0;
}

export function validPath(path: string) {
  const device=/^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[1-9\u00b9\u00b2\u00b3]) *(?:\.|$)/i;
  return path.split('/').every(part => !device.test(part) && part.length && !part.startsWith('.') && !/[\\:*?"<>|\x00-\x1f]|[. ]$/.test(part));
}

export function projectZip(files: [string, string | Uint8Array<ArrayBuffer>][]) {
  if (files.length > 65535) throw new Error('Too many entries for ZIP32. Save a project folder instead.');
  const encoder = new TextEncoder();
  const chunks: BlobPart[] = [], directory: BlobPart[] = [];
  const seen = new Set<string>();
  let offset = 0, size = 0;
  for (const [path, text] of files) {
    const name = encoder.encode(path);
    if (!validPath(path) || seen.has(path.toLowerCase()) || name.length > 65535) throw new Error('Invalid or duplicate project path ' + path);
    seen.add(path.toLowerCase());
    const data = typeof text==='string'?encoder.encode(text):text;
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x800, true);
    local.setUint16(12, 33, true);
    local.setUint32(14, zipChecksum(data), true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    chunks.push(local.buffer, name, data);
    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    new Uint8Array(central.buffer, 6, 26).set(new Uint8Array(local.buffer, 4));
    central.setUint32(42, offset, true);
    directory.push(central.buffer, name);
    size += 46 + name.length;
    offset += 30 + name.length + data.length;
    if (offset + size + 22 > 0xffffffff) throw new Error('Project exceeds ZIP32 size. Save a project folder instead.');
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  return new Blob([...chunks, ...directory, end.buffer], { type: 'application/zip' });
}
