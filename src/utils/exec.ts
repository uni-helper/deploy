import { execFile } from 'node:child_process'
import process from 'node:process'
import { promisify } from 'node:util'

export interface ExecResult {
  stdout: string
  stderr: string
  exitCode: number
}

const execFileAsync = promisify(execFile)
const WINDOWS_BATCH_RE = /\.(?:bat|cmd)$/i
const MAX_BUFFER = 1024 * 1024 * 32

function assertNoNewlines(value: string, label: string): void {
  if (/[\r\n]/.test(value)) {
    throw new Error(`${label}包含换行符，无法安全传给 Windows 批处理命令`)
  }
}

/**
 * 为 Windows `.bat` / `.cmd` 构造安全的 `cmd.exe /d /s /c` 调用参数。
 *
 * Node 22+ 禁止 `execFile` 直接执行批处理文件（EINVAL），
 * 这里按 Win32 `CommandLineToArgvW` 与 `cmd.exe` 的规则转义路径和参数，避免命令注入。
 */
export function buildWindowsBatchCommand(
  command: string,
  args: string[],
  comSpec: string = process.env.ComSpec || 'cmd.exe',
): { file: string, args: string[] } {
  assertNoNewlines(command, '命令路径')
  const escapedCmd = command.replace(/[()%!^"<>&|;, ]/g, '^$&')

  const escapedArgs = args.map((arg, index) => {
    assertNoNewlines(arg, `第 ${index + 1} 个命令参数`)
    const quoted = `"${arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`
    return quoted.replace(/[()%!^"<>&|]/g, '^$&')
  })

  return {
    file: comSpec,
    args: [
      '/d',
      '/s',
      '/c',
      `"${[escapedCmd, ...escapedArgs].join(' ')}"`,
    ],
  }
}

/**
 * 执行一个外部命令。
 *
 * 与 shell 字符串拼接不同，这里以数组形式传参，避免路径或密钥中的特殊字符被 shell 解释；
 * Windows 下执行 `.bat` / `.cmd` 时自动经由转义后的 `cmd.exe` 调用。
 */
export async function runCommand(command: string, args: string[] = []): Promise<ExecResult> {
  try {
    const isWindowsBatch = process.platform === 'win32' && WINDOWS_BATCH_RE.test(command)
    const { stdout, stderr } = isWindowsBatch
      ? await (() => {
          const batch = buildWindowsBatchCommand(command, args)
          return execFileAsync(batch.file, batch.args, {
            maxBuffer: MAX_BUFFER,
            windowsHide: true,
            windowsVerbatimArguments: true,
          })
        })()
      : await execFileAsync(command, args, {
          maxBuffer: MAX_BUFFER,
          windowsHide: true,
        })

    return { stdout, stderr, exitCode: 0 }
  }
  catch (error) {
    const err = error as NodeJS.ErrnoException & { stdout?: string, stderr?: string, code?: number | string }

    // 命令本身不存在
    if (err.code === 'ENOENT') {
      throw new Error(`命令不存在：${command}`, { cause: error })
    }

    // 非 0 退出码，交由调用方决定如何处理 stderr
    return {
      stdout: err.stdout ?? '',
      stderr: err.stderr ?? err.message,
      exitCode: typeof err.code === 'number'
        ? err.code
        : 1,
    }
  }
}
