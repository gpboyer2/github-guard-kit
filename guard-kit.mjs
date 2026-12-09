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

const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const AUDIT = args.includes('--audit');
const WITH_CHECKS = args.includes('--with-checks');
const ALL_PUBLIC = args.includes('--all-public');
const OWNER = process.env.GUARD_OWNER || 'gpboyer2';
const RULESET_NAME = 'guard-baseline';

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
  --with-checks   要求 PR Guard 检查必过
  --help, -h      显示本帮助
`;
if (args.includes('--help') || args.includes('-h')) { console.log(USAGE); process.exit(0); }

const gh = (...a) => execFileSync('gh', a, { encoding: 'utf8' });
const ghJson = (path) => JSON.parse(execFileSync('gh', ['api', path], { encoding: 'utf8' }));
const ghPost = (path, body) => execFileSync('gh', ['api', '-X', 'POST', path, '--input', '-'], { input: JSON.stringify(body), encoding: 'utf8' });
const ghPut = (path, body) => execFileSync('gh', ['api', '-X', 'PUT', path, '--input', '-'], { input: JSON.stringify(body), encoding: 'utf8' });
const ghPutField = (path, field, value) => execFileSync('gh', ['api', '-X', 'PUT', path, '-f', `${field}=${value}`], { encoding: 'utf8' });

const WORKFLOW = [
  'name: PR Guard',
  '',
  'on:',
  '  pull_request:',
  '',
  'permissions:',
  '  contents: read',
  '  pull-requests: write',
  '',
  'jobs:',
  '  pr-guard:',
  '    runs-on: ubuntu-latest',
  '    steps:',
  '      - uses: actions/checkout@v4',
  '        with:',
  '          fetch-depth: 0',
  '      - name: 合并前硬门禁',
  '        env:',
  '          BASE_REF: ${{ github.base_ref }}',
  '          PR_TITLE: ${{ github.event.pull_request.title }}',
  '          ACTOR: ${{ github.event.pull_request.user.login }}',
  '          HEAD_REF: ${{ github.event.pull_request.head.ref }}',
  '          LABELS: ${{ toJson(github.event.pull_request.labels.*.name) }}',
  '          REPO_OWNER: ${{ github.repository_owner }}',
  '        run: node .github/guard/guard.mjs',
  '      - name: 变更影响摘要',
  '        if: always()',
  '        env:',
  '          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}',
  '          PR: ${{ github.event.pull_request.number }}',
  '        run: gh pr comment "$PR" --body-file /tmp/pr-guard-summary.md || true',
  '',
].join('\n');

const GUARD = `#!/usr/bin/env node
/** 通用合并门禁：删除文件 / 版本号 / PR 标题 / 外部越界。 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
const env = process.env;
const git = (...a) => execFileSync('git', a, { encoding: 'utf8' });
const base = env.BASE_REF || 'main';
try { git('fetch', '--no-tags', 'origin', base); } catch {}
const B = 'origin/' + base;
const show = (p) => { try { return git('show', B + ':' + p); } catch { return ''; } };
const read = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return ''; } };
const changed = git('diff', '--name-only', B + '...HEAD').split('\\n').filter(Boolean);
const deleted = git('diff', '--diff-filter=D', '--name-only', B + '...HEAD').split('\\n').filter(Boolean);
const labels = (() => { try { return JSON.parse(env.LABELS || '[]'); } catch { return []; } })();
const actor = env.ACTOR || ''; const owner = env.REPO_OWNER || 'gpboyer2';
const isBot = /\\[bot\\]$/i.test(actor) || /release-please/i.test(actor) || /release-please/i.test(env.HEAD_REF || '');
const problems = [];
const VF = ['package.json','pom.xml','Cargo.toml','pyproject.toml','VERSION','gradle.properties'];
for (const f of VF) {
  const a = show(f), b = read(f);
  if (!a || !b) continue;
  const pick = (s) => (s.match(/["']?version["']?\\s*[=:]\\s*["']?([^"'\\s<]+)/i) || [])[1] || '';
  if (pick(a) && pick(b) && pick(a) !== pick(b) && !isBot) problems.push(f + ' 版本被改：' + pick(a) + ' → ' + pick(b));
}
if (deleted.length && !labels.includes('allow-deletions')) problems.push('删除 ' + deleted.length + ' 个文件（需 label allow-deletions）');
if (env.PR_TITLE && !/^(feat|fix|refactor|docs|chore|test|perf|build|ci|style)(\\([^)]+\\))?: .+/.test(env.PR_TITLE)) problems.push('PR 标题不合规：' + env.PR_TITLE);
if (actor && actor !== owner && !isBot) {
  const bad = changed.filter((f) => !/^(plugins\\/|examples\\/|docs\\/)/.test(f));
  if (bad.length) problems.push('外部贡献越界：' + bad.slice(0,10).join(', '));
}
const lines = ['### 本次 PR 变更影响','', '- 改动文件：' + changed.length, '- 删除文件：' + deleted.length];
if (deleted.length) lines.push('', '删除的文件：', ...deleted.slice(0,30).map((f) => '- ' + f));
if (problems.length) lines.push('', '**硬门禁未通过：**', ...problems.map((p) => '- ' + p));
const text = lines.join('\\n'); fs.writeFileSync('/tmp/pr-guard-summary.md', text); console.log(text);
if (problems.length) { for (const p of problems) console.error('::error::' + p); process.exit(1); }
console.log('\\n✔ 硬门禁通过');
`;

const COOWNERS = `# 核心文件需仓库所有者审查\n* @${OWNER}\n/.github/ @${OWNER}\n`;

const CONTRIB = `# 贡献指南

欢迎以插件 / 示例 / 文档的形式贡献。

## 允许

- 在 \`plugins/\`、\`examples/\`、\`docs/\` 下新增内容

## 不允许（PR Guard 会拦）

- 改 \`.github/\`、发布脚本、核心代码、依赖
- 改版本号（由发布流程维护）
- 删除文件（确需删除，由维护者加 label \`allow-deletions\`）
- PR 标题不符合 Conventional Commits

## PR 标题

\`feat|fix|refactor|docs|chore|test|perf|build|ci|style(scope): 摘要\`

> 合并只允许 Squash，PR 标题会成为最终 commit 消息。
`;

const PR_TEMPLATE = `## 这次改了什么

## 合规确认

- [ ] 只改 \`plugins/\`、\`examples/\`、\`docs/\`
- [ ] 没有改版本号
- [ ] 没有删除文件（或已由维护者加 \`allow-deletions\`）
- [ ] PR 标题符合 Conventional Commits
`;

const FILES = [
  ['.github/workflows/pr-guard.yml', WORKFLOW],
  ['.github/guard/guard.mjs', GUARD],
  ['.github/CODEOWNERS', COOWNERS],
  ['.github/pull_request_template.md', PR_TEMPLATE],
  ['CONTRIBUTING.md', CONTRIB],
];

function rulesetBody(ownerId) {
  const rules = [
    { type: 'pull_request', parameters: { required_approving_review_count: 1, dismiss_stale_reviews_on_push: true, require_code_owner_review: true, require_last_push_approval: false, required_review_thread_resolution: true, allowed_merge_methods: ['squash'] } },
    { type: 'deletion' },
    { type: 'non_fast_forward' },
  ];
  if (WITH_CHECKS) rules.push({ type: 'required_status_checks', parameters: { strict_required_status_checks_policy: false, required_status_checks: [{ context: 'PR Guard / pr-guard' }] } });
  return { name: RULESET_NAME, target: 'branch', enforcement: 'active', conditions: { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: [] } }, bypass_actors: ownerId ? [{ actor_id: ownerId, actor_type: 'User', bypass_mode: 'pull_request' }] : [], rules };
}

function parseTargets() {
  if (ALL_PUBLIC) return ghJson('user/repos?per_page=100&affiliation=owner').filter((r) => !r.fork && !r.archived && !r.private).map((r) => r.full_name);
  const repos = [];
  const i = args.indexOf('--repos');
  if (i >= 0) repos.push(...(args[i + 1] || '').split(',').map((s) => s.trim()).filter(Boolean));
  for (const a of args) {
    const m = a.match(/github\.com[/:]([^/]+)\/([^/#?]+)/);
    if (m) repos.push(`${m[1]}/${m[2].replace(/\.git$/, '')}`);
  }
  return [...new Set(repos)];
}

const getRuleset = (full) => {
  try {
    const s = ghJson(`repos/${full}/rulesets`).find((x) => x.name === RULESET_NAME);
    return s ? ghJson(`repos/${full}/rulesets/${s.id}`) : null;
  } catch { return null; }
};
const fileExists = (full, p) => { try { execFileSync('gh', ['api', `repos/${full}/contents/${p}`], { stdio: 'ignore' }); return true; } catch { return false; } };
const hasCustomGuard = (full) => fileExists(full, '.github/workflows/guard.yml') && fileExists(full, 'scripts/ci/guard.mjs');

function audit(full, info) {
  const drift = [];
  const rs = getRuleset(full);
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
    if (WITH_CHECKS && !(rs.rules || []).some((r) => r.type === 'required_status_checks')) drift.push('缺 required check');
  }
  const custom = hasCustomGuard(full);
  for (const [p] of FILES) {
    if (custom && (p.endsWith('pr-guard.yml') || p.endsWith('guard.mjs'))) continue;
    if (!fileExists(full, p)) drift.push('缺文件 ' + p);
  }
  return drift;
}

const targets = parseTargets();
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
  const drift = audit(full, info);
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

  // 有漂移且要修：先禁用（若有），补文件，再 upsert 并启用
  if (rs) { try { ghPutField(`repos/${full}/rulesets/${rs.id}`, 'enforcement', 'disabled'); } catch {} }
  const custom = hasCustomGuard(full);
  for (const [p, content] of FILES) {
    if (custom && (p.endsWith('pr-guard.yml') || p.endsWith('guard.mjs'))) continue;
    if (fileExists(full, p)) continue;
    try { ghPut(`repos/${full}/contents/${p}`, { message: 'chore(guard): 补合并门禁与贡献说明', content: Buffer.from(content, 'utf8').toString('base64') }); console.log(`    ✔ 新增 ${p}`); }
    catch (e) { console.log(`    ✘ ${p}: ${String(e.stderr || e.message).slice(0, 120)}`); }
  }
  try {
    if (rs) ghPut(`repos/${full}/rulesets/${rs.id}`, rulesetBody(ownerId));
    else ghPost(`repos/${full}/rulesets`, rulesetBody(ownerId));
    console.log('    ✔ ruleset 已更新为 squash-only');
  } catch (e) { console.log(`    ✘ ruleset: ${String(e.stderr || e.message).slice(0, 160)}`); }
}
console.log(`\n共 ${planned} 个仓库${AUDIT ? '（审计）' : APPLY ? '（已执行）' : '（未改动，加 --apply 才写入）'}`);
if (AUDIT && bad) process.exit(1);
