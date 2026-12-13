/**
 * 规则集的唯一事实来源：写入（buildRules）与校验（auditRules）共用同一份规则定义。
 * 新增/调整规则只改这里，避免"写入一套、检查另一套"造成漂移。
 */

const PR_RULE_PARAMETERS = {
  required_approving_review_count: 1,
  dismiss_stale_reviews_on_push: true,
  require_code_owner_review: true,
  require_last_push_approval: false,
  required_review_thread_resolution: true,
  allowed_merge_methods: ['squash'],
};

const REQUIRED_CHECK_PARAMETERS = {
  strict_required_status_checks_policy: false,
  required_status_checks: [{ context: 'PR Guard / pr-guard' }],
};

/** 生成 ruleset 的 rules 数组。深拷贝参数，避免调用方改动污染后续生成。 */
export function buildRules(withChecks) {
  const rules = [
    { type: 'pull_request', parameters: structuredClone(PR_RULE_PARAMETERS) },
    { type: 'deletion' },
    { type: 'non_fast_forward' },
  ];
  if (withChecks) {
    rules.push({ type: 'required_status_checks', parameters: structuredClone(REQUIRED_CHECK_PARAMETERS) });
  }
  return rules;
}

/** 对照期望规则校验，返回漂移描述数组；空数组 = 符合预期。 */
export function auditRules(rules, withChecks) {
  const problems = [];
  const find = (type) => (rules || []).find((r) => r.type === type);

  const pr = find('pull_request');
  if (!pr) problems.push('缺 pull_request 规则');
  else {
    const methods = pr.parameters?.allowed_merge_methods || [];
    if (!(methods.length === 1 && methods[0] === 'squash')) problems.push('未限制为 squash-only：' + (methods.join(',') || '空'));
    if ((pr.parameters?.required_approving_review_count || 0) < 1) problems.push('未要求 approval');
    if (!pr.parameters?.require_code_owner_review) problems.push('未要求 Code Owner review');
  }
  if (!find('deletion')) problems.push('未禁删分支');
  if (!find('non_fast_forward')) problems.push('未禁 force push');
  if (withChecks && !find('required_status_checks')) problems.push('缺 required check');
  return problems;
}

/**
 * 管理员（owner）直推豁免：pull_request 模式仍强制走 PR，只有 always 才免 PR。
 */
export function makeAdminBypass(ownerId) {
  return ownerId ? [{ actor_id: ownerId, actor_type: 'User', bypass_mode: 'always' }] : [];
}

/** 现有 bypass 中是否已有管理员直推豁免。 */
export function hasAdminDirectPush(bypassActors, ownerId) {
  return (bypassActors || []).some(
    (b) => b.bypass_mode === 'always' && (b.actor_type !== 'User' || !ownerId || b.actor_id === ownerId),
  );
}
