import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const runCommandMock = vi.hoisted(() => vi.fn())
const generateQrcodeImageFileMock = vi.hoisted(() => vi.fn())
const printQrcode2TerminalMock = vi.hoisted(() => vi.fn())
const readQrcodeImageContentMock = vi.hoisted(() => vi.fn())

vi.mock('../src/utils/exec', () => ({
  runCommand: runCommandMock,
}))

vi.mock('../src/utils/qrcode', () => ({
  generateQrcodeImageFile: generateQrcodeImageFileMock,
  printQrcode2Terminal: printQrcode2TerminalMock,
  readQrcodeImageContent: readQrcodeImageContentMock,
}))

const { default: AlipayCI } = await import('../src/platforms/AlipayCI')
const { default: JdCI } = await import('../src/platforms/JdCI')
const { default: SwanCI } = await import('../src/platforms/SwanCI')
const { default: TTCI } = await import('../src/platforms/TTCI')
const { default: WeappCI } = await import('../src/platforms/WeappCI')

let cwd: string
let distDir: string

beforeEach(async () => {
  cwd = await mkdtemp(join(tmpdir(), 'uni-deploy-runtime-'))
  distDir = join(cwd, 'dist')
  await mkdir(distDir, { recursive: true })

  runCommandMock.mockReset()
  generateQrcodeImageFileMock.mockReset()
  printQrcode2TerminalMock.mockReset()
  readQrcodeImageContentMock.mockReset()
})

afterEach(async () => {
  await rm(cwd, { force: true, recursive: true })
})

describe('platforms runtime behavior', () => {
  it('字节小程序缺少 shortUrl 时不会因空二维码内容崩溃', async () => {
    const ci = new TTCI({
      cwd,
      'projectPath': distDir,
      'mp-toutiao': { email: 'a@b.c', password: 'pw' },
    }, 'mp-toutiao')

    ;(ci as any).tt = {
      loginByEmail: vi.fn().mockResolvedValue(undefined),
      preview: vi.fn().mockResolvedValue({}),
      upload: vi.fn().mockResolvedValue({}),
    }

    const previewResult = await ci.preview()
    const uploadResult = await ci.upload()

    expect(previewResult.success).toBe(true)
    expect(previewResult.qrCodeContent).toBe('')
    expect(previewResult.qrCodeLocalPath).toBe('')
    expect(uploadResult.success).toBe(true)
    expect(uploadResult.qrCodeContent).toBe('')
    expect(uploadResult.qrCodeLocalPath).toBe('')
    expect(printQrcode2TerminalMock).not.toHaveBeenCalled()
  })

  it('支付宝小程序上传成功后拉取二维码失败仍返回 success: true', async () => {
    const ci = new AlipayCI({
      cwd,
      'projectPath': distDir,
      'version': '2.0.0',
      'mp-alipay': { appid: '2021', toolId: 'tool', privateKey: 'pk' },
    }, 'mp-alipay')

    ;(ci as any).minidev = {
      minidev: {
        app: {
          getUploadedVersion: vi.fn().mockResolvedValue('1.0.0'),
        },
        upload: vi.fn().mockResolvedValue({
          experienceQrCodeUrl: 'https://example.com/exp.png',
        }),
      },
    }

    readQrcodeImageContentMock.mockRejectedValue(new Error('network timeout'))

    const result = await ci.upload()

    expect(result.success).toBe(true)
    expect(result.qrCodeContent).toBe('')
    expect(result.qrCodeLocalPath).toBe('')
  })

  it('京东小程序使用 .png 输出路径且上传后二维码拉取失败仍返回 success: true', async () => {
    const ci = new JdCI({
      cwd,
      'projectPath': distDir,
      'version': '1.2.3',
      'mp-jd': { privateKey: 'pk' },
    }, 'mp-jd')

    ;(ci as any).jdCi = {
      upload: vi.fn().mockResolvedValue({
        imgUrl: 'https://example.com/jd.png',
      }),
    }

    readQrcodeImageContentMock.mockResolvedValueOnce('jd-qr-content')
    generateQrcodeImageFileMock.mockResolvedValueOnce(undefined)

    const okResult = await ci.upload()
    expect(okResult.success).toBe(true)
    expect(okResult.qrCodeLocalPath).toBe(join(distDir, 'upload.png'))
    expect(generateQrcodeImageFileMock).toHaveBeenCalledWith(join(distDir, 'upload.png'), 'jd-qr-content')

    readQrcodeImageContentMock.mockRejectedValueOnce(new Error('fetch failed'))
    const qrFailResult = await ci.upload()
    expect(qrFailResult.success).toBe(true)
    expect(qrFailResult.qrCodeContent).toBe('')
    expect(qrFailResult.qrCodeLocalPath).toBe('')
  })

  it('微信小程序上传后生成二维码文件失败时返回空 qrCodeLocalPath', async () => {
    const ci = new WeappCI({
      cwd,
      'projectPath': distDir,
      'version': '1.0.0',
      'mp-weixin': { appid: 'wx123', privateKey: 'pk' },
    }, 'mp-weixin')

    ;(ci as any).ci = {
      upload: vi.fn().mockResolvedValue({}),
    }
    ;(ci as any).project = {}

    generateQrcodeImageFileMock.mockRejectedValue(new Error('disk full'))

    const result = await ci.upload()

    expect(result.success).toBe(true)
    expect(result.qrCodeContent).toContain('wx123')
    expect(result.qrCodeLocalPath).toBe('')
  })

  it('百度小程序经由 process.execPath 执行并保留首行为空的 stderr 与纯 stdout 错误', async () => {
    const ci = new SwanCI({
      cwd,
      'projectPath': distDir,
      'version': '1.0.0',
      'mp-baidu': { token: 'tk' },
    }, 'mp-baidu')

    ;(ci as any).swanBin = '/fake/swan-toolkit/bin/swan'

    runCommandMock.mockResolvedValueOnce({
      exitCode: 1,
      stdout: '',
      stderr: '\n真实错误细节\n第二行',
    })
    const previewFail = await ci.preview()
    expect(runCommandMock).toHaveBeenCalledWith(
      process.execPath,
      expect.arrayContaining(['/fake/swan-toolkit/bin/swan', 'preview']),
    )
    expect(previewFail.success).toBe(false)
    expect(previewFail.error?.message).toContain('真实错误细节')

    runCommandMock.mockResolvedValueOnce({
      exitCode: 1,
      stdout: 'stdout 错误信息',
      stderr: '',
    })
    const uploadFail = await ci.upload()
    expect(uploadFail.success).toBe(false)
    expect(uploadFail.error?.message).toBe('stdout 错误信息')

    runCommandMock.mockResolvedValueOnce({
      exitCode: 0,
      stdout: 'not json',
      stderr: '',
    })
    const uploadBadJson = await ci.upload()
    expect(uploadBadJson.success).toBe(true)
    expect(uploadBadJson.qrCodeContent).toBe('')
    expect(uploadBadJson.qrCodeLocalPath).toBe('')
  })
})
