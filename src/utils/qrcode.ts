import { Buffer } from 'node:buffer'

import { existsSync } from 'node:fs'
import { consola } from 'consola'
import { Jimp } from 'jimp'
import jsQR from 'jsqr'
import QRCode from 'qrcode'

const REMOTE_URL_RE = /^(?:https?:|data:)/i
const QR_FETCH_TIMEOUT_MS = 30_000

/**
 * 读取二维码图片中的文本内容。
 *
 * 传入本地路径时直接读取文件，传入网络地址或 data URI 时先下载再解析。
 *
 * @param image 图片路径或网络地址
 */
export async function readQrcodeImageContent(image: string): Promise<string> {
  let input: Buffer | string = image

  if (REMOTE_URL_RE.test(image)) {
    const response = await fetch(image, {
      signal: AbortSignal.timeout(QR_FETCH_TIMEOUT_MS),
    })
    if (!response.ok) {
      throw new Error(`下载二维码图片失败：${response.status} ${response.statusText}`)
    }
    input = Buffer.from(await response.arrayBuffer())
  }
  else if (!existsSync(image)) {
    throw new Error(`二维码图片文件不存在：${image}`)
  }

  const parsed = await Jimp.read(input)
  const scanData = jsQR(
    new Uint8ClampedArray(parsed.bitmap.data),
    parsed.bitmap.width,
    parsed.bitmap.height,
  )

  if (!scanData) {
    throw new Error('扫描器 jsqr 未能识别出二维码内容')
  }

  return scanData.data
}

/**
 * 将文本内容转换成二维码输出在控制台上。
 */
export async function printQrcode2Terminal(content: string): Promise<void> {
  const terminal = await QRCode.toString(content, { type: 'terminal', small: true })
  consola.log(terminal)
}

/**
 * 生成二维码图片到指定路径。
 */
export async function generateQrcodeImageFile(path: string, content: string): Promise<void> {
  await QRCode.toFile(path, content, {
    errorCorrectionLevel: 'L',
    type: 'png',
  })
}
