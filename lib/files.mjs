/**
 * 仓库文件检查与补写：判断注入文件是否已存在，缺什么补什么。
 */
import { execFileSync } from 'node:child_process';
import { ghPut } from './gh.mjs';

export function fileExists(full, p) {
  try {
    execFileSync('gh', ['api', `repos/${full}/contents/${p}`], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** 仓库若自带 custom guard（workflow + scripts/ci/guard.mjs），就不再注入通用版。 */
export function hasCustomGuard(full) {
  return fileExists(full, '.github/workflows/guard.yml') && fileExists(full, 'scripts/ci/guard.mjs');
}

/** 补写缺失文件，返回实际新增的路径。 */
export function ensureFiles(full, files, custom) {
  const added = [];
  for (const [p, content] of files) {
    if (custom && (p.endsWith('pr-guard.yml') || p.endsWith('guard.mjs'))) continue;
    if (fileExists(full, p)) continue;
    ghPut(`repos/${full}/contents/${p}`, {
      message: 'chore(guard): 补合并门禁与贡献说明',
      content: Buffer.from(content, 'utf8').toString('base64'),
    });
    added.push(p);
  }
  return added;
}
