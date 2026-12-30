import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { generateQrcodeImageFile, readQrcodeImageContent } from '../src/utils/qrcode'

let tempDir: string

beforeEach(async () => {
  tempDir = await mkdtemp(join(tmpdir(), 'uni-deploy-qrcode-'))
})

afterEach(async () => {
  vi.unstubAllGlobals()
  await rm(tempDir, { force: true, recursive: true })
})

describe('qrcode utils', () => {
  it('本地二维码文件不存在时直接报文件不存在而非 URL 解析错误', async () => {
    const missing = join(tempDir, 'missing.png')
    await expect(readQrcodeImageContent(missing)).rejects.toThrow(/二维码图片文件不存在/)
  })

  it('生成并回读本地 PNG 二维码内容一致', async () => {
    const filePath = join(tempDir, 'roundtrip.png')
    const expected = 'https://uni-helper.js.org/deploy'

    await generateQrcodeImageFile(filePath, expected)
    const content = await readQrcodeImageContent(filePath)

    expect(content).toBe(expected)
  })

  it('远程二维码下载失败时抛出 HTTP 错误信息并附带超时 signal', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('not found', {
      status: 404,
      statusText: 'Not Found',
    }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(readQrcodeImageContent('https://example.com/qr.png'))
      .rejects
      .toThrow(/下载二维码图片失败：404 Not Found/)

    expect(fetchMock).toHaveBeenCalledWith(
      'https://example.com/qr.png',
      expect.objectContaining({
        signal: expect.any(AbortSignal),
      }),
    )
  })
})
