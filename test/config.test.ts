import type { ResolvedConfig } from '../src/types'

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const loadConfigMock = vi.hoisted(() => vi.fn())

vi.mock('unconfig', () => ({
  loadConfig: loadConfigMock,
}))

const { loadConfig, resolvePlatforms, resolveProjectPath } = await import('../src/config')

let cwd: string

beforeEach(async () => {
  cwd = await mkdtemp(join(tmpdir(), 'uni-deploy-'))
  loadConfigMock.mockReset()
  loadConfigMock.mockResolvedValue({ config: undefined, sources: [] })
})

afterEach(async () => {
  await rm(cwd, { force: true, recursive: true })
})

describe('loadConfig', () => {
  it('没有任何配置时给出 cwd 与兜底描述', async () => {
    const config = await loadConfig({}, cwd)

    expect(config.cwd).toBe(cwd)
    expect(config.desc).toBeTruthy()
    expect(config.version).toBeUndefined()
  })

  it('只读取配置文件的 deploy 字段，其余字段留给其它工具', async () => {
    loadConfigMock.mockResolvedValue({
      config: {
        // @uni-helper/unh 的字段，本工具必须忽略
        platform: { default: 'h5' },
        deploy: {
          'mp-weixin': { appid: 'wx0000000000000000' },
        },
      },
      sources: [],
    })

    const config = await loadConfig({}, cwd)

    expect(config['mp-weixin']).toEqual({ appid: 'wx0000000000000000' })
    expect(config).not.toHaveProperty('platform')
  })

  it('配置文件中没有 deploy 字段时按无配置处理', async () => {
    loadConfigMock.mockResolvedValue({
      config: {
        platform: { default: 'h5' },
      },
      sources: [],
    })

    const config = await loadConfig({}, cwd)

    expect(resolvePlatforms(config)).toEqual([])
  })

  it('deploy 字段不是对象时按无配置处理', async () => {
    loadConfigMock.mockResolvedValue({
      config: {
        deploy: ['mp-weixin'],
      },
      sources: [],
    })

    const config = await loadConfig({}, cwd)

    expect(resolvePlatforms(config)).toEqual([])
  })

  it('内联配置优先级高于配置文件', async () => {
    loadConfigMock.mockResolvedValue({
      config: {
        deploy: { desc: '来自配置文件', version: '1.0.0' },
      },
      sources: [],
    })

    const config = await loadConfig({ desc: '来自内联配置' }, cwd)

    expect(config.desc).toBe('来自内联配置')
    // 未覆盖的字段仍然取配置文件的值
    expect(config.version).toBe('1.0.0')
  })

  it('configFile 为 false 时不读取配置文件', async () => {
    const config = await loadConfig({ desc: '内联' }, cwd, { configFile: false })

    expect(loadConfigMock).not.toHaveBeenCalled()
    expect(config.desc).toBe('内联')
  })

  it('显式指定 configFile 时只读取该文件', async () => {
    loadConfigMock.mockResolvedValue({
      config: {},
      sources: [
        join(cwd, 'custom.config.ts'),
      ],
    })

    await loadConfig({}, cwd, { configFile: 'custom.config.ts' })

    expect(loadConfigMock).toHaveBeenCalledWith(
      expect.objectContaining({
        sources: [
          {
            files: 'custom.config.ts',
            extensions: [''],
          },
        ],
      }),
    )
  })

  it('显式指定不存在的 configFile 时抛出错误', async () => {
    loadConfigMock.mockResolvedValue({ config: undefined, sources: [] })

    await expect(
      loadConfig({}, cwd, { configFile: 'missing.config.ts' }),
    ).rejects.toThrow(/找不到指定的配置文件.*missing\.config\.ts/)
  })

  it('未指定 configFile 时读取 unh.config.* 的全部扩展名', async () => {
    await loadConfig({}, cwd)

    expect(loadConfigMock).toHaveBeenCalledWith(
      expect.objectContaining({
        cwd,
        sources: [
          {
            files: 'unh.config',
            extensions: ['ts', 'mts', 'cts', 'js', 'mjs', 'cjs'],
          },
        ],
      }),
    )
  })

  it('读取配置文件失败时抛出并带上原因', async () => {
    loadConfigMock.mockRejectedValue(new Error('SyntaxError'))

    await expect(loadConfig({}, cwd)).rejects.toThrow(/读取配置文件失败/)
  })

  it('版本号优先取 manifest.json 的 versionName', async () => {
    await mkdir(join(cwd, 'src'))
    await writeFile(
      join(cwd, 'src/manifest.json'),
      '{\n  // manifest.json 允许注释\n  "versionName": "2.3.4"\n}',
      'utf-8',
    )
    await writeFile(join(cwd, 'package.json'), JSON.stringify({ version: '0.1.0' }), 'utf-8')

    const config = await loadConfig({}, cwd)

    expect(config.version).toBe('2.3.4')
  })

  it('没有 manifest.json 时回退到 package.json 的 version', async () => {
    await writeFile(join(cwd, 'package.json'), JSON.stringify({ version: '0.1.0' }), 'utf-8')

    const config = await loadConfig({}, cwd)

    expect(config.version).toBe('0.1.0')
  })

  it('未配置 desc 时生成带时间戳的默认描述', async () => {
    const config = await loadConfig({}, cwd)

    expect(config.desc).toMatch(/CI 构建自动构建于/)
    expect(config.desc).not.toBe('CI 构建自动构建于 Invalid Date')
  })

  it('环境变量未设置时不会覆盖平台配置', async () => {
    loadConfigMock.mockResolvedValue({
      config: {
        deploy: {
          'mp-weixin': { appid: 'wx0000000000000000' },
        },
      },
      sources: [],
    })

    const config = await loadConfig({}, cwd)

    // 未配置的平台不应留下空对象，否则会被误判为"已配置"
    expect(resolvePlatforms(config)).toEqual(['mp-weixin'])
  })

  it('环境变量中的密钥与配置文件中的平台字段深度合并', async () => {
    const prevKey = process.env.MP_WEIXIN_PRIVATE_KEY
    process.env.MP_WEIXIN_PRIVATE_KEY = 'env-private-key'

    try {
      loadConfigMock.mockResolvedValue({
        config: {
          deploy: {
            'mp-weixin': { appid: 'wx0000000000000000', robot: 3 },
          },
        },
        sources: [
          join(cwd, 'unh.config.ts'),
        ],
      })

      const config = await loadConfig({}, cwd)

      expect(config['mp-weixin']).toEqual({
        appid: 'wx0000000000000000',
        privateKey: 'env-private-key',
        robot: 3,
      })
    }
    finally {
      if (prevKey === undefined) {
        delete process.env.MP_WEIXIN_PRIVATE_KEY
      }
      else {
        process.env.MP_WEIXIN_PRIVATE_KEY = prevKey
      }
    }
  })

  it('内联配置局部覆盖平台与嵌套 setting 字段时保留其余字段', async () => {
    loadConfigMock.mockResolvedValue({
      config: {
        deploy: {
          'mp-weixin': {
            appid: 'wx123',
            privateKeyPath: 'key/wx.key',
            setting: {
              es6: false,
              minify: true,
            },
          },
        },
      },
      sources: [
        join(cwd, 'unh.config.ts'),
      ],
    })

    const config = await loadConfig({
      'mp-weixin': {
        robot: 2,
        setting: {
          es6: true,
        },
      },
    } as any, cwd)

    expect(config['mp-weixin']).toEqual({
      appid: 'wx123',
      privateKeyPath: 'key/wx.key',
      robot: 2,
      setting: {
        es6: true,
        minify: true,
      },
    })
  })

  it('按 cwd 加载 .env 并支持变量展开，同时不污染全局 process.env', async () => {
    const uniqueKey = 'MP_WEIXIN_PRIVATE_KEY'
    const prevKey = process.env[uniqueKey]
    const prevBase = process.env.TEST_UNI_DEPLOY_KEY_BASE
    delete process.env[uniqueKey]
    delete process.env.TEST_UNI_DEPLOY_KEY_BASE

    try {
      await writeFile(
        join(cwd, '.env'),
        [
          'TEST_UNI_DEPLOY_KEY_BASE=from-cwd-env',
          'MP_WEIXIN_PRIVATE_KEY=$TEST_UNI_DEPLOY_KEY_BASE-secret',
          'MP_BAIDU_TOKEN=',
        ].join('\n'),
        'utf-8',
      )

      const config = await loadConfig({}, cwd, { configFile: false })

      expect(config['mp-weixin']).toEqual({
        privateKey: 'from-cwd-env-secret',
      })
      expect(config['mp-baidu']).toBeUndefined()
      expect(resolvePlatforms(config)).toEqual(['mp-weixin'])
      expect(process.env[uniqueKey]).toBeUndefined()
      expect(process.env.TEST_UNI_DEPLOY_KEY_BASE).toBeUndefined()
    }
    finally {
      if (prevKey === undefined) {
        delete process.env[uniqueKey]
      }
      else {
        process.env[uniqueKey] = prevKey
      }
      if (prevBase === undefined) {
        delete process.env.TEST_UNI_DEPLOY_KEY_BASE
      }
      else {
        process.env.TEST_UNI_DEPLOY_KEY_BASE = prevBase
      }
    }
  })

  it('空字符串环境变量不会误激活未配置平台', async () => {
    const prevToken = process.env.MP_BAIDU_TOKEN
    process.env.MP_BAIDU_TOKEN = ''

    try {
      const config = await loadConfig({}, cwd, { configFile: false })

      expect(config['mp-baidu']).toBeUndefined()
      expect(resolvePlatforms(config)).toEqual([])
    }
    finally {
      if (prevToken === undefined) {
        delete process.env.MP_BAIDU_TOKEN
      }
      else {
        process.env.MP_BAIDU_TOKEN = prevToken
      }
    }
  })
})

describe('resolvePlatforms', () => {
  it('显式配置 platforms 时以其为准', () => {
    expect(
      resolvePlatforms({
        cwd,
        'platforms': ['mp-baidu', 'mp-jd'],
        'mp-weixin': { appid: 'wx' },
      } as any),
    ).toEqual(['mp-baidu', 'mp-jd'])
  })

  it('未配置 platforms 时取所有已配置的平台，并保持既定顺序', () => {
    expect(
      resolvePlatforms({
        cwd,
        'mp-dingtalk': { appid: 'x' },
        'mp-weixin': { appid: 'wx' },
        'mp-alipay': { appid: 'y' },
      } as any),
    ).toEqual(['mp-weixin', 'mp-alipay', 'mp-dingtalk'])
  })

  it('没有任何平台配置时返回空列表', () => {
    expect(resolvePlatforms({ cwd } as any)).toEqual([])
  })

  it('platforms 为空数组时回退到自动识别', () => {
    expect(
      resolvePlatforms({
        cwd,
        'platforms': [],
        'mp-jd': { privateKey: 'k' },
      } as any),
    ).toEqual(['mp-jd'])
  })
})

describe('resolveProjectPath', () => {
  it('平台级 projectPath 优先于全局 projectPath', () => {
    const config = {
      cwd,
      'projectPath': 'dist/global',
      'mp-weixin': { appid: 'wx', projectPath: 'dist/weapp' },
    } as any

    expect(resolveProjectPath('mp-weixin', config)).toBe(join(cwd, 'dist/weapp'))
  })

  it('未配置平台级 projectPath 时使用全局 projectPath', () => {
    const config = {
      cwd,
      'projectPath': 'dist/global',
      'mp-weixin': { appid: 'wx' },
    } as any

    expect(resolveProjectPath('mp-weixin', config)).toBe(join(cwd, 'dist/global'))
  })

  it('都未配置时按 uni-app 约定查找 dist/build/<platform>', async () => {
    await mkdir(join(cwd, 'dist/build/mp-weixin'), { recursive: true })

    const config = {
      cwd,
      'mp-weixin': { appid: 'wx' },
    } as any

    expect(resolveProjectPath('mp-weixin', config)).toBe(join(cwd, 'dist/build/mp-weixin'))
  })

  it('优先使用 dist/build 而不是 dist/dev', async () => {
    await mkdir(join(cwd, 'dist/build/mp-weixin'), { recursive: true })
    await mkdir(join(cwd, 'dist/dev/mp-weixin'), { recursive: true })

    const config = {
      cwd,
      'mp-weixin': { appid: 'wx' },
    } as any

    expect(resolveProjectPath('mp-weixin', config)).toBe(join(cwd, 'dist/build/mp-weixin'))
  })

  it('只有 dist/dev 时回退到 dev 目录', async () => {
    await mkdir(join(cwd, 'dist/dev/mp-alipay'), { recursive: true })

    const config = {
      cwd,
      'mp-alipay': { appid: 'y' },
    } as any

    expect(resolveProjectPath('mp-alipay', config)).toBe(join(cwd, 'dist/dev/mp-alipay'))
  })

  it('只有 HBuilderX 产物时回退到 unpackage/dist/build/<platform>', async () => {
    await mkdir(join(cwd, 'unpackage/dist/build/mp-weixin'), { recursive: true })

    const config = {
      cwd,
      'mp-weixin': { appid: 'wx' },
    } satisfies ResolvedConfig

    expect(resolveProjectPath('mp-weixin', config)).toBe(join(cwd, 'unpackage/dist/build/mp-weixin'))
  })

  it('同时存在 dist 与 unpackage 产物时优先 dist/build', async () => {
    await mkdir(join(cwd, 'dist/build/mp-weixin'), { recursive: true })
    await mkdir(join(cwd, 'unpackage/dist/build/mp-weixin'), { recursive: true })

    const config = {
      cwd,
      'mp-weixin': { appid: 'wx' },
    } satisfies ResolvedConfig

    expect(resolveProjectPath('mp-weixin', config)).toBe(join(cwd, 'dist/build/mp-weixin'))
  })

  it('dist/dev 优先于 unpackage/dist/build', async () => {
    await mkdir(join(cwd, 'dist/dev/mp-weixin'), { recursive: true })
    await mkdir(join(cwd, 'unpackage/dist/build/mp-weixin'), { recursive: true })

    const config = {
      cwd,
      'mp-weixin': { appid: 'wx' },
    } satisfies ResolvedConfig

    expect(resolveProjectPath('mp-weixin', config)).toBe(join(cwd, 'dist/dev/mp-weixin'))
  })

  it('任何候选目录都不存在时返回 undefined', () => {
    const config = {
      cwd,
      'mp-toutiao': { email: 'a@b.c' },
    } as any

    expect(resolveProjectPath('mp-toutiao', config)).toBeUndefined()
  })
})

describe('进程工作目录', () => {
  it('未显式传入 cwd 时使用 process.cwd()', async () => {
    const config = await loadConfig({})

    expect(config.cwd).toBe(process.cwd())
  })
})
