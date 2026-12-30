import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { loadPackage, resolvePackage } from '../src/utils/npm'

let cwd: string

beforeEach(async () => {
  cwd = await mkdtemp(join(tmpdir(), 'uni-deploy-npm-'))
})

afterEach(async () => {
  await rm(cwd, { force: true, recursive: true })
})

describe('npm package loader', () => {
  it('未安装依赖时给出安装提示并保留原始 cause', () => {
    let caught: unknown
    try {
      resolvePackage('__definitely_missing_pkg__/bin/cli', cwd, '用于测试')
    }
    catch (error) {
      caught = error
    }

    expect(caught).toBeInstanceOf(Error)
    const err = caught as Error
    expect(err.message).toContain('请安装依赖 __definitely_missing_pkg__ 后重试，用于测试')
    expect(err.message).toContain('npm install -D __definitely_missing_pkg__')
    expect(err.cause).toBeInstanceOf(Error)
  })

  it('带 scope 的子路径依赖缺失时提示安装根包名', () => {
    expect(() => resolvePackage('@scope-missing/pkg/bin/cli', cwd))
      .toThrow(/npm install -D @scope-missing\/pkg/)
  })

  it('依赖存在但加载时抛错时保留真实错误信息而非误报未安装', async () => {
    const pkgDir = join(cwd, 'node_modules', 'broken-deploy-test-pkg')
    await mkdir(pkgDir, { recursive: true })
    await writeFile(
      join(pkgDir, 'package.json'),
      JSON.stringify({ name: 'broken-deploy-test-pkg', main: 'index.js' }),
      'utf-8',
    )
    await writeFile(
      join(pkgDir, 'index.js'),
      'throw new Error("native binding incompatible")',
      'utf-8',
    )

    let caught: unknown
    try {
      loadPackage('broken-deploy-test-pkg', cwd)
    }
    catch (error) {
      caught = error
    }

    expect(caught).toBeInstanceOf(Error)
    const err = caught as Error
    expect(err.message).toContain('加载依赖 "broken-deploy-test-pkg" 失败')
    expect(err.message).toContain('native binding incompatible')
    expect(err.message).not.toContain('请安装依赖')
    expect(err.cause).toBeInstanceOf(Error)
  })
})
