# Codex 接入 MCP Hub

先阅读 [接入公共入口](../access.md)：令牌保存、SSH 隧道、端点登记表、节点后缀和通用验证。本页只写 Codex 相关的配置、启动、验证与回退；只需配置一个 MCP 条目 `mysql`，两个节点的 14 个 source（`_150`/`_123` 工具后缀）都在这一个条目下。

## 配置

按 [Codex 官方 MCP 文档](https://developers.openai.com/codex/mcp) 在用户 `~/.codex/config.toml` 的 `mcp_servers` 下追加；已有配置保持，服务名与端点登记表一致：

~~~toml
[mcp_servers.mysql]
url = "http://127.0.0.1:18084/mcp"
bearer_token_env_var = "MYSQL_MCP_TOKEN"
startup_timeout_sec = 30
tool_timeout_sec = 120
~~~

字段说明：`url` 指向 150 上单 `mysql` DBHub 服务的本机隧道端点；`bearer_token_env_var` 只写环境变量名，不写令牌值，实际发起连接的 Codex 进程必须能看到该变量；`startup_timeout_sec` 是连接启动握手超时；`tool_timeout_sec` 是单次工具调用超时，长查询可按需调大，但不应超过数据库 `query_timeout` 的预期等待范围。若之前配置过旧的 `[mcp_servers.mysql-150]` / `[mcp_servers.mysql-123]` 条目，请移除，只保留本页的单条目 `mysql`（两节点已在同一个 DBHub 服务内）。

## 启动与注入令牌

令牌文件按接入公共入口保存到本机受限目录（建议 `mysql.token`），从同一终端读取变量后启动 Codex CLI（PowerShell）：

~~~powershell
$env:MYSQL_MCP_TOKEN = (Get-Content -LiteralPath '<本机受限目录>/mysql.token' -Raw).Trim()
# 另起终端保持 SSH 隧道（-L 127.0.0.1:18084:127.0.0.1:18084）
codex
~~~

- 环境变量必须对实际发起连接的 Codex 进程可见；已经运行的桌面应用不会继承新终端变量，可从已加载变量的环境重启，或使用客户端支持的认证方式。
- Codex CLI 的 MCP 在常驻 app-server daemon 内初始化，daemon 在启动时固化环境：只给当前终端设置变量后重开 Codex，仍可能报 `Environment variable MYSQL_MCP_TOKEN ... is not set`（`~/.codex/logs_2.sqlite` 的 `codex_mcp::rmcp_client` 可见）。处理方式是设置变量后重启 daemon（`codex app-server daemon restart`），再启动 Codex；daemon 自动更新或重启后需要重新注入。
- Windows PowerShell 5.1 默认执行策略可能拦截 npm 生成的 `codex.ps1`（报 PSSecurityException）；使用 `codex.cmd` 或 `powershell -ExecutionPolicy Bypass` 解决，这不是 MCP 或 CLI 故障。

## 验证

- `codex mcp list` 能看到 `mysql` 条目且为已启用、Bearer token 认证；`codex mcp get mysql` 显示的 URL、环境变量名和超时与配置一致。
- 协议层先按接入公共入口对 18084 做 `initialize` / `tools/list`，确认返回 28 个工具并包含 `_150` 与 `_123` 两组 id；再用 `codex exec --json` 直接请求调用工具名做端到端验证（如 150 的 `execute_sql_b_inspection_platform_150`、123 的 `execute_sql_b_detect_123`）。
- 仅 `codex mcp list/get` 与协议握手通过，不代表已进入交互式 Codex 会话实际调用工具；未做后者时不要宣称客户端端到端完成。

## 回退

`codex mcp remove mysql`（或从备份恢复 `~/.codex/config.toml`，修改前先备份）；停止 SSH 隧道；令牌轮换与撤销见接入公共入口。
