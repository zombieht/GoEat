import 'server-only'
import sharp from 'sharp'

/** 以实际图片格式为准，限制解码像素并统一视觉模型输入。 */
export async function prepareVisionImage(file: File): Promise<string> {
  const image = sharp(Buffer.from(await file.arrayBuffer()), {
    limitInputPixels: 16_000_000,
  })
  const { format } = await image.metadata()
  if (!['jpeg', 'png', 'webp'].includes(format))
    throw new Error('INVALID_FORMAT')
  const jpeg = await image
    .rotate()
    .resize(2048, 2048, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 88 })
    .toBuffer()
  return 'data:image/jpeg;base64,' + jpeg.toString('base64')
}
