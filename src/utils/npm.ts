import { createRequire } from 'node:module'
import process from 'node:process'

const require = createRequire(import.meta.url)

const cache = new Map<string, string>()

function extractInstallName(packageName: string): string {
  if (packageName.startsWith('@')) {
    const [scope, name] = packageName.split('/')
    return scope && name
      ? `${scope}/${name}`
      : packageName
  }
  return packageName.split('/')[0] || packageName
}

/**
 * 解析依赖的入口文件路径。
 *
 * 各平台的官方 CI 包体积较大且并非必装，因此不放在 `dependencies` 中，
 * 而是运行时从使用方的项目中解析；仅在确实未安装时给出安装提示，其它异常原样透出。
 */
export function resolvePackage(packageName: string, cwd: string, hint?: string): string {
  const key = `${packageName}\0${cwd}`

  const cached = cache.get(key)
  if (cached) {
    return cached
  }

  try {
    const resolved = require.resolve(packageName, {
      paths: [
        cwd,
        process.cwd(),
      ],
    })
    cache.set(key, resolved)
    return resolved
  }
  catch (error) {
    const err = error as NodeJS.ErrnoException
    if (err.code === 'MODULE_NOT_FOUND') {
      const installName = extractInstallName(packageName)
      throw new Error(
        `请安装依赖 ${installName} 后重试${hint
          ? `，${hint}`
          : ''}：\n  npm install -D ${installName}`,
        { cause: error },
      )
    }

    throw new Error(
      `解析依赖 "${packageName}" 失败：${error instanceof Error
        ? error.message
        : String(error)}`,
      { cause: error },
    )
  }
}

/**
 * 解析并加载依赖。
 */
export function loadPackage<T = any>(packageName: string, cwd: string, hint?: string): T {
  const resolved = resolvePackage(packageName, cwd, hint)
  try {
    return require(resolved) as T
  }
  catch (error) {
    throw new Error(
      `加载依赖 "${packageName}" 失败：${error instanceof Error
        ? error.message
        : String(error)}`,
      { cause: error },
    )
  }
}
