import { Readable } from 'node:stream'
import { Zip, ZipPassThrough } from 'fflate'
import { fromRandomAccessReaderPromise, RandomAccessReader } from 'yauzl'

export class ImportError extends Error {
  constructor(public code: 'TOO_LARGE' | 'UNSUPPORTED' | 'BAD_FILE' | 'EMPTY') {
    super(code)
  }
}

const MAX_ENTRY_BYTES = 15 * 1024 * 1024
const MAX_TOTAL_UNZIPPED = 300 * 1024 * 1024
export type ArchiveFiles = Map<string, () => Promise<Buffer>>

// 直接读取 multipart File 的指定范围，避免为整个压缩包再分配一份 ArrayBuffer。
class BlobReader extends RandomAccessReader {
  constructor(private readonly file: Blob) {
    super()
  }

  // 目录和本地文件头是短随机读，不为每个字段创建管道。
  read(
    target: Buffer,
    offset: number,
    length: number,
    position: number,
    done: (error: Error | null) => void,
  ) {
    this.file
      .slice(position, position + length)
      .arrayBuffer()
      .then((bytes) => {
        if (bytes.byteLength !== length)
          return done(new ImportError('BAD_FILE'))
        target.set(new Uint8Array(bytes), offset)
        done(null)
      }, done)
  }

  _readStreamForRange(start: number, end: number) {
    return Readable.from(this.file.slice(start, end).stream(), {
      objectMode: false,
    })
  }
}

export async function withArchive<T>(
  file: Blob,
  accept: (name: string) => boolean,
  consume: (files: ArchiveFiles) => Promise<T>,
) {
  const zip = await fromRandomAccessReaderPromise(
    new BlobReader(file),
    file.size,
    {
      autoClose: false,
      validateEntrySizes: true,
    },
  )
  try {
    const files: ArchiveFiles = new Map()
    let total = 0
    for await (const entry of zip.eachEntry()) {
      const name = entry.fileName
      if (
        name.startsWith('__MACOSX/') ||
        /(^|\/)\./.test(name) ||
        !accept(name)
      )
        continue
      if (entry.uncompressedSize > MAX_ENTRY_BYTES) continue
      total += entry.uncompressedSize
      if (total > MAX_TOTAL_UNZIPPED) throw new ImportError('TOO_LARGE')
      files.set(name, async () => {
        // 自家导出的 WebP 不再压缩，文件头和边界由 yauzl 校验。
        if (entry.compressionMethod === 0 && !entry.isEncrypted()) {
          const { fileDataStart } = await zip.readLocalFileHeaderPromise(
            entry,
            { minimal: true },
          )
          const data = file.slice(
            fileDataStart,
            fileDataStart + entry.compressedSize,
          )
          return Buffer.from(await data.arrayBuffer())
        }
        const stream = await zip.openReadStreamPromise(entry)
        const result = Buffer.alloc(entry.uncompressedSize)
        let offset = 0
        for await (const chunk of stream) {
          result.set(chunk, offset)
          offset += chunk.length
        }
        if (offset !== result.length) throw new ImportError('BAD_FILE')
        return result
      })
    }
    return await consume(files)
  } finally {
    zip.close()
  }
}

export type ArchiveEntry = { name: string; data: Uint8Array }

// ZipPassThrough 同步产生当前文件的头、数据和尾。消费者读取后才请求下一张图片。
async function* encode(entries: AsyncIterable<ArchiveEntry>) {
  const chunks: Uint8Array[] = []
  const archive = new Zip((error, chunk) => {
    if (error) throw error
    chunks.push(chunk)
  })
  try {
    for await (const { name, data } of entries) {
      const entry = new ZipPassThrough(name)
      archive.add(entry)
      entry.push(data, true)
      yield* chunks.splice(0)
    }
    archive.end()
    yield* chunks
  } finally {
    archive.terminate()
  }
}

export function streamArchive(entries: AsyncIterable<ArchiveEntry>) {
  const source = encode(entries)
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const chunk = await source.next()
      if (chunk.done) controller.close()
      else controller.enqueue(chunk.value)
    },
    async cancel() {
      await source.return(undefined)
    },
  })
}
