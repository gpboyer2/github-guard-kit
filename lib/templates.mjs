/**
 * 注入到目标仓库的文件模板：工作流、通用守卫、CODEOWNERS、贡献说明、PR 模板。
 * owner 只影响 CODEOWNERS。
 */
export function buildTemplates(owner) {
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
  
  const COOWNERS = `# 核心文件需仓库所有者审查\n* @${owner}\n/.github/ @${owner}\n`;
  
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

  return { WORKFLOW, GUARD, COOWNERS, CONTRIB, PR_TEMPLATE, FILES };
}
