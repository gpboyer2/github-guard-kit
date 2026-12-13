/**
 * ruleset 的构造、读取、审计与写入。
 */
import { ghJson, ghPost, ghPut, ghPutField } from './gh.mjs';
import { remoteFile, hasCustomGuard } from './files.mjs';
import { isGuardTemplateFile } from './utils/files.mjs';
import { buildRules, auditRules, makeAdminBypass, hasAdminDirectPush } from './utils/rules.mjs';

export const RULESET_NAME = 'guard-baseline';

export function rulesetBody({ ownerId, withChecks }) {
  return {
    name: RULESET_NAME,
    target: 'branch',
    enforcement: 'active',
    conditions: { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: [] } },
    bypass_actors: makeAdminBypass(ownerId),
    rules: buildRules(withChecks),
  };
}

export function getRuleset(full) {
  try {
    const s = ghJson(`repos/${full}/rulesets`).find((x) => x.name === RULESET_NAME);
    return s ? ghJson(`repos/${full}/rulesets/${s.id}`) : null;
  } catch {
    return null;
  }
}

/** 返回漂移列表；空数组 = 符合预期。 */
export function auditRepo(full, { withChecks, files, ruleset, ownerId }) {
  const drift = [];
  const rs = ruleset === undefined ? getRuleset(full) : ruleset;
  if (!rs) drift.push('ruleset 缺失');
  else {
    if (rs.enforcement !== 'active') drift.push('ruleset 未启用');
    // 管理员（owner）必须能直接推送、无需 PR：bypass_mode 须为 always（pull_request 仍强制走 PR）
    // ownerId 取不到（gh 权限异常）时不误报：无法确定是谁的 bypass
    if (ownerId && !hasAdminDirectPush(rs.bypass_actors, ownerId)) drift.push('管理员未获直推豁免：bypass_mode 应为 always（当前仍强制走 PR）');
    drift.push(...auditRules(rs.rules, withChecks));
  }
  const custom = hasCustomGuard(full);
  for (const [p, content] of files) {
    if (custom && isGuardTemplateFile(p)) continue;
    const cur = remoteFile(full, p);
    if (!cur) drift.push('缺文件 ' + p);
    else if (cur.content !== content) drift.push('文件过期 ' + p);
  }
  return drift;
}

export function upsertRuleset(full, existing, body) {
  if (existing) ghPut(`repos/${full}/rulesets/${existing.id}`, body);
  else ghPost(`repos/${full}/rulesets`, body);
}

export function setEnforcement(full, id, value) {
  ghPutField(`repos/${full}/rulesets/${id}`, 'enforcement', value);
}

/** 写入期间的公共编排：临时禁用 → 执行写入 → 无论成败恢复 active。 */
export function updateRulesetSafely(full, rs, work) {
  if (rs) { try { setEnforcement(full, rs.id, 'disabled'); } catch {} }
  let error = null;
  try {
    work();
  } catch (e) {
    error = e;
  } finally {
    if (rs) {
      try { setEnforcement(full, rs.id, 'active'); }
      catch (e) { console.error(`恢复 ruleset 失败：${String(e.stderr || e.message).slice(0, 120)}`); }
    }
  }
  return error;
}
