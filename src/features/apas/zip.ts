/**
 * A tiny store-only (no compression) zip writer, so "Save copies" needs no dependency (Hadi's Claude).
 * Local file headers, a central directory, CRC-32, UTF-8 file names. Runs in the browser; nothing is uploaded.
 */
export interface ZipFile {
  name: string;
  data: string | Uint8Array;
}

const TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** MS-DOS date and time fields for a local time (years 1980 to 2107). */
function dosStamp(d: Date): { date: number; time: number } {
  const year = Math.min(2107, Math.max(1980, d.getFullYear()));
  return {
    date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
  };
}

export function makeZip(
  files: readonly ZipFile[],
  now = new Date(),
): Uint8Array {
  const enc = new TextEncoder();
  const { date, time } = dosStamp(now);
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const header = (size: number) => {
    const b = new Uint8Array(size);
    return { b, v: new DataView(b.buffer) };
  };
  for (const f of files) {
    const name = enc.encode(f.name);
    const data = typeof f.data === "string" ? enc.encode(f.data) : f.data;
    const crc = crc32(data);
    const local = header(30 + name.length);
    local.v.setUint32(0, 0x04034b50, true);
    local.v.setUint16(4, 20, true); // version needed
    local.v.setUint16(6, 0x0800, true); // UTF-8 names
    local.v.setUint16(8, 0, true); // stored
    local.v.setUint16(10, time, true);
    local.v.setUint16(12, date, true);
    local.v.setUint32(14, crc, true);
    local.v.setUint32(18, data.length, true);
    local.v.setUint32(22, data.length, true);
    local.v.setUint16(26, name.length, true);
    local.b.set(name, 30);
    const cd = header(46 + name.length);
    cd.v.setUint32(0, 0x02014b50, true);
    cd.v.setUint16(4, 20, true); // version made by
    cd.v.setUint16(6, 20, true);
    cd.v.setUint16(8, 0x0800, true);
    cd.v.setUint16(10, 0, true);
    cd.v.setUint16(12, time, true);
    cd.v.setUint16(14, date, true);
    cd.v.setUint32(16, crc, true);
    cd.v.setUint32(20, data.length, true);
    cd.v.setUint32(24, data.length, true);
    cd.v.setUint16(28, name.length, true);
    cd.v.setUint32(42, offset, true);
    cd.b.set(name, 46);
    central.push(cd.b);
    parts.push(local.b, data);
    offset += local.b.length + data.length;
  }
  const size = central.reduce((n, c) => n + c.length, 0);
  const end = header(22);
  end.v.setUint32(0, 0x06054b50, true);
  end.v.setUint16(8, files.length, true);
  end.v.setUint16(10, files.length, true);
  end.v.setUint32(12, size, true);
  end.v.setUint32(16, offset, true);
  const all = [...parts, ...central, end.b];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of all) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
