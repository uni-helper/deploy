import type { DeployAction } from '../constants'
import type { DeployResult, MpJdConfig } from '../types'

import { join } from 'node:path'
import BaseCI, { toError } from '../BaseCI'
import { logger } from '../logger'
import { loadPackage } from '../utils/npm'

import { readQrcodeImageContent } from '../utils/qrcode'

/**
 * 京东小程序 CI。
 *
 * 文档地址：https://mp-docs.jd.com/doc/dev/devtools/1597
 */
export default class JdCI extends BaseCI {
  private jdCi: any

  private get options(): MpJdConfig {
    return this.platformConfig as MpJdConfig
  }

  init(action?: DeployAction): void {
    this.assertProjectPath()

    if (action === 'open') {
      return
    }

    this.assertOption(this.options.privateKey, 'privateKey')
    this.jdCi = loadPackage('jd-miniprogram-ci', this.cwd)
  }

  async open(): Promise<void> {
    throw new Error('京东小程序不支持 "open" 动作打开开发者工具')
  }

  async preview(): Promise<DeployResult> {
    const { privateKey, ignores } = this.options
    const previewQrcodePath = join(this.projectPath, 'preview.png')

    try {
      logger.start(`预览${this.label}`)
      logger.info(`本次预览版本号为："${this.version}"，描述为："${this.desc}"`)

      const result = await this.jdCi.preview({
        desc: this.desc,
        privateKey,
        projectPath: this.projectPath,
        uv: this.version,
        qrcodeFormat: 'image',
        ignores,
      })

      let qrcodeContent = ''
      if (result?.imgUrl) {
        try {
          qrcodeContent = await readQrcodeImageContent(result.imgUrl)
        }
        catch (error) {
          logger.error(`获取预览二维码失败：${toError(error).message}`)
        }
      }

      const qrCode = await this.emitQrCode(qrcodeContent, previewQrcodePath)
      if (qrCode.qrCodeContent) {
        logger.info(`预览二维码已生成，存储在："${qrCode.qrCodeLocalPath || previewQrcodePath}"，二维码内容是："${qrCode.qrCodeContent}"`)
      }

      return this.previewResult(qrCode)
    }
    catch (error) {
      logger.error(`预览失败 ${new Date().toLocaleString()}\n${toError(error).message}`)
      return this.failureResult(error, 'preview')
    }
  }

  async upload(): Promise<DeployResult> {
    const { privateKey, robot, ignores } = this.options
    const uploadQrcodePath = join(this.projectPath, 'upload.png')

    try {
      logger.start(`上传代码到${this.label}后台`)
      logger.info(`本次上传版本号为："${this.version}"，上传描述为："${this.desc}"`)

      const result = await this.jdCi.upload({
        desc: this.desc,
        privateKey,
        projectPath: this.projectPath,
        uv: this.version,
        qrcodeFormat: 'image',
        robot,
        ignores,
      })

      let qrcodeContent = ''
      if (result?.imgUrl) {
        try {
          qrcodeContent = await readQrcodeImageContent(result.imgUrl)
        }
        catch (error) {
          logger.error(`获取体验版二维码失败：${toError(error).message}`)
        }
      }

      const qrCode = await this.emitQrCode(qrcodeContent, uploadQrcodePath)
      if (qrCode.qrCodeContent) {
        logger.info(`体验版二维码已生成，存储在："${qrCode.qrCodeLocalPath || uploadQrcodePath}"，二维码内容是："${qrCode.qrCodeContent}"`)
      }

      return this.uploadResult(qrCode)
    }
    catch (error) {
      logger.error(`上传失败 ${new Date().toLocaleString()}\n${toError(error).message}`)
      return this.failureResult(error, 'upload')
    }
  }
}
