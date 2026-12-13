#!/usr/bin/env node
/**
 * guard-kit：给一批 GitHub 仓库统一套「合并门禁」。
 *
 * 用法：
 *   node guard-kit.mjs --all-public [--apply] [--with-checks]
 *   node guard-kit.mjs --repos owner/a,owner/b [--apply]
 *   node guard-kit.mjs <仓库链接>... [--apply]
 *   node guard-kit.mjs --all-public --audit [--with-checks]   # 只检查漂移
 */
import { execFileSync } from 'node:child_process';
import { ghJson } from './lib/gh.mjs';
import { buildTemplates } from './lib/templates.mjs';
import { hasCustomGuard, syncFiles } from './lib/files.mjs';
import { rulesetBody, getRuleset, auditRepo, upsertRuleset, setEnforcement } from './lib/ruleset.mjs';
import { parseTargets } from './lib/targets.mjs';

const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const AUDIT = args.includes('--audit');
const WITH_CHECKS = args.includes('--with-checks');
const ALL_PUBLIC = args.includes('--all-public');
const OWNER = process.env.GUARD_OWNER || 'gpboyer2';

const USAGE = `guard-kit — 给一批 GitHub 仓库套合并门禁

用法：
  node guard-kit.mjs --all-public [--apply] [--with-checks]
  node guard-kit.mjs --repos owner/a,owner/b [--apply]
  node guard-kit.mjs <仓库链接>... [--apply]
  node guard-kit.mjs --all-public --audit [--with-checks]

选项：
  --all-public    所有公开、非 fork、未归档仓库
  --repos a,b     指定仓库
  --apply         真正写入（默认 dry-run）
  --audit         只检查规则/文件是否漂移（加 --apply 可修复）
  --only a,b      只处理文件名含 a 或 b 的模板文件（如 guard.mjs）
  --with-checks   要求 PR Guard 检查必过
  --help, -h      显示本帮助
`;
if (args.includes('--help') || args.includes('-h')) { console.log(USAGE); process.exit(0); }

const onlyIdx = args.indexOf('--only');
const only = onlyIdx >= 0 ? (args[onlyIdx + 1] || '').split(',').filter(Boolean) : null;
const allFiles = buildTemplates(OWNER).FILES;
const FILES = only ? allFiles.filter(([p]) => only.some((o) => p.includes(o))) : allFiles;

const targets = parseTargets({ args, allPublic: ALL_PUBLIC });
if (!targets.length) { console.error('没有目标仓库。用 --all-public / --repos a,b / 仓库链接'); process.exit(1); }
let ownerId = null;
try { ownerId = Number(execFileSync('gh', ['api', 'user', '--jq', '.id'], { encoding: 'utf8' }).trim()); } catch {}

console.log(`${AUDIT ? 'AUDIT' : APPLY ? 'APPLY' : 'DRY-RUN'} · ${targets.length} 个仓库 · checks=${WITH_CHECKS ? 'on' : 'off'}\n`);
let planned = 0; let bad = 0;
for (const full of targets) {
  let info;
  try { info = ghJson(`repos/${full}`); } catch { console.log(`✘ ${full}: 读取失败`); bad++; continue; }
  if (info.fork || info.archived) { console.log(`- ${full}: 跳过（fork/archived）`); continue; }
  planned++;
  const rs = getRuleset(full);
  const drift = auditRepo(full, { withChecks: WITH_CHECKS, files: FILES, ruleset: rs, ownerId });
  if (AUDIT) {
    if (!drift.length) { console.log(`✔ ${full}`); continue; }
    bad++;
    console.log(`✘ ${full}: ${drift.join('；')}`);
    if (!APPLY) continue;
  } else if (!drift.length) {
    console.log(`✔ ${full}: 已是最新`);
    continue;
  } else {
    console.log(`- ${full} [${info.default_branch}] ${drift.join('；')}`);
    if (!APPLY) continue;
  }

  // 有漂移且要修：先禁用（若有），补文件，再 upsert；无论成败都恢复 active
  if (rs) { try { setEnforcement(full, rs.id, 'disabled'); } catch {} }
  let failed = false;
  try {
    const custom = hasCustomGuard(full);
    for (const p of syncFiles(full, FILES, custom)) console.log(`    ✔ ${p}`);
    upsertRuleset(full, rs, rulesetBody({ ownerId, withChecks: WITH_CHECKS }));
    console.log('    ✔ ruleset 已更新为 squash-only');
  } catch (e) {
    failed = true;
    console.log(`    ✘ ${String(e.stderr || e.message).slice(0, 160)}`);
  } finally {
    if (rs) {
      try { setEnforcement(full, rs.id, 'active'); }
      catch (e) { console.log(`    ✘ 恢复 ruleset 失败：${String(e.stderr || e.message).slice(0, 120)}`); }
    }
  }
  if (failed) bad++;
}
console.log(`\n共 ${planned} 个仓库${AUDIT ? '（审计）' : APPLY ? '（已执行）' : '（未改动，加 --apply 才写入）'}`);
if (AUDIT && bad) process.exit(1);
