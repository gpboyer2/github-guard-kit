/**
 * ruleset 的构造、读取、审计与写入。
 */
import { ghJson, ghPost, ghPut, ghPutField } from './gh.mjs';
import { remoteFile, hasCustomGuard } from './files.mjs';

export const RULESET_NAME = 'guard-baseline';

export function rulesetBody({ ownerId, withChecks }) {
  const rules = [
    { type: 'pull_request', parameters: { required_approving_review_count: 1, dismiss_stale_reviews_on_push: true, require_code_owner_review: true, require_last_push_approval: false, required_review_thread_resolution: true, allowed_merge_methods: ['squash'] } },
    { type: 'deletion' },
    { type: 'non_fast_forward' },
  ];
  if (withChecks) {
    rules.push({ type: 'required_status_checks', parameters: { strict_required_status_checks_policy: false, required_status_checks: [{ context: 'PR Guard / pr-guard' }] } });
  }
  return { name: RULESET_NAME, target: 'branch', enforcement: 'active', conditions: { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: [] } }, bypass_actors: ownerId ? [{ actor_id: ownerId, actor_type: 'User', bypass_mode: 'pull_request' }] : [], rules };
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
export function auditRepo(full, { withChecks, files, ruleset }) {
  const drift = [];
  const rs = ruleset === undefined ? getRuleset(full) : ruleset;
  if (!rs) drift.push('ruleset 缺失');
  else {
    if (rs.enforcement !== 'active') drift.push('ruleset 未启用');
    const pr = (rs.rules || []).find((r) => r.type === 'pull_request');
    if (!pr) drift.push('缺 pull_request 规则');
    else {
      const methods = pr.parameters?.allowed_merge_methods || [];
      if (!(methods.length === 1 && methods[0] === 'squash')) drift.push('未限制为 squash-only：' + (methods.join(',') || '空'));
      if ((pr.parameters?.required_approving_review_count || 0) < 1) drift.push('未要求 approval');
      if (!pr.parameters?.require_code_owner_review) drift.push('未要求 Code Owner review');
    }
    if (!(rs.rules || []).some((r) => r.type === 'deletion')) drift.push('未禁删分支');
    if (!(rs.rules || []).some((r) => r.type === 'non_fast_forward')) drift.push('未禁 force push');
    if (withChecks && !(rs.rules || []).some((r) => r.type === 'required_status_checks')) drift.push('缺 required check');
  }
  const custom = hasCustomGuard(full);
  for (const [p, content] of files) {
    if (custom && (p.endsWith('pr-guard.yml') || p.endsWith('guard.mjs'))) continue;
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
