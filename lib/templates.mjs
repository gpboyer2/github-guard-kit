/**
 * 注入到目标仓库的文件模板：工作流、通用守卫、CODEOWNERS、贡献说明、PR 模板。
 * owner 只影响 CODEOWNERS。
 */
import fs from 'node:fs';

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
  
  // guard 正文以 kit 自身文件为准，避免模板与实例两份实现漂移
  const GUARD = fs.readFileSync(new URL('../.github/guard/guard.mjs', import.meta.url), 'utf8');
  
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
  > 多个 commit 时仍用一个 type(scope)，摘要写全部改动，不能照抄其中一条 subject；
  > 例如 fix(ui): 抽出 once 并让 DOM 变动即时补挂标记。
  `;
  
  const PR_TEMPLATE = `## 这次改了什么
  
  ## 合规确认
  
  - [ ] 只改 \`plugins/\`、\`examples/\`、\`docs/\`
  - [ ] 没有改版本号
  - [ ] 没有删除文件（或已由维护者加 \`allow-deletions\`）
  - [ ] PR 标题符合 Conventional Commits
  - [ ] 多提交 PR 的标题是聚合标题，未照抄单条 commit subject
  `;
  
  // 模板字符串为对齐源码而带的前导空格不进目标文件
  const clean = (s) => s.split('\n').map((l, i) => i ? l.replace(/^  /, '') : l).join('\n');
  const FILES = [
    ['.github/workflows/pr-guard.yml', WORKFLOW],
    ['.github/guard/guard.mjs', GUARD],
    ['.github/CODEOWNERS', COOWNERS],
    ['.github/pull_request_template.md', clean(PR_TEMPLATE)],
    ['CONTRIBUTING.md', clean(CONTRIB)],
  ];

  return { WORKFLOW, GUARD, COOWNERS, CONTRIB: clean(CONTRIB), PR_TEMPLATE: clean(PR_TEMPLATE), FILES };
}
