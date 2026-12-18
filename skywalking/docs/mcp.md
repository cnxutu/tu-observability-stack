# 本地 AI 连接 Horizon MCP

Horizon UI 1.1.0 提供 Streamable HTTP MCP：POST /api/mcp。当前配置启用 MCP，内置 AI 保持关闭；模型在本地客户端侧运行，服务器不需要模型 API Key。API token 不接受浏览器 Cookie，也不使用管理员密码。

## 按服务端状态准备 MCP 凭据

开始前先判断目标机 150 的 SkyWalking 观测栈状态；不同状态只做对应小节，不要跳过判断直接执行 `scripts/init-mcp.py`。

### 情况 A：目标机还没有部署 SkyWalking

先在目标机按 [部署手册](../DEPLOYMENT.md) 完成首次部署：准备 `/home/data/skw`、固定镜像（BanyanDB 0.11.0 / OAP 11.1.0 / Horizon UI 1.1.0）、配置 `config/horizon.yaml` 与 `.env`（管理员 Argon2id 哈希、业务网络、UI 绑定）、目录权限，并在首次启用 MCP 时执行 `scripts/init-mcp.py`，再按部署手册启动 BanyanDB → OAP → UI 并验收。完成部署且目标机已有 `secrets/api-tokens.json` 与 `.mcp-viewer-token` 后，回到下面“情况 B”继续；本页不替代部署步骤。

### 情况 B：目标机已部署 SkyWalking，准备接入 MCP

**B1. 已部署观测栈，但尚未启用 MCP（还没有 `secrets/api-tokens.json` 或 `.mcp-viewer-token`）**

按部署手册取得操作授权并备份 `compose.yaml`、`config/horizon.yaml`、`.env`，在 `/home/data/skw` 执行：

~~~bash
python3 scripts/init-mcp.py --root /home/data/skw
docker compose --env-file .env -f compose.yaml config --quiet
docker compose --env-file .env -f compose.yaml up -d --no-deps --pull never --wait --wait-timeout 90 ui
~~~

在实际观测栈部署目录执行，路径替换为已确认目标。脚本不拉镜像、不启动业务或重建观测组件；临时容器只用于生成哈希、核实 UID/GID 和设置本模块凭据目录权限。它创建：

- 专用 mcp-viewer 用户的随机密码哈希，写入 .env 的 HORIZON_MCP_VIEWER_HASH；随机密码不保留，账号用于 token 认证，角色只有内置 viewer。
- secrets/api-tokens.json：仅保存随机令牌的 SHA-256 摘要、用户名、viewer 角色上限与 90 天有效期；目录 0700、文件 0600，属主为 UI 镜像运行身份，Compose 只读挂载目录。
- .mcp-viewer-token：供维护人员安全分发的原始令牌，0600，不进入 Git、不输出到会话或日志。

脚本拒绝覆盖已有凭据。部分失败时保留现场，检查已创建文件后再决定恢复，不自动删除重试。初始化必须先于更新后的 Compose 校验；只配置管理员哈希不足以启动当前 UI。首次部署还需准备管理员哈希，脚本不修改它。已有凭据时不要重复运行或覆盖，直接按 B2 获取本机令牌。

**B2. 已启用 MCP（已有 `.mcp-viewer-token`）**

无需修改目标机，直接把 `.mcp-viewer-token` 通过 SCP 等受保护通道复制到本机受限文件（脚本默认 `%USERPROFILE%\.config\mcp-hub\skywalking-mcp.token`），不要用 `cat` / `type` 打印内容。`SKYWALKING_MCP_TOKEN` 的原始分发件就是目标机该文件（由 `scripts/init-mcp.py` 生成，0600），与管理员密码不同。

也可使用仓库脚本 [scripts/prepare-mcp-token.ps1](../../scripts/prepare-mcp-token.ps1) 完成复制/写入受限文件与设置用户级环境变量：`powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\prepare-mcp-token.ps1 -Service skywalking -SshAlias <150的SSH别名>`（不打印令牌值）。Magpie / Hermes 等从桌面或独立进程启动时，需把 `SKYWALKING_MCP_TOKEN` 设置为 Windows 用户级环境变量（或在启动它的终端会话中注入），然后重启 Magpie 和对应 agent 进程：

~~~powershell
[Environment]::SetEnvironmentVariable(
  'SKYWALKING_MCP_TOKEN',
  (Get-Content -LiteralPath (Join-Path $env:USERPROFILE '.config\mcp-hub\skywalking-mcp.token') -Raw).Trim(),
  'User'
)
~~~

## 本地连接

本地执行 MCP 连接的客户端必须能访问 Horizon。云端代连的客户端未必能访问内网 IP。当前使用 bearer token，无需启用 OAuth 或 Horizon 内置 AI。

当前 150 开发测试环境已启用内网直连：`/home/data/skw/.env` 已设置 `UI_BIND_IP=192.168.1.150`（`skywalking/.env.example` 模板默认 `127.0.0.1`）。本机直接把 MCP URL 配成 `http://192.168.1.150:18081/api/mcp`，不需要本地 SSH 隧道或本地端口监听。先只读核对 150 上实际绑定地址，不要假设是 `127.0.0.1`：

~~~powershell
ssh <150的SSH别名> "grep -E '^(UI_BIND_IP|UI_PORT)=' /home/data/skw/.env; docker ps --filter name=skw-ui-1 --format '{{.Ports}}'"
~~~

本机直连验证（绕过系统代理）：

~~~powershell
curl.exe --noproxy '*' http://192.168.1.150:18081/api/health
~~~

应返回 200；若返回 `Connection refused`，核对 `.env` 的 `UI_BIND_IP` 是否为 `192.168.1.150`、UI 是否监听 `192.168.1.150:18081`（`ss -ltn | grep 18081`）。当前开发测试环境使用 HTTP 明文传输 Bearer 令牌，仅限可信内网；跨不可信网络应改为 HTTPS 或 SSH 隧道。

### 备用：仅 loopback 绑定（模板默认 / 回退）

若部署未改绑（`UI_BIND_IP=127.0.0.1`），需在另一终端保持到 150 的 SSH 隧道，并把 MCP URL 配成 `http://127.0.0.1:18082/api/mcp`：

~~~powershell
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:18082:127.0.0.1:18081 <150的SSH别名>
~~~

若绑定了服务器内网 IP，隧道目的地址也必须用该 IP（本环境为 `192.168.1.150:18081`）；用错地址会出现 `channel ... open failed: connect failed: Connection refused`。`ExitOnForwardFailure=yes` 只在本地端口占用等本地转发失败时退出，远端拒绝连接时 SSH 仍保持运行。

令牌通过 SCP 等受保护通道保存到本机受限目录，限制 Windows ACL 仅当前用户与 SYSTEM 读取，不放入仓库、命令历史或 TOML 明文。不要用 Get-Content 单独打印它。

### Codex

按 [Codex 官方 MCP 文档](https://developers.openai.com/codex/mcp) 在用户配置的 mcp_servers 下追加，已有配置保持：

~~~toml
[mcp_servers.skywalking]
url = "http://192.168.1.150:18081/api/mcp"
bearer_token_env_var = "SKYWALKING_MCP_TOKEN"
startup_timeout_sec = 30
tool_timeout_sec = 120
~~~

在 PowerShell 中读取本机令牌并从同一终端启动 Codex CLI：

~~~powershell
$env:SKYWALKING_MCP_TOKEN = (Get-Content -LiteralPath "$env:USERPROFILE\.config\mcp-hub\skywalking-mcp.token" -Raw).Trim()
codex
~~~

环境变量必须对实际发起连接的 Codex 进程可见。已经运行的桌面应用不会自动继承新终端变量；桌面客户端可使用其 MCP 设置中受支持的认证方式，或从已加载变量的环境重新启动。不要仅设置变量后假定已有会话已连接。

### 其他支持 HTTP MCP 的本地 AI

填写服务器 URL（当前环境为 `http://192.168.1.150:18081/api/mcp`；默认 loopback 部署经隧道时为 `http://127.0.0.1:18082/api/mcp`），传输类型 Streamable HTTP，并将本机令牌配置为 `Authorization: Bearer <token>`；这不是旧 SSE 地址，浏览器 `GET /api/mcp` 返回 405 属于预期，不能用打开网页判断 MCP 是否正常。

### Magpie（URL 服务器）

按 Magpie Library 的 URL 服务器语法添加（与 `mysql` 的 URL 服务器写法一致；当前 SkyWalking 文档的实测基准仍是 Codex，新增 Magpie route 首次接入前按本机 `magpie library mcp --help` 核对参数并在会话中验证）：

~~~powershell
magpie library mcp add skywalking http://192.168.1.150:18081/api/mcp 'header=Authorization=Bearer ${SKYWALKING_MCP_TOKEN}' agents=codex timeout=30 call-timeout=120 --local
~~~

Windows 环境：PowerShell 使用单引号包住 header 参数以保留 `${...}` 字面量；cmd.exe 中单引号不是引号，需改用双引号包住整个 `header=...` 参数，否则报 `magpie: a server by URL takes nothing after it`。`agents=` 写真实 agent 名（如 `codex`、`hermes`）；加完或切换 router 后重启 Magpie 并重开 agent 会话，`magpie library mcp show skywalking` 可核对登记的 transport 与 URL（输出可能回显请求头，不要贴到会话或日志）。

`SKYWALKING_MCP_TOKEN` 的原始分发件是目标机 `/home/data/skw/.mcp-viewer-token`（由 `scripts/init-mcp.py` 生成，0600），需通过 SCP 等受保护通道复制到本机受限文件（脚本默认为 `%USERPROFILE%\.config\mcp-hub\skywalking-mcp.token`），不要输出到终端、日志或仓库。也可使用仓库脚本 [scripts/prepare-mcp-token.ps1](../../scripts/prepare-mcp-token.ps1) 完成复制/写入受限文件与设置用户级环境变量：`powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\prepare-mcp-token.ps1 -Service skywalking -SshAlias <150的SSH别名>`（不打印令牌值）。Magpie / Hermes 等从桌面或独立进程启动时，需把 `SKYWALKING_MCP_TOKEN` 设置为 Windows 用户级环境变量（或在启动它的终端会话中注入），然后重启 Magpie 和对应 agent 进程：

~~~powershell
[Environment]::SetEnvironmentVariable(
  'SKYWALKING_MCP_TOKEN',
  (Get-Content -LiteralPath (Join-Path $env:USERPROFILE '.config\mcp-hub\skywalking-mcp.token') -Raw).Trim(),
  'User'
)
~~~

## 验证与使用

连接后先执行 initialize、tools/list，再读取服务列表、拓扑和限定窗口的 Trace。常用工具包括 list_layers、list_services、show_topology、show_layer_topology、show_traces。工具参数以连接后 inputSchema 为准。示例提问：

> 使用 SkyWalking MCP 查询最近 30 分钟 c-tag 的慢请求，选取最多 3 条链路，分析最耗时的 Span；先只读查询，不输出 SQL 参数或业务原文。

验收应包含匿名/错误令牌拒绝、专用用户只有 viewer 权限、MCP 握手及真实查询成功、管理员 UI 登录仍正常、非目标容器未重建。MCP 工具不会启用尚未接入的日志、补全历史参数或绕过 Trace 保留期。viewer 是整个观测目录的只读角色，不代表巡检与侦测间的数据隔离。

## 轮换、撤销与回退

令牌到期前，为同一用户生成新的随机 secret 和 id，将摘要条目添加到 secrets/api-tokens.json，再通过受保护通道更新本机令牌。切换验证成功后移除旧条目，服务通常在 30 秒内重读；目录挂载支持原子替换文件，不要把挂载目录本身替换掉。不打印 secret，摘要应只对 secret 部分计算 SHA-256，不包含 hzn_<id>_ 前缀或换行。

移除条目可撤销对应 API token；移除用户会使该用户的 token 失效。禁用所有 MCP 时设置 mcp.enabled: false，并按部署流程仅更新 UI；这不等同于撤销 token，其他允许 token 认证的只读 API 仍可能可用。

完整回退应恢复本次备份的 Compose、Horizon 配置及 .env，再仅重建 UI。保留凭据文件直到确认不再使用，不自动删除数据。UI 重建会清除内存中的浏览器会话。

依据：[Horizon MCP](https://github.com/apache/skywalking-horizon-ui/blob/v1.1.0/docs/operate/mcp.md)、[API token](https://github.com/apache/skywalking-horizon-ui/blob/v1.1.0/docs/setup/auth.md#authtokensfile--api-tokens)。
