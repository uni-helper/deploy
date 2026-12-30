import process from 'node:process'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { parsePlatformOption, redactSecrets, runCli } from '../src/cli'
import { logger } from '../src/logger'

beforeEach(() => {
  process.exitCode = 0
})

afterEach(() => {
  process.exitCode = 0
  vi.restoreAllMocks()
})

describe('parsePlatformOption', () => {
  it('显式传入空字符串或纯逗号时抛出错误', () => {
    expect(() => parsePlatformOption('')).toThrow(/--platform 参数不能为空/)
    expect(() => parsePlatformOption(' , , ')).toThrow(/--platform 参数不能为空/)
  })

  it('支持逗号分隔与多次传入并规范化大小写', () => {
    expect(parsePlatformOption(['MP-WEIXIN, mp-alipay', 'mp-jd'])).toEqual([
      'mp-weixin',
      'mp-alipay',
      'mp-jd',
    ])
  })

  it('未传时返回 undefined', () => {
    expect(parsePlatformOption(undefined)).toBeUndefined()
  })
})

describe('redactSecrets', () => {
  it('递归脱敏 privateKey、password、token 并保留其余字段', () => {
    expect(redactSecrets({
      'mp-weixin': { appid: 'wx1', privateKey: 'secret-key' },
      'mp-toutiao': { email: 'a@b.c', password: 'secret-password' },
      'mp-baidu': { token: 'secret-token' },
      'mp-jd': { privateKey: '' },
    })).toEqual({
      'mp-weixin': { appid: 'wx1', privateKey: '******' },
      'mp-toutiao': { email: 'a@b.c', password: '******' },
      'mp-baidu': { token: '******' },
      'mp-jd': { privateKey: '' },
    })
  })
})

describe('runCli', () => {
  it('无参数调用时输出帮助且退出码为 0', async () => {
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {})

    await runCli(['node', 'uni-deploy'])

    expect(infoSpy).toHaveBeenCalled()
    expect(infoSpy.mock.calls.flat().join('\n')).toContain('Usage:')
    expect(process.exitCode).toBe(0)
  })

  it('未知命令与已移除的 open:mp-jd 报错并设置退出码 1', async () => {
    const errorSpy = vi.spyOn(logger, 'error').mockImplementation(() => {})

    await runCli(['node', 'uni-deploy', 'uplod'])
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('未知命令 "uplod"'))
    expect(process.exitCode).toBe(1)

    process.exitCode = 0
    errorSpy.mockClear()

    await runCli(['node', 'uni-deploy', 'open:mp-jd'])
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('未知命令 "open:mp-jd"'))
    expect(process.exitCode).toBe(1)
  })

  it('upload 传入空 --platform 时报错且退出码为 1', async () => {
    const errorSpy = vi.spyOn(logger, 'error').mockImplementation(() => {})

    await runCli([
      'node',
      'uni-deploy',
      'upload',
      '--platform',
      '',
    ])
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('--platform 参数不能为空'))
    expect(process.exitCode).toBe(1)

    process.exitCode = 0
    errorSpy.mockClear()

    await runCli([
      'node',
      'uni-deploy',
      'upload',
      '--platform=',
    ])
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('--platform 参数不能为空'))
    expect(process.exitCode).toBe(1)
  })

  it('config 命令输出合法 JSON 并脱敏环境变量密钥', async () => {
    const prevKey = process.env.MP_WEIXIN_PRIVATE_KEY
    process.env.MP_WEIXIN_PRIVATE_KEY = 'super-secret-value'
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})

    try {
      await runCli([
        'node',
        'uni-deploy',
        'config',
        '--config',
        'false',
      ])

      expect(process.exitCode).toBe(0)
      const output = logSpy.mock.calls.map(args => args.join(' ')).join('\n')
      expect(output).not.toContain('super-secret-value')
      const parsed = JSON.parse(output)
      expect(parsed['mp-weixin']?.privateKey).toBe('******')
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
})
