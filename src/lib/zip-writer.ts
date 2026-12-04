import { once } from "node:events";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import type { Writable } from "node:stream";
import { createDeflateRaw, crc32 } from "node:zlib";

const LOCAL_SIG = 0x04034b50;
const CENTRAL_SIG = 0x02014b50;
const EOCD_SIG = 0x06054b50;
const ZIP_VERSION = 20;
const METHOD_DEFLATE = 8;
const FLAG_UTF8 = 0x0800;
const MAX_U32 = 0xffffffff;

type CentralEntry = {
  name: Buffer;
  crc: number;
  compressedSize: number;
  uncompressedSize: number;
  time: number;
  date: number;
  localOffset: number;
};

/** ZIP last-mod time/date in MS-DOS format, from a local Date. */
export function dosDateTime(d: Date): { time: number; date: number } {
  const sec = Math.floor(d.getSeconds() / 2);
  const time = sec | (d.getMinutes() << 5) | (d.getHours() << 11);
  const date =
    d.getDate() | ((d.getMonth() + 1) << 5) | ((d.getFullYear() - 1980) << 9);
  return { time, date };
}

function u16(n: number): Buffer {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(n >>> 0, 0);
  return b;
}

function u32(n: number): Buffer {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n >>> 0, 0);
  return b;
}

async function writeChunk(out: Writable, chunk: Buffer): Promise<void> {
  if (!out.write(chunk)) {
    await once(out, "drain");
  }
}

async function streamCopy(out: Writable, filePath: string): Promise<void> {
  const input = createReadStream(filePath);
  input.on("error", (err) => out.destroy(err));
  for await (const chunk of input) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    await writeChunk(out, buf);
  }
}

/**
 * Stream a PKZIP (deflate) archive to a writable stream without holding the
 * whole archive in memory. File sizes go in each local header.
 */
export class ZipWriter {
  private entries: CentralEntry[] = [];
  private offset = 0;
  private finished = false;
  private scratchDir: string | null = null;
  private scratchSeq = 0;

  constructor(
    private readonly out: Writable,
    private readonly mtime: Date = new Date()
  ) {}

  async addBuffer(name: string, data: Buffer | string): Promise<void> {
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data, "utf8");
    const crc = crc32(buf) >>> 0;
    const compressed = await deflateBuffer(buf);
    await this.writeEntry(name, crc, buf.length, compressed, null);
  }

  /** Deflate a file on disk into the archive (for large table dumps). */
  async addFile(name: string, filePath: string): Promise<void> {
    const info = await stat(filePath);
    if (info.size > MAX_U32) {
      throw new Error(`File too large for ZIP: ${name}`);
    }
    const dir = await this.ensureScratch();
    const compressedPath = join(dir, `c${this.scratchSeq++}.bin`);
    const { crc } = await deflateFileToPath(
      filePath,
      compressedPath
    );
    try {
      await this.writeEntry(
        name,
        crc,
        Number(info.size),
        null,
        compressedPath
      );
    } finally {
      await rm(compressedPath, { force: true });
    }
  }

  async finalize(): Promise<void> {
    if (this.finished) return;
    this.finished = true;
    const { time, date } = dosDateTime(this.mtime);
    const cdStart = this.offset;
    for (const entry of this.entries) {
      const header = Buffer.concat([
        u32(CENTRAL_SIG),
        u16(ZIP_VERSION),
        u16(ZIP_VERSION),
        u16(FLAG_UTF8),
        u16(METHOD_DEFLATE),
        u16(time),
        u16(date),
        u32(entry.crc),
        u32(entry.compressedSize),
        u32(entry.uncompressedSize),
        u16(entry.name.length),
        u16(0),
        u16(0),
        u16(0),
        u16(0),
        u32(0),
        u32(entry.localOffset),
        entry.name,
      ]);
      await writeChunk(this.out, header);
      this.offset += header.length;
    }
    const cdSize = this.offset - cdStart;
    if (this.entries.length > 0xffff || cdStart > MAX_U32 || cdSize > MAX_U32) {
      throw new Error("Archive exceeds ZIP32 limits");
    }
    const eocd = Buffer.concat([
      u32(EOCD_SIG),
      u16(0),
      u16(0),
      u16(this.entries.length),
      u16(this.entries.length),
      u32(cdSize),
      u32(cdStart),
      u16(0),
    ]);
    await writeChunk(this.out, eocd);
    this.offset += eocd.length;
    this.out.end();
    await once(this.out, "finish");
    if (this.scratchDir) {
      await rm(this.scratchDir, { recursive: true, force: true });
      this.scratchDir = null;
    }
  }

  private async ensureScratch(): Promise<string> {
    if (!this.scratchDir) {
      this.scratchDir = await mkdtemp(join(tmpdir(), "meut-zip-"));
    }
    return this.scratchDir;
  }

  private async writeEntry(
    name: string,
    crc: number,
    uncompressedSize: number,
    compressedBuf: Buffer | null,
    compressedPath: string | null
  ): Promise<void> {
    if (this.finished) throw new Error("ZipWriter already finalized");
    const compressedSize = compressedBuf
      ? compressedBuf.length
      : compressedPath
        ? (await stat(compressedPath)).size
        : 0;
    if (uncompressedSize > MAX_U32 || compressedSize > MAX_U32) {
      throw new Error(`File too large for ZIP: ${name}`);
    }
    const nameBuf = Buffer.from(name, "utf8");
    const { time, date } = dosDateTime(this.mtime);
    const localOffset = this.offset;
    const header = Buffer.concat([
      u32(LOCAL_SIG),
      u16(ZIP_VERSION),
      u16(FLAG_UTF8),
      u16(METHOD_DEFLATE),
      u16(time),
      u16(date),
      u32(crc),
      u32(compressedSize),
      u32(uncompressedSize),
      u16(nameBuf.length),
      u16(0),
      nameBuf,
    ]);
    await writeChunk(this.out, header);
    if (compressedBuf) {
      await writeChunk(this.out, compressedBuf);
    } else if (compressedPath) {
      await streamCopy(this.out, compressedPath);
    }
    this.offset += header.length + compressedSize;
    this.entries.push({
      name: nameBuf,
      crc,
      compressedSize,
      uncompressedSize,
      time,
      date,
      localOffset,
    });
  }
}

function deflateBuffer(buf: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const def = createDeflateRaw({ level: 9 });
    const chunks: Buffer[] = [];
    def.on("data", (c: Buffer) => chunks.push(c));
    def.on("end", () => resolve(Buffer.concat(chunks)));
    def.on("error", reject);
    def.end(buf);
  });
}

async function deflateFileToPath(
  filePath: string,
  compressedPath: string
): Promise<{ crc: number; compressedSize: number }> {
  let crc = 0;
  const input = createReadStream(filePath);
  input.on("data", (c: string | Buffer) => {
    const buf = Buffer.isBuffer(c) ? c : Buffer.from(c);
    crc = crc32(buf, crc);
  });
  const def = createDeflateRaw({ level: 9 });
  const out = createWriteStream(compressedPath);
  await pipeline(input, def, out);
  const compressedSize = (await stat(compressedPath)).size;
  return { crc: crc >>> 0, compressedSize };
}
