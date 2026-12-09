# Auto Check-in Pro V4.1.1 云端部署

部署包采用教程所列的 GitHub 工作流、Cloudflare 定时调度和 QQ 邮箱告警。GitHub 工作流基于上游提交 `e944cc1`。上游未提供 Worker 源码，本包的 Worker 按照该工作流中的 FNV-1a 算法和 GitHub 触发参数实现。

## GitHub Actions

1. 将 `.github/workflows/checkin.yml` 提交到目标仓库的 `main` 分支。已有同名工作流时先比较差异。
2. 在 **Settings → Secrets and variables → Actions** 配置 `CHECKIN_URL`、`LATITUDE`、`LONGITUDE`、`ACCURACY`。使用经授权的独立测试表单和测试坐标。
3. 保持 `TEST_SUBMIT_ENABLED` 为空或 `false`。在 Actions 页面用默认参数运行工作流，确认日志出现 `DRY_RUN_PASSED`。
4. 如需验证 QQ 邮箱告警，配置 `SMTP_USER`、`SMTP_PASSWORD`、`MAIL_TO`，手动运行并勾选 `test_email`。这个用例预期主任务失败，邮件任务成功。

## Cloudflare Workers

1. 在 `worker/wrangler.jsonc` 中将 `GITHUB_REPOSITORY` 改为目标仓库的 `OWNER/REPO`。配置文件包含教程中的三个 UTC Cron 触发器。首次部署将 `SCHEDULER_ENABLED` 保持为 `false`。
2. 在已登录 Wrangler 的环境中运行以下命令。第二条命令会提示录入 GitHub 细粒度令牌。令牌仅需目标仓库的 **Actions: Read and write** 权限。

   ```sh
   cd worker
   npx wrangler deploy
   npx wrangler secret put GITHUB_TOKEN
   ```

3. GitHub 手动无提交测试通过后，把 `SCHEDULER_ENABLED` 改为 `true` 并重新部署。北京时间工作日 08:00–08:19 和 19:30–20:29 各选择一个触发分钟。确认 Cloudflare 日志出现 `SUCCESS`，再查看相应 GitHub 运行是否通过。
4. 如需在独立测试表单中验证实际提交，先确认表单所有者授权。配置 `CHECKIN_NAME`、`CHECKIN_ID`，以及适用时的 `TEST_SUCCESS_TEXT`。将 `TEST_SUBMIT_ENABLED` 设为 `true` 会允许定时任务提交。建议先暂停调度，再勾选 `submit_test` 运行一次并核对测试后台记录。

Worker 会检查已有的同日期、同时段运行，GitHub Actions 会串行执行同组任务。若两个触发请求同时到达且运行尚未出现在 API 列表中，两个请求仍有可能被接受。若日志出现 `SUBMIT_UNCONFIRMED`，先检查测试后台。
