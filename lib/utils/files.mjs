/**
 * 文件维度的小判断：供同步与审计共用，避免同一条件两处各写一遍。
 */
import { GUARD_TEMPLATE_SUFFIXES } from './constants.mjs';

/** 是否为通用 guard 注入件（目标仓库自带 custom guard 时应跳过）。 */
export function isGuardTemplateFile(p) {
  return GUARD_TEMPLATE_SUFFIXES.some((suffix) => p.endsWith(suffix));
}
