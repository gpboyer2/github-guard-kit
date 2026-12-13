/**
 * 仓库文件检查与同步：按模板补齐缺失文件，并更新内容已漂移的文件。
 */
import { execFileSync } from 'node:child_process';
import { ghPut, ghJson } from './gh.mjs';
import { isGuardTemplateFile } from './utils/files.mjs';

/** 读取远程文件内容与 sha；不存在返回 null。 */
export function remoteFile(full, p) {
  try {
    const r = ghJson(`repos/${full}/contents/${p}`);
    return { content: Buffer.from(r.content || '', 'base64').toString('utf8'), sha: r.sha };
  } catch {
    return null;
  }
}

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

/** 按模板同步文件，返回实际写入的动作列表。 */
export function syncFiles(full, files, custom) {
  const done = [];
  for (const [p, content] of files) {
    if (custom && isGuardTemplateFile(p)) continue;
    const cur = remoteFile(full, p);
    if (!cur) {
      ghPut(`repos/${full}/contents/${p}`, {
        message: 'chore(guard): 补合并门禁与贡献说明',
        content: Buffer.from(content, 'utf8').toString('base64'),
      });
      done.push('新增 ' + p);
    } else if (cur.content !== content) {
      ghPut(`repos/${full}/contents/${p}`, {
        message: 'chore(guard): 同步升级版门禁规则',
        content: Buffer.from(content, 'utf8').toString('base64'),
        sha: cur.sha,
      });
      done.push('更新 ' + p);
    }
  }
  return done;
}
