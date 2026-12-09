/**
 * 解析目标仓库：--all-public / --repos / 仓库链接。
 */
import { ghJson } from './gh.mjs';

export function parseTargets({ args, allPublic }) {
  if (allPublic) {
    return ghJson('user/repos?per_page=100&affiliation=owner')
      .filter((r) => !r.fork && !r.archived && !r.private)
      .map((r) => r.full_name);
  }
  const repos = [];
  const i = args.indexOf('--repos');
  if (i >= 0) repos.push(...(args[i + 1] || '').split(',').map((s) => s.trim()).filter(Boolean));
  for (const a of args) {
    const m = a.match(/github\.com[/:]([^/]+)\/([^/#?]+)/);
    if (m) repos.push(`${m[1]}/${m[2].replace(/\.git$/, '')}`);
  }
  return [...new Set(repos)];
}
