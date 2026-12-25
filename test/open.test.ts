import type { Platform } from '../src/constants'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  homedir: vi.fn(),
  loadPackage: vi.fn(),
  resolvePackage: vi.fn(),
  runCommand: vi.fn(),
}))

vi.mock('node:os', async importOriginal => ({
  ...await importOriginal<typeof import('node:os')>(),
  homedir: mocks.homedir,
}))

vi.mock('../src/utils/npm', () => ({
  loadPackage: mocks.loadPackage,
  resolvePackage: mocks.resolvePackage,
}))

vi.mock('../src/utils/exec', () => ({
  runCommand: mocks.runCommand,
}))

const { open, preview, upload, createCI } = await import('../src/deploy')

const ENV_KEYS = [
  'MP_WEIXIN_APPID',
  'MP_WEIXIN_PRIVATE_KEY',
  'MP_WEIXIN_PRIVATE_KEY_PATH',
  'MP_ALIPAY_APPID',
  'MP_ALIPAY_PRIVATE_KEY',
  'MP_ALIPAY_PRIVATE_KEY_PATH',
  'MP_ALIPAY_TOOL_ID',
  'MP_TOUTIAO_EMAIL',
  'MP_TOUTIAO_PASSWORD',
  'MP_BAIDU_TOKEN',
  'MP_DINGTALK_APPID',
  'MP_DINGTALK_TOKEN',
]

let root: string
let projectDir: string
let fakeHome: string
let savedEnv: Record<string, string | undefined>

beforeEach(async () => {
  savedEnv = Object.fromEntries(ENV_KEYS.map(key => [key, process.env[key]]))
  for (const key of ENV_KEYS) {
    delete process.env[key]
  }

  root = await mkdtemp(join(tmpdir(), 'deploy-open-'))
  projectDir = join(root, 'dist/dev/mp-weixin')
  fakeHome = join(root, 'home')
  mkdirSync(projectDir, { recursive: true })
  mkdirSync(fakeHome, { recursive: true })

  vi.clearAllMocks()
  mocks.homedir.mockReturnValue(fakeHome)
  mocks.runCommand.mockResolvedValue({ stdout: '', stderr: '', exitCode: 0 })
})

afterEach(async () => {
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined)
      delete process.env[key]
    else
      process.env[key] = value
  }
  await rm(root, { recursive: true, force: true })
})

/** 准备一个假的开发者工具目录（同时含两种 cli 布局），微信额外写入开启服务端口所需的 .ide-status */
function makeDevToolsDir(name: string): string {
  const dir = join(root, name)
  const isWin = process.platform === 'win32'
  const macCliDir = join(dir, 'Contents/MacOS')

  mkdirSync(macCliDir, { recursive: true })
  writeFileSync(join(macCliDir, 'cli'), '', 'utf-8')
  writeFileSync(join(dir, 'cli.bat'), '', 'utf-8')

  const installPath = isWin ? dir : macCliDir
  const md5 = createHash('md5').update(installPath).digest('hex')
  const ideStatusDir = join(
    fakeHome,
    isWin
      ? `AppData/Local/微信开发者工具/User Data/${md5}/Default`
      : `Library/Application Support/微信开发者工具/${md5}/Default`,
  )
  mkdirSync(ideStatusDir, { recursive: true })
  writeFileSync(join(ideStatusDir, '.ide-status'), 'On', 'utf-8')

  return dir
}

describe('open 动作与部署配置、凭据解耦', () => {
  it('mp-weixin 不配置 appid/私钥也能打开，且不加载 miniprogram-ci', async () => {
    const devTools = makeDevToolsDir('wechat-ide')
    mocks.loadPackage.mockImplementation((name: string) => {
      throw new Error(`不应加载 ${name}`)
    })

    // 只给 devToolsInstallPath（无 appid、私钥），不加载 miniprogram-ci
    const results = await open({
      platform: 'mp-weixin',
      cwd: root,
      configFile: false,
      config: {
        'projectPath': projectDir,
        'mp-weixin': { devToolsInstallPath: devTools },
      },
    })

    expect(results).toHaveLength(1)
    expect(results[0].success).toBe(true)
    expect(results[0].projectPath).toBe(projectDir)
    expect(mocks.loadPackage).not.toHaveBeenCalledWith('miniprogram-ci', expect.anything())
    const cliPath = join(devTools, process.platform === 'win32'
      ? 'cli.bat'
      : 'Contents/MacOS/cli')
    expect(mocks.runCommand).toHaveBeenCalledWith(cliPath, ['open', '--project', projectDir])
  })

  it('mp-weixin 未给 projectPath 时仍要求存在产物目录', async () => {
    const results = await open({
      platform: 'mp-weixin',
      cwd: join(root, 'empty-cwd'),
      configFile: false,
    })
    expect(results[0].success).toBe(false)
    expect(results[0].error?.message).toMatch(/找不到 "mp-weixin" 的构建产物目录/)
  })

  it('mp-weixin 开发者工具路径不存在时返回失败结果而不抛出', async () => {
    const results = await open({
      platform: 'mp-weixin',
      cwd: root,
      configFile: false,
      config: {
        'projectPath': projectDir,
        'mp-weixin': {
          devToolsInstallPath: join(root, 'not-exist'),
        },
      },
    })
    expect(results[0].success).toBe(false)
    expect(results[0].error?.message).toMatch(/微信开发者工具安装路径不存在/)
  })

  it('mp-alipay 只需 minidev，不要求 appid、toolId、privateKey，也不写入鉴权', async () => {
    const startIde = vi.fn().mockResolvedValue(undefined)
    const useDefaults = vi.fn()
    mocks.loadPackage.mockImplementation((name: string) => {
      if (name === 'minidev') {
        return {
          minidev: { startIde },
          useDefaults,
        }
      }
      throw new Error(`不应加载 ${name}`)
    })

    const results = await open({
      platform: 'mp-alipay',
      cwd: root,
      configFile: false,
      config: { projectPath: projectDir },
    })

    expect(results[0].success).toBe(true)
    expect(startIde).toHaveBeenCalledWith({ project: projectDir })
    expect(useDefaults).not.toHaveBeenCalled()
  })

  it('mp-alipay 只配置 devToolsInstallPath（无凭据）时透传 appPath', async () => {
    const startIde = vi.fn().mockResolvedValue(undefined)
    const useDefaults = vi.fn()
    mocks.loadPackage.mockReturnValue({
      minidev: { startIde },
      useDefaults,
    })
    const devTools = join(root, 'alipay-ide')

    const results = await open({
      platform: 'mp-alipay',
      cwd: root,
      configFile: false,
      config: {
        'projectPath': projectDir,
        'mp-alipay': { devToolsInstallPath: devTools },
      },
    })

    expect(results[0].success).toBe(true)
    expect(startIde).toHaveBeenCalledWith({ project: projectDir, appPath: devTools })
    expect(useDefaults).not.toHaveBeenCalled()
  })

  it('mp-dingtalk 不需要 dingtalk-miniapp-opensdk 和 token，只需 minidev', async () => {
    const startIde = vi.fn().mockResolvedValue(undefined)
    mocks.loadPackage.mockImplementation((name: string) => {
      if (name === 'minidev') {
        return {
          minidev: { startIde },
        }
      }
      throw new Error(`不应加载 ${name}`)
    })

    const results = await open({
      platform: 'mp-dingtalk',
      cwd: root,
      configFile: false,
      config: { projectPath: projectDir },
    })

    expect(results[0].success).toBe(true)
    expect(mocks.loadPackage).not.toHaveBeenCalledWith('dingtalk-miniapp-opensdk', expect.anything())
    expect(startIde).toHaveBeenCalledWith({
      project: projectDir,
      projectType: 'dingtalk-biz',
    })
  })

  it('mp-dingtalk 只配 projectType 等部分字段（无 token）时正常生效', async () => {
    const startIde = vi.fn().mockResolvedValue(undefined)
    mocks.loadPackage.mockReturnValue({
      minidev: { startIde },
    })

    const results = await open({
      platform: 'mp-dingtalk',
      cwd: root,
      configFile: false,
      config: {
        'projectPath': projectDir,
        'mp-dingtalk': { projectType: 'dingtalk-personal' },
      },
    })

    expect(results[0].success).toBe(true)
    expect(startIde).toHaveBeenCalledWith(expect.objectContaining({ projectType: 'dingtalk-personal' }))
  })

  it('mp-baidu 不需要 swan-toolkit 和 token，直接调开发者工具 cli', async () => {
    const devTools = makeDevToolsDir('swan-ide')
    mocks.resolvePackage.mockImplementation((name: string) => {
      throw new Error(`不应解析 ${name}`)
    })

    const results = await open({
      platform: 'mp-baidu',
      cwd: root,
      configFile: false,
      config: {
        'projectPath': projectDir,
        'mp-baidu': { devToolsInstallPath: devTools },
      },
    })

    expect(results[0].success).toBe(true)
    expect(mocks.resolvePackage).not.toHaveBeenCalledWith('swan-toolkit/bin/swan', expect.anything())
    const cliPath = join(devTools, process.platform === 'darwin'
      ? 'Contents/MacOS/cli'
      : 'cli.bat')
    expect(mocks.runCommand).toHaveBeenCalledWith(cliPath, ['--project-path', projectDir])
  })

  it('mp-toutiao 只需 tt-ide-cli，不要求 email/password，也不触发登录', async () => {
    const ttOpen = vi.fn().mockResolvedValue(undefined)
    const loginByEmail = vi.fn()
    mocks.loadPackage.mockImplementation((name: string) => {
      if (name === 'tt-ide-cli')
        return { open: ttOpen, loginByEmail }
      throw new Error(`不应加载 ${name}`)
    })

    const results = await open({
      platform: 'mp-toutiao',
      cwd: root,
      configFile: false,
      config: { projectPath: projectDir },
    })

    expect(results[0].success).toBe(true)
    expect(ttOpen).toHaveBeenCalledWith({
      project: { path: projectDir },
    })
    expect(loginByEmail).not.toHaveBeenCalled()
  })

  it('mp-toutiao 缺少 tt-ide-cli 时返回带安装提示的失败结果', async () => {
    mocks.loadPackage.mockImplementation((name: string) => {
      throw new Error(`找不到 ${name}`)
    })

    const results = await open({
      platform: 'mp-toutiao',
      cwd: root,
      configFile: false,
      config: { projectPath: projectDir },
    })

    expect(results[0].success).toBe(false)
    expect(results[0].error?.message).toContain('tt-ide-cli')
  })

  it('一次 open 多个平台时互不影响凭据缺失', async () => {
    mocks.loadPackage.mockImplementation((name: string) => {
      if (name === 'tt-ide-cli') {
        return {
          open: vi.fn().mockResolvedValue(undefined),
        }
      }
      throw new Error(`不应加载 ${name}`)
    })
    const devTools = makeDevToolsDir('swan-multi-ide')

    const results = await open({
      platform: ['mp-baidu', 'mp-toutiao'] as Platform[],
      cwd: root,
      configFile: false,
      config: {
        'projectPath': projectDir,
        'mp-baidu': { devToolsInstallPath: devTools },
      },
    })

    expect(results.map(item => item.success)).toEqual([true, true])
  })
})

describe('预览、上传仍严格校验凭据与依赖', () => {
  it('upload 缺平台配置时仍提示在 unh.config.ts 的 deploy 字段补充', async () => {
    const results = await upload({
      platform: 'mp-weixin',
      cwd: root,
      configFile: false,
      config: { projectPath: projectDir },
    })
    expect(results[0].success).toBe(false)
    expect(results[0].error?.message).toMatch(/unh\.config\.ts 的 "deploy" 字段/)
  })

  it('mp-weixin upload 缺 appid 或私钥时报错，ci.init() 默认仍按上传初始化', async () => {
    const Project = vi.fn()
    mocks.loadPackage.mockReturnValue({ Project })

    const noAppid = await upload({
      platform: 'mp-weixin',
      cwd: root,
      configFile: false,
      config: {
        'projectPath': projectDir,
        'mp-weixin': { devToolsInstallPath: '/ide' },
      },
    })
    expect(noAppid[0].success).toBe(false)
    expect(noAppid[0].error?.message).toContain('需要配置 appid')

    const noKey = await upload({
      platform: 'mp-weixin',
      cwd: root,
      configFile: false,
      config: {
        'projectPath': projectDir,
        'mp-weixin': { appid: 'wx123' },
      },
    })
    expect(noKey[0].success).toBe(false)
    expect(noKey[0].error?.message).toContain('需要配置 privateKey 或 privateKeyPath')

    const ci = createCI('mp-weixin', {
      'cwd': root,
      'projectPath': projectDir,
      'mp-weixin': { appid: 'wx123', privateKey: 'KEY' },
    })
    await ci.init()
    expect(Project).toHaveBeenCalledWith(expect.objectContaining({ appid: 'wx123', privateKey: 'KEY' }))
  })

  it('mp-alipay upload 依次校验 appid、toolId、privateKey，齐全后配置鉴权', async () => {
    const useDefaults = vi.fn()
    mocks.loadPackage.mockReturnValue({
      minidev: {
        startIde: vi.fn(),
      },
      useDefaults,
    })

    const runUpload = (mpAlipay: Record<string, string>) => upload({
      platform: 'mp-alipay',
      cwd: root,
      configFile: false,
      config: { 'projectPath': projectDir, 'mp-alipay': mpAlipay },
    })

    expect((await runUpload({ devToolsInstallPath: '/ide' }))[0].error?.message).toContain('需要配置 appid')
    expect((await runUpload({ appid: 'a' }))[0].error?.message).toContain('需要配置 toolId')
    expect((await runUpload({ appid: 'a', toolId: 't' }))[0].error?.message).toContain('需要配置 privateKey 或 privateKeyPath')
    expect(useDefaults).not.toHaveBeenCalled()

    const ci = createCI('mp-alipay', {
      'cwd': root,
      'projectPath': projectDir,
      'mp-alipay': { appid: 'a', toolId: 't', privateKey: 'KEY' },
    })
    ci.init()
    expect(useDefaults).toHaveBeenCalledWith({
      config: {
        defaults: {
          'alipay.authentication.privateKey': 'KEY',
          'alipay.authentication.toolId': 't',
        },
      },
    })
  })

  it('mp-dingtalk upload 缺 appid 或 token 时给出明确提示', async () => {
    const resultsNoAppid = await upload({
      platform: 'mp-dingtalk',
      cwd: root,
      configFile: false,
      config: {
        'projectPath': projectDir,
        'mp-dingtalk': { token: 'tok' },
      },
    })
    expect(resultsNoAppid[0].error?.message).toContain('需要配置 appid')

    const resultsNoToken = await upload({
      platform: 'mp-dingtalk',
      cwd: root,
      configFile: false,
      config: {
        'projectPath': projectDir,
        'mp-dingtalk': { appid: 'app' },
      },
    })
    expect(resultsNoToken[0].error?.message).toContain('需要配置 token')
    expect(mocks.loadPackage).not.toHaveBeenCalledWith('dingtalk-miniapp-opensdk', expect.anything())
  })

  it('mp-baidu preview/upload 缺 token 时给出明确提示，preview 不走 token 为空字符串', async () => {
    const previewResult = await preview({
      platform: 'mp-baidu',
      cwd: root,
      configFile: false,
      config: {
        'projectPath': projectDir,
        'mp-baidu': { minSwanVersion: '3.0.0' },
      },
    })
    expect(previewResult[0].success).toBe(false)
    expect(previewResult[0].error?.message).toContain('需要配置 token')

    const uploadResult = await upload({
      platform: 'mp-baidu',
      cwd: root,
      configFile: false,
      config: {
        'projectPath': projectDir,
        'mp-baidu': { minSwanVersion: '3.0.0' },
      },
    })
    expect(uploadResult[0].success).toBe(false)
    expect(uploadResult[0].error?.message).toContain('需要配置 token')
  })

  it('mp-toutiao upload 缺 email/password 时给出明确提示', async () => {
    const results = await upload({
      platform: 'mp-toutiao',
      cwd: root,
      configFile: false,
      config: {
        'projectPath': projectDir,
        'mp-toutiao': { email: 'a@b.c' },
      },
    })
    expect(results[0].success).toBe(false)
    expect(results[0].error?.message).toContain('需要配置 email 和 password')
    expect(mocks.loadPackage).not.toHaveBeenCalledWith('tt-ide-cli', expect.anything())
  })

  it('直接调用 ci.open()（未先 init）时微信也能回退到默认或配置的 devToolsInstallPath', async () => {
    const devTools = makeDevToolsDir('wechat-direct-ide')
    const ci = createCI('mp-weixin', {
      'cwd': root,
      'projectPath': projectDir,
      'mp-weixin': { devToolsInstallPath: devTools },
    })

    await ci.open()
    expect(mocks.runCommand).toHaveBeenCalled()
    expect(existsSync(devTools)).toBe(true)
  })
})
