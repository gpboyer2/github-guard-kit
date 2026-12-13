/**
 * 字符串处理：模板源码对齐用的工具函数。
 */

/** 模板字符串为对齐源码而带的前导空格不进目标文件（首行不动）。 */
export function stripIndent(s) {
  return s.split('\n').map((l, i) => (i ? l.replace(/^  /, '') : l)).join('\n');
}
