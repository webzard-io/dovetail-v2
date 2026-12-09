# npm 发布

`@dovetail-v2/refine` 使用 GitHub Actions 和 npm Trusted Publishing（OIDC）发布。发布任务不再读取 `MY_NPM_TOKEN`，依赖安装和构建继续使用 Yarn。

## npm 后台配置

在 npm 网站打开 `@dovetail-v2/refine` → Settings → Trusted Publisher，选择 GitHub Actions，填写：

| 字段                 | 值                                          |
| -------------------- | ------------------------------------------- |
| Organization or user | `webzard-io`                                |
| Repository           | `dovetail-v2`                               |
| Workflow filename    | `publish.yml`                               |
| Environment name     | 留空，当前工作流没有使用 GitHub Environment |
| Allow npm publish    | 勾选，允许工作流直接发布新版本              |
| Allow npm dist-tag   | 无需勾选，当前工作流不单独管理 dist-tag     |

新建连接后，需要在两天内完成首次成功发布，否则连接会过期。应在准备发布时保存连接。

## 发布流程

1. 确认 `packages/refine/package.json` 的版本号是本次要发布的版本，且该版本尚未发布到 npm。
2. 将版本改动和发布工作流提交并推送到 GitHub。
3. 创建并推送对应的 `v` 开头的 tag，例如版本 `0.4.11` 对应 `v0.4.11`。
4. 在 GitHub Actions 查看 `publish` 工作流，确认构建和发布成功。
5. 在 npm 确认版本及 provenance 信息。

工作流运行在 GitHub 托管的 `ubuntu-latest` runner，使用 Node.js 24 和 npm 11。`id-token: write` 允许 npm 获取本次工作流的 OIDC 身份；`contents: read` 用于检出代码。包的 `repository` 字段与当前 GitHub 仓库一致，支持 npm 验证 provenance。

本地 `npm publish --dry-run` 可以检查包内容，但不能验证 GitHub Actions 的 OIDC 授权。修改后的工作流必须包含在发布 tag 对应的提交中；重新运行旧 tag 的工作流仍会使用旧配置。

从 `0.4.x-dev` 分支发布时，需要将同样的 OIDC 改动同步到该分支，并保留该分支现有的 pnpm 安装和构建命令。

## 旧 token 清理

首次 OIDC 发布成功后，再删除此仓库的 `MY_NPM_TOKEN` Secret。撤销 npm token 前，确认其他仓库或发布流程没有继续使用它。

## 官方文档

- [npm Trusted Publishing](https://docs.npmjs.com/trusted-publishers/)
- [npm provenance](https://docs.npmjs.com/generating-provenance-statements/)
