/** @file Just enough of the ZIP format to write an export and read one back. */

import { crc32, deflateRawSync, inflateRawSync } from "node:zlib";

import { HttpError } from "../shared/errors.ts";

/** One file in a ZIP. */
export interface ZipEntry {
  readonly name: string;
  readonly bytes: Uint8Array;
}

/** Writes ZIP files. */
export class ZipWriter {
  static readonly #version = 20;

  /** Write a ZIP piece by piece, holding one file in memory at a time. */
  static async *write(
    entries: AsyncIterable<ZipEntry>,
    at: Date,
  ): AsyncGenerator<Uint8Array> {
    const directory: Buffer[] = [];
    let offset = 0;
    for await (const entry of entries) {
      const deflated = deflateRawSync(entry.bytes);
      const smaller = deflated.byteLength < entry.bytes.byteLength;
      const packed = smaller ? deflated : entry.bytes;
      const fields = ZipWriter.#sharedFields(
        entry,
        packed,
        smaller ? ZipReader.deflated : ZipReader.stored,
        at,
      );
      const name = Buffer.from(entry.name);
      const header = Buffer.concat([
        ZipWriter.#uint32(ZipReader.local),
        fields,
        Buffer.alloc(2),
        name,
      ]);
      yield header;
      yield packed;
      directory.push(
        Buffer.concat([
          ZipWriter.#uint32(ZipReader.central),
          Buffer.from([ZipWriter.#version, 0]),
          fields,
          // No extra field, comment, disk number, or attributes.
          Buffer.alloc(12),
          ZipWriter.#uint32(offset),
          name,
        ]),
      );
      offset += header.byteLength + packed.byteLength;
    }
    const central = Buffer.concat(directory);
    const end = Buffer.alloc(ZipReader.endSize);
    end.writeUInt32LE(ZipReader.end, 0);
    end.writeUInt16LE(directory.length, 8);
    end.writeUInt16LE(directory.length, 10);
    end.writeUInt32LE(central.byteLength, 12);
    end.writeUInt32LE(offset, 16);
    yield central;
    yield end;
  }

  /** A time in the two 16-bit fields ZIP uses. */
  static #dosTime(at: Date): { readonly time: number; readonly date: number } {
    return {
      time:
        (at.getUTCHours() << 11) |
        (at.getUTCMinutes() << 5) |
        (at.getUTCSeconds() >> 1),
      date:
        ((at.getUTCFullYear() - 1980) << 9) |
        ((at.getUTCMonth() + 1) << 5) |
        at.getUTCDate(),
    };
  }

  /** The fields the local and central headers share, from the version to the name length. */
  static #sharedFields(
    entry: ZipEntry,
    packed: Uint8Array,
    method: number,
    at: Date,
  ): Buffer {
    const fields = Buffer.alloc(24);
    const { time, date } = ZipWriter.#dosTime(at);
    fields.writeUInt16LE(ZipWriter.#version, 0);
    fields.writeUInt16LE(ZipReader.utf8Flag, 2);
    fields.writeUInt16LE(method, 4);
    fields.writeUInt16LE(time, 6);
    fields.writeUInt16LE(date, 8);
    fields.writeUInt32LE(crc32(entry.bytes), 10);
    fields.writeUInt32LE(packed.byteLength, 14);
    fields.writeUInt32LE(entry.bytes.byteLength, 18);
    fields.writeUInt16LE(Buffer.byteLength(entry.name), 22);
    return fields;
  }

  /** A 32-bit number as bytes. */
  static #uint32(value: number): Buffer {
    const bytes = Buffer.alloc(4);
    bytes.writeUInt32LE(value);
    return bytes;
  }
}

/** What the directory says about one file. */
interface Listed {
  readonly name: string;
  readonly method: number;
  readonly crc: number;
  readonly packedSize: number;
  readonly size: number;
  readonly offset: number;
}

/** Reads ZIP files that may be damaged, or made to do harm. */
export class ZipReader {
  static readonly local = 0x04034b50;
  static readonly central = 0x02014b50;
  static readonly end = 0x06054b50;
  static readonly #localSize = 30;
  static readonly #centralSize = 46;
  static readonly endSize = 22;
  static readonly #maxComment = 0xffff;
  /** Names are UTF-8. */
  static readonly utf8Flag = 0x0800;
  static readonly stored = 0;
  static readonly deflated = 8;
  /** How much may be unpacked from one ZIP, so that many small files cannot fill the memory or disk. */
  static readonly #maxUnpacked = 2 * 1024 * 1024 * 1024;

  /**
   * The files in a ZIP by name. Each is unpacked only when it is read, and no more than `limit`
   * bytes from all of them.
   */
  static read(
    bytes: Uint8Array,
    limit = ZipReader.#maxUnpacked,
  ): ReadonlyMap<string, (maxSize: number) => Uint8Array> {
    const zip = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let left = limit;
    return ZipReader.#reading(
      () =>
        new Map(
          [...ZipReader.#distinct(ZipReader.#listing(zip))].map(
            ([name, listed]) => [
              name,
              (maxSize) =>
                ZipReader.#reading(() => {
                  const most = Math.min(maxSize, left);
                  // Counted first, as a damaged file takes as much work as a good one.
                  left -= Math.min(listed.size, most);
                  return ZipReader.#contents(zip, listed, most);
                }),
            ],
          ),
        ),
    );
  }

  /** The file is not a ZIP this reader understands. */
  static #unreadable(): HttpError {
    return new HttpError(
      400,
      "badRequest",
      "That file is damaged, or is not a Waymark export",
    );
  }

  /** Where the end record starts. */
  static #endOffset(zip: Buffer): number {
    const lowest = Math.max(
      0,
      zip.byteLength - ZipReader.endSize - ZipReader.#maxComment,
    );
    for (let at = zip.byteLength - ZipReader.endSize; at >= lowest; at--) {
      if (zip.readUInt32LE(at) === ZipReader.end) {
        return at;
      }
    }
    throw ZipReader.#unreadable();
  }

  /** Read the directory at the end of a ZIP. */
  static #listing(zip: Buffer): Listed[] {
    const end = ZipReader.#endOffset(zip);
    const count = zip.readUInt16LE(end + 10);
    let at = zip.readUInt32LE(end + 16);
    return Array.from({ length: count }, () => {
      if (zip.readUInt32LE(at) !== ZipReader.central) {
        throw ZipReader.#unreadable();
      }
      const nameEnd = at + ZipReader.#centralSize + zip.readUInt16LE(at + 28);
      const listed: Listed = {
        name: zip.toString("utf8", at + ZipReader.#centralSize, nameEnd),
        method: zip.readUInt16LE(at + 10),
        crc: zip.readUInt32LE(at + 16),
        packedSize: zip.readUInt32LE(at + 20),
        size: zip.readUInt32LE(at + 24),
        offset: zip.readUInt32LE(at + 42),
      };
      at = nameEnd + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
      return listed;
    });
  }

  /** Read one file's bytes, checking them against the directory. */
  static #contents(zip: Buffer, listed: Listed, maxSize: number): Uint8Array {
    const { offset, packedSize, size, method, crc } = listed;
    if (size > maxSize || zip.readUInt32LE(offset) !== ZipReader.local) {
      throw ZipReader.#unreadable();
    }
    const start =
      offset +
      ZipReader.#localSize +
      zip.readUInt16LE(offset + 26) +
      zip.readUInt16LE(offset + 28);
    const packed = zip.subarray(start, start + packedSize);
    // The limit stops a small file from unpacking into a huge one.
    const bytes =
      method === ZipReader.deflated
        ? inflateRawSync(packed, { maxOutputLength: Math.max(1, size) })
        : packed;
    if (bytes.byteLength !== size || crc32(bytes) !== crc) {
      throw ZipReader.#unreadable();
    }
    return bytes;
  }

  /** Run a read, turning reads past the end and broken compression into one clear error. */
  static #reading<T>(read: () => T): T {
    try {
      return read();
    } catch (error: unknown) {
      throw error instanceof HttpError ? error : ZipReader.#unreadable();
    }
  }

  /** The files a ZIP lists, with a number added to a name that is there already. */
  static #distinct(files: readonly Listed[]): Map<string, Listed> {
    const named = new Map<string, Listed>();
    const counts = new Map<string, number>();
    for (const file of files) {
      let { name } = file;
      while (named.has(name)) {
        const count = (counts.get(file.name) ?? 1) + 1;
        counts.set(file.name, count);
        name = file.name.replace(/(\.[^./]*)?$/, ` (${String(count)})$1`);
      }
      named.set(name, file);
    }
    return named;
  }
}
