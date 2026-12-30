import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { PLATFORM_LABELS, PLATFORMS } from '../src/constants'
import { createCI, normalizePlatform, normalizePlatforms } from '../src/deploy'

describe('normalizePlatform', () => {
  it.each([...PLATFORMS])('标准平台名 %s 原样返回', (platform) => {
    expect(normalizePlatform(platform)).toBe(platform)
  })

  it('忽略大小写与首尾空白', () => {
    expect(normalizePlatform('MP-WEIXIN')).toBe('mp-weixin')
    expect(normalizePlatform('  mp-weixin  ')).toBe('mp-weixin')
  })

  it('无法识别的平台返回 undefined 而不是抛出', () => {
    expect(normalizePlatform('mp-h5')).toBeUndefined()
    expect(normalizePlatform('')).toBeUndefined()
    expect(normalizePlatform('app')).toBeUndefined()
  })

  it('不再接受平台别名', () => {
    expect(normalizePlatform('weapp')).toBeUndefined()
    expect(normalizePlatform('alipay')).toBeUndefined()
    expect(normalizePlatform('tt')).toBeUndefined()
  })
})

describe('normalizePlatforms', () => {
  it('批量归一化并保留顺序', () => {
    expect(normalizePlatforms(['mp-weixin', 'mp-alipay', 'mp-toutiao'])).toEqual([
      'mp-weixin',
      'mp-alipay',
      'mp-toutiao',
    ])
  })

  it('空列表返回空列表', () => {
    expect(normalizePlatforms([])).toEqual([])
  })

  it('包含非法平台时抛出并提示支持的平台', () => {
    expect(() => normalizePlatforms(['mp-h5'])).toThrow(/不支持的小程序平台/)
    expect(() => normalizePlatforms(['mp-h5'])).toThrow(/mp-weixin/)
    expect(() => normalizePlatforms(['weapp'])).toThrow(/不支持的小程序平台/)
  })
})

describe('platform labels', () => {
  it('每个平台都能取到用于日志的中文名', () => {
    for (const platform of PLATFORMS) {
      expect(PLATFORM_LABELS[platform]).toMatch(/[\u4E00-\u9FA5]/)
    }
  })
})

describe('createCI', () => {
  /** 构造一份能让 BaseCI 通过校验的最小配置 */
  function configFor(...platforms: string[]) {
    return {
      cwd: process.cwd(),
      projectPath: 'dist',
      ...Object.fromEntries(platforms.map(platform => [
        platform,
        { appid: 'x' },
      ])),
    } as any
  }

  it('非法平台名抛出异常', () => {
    expect(() => createCI('mp-h5', configFor('mp-h5'))).toThrow(/不支持的小程序平台/)
    expect(() => createCI('weapp', configFor('mp-weixin'))).toThrow(/不支持的小程序平台/)
  })

  it('各平台均可实例化，且不依赖平台官方 CI 包', () => {
    for (const platform of PLATFORMS) {
      const ci = createCI(platform, configFor(platform))
      expect(ci.platform).toBe(platform)
    }
  })

  it('缺少平台配置时给出指向 unh.config.ts 的提示', () => {
    expect(() => createCI('mp-weixin', configFor())).toThrow(/unh\.config\.ts 的 "deploy" 字段/)
  })

  it('找不到构建产物目录时提示先执行构建', () => {
    const config = {
      'cwd': process.cwd(),
      'mp-weixin': { appid: 'x' },
    } as any
    expect(() => createCI('mp-weixin', config)).toThrow(/找不到 "mp-weixin" 的构建产物目录/)
  })

  it('open 动作跳过无关上传依赖与私钥校验', async () => {
    const cwd = await mkdtemp(join(tmpdir(), 'uni-deploy-open-'))
    try {
      await mkdir(join(cwd, 'dist'))
      const config = {
        cwd,
        'projectPath': 'dist',
        'mp-weixin': {},
        'mp-baidu': {},
        'mp-dingtalk': {},
        'mp-jd': {},
      } as any

      for (const platform of [
        'mp-weixin',
        'mp-baidu',
        'mp-dingtalk',
        'mp-jd',
      ] as const) {
        const ci = createCI(platform, config)
        await expect(Promise.resolve().then(() => ci.init('open'))).resolves.toBeUndefined()
      }
    }
    finally {
      await rm(cwd, { force: true, recursive: true })
    }
  })

  it('京东小程序执行 open 动作时抛出不支持错误', async () => {
    const cwd = await mkdtemp(join(tmpdir(), 'uni-deploy-jd-'))
    try {
      await mkdir(join(cwd, 'dist'))
      const ci = createCI('mp-jd', {
        cwd,
        'projectPath': 'dist',
        'mp-jd': {},
      } as any)

      await ci.init('open')
      await expect(ci.open()).rejects.toThrow(/不支持 "open"/)
    }
    finally {
      await rm(cwd, { force: true, recursive: true })
    }
  })

  it('缺少必填凭据时抛出包含字段名的明确错误', async () => {
    const cwd = await mkdtemp(join(tmpdir(), 'uni-deploy-creds-'))
    try {
      await mkdir(join(cwd, 'dist'))

      const registerMockPkg = async (name: string) => {
        const pkgDir = join(cwd, 'node_modules', name)
        await mkdir(pkgDir, { recursive: true })
        await writeFile(
          join(pkgDir, 'package.json'),
          JSON.stringify({ name, main: 'index.js' }),
          'utf-8',
        )
        await writeFile(join(pkgDir, 'index.js'), 'module.exports = {}', 'utf-8')
      }

      await registerMockPkg('miniprogram-ci')
      await registerMockPkg('minidev')
      await registerMockPkg('tt-ide-cli')

      await expect(Promise.resolve().then(() => createCI('mp-weixin', {
        cwd,
        'projectPath': 'dist',
        'mp-weixin': { privateKey: 'k' },
      } as any).init('upload'))).rejects.toThrow(/"mp-weixin" 需要配置 appid/)

      await expect(Promise.resolve().then(() => createCI('mp-alipay', {
        cwd,
        'projectPath': 'dist',
        'mp-alipay': { appid: 'a', privateKey: 'k' },
      } as any).init('upload'))).rejects.toThrow(/"mp-alipay" 需要配置 toolId/)

      await expect(Promise.resolve().then(() => createCI('mp-toutiao', {
        cwd,
        'projectPath': 'dist',
        'mp-toutiao': { email: 'a@b.c' },
      } as any).init('upload'))).rejects.toThrow(/"mp-toutiao" 需要配置 email 和 password/)

      await expect(Promise.resolve().then(() => createCI('mp-baidu', {
        cwd,
        'projectPath': 'dist',
        'mp-baidu': {},
      } as any).init('upload'))).rejects.toThrow(/"mp-baidu" 需要配置 token/)

      await expect(Promise.resolve().then(() => createCI('mp-jd', {
        cwd,
        'projectPath': 'dist',
        'mp-jd': {},
      } as any).init('upload'))).rejects.toThrow(/"mp-jd" 需要配置 privateKey/)

      await expect(Promise.resolve().then(() => createCI('mp-dingtalk', {
        cwd,
        'projectPath': 'dist',
        'mp-dingtalk': { appid: 'd' },
      } as any).init('upload'))).rejects.toThrow(/"mp-dingtalk" 需要配置 token/)
    }
    finally {
      await rm(cwd, { force: true, recursive: true })
    }
  })
})
