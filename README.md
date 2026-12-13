# GitHub Guard Kit

给一批 GitHub 仓库一键套上「合并门禁」：不许直推、不许 force push、不许删功能、不许偷偷升版本、PR 标题乱写也过不了。给仓库链接就行，一条命令批量。

![Node](https://img.shields.io/badge/Node-%3E%3D18-3c873a) ![License](https://img.shields.io/badge/license-MIT-blue) ![GitHub CLI](https://img.shields.io/badge/gh-required-24292f)

## 亮点

- **一条命令套一批**：`--all-public` 扫你名下公开仓库，或直接贴仓库链接。
- **合并前硬门禁**：分支名乱起、删文件、改版本号、PR 标题乱写、多提交却照抄单条 commit 标题、外部越界改核心，CI 直接红；红灯合不了。
- **变更影响先摆出来**：每个 PR 自动贴「改了几个文件、删了什么、版本变没变」。
- **默认 dry-run**：先看会改哪些仓库，确认了再加 `--apply`。
- **管理员可直推**：owner（管理员）对默认分支保留 `bypass_mode=always`，自己的提交可直接推送，不必提 PR；外部贡献者仍必须走 PR + 过门禁。

## 安装

需要 Node 18+ 和已登录的 [GitHub CLI](https://cli.github.com/)。

```bash
gh auth login
git clone https://github.com/gpboyer2/github-guard-kit.git
cd github-guard-kit
```

## 使用

```bash
# 先看计划，不改任何东西
node guard-kit.mjs --all-public

# 确认后实装（ruleset + guard + CODEOWNERS）
node guard-kit.mjs --all-public --apply

# 连 required check 一起加
node guard-kit.mjs --all-public --apply --with-checks

# 检查漂移：ruleset/文件被删或改坏
node guard-kit.mjs --all-public --audit --with-checks

# 只弄指定仓库，或直接贴链接
node guard-kit.mjs --repos gpboyer2/a,gpboyer2/b --apply
node guard-kit.mjs https://github.com/gpboyer2/a --apply
```

给每个仓库加什么：

- ruleset：必须走 PR、**只允许 Squash**、禁 force push、禁删分支、1 个 approval、Code Owner review；owner（管理员）保留 `bypass_mode=always`，可直接推送、无需 PR；
- `.github/workflows/pr-guard.yml` + `.github/guard/guard.mjs`：分支名 / 删文件 / 改版本 / 标题 / 越界检查；
- `.github/CODEOWNERS`：核心文件归仓库所有者；
- `CONTRIBUTING.md` + PR 模板：提前告诉贡献者只能改 `plugins/examples/docs`、别碰版本号、按规范起分支名。

## 命名规范

所有对外标识共用一套 type 词表：`feat|fix|refactor|docs|chore|test|perf|build|ci|style|hotfix|revert`

- **分支名**：`<type>/<issue>-<slug>` 或 `<type>/<slug>`，slug 为全小写 kebab、2–50 字符；例 `feat/123-login-oauth`、`refactor/spec-arch-lib-utils`。
  - 长驻分支（main / dev / develop …）与机器人分支（release-please / dependabot / renovate）免检；维护者可加 label `allow-branch-name` 放行特例。
- **PR 标题 / commit**：`type(scope): 摘要`，Squash 合并后成为最终 commit。
- **发布 tag**：`v<semver>`（如 `v1.4.2`）。

## 要求

- Node 18+
- `gh` 已登录，且对目标仓库有 admin 权限
- 仓库已启用 GitHub Actions（`--with-checks` 时需要）
- fork / archived 仓库会自动跳过

## 注意

- 个人账号没有组织级规则，**新仓库不会自动继承**，新建后重跑一次即可。
- 想「以后全自动」：转 Organization，用 Org Rulesets 或 safe-settings / Allstar。
- 默认不带 required check；确认 Actions 正常后再加 `--with-checks`，避免把仓库锁死。
- 定期跑 `--audit`：ruleset/工作流被删会表现为「required check 永远缺失、PR 合不了」，审计能提前发现；也会检测管理员直推豁免（`bypass_mode=always`）是否还在、被降级回 `pull_request` 就报漂移。
- GitHub ruleset 的 bypass 是**整条规则集级别**生效，无法只豁免「必须 PR」一条：管理员被放行直推后，同样不受「禁 force push / 禁删分支」约束。个人账号下 owner 即管理员。

## 许可证

MIT
