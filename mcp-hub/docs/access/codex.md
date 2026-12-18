# Codex 接入 MCP Hub

先阅读 [接入公共入口](../access.md)：令牌保存、直连端点（及备用隧道）、端点登记表、节点后缀和通用验证。本页只写 Codex 相关的配置、启动、验证与回退；`mysql` 是 HTTP 条目（两个 MySQL 节点的 14 个 source 都在这个条目下，工具后缀 `_150`/`_123`），Redis 的 `redis-150` 与 `redis-123` 是 **stdio** 条目（Codex 通过 `ssh -T` 启动远端脚本并按会话运行容器）。

## 配置

两条路线二选一，不要同时配置同名条目：

- 经 Magpie Library（本机实测生效的路线）：按 [Magpie 接入](magpie.md) 用 `magpie library mcp add redis-150 agents=codex ... --local -- C:/Windows/System32/OpenSSH/ssh.exe ... redis-mcp.sh 150` 添加，重启 Magpie 并重开 Codex 会话。router 开启时 Codex 的 `config.toml` 只有 `[mcp_servers.magpie] url = "http://127.0.0.1:3425/mcp/magpie/hub/codex"`，Codex 的 `/mcp` 里 `redis-150` 以 `magpie` 入口下的 `redis-150__<tool>` 形式出现（实测 `redis-150 : connected (53 tools)`）；redis 仍由 Magpie 执行 `ssh.exe` 拉起，不是 Codex 自己起进程。
- Codex 直连 stdio（不依赖 Magpie，备选）：在 `~/.codex/config.toml` 直接写 `command = "C:/Windows/System32/OpenSSH/ssh.exe"` + `args`（见下方片段），无需隧道/令牌；已按经 SSH stdio 协议层验证命令可用，但未走 Codex 直连会话实测。

直连片段（与现有 `mysql` 条目共存，仅在不使用 Magpie 托管 Redis 条目时添加）：

~~~toml
# Redis MCP 直连 stdio 形态：经 SSH 在 150 上按会话拉起上游 mcp/redis 容器（无需 HTTP 隧道/令牌）。
[mcp_servers.redis-150]
command = "C:/Windows/System32/OpenSSH/ssh.exe"
args = ["-T", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10", "<150 的 SSH 别名>", "/home/data/mcp-hub/redis/redis-mcp.sh", "150"]

[mcp_servers.redis-123]
command = "C:/Windows/System32/OpenSSH/ssh.exe"
args = ["-T", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10", "<150 的 SSH 别名>", "/home/data/mcp-hub/redis/redis-mcp.sh", "123"]
~~~

字段说明：`redis-150` / `redis-123` 用 Codex 的 stdio 服务器格式：`command` 写绝对路径的 OpenSSH `ssh.exe`（daemon 的 PATH 可能不含 ssh），`args` 调用远端启动器；`ssh -T` 禁用伪终端，保证标准输入输出只承载 MCP JSON-RPC；`BatchMode=yes` 避免卡在交互提示。若之前配置过旧的 `[mcp_servers.mysql-150]` / `[mcp_servers.mysql-123]` 条目，请移除，只保留本页的 `mysql`（两节点已在同一个 DBHub 服务内）。`mysql` 的 `url` 指向 150 上单 `mysql` DBHub 服务的当前直连端点 `http://192.168.1.150:18084/mcp`（未改绑的默认部署经隧道时用 `http://127.0.0.1:18084/mcp`）；`bearer_token_env_var` 只写环境变量名，不写令牌值。

## 启动与注入令牌

令牌文件按接入公共入口保存到本机受限目录（脚本默认 `%USERPROFILE%\.config\mcp-hub\mysql.token`；获取方式与 Windows 环境变量设置见 [接入公共入口的“本机令牌获取与配置（Windows）”](../access.md#本机令牌获取与配置windows)），从同一终端读取变量后启动 Codex CLI（PowerShell）：

~~~powershell
$env:MYSQL_MCP_TOKEN = (Get-Content -LiteralPath "$env:USERPROFILE\.config\mcp-hub\mysql.token" -Raw).Trim()
codex
~~~

- 环境变量必须对实际发起连接的 Codex 进程可见；已经运行的桌面应用不会继承新终端变量，可从已加载变量的环境重启，或使用客户端支持的认证方式。
- Codex CLI 的 MCP 在常驻 app-server daemon 内初始化，daemon 在启动时固化环境：只给当前终端设置变量后重开 Codex，仍可能报 `Environment variable MYSQL_MCP_TOKEN ... is not set`（`~/.codex/logs_2.sqlite` 的 `codex_mcp::rmcp_client` 可见）。处理方式是设置变量后重启 daemon（`codex app-server daemon restart`），再启动 Codex；daemon 自动更新或重启后需要重新注入。
- Windows PowerShell 5.1 默认执行策略可能拦截 npm 生成的 `codex.ps1`（报 PSSecurityException）；使用 `codex.cmd` 或 `powershell -ExecutionPolicy Bypass` 解决，这不是 MCP 或 CLI 故障。

## 验证

- `codex mcp list` 应显示当前来源：经 Magpie router 时只有 `magpie` 入口（`codex.toml` 的 `[mcp_servers.magpie]`），tools 由 `redis-150__dbsize` 等带前缀的名称提供；直连时显示 `redis-150`/`redis-123` 的 stdio 条目。
- 协议层先按接入公共入口对当前直连端点 `http://192.168.1.150:18084/mcp`（或备用 loopback 端点）做 `initialize` / `tools/list`，确认返回 28 个工具并包含 `_150` 与 `_123` 两组 id；Redis 经 Magpie 网关验证：`POST http://127.0.0.1:3425/mcp/magpie/hub/<agent>` 做 `initialize`、`tools/list`、`tools/call redis-150__dbsize`（实测返回 200 与 150 db0 键数）；交互会话中用同一工具名实际调用一次。
- `codex exec --json` 是非交互执行，默认审批策略为 `never`，调用 MCP 工具会得到 `MCP tool call requires approval, but approval policy is never` 的失败记录——这属于审批策略，不是服务或配置故障；端到端请用交互会话（按提示允许工具调用）或在 exec 命令里显式设置允许的审批策略。`mysql` 在临时 shell 中初始化失败通常是未注入 `MYSQL_MCP_TOKEN` 环境变量，与 Redis 无关。
- 仅 `codex mcp list/get` 与协议握手通过，不代表已进入交互式 Codex 会话实际调用工具；未做后者时不要宣称客户端端到端完成。

## 回退

`codex mcp remove mysql`、`codex mcp remove redis-150`、`codex mcp remove redis-123`（或从备份恢复 `~/.codex/config.toml`，修改前先备份）；如使用备用 loopback 隧道则停止隧道；令牌轮换与撤销见接入公共入口。
