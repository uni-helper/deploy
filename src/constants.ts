/** 支持的小程序平台，命名与 uni-app 编译平台保持一致 */
export const PLATFORMS = [
  'mp-weixin',
  'mp-alipay',
  'mp-toutiao',
  'mp-baidu',
  'mp-jd',
  'mp-dingtalk',
] as const

export type Platform = (typeof PLATFORMS)[number]

/** 平台中文名，用于日志输出 */
export const PLATFORM_LABELS: Record<Platform, string> = {
  'mp-weixin': '微信小程序',
  'mp-alipay': '支付宝小程序',
  'mp-toutiao': '字节跳动小程序',
  'mp-baidu': '百度小程序',
  'mp-jd': '京东小程序',
  'mp-dingtalk': '钉钉小程序',
}

export type DeployAction = 'open' | 'preview' | 'upload'

/** 单个平台的候选产物目录，按优先级排列 */
function defaultProjectPaths(platform: Platform): string[] {
  return [
    `dist/build/${platform}`,
    `dist/dev/${platform}`,
    `dist/${platform}`,
    `unpackage/dist/build/${platform}`,
    `unpackage/dist/dev/${platform}`,
  ]
}

/**
 * 各平台默认的项目产物目录，按优先级排列。
 *
 * `dist` 是 CLI 项目的产物目录。`unpackage` 是 HBuilderX 项目的产物目录，uni-app x 的产物也放在这里。
 */
export const DEFAULT_PROJECT_PATHS: Record<Platform, string[]> = {
  'mp-weixin': defaultProjectPaths('mp-weixin'),
  'mp-alipay': defaultProjectPaths('mp-alipay'),
  'mp-toutiao': defaultProjectPaths('mp-toutiao'),
  'mp-baidu': defaultProjectPaths('mp-baidu'),
  'mp-jd': defaultProjectPaths('mp-jd'),
  'mp-dingtalk': defaultProjectPaths('mp-dingtalk'),
}

/** unconfig 读取的配置文件前缀 */
export const CONFIG_FILE_NAME = 'unh.config'

/** 配置文件支持的扩展名 */
export const CONFIG_FILE_EXTENSIONS = ['ts', 'mts', 'cts', 'js', 'mjs', 'cjs']

/**
 * 本工具在 `unh.config.ts` 中占用的配置字段。
 *
 * `unh.config.ts` 由 `@uni-helper/unh` 与 `@uni-helper/deploy` 共用，
 * 因此本工具的全部配置都收敛到该字段下，避免与其它工具的同名字段冲突，
 * 也便于后续继续增加新的配置项。
 */
export const CONFIG_DEPLOY_KEY = 'deploy'
