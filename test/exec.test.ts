import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { resolveWeappIdeStatusPath } from '../src/platforms/WeappCI'
import { buildWindowsBatchCommand, runCommand } from '../src/utils/exec'

let tempDir: string

beforeEach(async () => {
  tempDir = await mkdtemp(join(tmpdir(), 'uni-deploy-exec-'))
})

afterEach(async () => {
  await rm(tempDir, { force: true, recursive: true })
})

describe('runCommand', () => {
  it('可通过 process.execPath 执行脚本并收集标准输出', async () => {
    const scriptPath = join(tempDir, 'echo.mjs')
    await writeFile(scriptPath, 'console.log(process.argv.slice(2).join("|"))', 'utf-8')

    const result = await runCommand(process.execPath, [scriptPath, 'a', 'b c'])

    expect(result.exitCode).toBe(0)
    expect(result.stdout.trim()).toBe('a|b c')
  })

  it('子进程非 0 退出时返回退出码与 stderr', async () => {
    const scriptPath = join(tempDir, 'fail.mjs')
    await writeFile(scriptPath, 'console.error("boom"); process.exit(2)', 'utf-8')

    const result = await runCommand(process.execPath, [scriptPath])

    expect(result.exitCode).toBe(2)
    expect(result.stderr).toContain('boom')
  })

  it('命令不存在时抛出明确错误', async () => {
    await expect(runCommand(join(tempDir, 'not-exist-command'))).rejects.toThrow(/命令不存在/)
  })
})

describe('buildWindowsBatchCommand', () => {
  it('转义路径中的空格、括号与参数中的特殊字符', () => {
    const batch = buildWindowsBatchCommand(
      'C:\\Program Files (x86)\\Tencent\\cli.bat',
      ['--project', 'D:\\app & test\\%VAR%\\"q"\\'],
      'C:\\Windows\\System32\\cmd.exe',
    )

    expect(batch.file).toBe('C:\\Windows\\System32\\cmd.exe')
    expect(batch.args.slice(0, 3)).toEqual(['/d', '/s', '/c'])

    const cmdLine = batch.args[3]!
    expect(cmdLine.startsWith('"')).toBe(true)
    expect(cmdLine.endsWith('"')).toBe(true)
    expect(cmdLine).toContain('C:\\Program^ Files^ ^(x86^)\\Tencent\\cli.bat')
    expect(cmdLine).toContain('^&')
    expect(cmdLine).toContain('^%VAR^%')
    expect(cmdLine).toContain('\\\\\\^"q\\^"\\\\^"')
  })

  it('拒绝包含换行符的命令路径或参数', () => {
    expect(() => buildWindowsBatchCommand('cli.bat\nwhoami', [])).toThrow(/换行符/)
    expect(() => buildWindowsBatchCommand('cli.bat', ['ok\r\nwhoami'])).toThrow(/换行符/)
  })
})

describe('resolveWeappIdeStatusPath', () => {
  it('macOS 下带或不带末尾斜杠算出相同路径', () => {
    const home = '/Users/demo'
    const withoutSlash = resolveWeappIdeStatusPath('/Applications/wechatwebdevtools.app', 'darwin', home)
    const withSlash = resolveWeappIdeStatusPath('/Applications/wechatwebdevtools.app/', 'darwin', home)

    expect(withSlash).toBe(withoutSlash)
    expect(withoutSlash.replace(/\\/g, '/')).toContain('Library/Application Support/微信开发者工具/')
    expect(withoutSlash.replace(/\\/g, '/').endsWith('/Default/.ide-status')).toBe(true)
  })

  it('windows 下带或不带末尾反斜杠算出相同路径', () => {
    const home = 'C:\\Users\\demo'
    const withoutSlash = resolveWeappIdeStatusPath('C:\\Program Files (x86)\\Tencent\\微信web开发者工具', 'win32', home)
    const withSlash = resolveWeappIdeStatusPath('C:\\Program Files (x86)\\Tencent\\微信web开发者工具\\', 'win32', home)

    expect(withSlash).toBe(withoutSlash)
    expect(withoutSlash.replace(/\\/g, '/')).toContain('AppData/Local/微信开发者工具/User Data/')
  })
})
