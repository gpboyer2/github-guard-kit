/**
 * 全局默认值：kit 自身与目标仓库共用的命名、路径约定。
 */

/** 被管理账号；可用 GUARD_OWNER 覆盖。 */
export const DEFAULT_OWNER = process.env.GUARD_OWNER || 'gpboyer2';

/** 目标仓库自带 custom guard 时，不再覆盖的通用 guard 注入件后缀。 */
export const GUARD_TEMPLATE_SUFFIXES = ['pr-guard.yml', 'guard.mjs'];
