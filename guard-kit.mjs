#!/usr/bin/env node
/**
 * guard-kit：给一批 GitHub 仓库统一套「合并门禁」。
 *
 * 用法：
 *   node guard-kit.mjs --all-public            # 只跑公开、非 fork、未归档
 *   node guard-kit.mjs --repos owner/a,owner/b
 *   node guard-kit.mjs https://github.com/owner/a https://github.com/owner/b
 *   node guard-kit.mjs --all-public --apply    # 真正写入（默认 dry-run）
 *   node guard-kit.mjs --all-public --apply --with-checks  # 额外要求 PR Guard 必过
 *
 * 依赖：已登录的 gh（gh auth login），且对目标仓库有 admin 权限。
 */
import { execFileSync } from 'node:child_process';

const USAGE = `guard-kit — 给一批 GitHub 仓库套合并门禁

用法：
  node guard-kit.mjs --all-public [--apply] [--with-checks]
  node guard-kit.mjs --repos owner/a,owner/b [--apply]
  node guard-kit.mjs <仓库链接>... [--apply]

选项：
  --all-public    所有公开、非 fork、未归档仓库
  --repos a,b     指定仓库
  --apply         真正写入（默认 dry-run）
  --with-checks   额外要求 PR Guard 检查必过
  --help, -h      显示本帮助
`;
const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) { console.log(USAGE); process.exit(0); }
const APPLY = args.includes('--apply');
const WITH_CHECKS = args.includes('--with-checks');
const ALL_PUBLIC = args.includes('--all-public');
const OWNER = process.env.GUARD_OWNER || 'gpboyer2';
const RULESET_NAME = 'guard-baseline';

const gh = (...a) => execFileSync('gh', a, { encoding: 'utf8', input: undefined });
const ghJson = (path, extra = []) => JSON.parse(execFileSync('gh', ['api', path, ...extra], { encoding: 'utf8' }));
const ghPost = (path, body) => execFileSync('gh', ['api', '-X', 'POST', path, '--input', '-'], { input: JSON.stringify(body), encoding: 'utf8' });
const ghPut = (path, body) => execFileSync('gh', ['api', '-X', 'PUT', path, '--input', '-'], { input: JSON.stringify(body), encoding: 'utf8' });

const WORKFLOW = `name: PR Guard

on:
  pull_request:

permissions:
  contents: read
  pull-requests: write

jobs:
  pr-guard:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - name: 合并前硬门禁
        env:
          BASE_REF: \${{ github.base_ref }}
          PR_TITLE: \${{ github.event.pull_request.title }}
          ACTOR: \${{ github.event.pull_request.user.login }}
          HEAD_REF: \${{ github.event.pull_request.head.ref }}
          LABELS: \${{ toJson(github.event.pull_request.labels.*.name) }}
          REPO_OWNER: \${{ github.repository_owner }}
        run: node .github/guard/guard.mjs
      - name: 变更影响摘要
        if: always()
        env:
          GH_TOKEN: \${{ secrets.GITHUB_TOKEN }}
          PR: \${{ github.event.pull_request.number }}
        run: gh pr comment "$PR" --body-file /tmp/pr-guard-summary.md || true
`;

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
// 版本号：常见版本文件，只能由发布流程改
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

if (args.includes('--dump-guard')) { console.log(GUARD); process.exit(0); }
if (args.includes('--dump-workflow')) { console.log(WORKFLOW); process.exit(0); }

const COOWNERS = `# 核心文件需仓库所有者审查\n* @${OWNER}\n/.github/ @${OWNER}\n`;

function rulesetBody(ownerId) {
  const rules = [
    { type: 'pull_request', parameters: { required_approving_review_count: 1, dismiss_stale_reviews_on_push: true, require_code_owner_review: true, require_last_push_approval: false, required_review_thread_resolution: true } },
    { type: 'deletion' },
    { type: 'non_fast_forward' },
  ];
  if (WITH_CHECKS) rules.push({ type: 'required_status_checks', parameters: { strict_required_status_checks_policy: false, required_status_checks: [{ context: 'PR Guard / pr-guard' }] } });
  return { name: RULESET_NAME, target: 'branch', enforcement: 'active', conditions: { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: [] } }, bypass_actors: ownerId ? [{ actor_id: ownerId, actor_type: 'User', bypass_mode: 'pull_request' }] : [], rules };
}

function parseTargets() {
  if (ALL_PUBLIC) {
    return ghJson(`user/repos?per_page=100&affiliation=owner`).filter((r) => !r.fork && !r.archived && !r.private).map((r) => r.full_name);
  }
  const repos = [];
  const i = args.indexOf('--repos');
  if (i >= 0) repos.push(...(args[i + 1] || '').split(',').map((s) => s.trim()).filter(Boolean));
  for (const a of args) {
    const m = a.match(/github\.com[/:]([^/]+)\/([^/#?]+)/);
    if (m) repos.push(`${m[1]}/${m[2].replace(/\\.git$/, '')}`);
  }
  return [...new Set(repos)];
}

const targets = parseTargets();
let ownerId = null;
try { ownerId = Number(execFileSync('gh', ['api', 'user', '--jq', '.id'], { encoding: 'utf8' }).trim()); } catch {}
if (!targets.length) { console.error('没有目标仓库。用 --all-public / --repos a,b / 仓库链接'); process.exit(1); }

console.log(`${APPLY ? 'APPLY' : 'DRY-RUN'} · ${targets.length} 个仓库 · checks=${WITH_CHECKS ? 'on' : 'off'}\n`);
let plan = 0;
for (const full of targets) {
  let info;
  try { info = ghJson(`repos/${full}`); } catch (e) { console.log(`✘ ${full}: 读取失败`); continue; }
  if (info.fork || info.archived) { console.log(`- ${full}: 跳过（fork/archived）`); continue; }
  let sets = [];
  try { sets = ghJson(`repos/${full}/rulesets`); } catch {}
  const hasRule = sets.some((s) => s.name === RULESET_NAME);
  const files = ['.github/workflows/pr-guard.yml', '.github/guard/guard.mjs', '.github/CODEOWNERS'];
  const missing = [];
  for (const f of files) {
    try { execFileSync('gh', ['api', `repos/${full}/contents/${f}`], { stdio: 'ignore' }); }
    catch { missing.push(f); }
  }
  const actions = [hasRule ? 'ruleset:已有' : 'ruleset:新建', ...(missing.length ? ['补文件:' + missing.length] : ['文件:齐'])];
  console.log(`- ${full} [${info.default_branch}] ${actions.join(' | ')}`);
  plan++;
  if (!APPLY) continue;
  // 先写文件、再建 ruleset：否则 ruleset 先生效，文件反而推不进去
  for (const f of missing) {
    const content = f.endsWith('guard.mjs') ? GUARD : f.endsWith('pr-guard.yml') ? WORKFLOW : COOWNERS;
    const body = { message: 'chore(guard): 添加合并门禁与 CODEOWNERS', content: Buffer.from(content, 'utf8').toString('base64') };
    try { ghPut(`repos/${full}/contents/${f}`, body); console.log(`    ✔ 新增 ${f}`); }
    catch (e) { console.log(`    ✘ ${f}: ${String(e.stderr || e.message).slice(0, 160)}`); }
  }
  if (!hasRule) {
    try { ghPost(`repos/${full}/rulesets`, rulesetBody(ownerId)); console.log(`    ✔ ruleset 已建`); }
    catch (e) { console.log(`    ✘ ruleset 失败: ${String(e.stderr || e.message).slice(0, 160)}`); }
  }
}
console.log(`\n共 ${plan} 个仓库纳入计划${APPLY ? '（已执行）' : '（未改动，加 --apply 才写入）'}`);
