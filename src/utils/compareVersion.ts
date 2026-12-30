interface ParsedVersion {
  core: number[]
  prerelease: string[]
}

const NUMERIC_RE = /^\d+$/

function parseVersion(version: string): ParsedVersion {
  const cleaned = String(version).trim().replace(/^v/i, '').split('+')[0]!
  const dashIndex = cleaned.indexOf('-')
  const coreText = dashIndex === -1
    ? cleaned
    : cleaned.slice(0, dashIndex)
  const prereleaseText = dashIndex === -1
    ? ''
    : cleaned.slice(dashIndex + 1)

  const core = coreText.split('.').map((part) => {
    const parsed = Number.parseInt(part, 10)
    return Number.isNaN(parsed)
      ? 0
      : parsed
  })

  const prerelease = prereleaseText
    ? prereleaseText.split('.')
    : []

  return { core, prerelease }
}

/**
 * 比较两个语义化版本号。
 *
 * 支持可选的 `v` / `V` 前缀、忽略 `+build` 元数据，并按 SemVer 规则处理预发布标识。
 *
 * @returns `1` 表示 `v1 > v2`，`-1` 表示 `v1 < v2`，`0` 表示相等
 */
export function compareVersion(v1: string, v2: string): number {
  const parsed1 = parseVersion(v1)
  const parsed2 = parseVersion(v2)
  const coreLen = Math.max(parsed1.core.length, parsed2.core.length)

  for (let i = 0; i < coreLen; i++) {
    const num1 = parsed1.core[i] ?? 0
    const num2 = parsed2.core[i] ?? 0

    if (num1 > num2) {
      return 1
    }
    if (num1 < num2) {
      return -1
    }
  }

  const pre1 = parsed1.prerelease
  const pre2 = parsed2.prerelease

  if (pre1.length === 0 && pre2.length === 0) {
    return 0
  }
  if (pre1.length === 0) {
    return 1
  }
  if (pre2.length === 0) {
    return -1
  }

  const preLen = Math.max(pre1.length, pre2.length)
  for (let i = 0; i < preLen; i++) {
    const id1 = pre1[i]
    const id2 = pre2[i]

    if (id1 === undefined) {
      return -1
    }
    if (id2 === undefined) {
      return 1
    }
    if (id1 === id2) {
      continue
    }

    const isNum1 = NUMERIC_RE.test(id1)
    const isNum2 = NUMERIC_RE.test(id2)

    if (isNum1 && isNum2) {
      const n1 = Number(id1)
      const n2 = Number(id2)
      return n1 > n2
        ? 1
        : -1
    }
    if (isNum1) {
      return -1
    }
    if (isNum2) {
      return 1
    }

    return id1 > id2
      ? 1
      : -1
  }

  return 0
}
