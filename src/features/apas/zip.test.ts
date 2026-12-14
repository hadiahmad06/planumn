import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { crc32, makeZip } from "./zip";

describe("makeZip", () => {
  it("computes the standard CRC-32", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });

  it("round-trips through a real unzip (python zipfile), including a UTF-8 name", () => {
    const files = [
      { name: "apas-Computer-Science-2026-12-13.html", data: "<p>hello</p>" },
      { name: "apas-Électrique.html", data: "ünïcode ✓" },
      { name: "empty.html", data: "" },
    ];
    const dir = mkdtempSync(path.join(tmpdir(), "zip-"));
    const file = path.join(dir, "t.zip");
    writeFileSync(file, makeZip(files));
    const script =
      "import sys,zipfile,json;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;" +
      "print(json.dumps({i.filename:z.read(i).decode('utf-8') for i in z.infolist()}))";
    const out = JSON.parse(
      execFileSync("python3", ["-I", "-c", script, file], { encoding: "utf8" }),
    );
    expect(out).toEqual(Object.fromEntries(files.map((f) => [f.name, f.data])));
    expect(readFileSync(file).subarray(0, 4)).toEqual(
      Buffer.from([0x50, 0x4b, 3, 4]),
    );
  });
});
