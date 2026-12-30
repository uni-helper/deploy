import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { toError } from '../src/BaseCI'
import { deploy } from '../src/deploy'

let cwd: string

beforeEach(async () => {
  cwd = await mkdtemp(join(tmpdir(), 'uni-deploy-orchestration-'))
})

afterEach(async () => {
  await rm(cwd, { force: true, recursive: true })
})

describe('deploy orchestration', () => {
  it('open 初始化失败时不会触发 onUploadComplete 或 onPreviewComplete', async () => {
    const onUploadComplete = vi.fn()
    const onPreviewComplete = vi.fn()

    const results = await deploy({
      action: 'open',
      platform: 'mp-weixin',
      cwd,
      configFile: false,
      config: {
        'mp-weixin': { appid: 'wx123' },
      },
      onUploadComplete,
      onPreviewComplete,
    })

    expect(results).toHaveLength(1)
    expect(results[0]?.success).toBe(false)
    expect(results[0]?.action).toBe('open')
    expect(onUploadComplete).not.toHaveBeenCalled()
    expect(onPreviewComplete).not.toHaveBeenCalled()
  })

  it('config.platforms 包含非法平台时作为参数错误前置抛出', async () => {
    await expect(deploy({
      action: 'upload',
      cwd,
      configFile: false,
      config: {
        platforms: ['weapp' as any],
      },
    })).rejects.toThrow(/不支持的小程序平台/)
  })

  it('config.platforms 中的大写平台名会规范化，且重复平台只执行一次', async () => {
    await mkdir(join(cwd, 'dist'))

    const results = await deploy({
      action: 'open',
      cwd,
      configFile: false,
      config: {
        'projectPath': 'dist',
        'platforms': [
          'MP-JD' as any,
          'mp-jd',
        ],
        'mp-jd': { privateKey: 'k' },
      },
    })

    expect(results).toHaveLength(1)
    expect(results[0]?.platform).toBe('mp-jd')
    expect(results[0]?.action).toBe('open')
    expect(results[0]?.success).toBe(false)
    expect(results[0]?.projectPath).toBe(join(cwd, 'dist'))
    expect(results[0]?.error?.message).toMatch(/不支持 "open"/)
  })

  it('upload 传入重复平台时只执行一次并保留平台级 version 和 desc', async () => {
    await mkdir(join(cwd, 'dist'))
    const onUploadComplete = vi.fn()

    const results = await deploy({
      action: 'upload',
      platform: ['mp-weixin', 'MP-WEIXIN' as any],
      cwd,
      configFile: false,
      config: {
        'projectPath': 'dist',
        'version': '1.0.0',
        'mp-weixin': {
          appid: 'wx123',
          version: '2.3.4',
          desc: 'platform desc',
        },
      },
      onUploadComplete,
    })

    expect(results).toHaveLength(1)
    expect(results[0]?.success).toBe(false)
    expect(results[0]?.version).toBe('2.3.4')
    expect(results[0]?.desc).toBe('platform desc')
    expect(results[0]?.projectPath).toBe(join(cwd, 'dist'))
    expect(onUploadComplete).toHaveBeenCalledTimes(1)
  })
})

describe('toError', () => {
  it('循环引用对象不会二次抛错', () => {
    const circular: Record<string, any> = { name: 'loop' }
    circular.self = circular

    const err = toError(circular)
    expect(err).toBeInstanceOf(Error)
    expect(err.message).toBe('[object Object]')
  })

  it('普通对象序列化为 JSON 字符串', () => {
    const err = toError({ errCode: -1, errMsg: 'failed' })
    expect(err).toBeInstanceOf(Error)
    expect(err.message).toBe('{"errCode":-1,"errMsg":"failed"}')
  })

  it('undefined 转换为非空错误消息', () => {
    const err = toError(undefined)
    expect(err).toBeInstanceOf(Error)
    expect(err.message).toBe('undefined')
  })
})
