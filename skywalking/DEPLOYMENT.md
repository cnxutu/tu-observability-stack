# SkyWalking 部署操作手册

供 AI 和维护人员在新机器首次部署、恢复上下文或更新现有部署时使用。先读本仓库 AGENTS.md 和本文件，再按命中的分支读取参考页。配置字段与固定版本以 [compose.yaml](compose.yaml)、[.env.example](.env.example) 为准；[README](README.md) 解释设计与 Agent 接入。本文件不自动授予 SSH、部署、内网开放或业务重建权限；已有明确授权在相同边界内持续有效。

当前固定版本已完成开发环境三组件启动、UI 登录和 OAP 查询验证，七个业务服务接入并验证到多段跨服务 trace；实际覆盖及已知问题见 [验证记录](../docs/verification.md)。新机器仍需逐项验证，不沿用历史容器状态。Java 21 / Spring MVC 6 与 Spring Cloud Gateway 服务需分别按 [插件适配说明](README.md#启动观测栈与业务接入) 使用独立 Agent 副本。

首次阅读可先打开 [接入图与部署步骤导读](docs/deployment-walkthrough.md)，或直接打开 [Archify 分步讲解](docs/diagrams/deployment-story.html)，按“上一步 / 下一步”查看每一步的动作、完成条件和失败处理。图示是教程，不执行部署操作；命令、授权和验收条件仍以本手册为准。

## 1. 确认本次输入

先从会话、本机映射和目标配置核实下表，只询问缺失或歧义项。用真实参数替换命令中的变量，不从主机编号推断环境或业务归属。

| 输入 | 要确认的内容 |
| --- | --- |
| 目标与权限 | SSH alias、逻辑环境/用途、本次只读与部署批准范围 |
| 发布来源 | 本仓库绝对路径、审核过的 commit 和工作区改动 |
| 部署目录 | 绝对路径，例如 /home/data/skw；是否已有配置或数据 |
| 业务网络 | 目标 Docker 上已存在的网络实际名称 |
| UI 入口 | loopback 或获准的指定内网 IP、端口、访问客户端 |
| 机器架构 | 实际 CPU 架构；已验证组合为 Linux amd64 |
| 业务接入 | 仅观测栈，还是另行获准接入 Agent、重建一个业务服务 |

当前 Compose 通过同一 Docker daemon 上的业务网络接入 Agent。观测栈与业务不在同一宿主机时，不适用本手册的现成网络配置：先设计跨主机 Agent 入口，不能把另一台机器的 bridge 网络名直接照搬。

完成条件：目标、目录、网络、入口、版本和实施边界均唯一明确。未知目录归属、架构不匹配、端口冲突、同网络已有 skw-oap 别名时停止修改，报告最小阻塞项。

## 2. 本地审核与目标预检

在本工程根目录执行：

~~~sh
npm ci --ignore-scripts
npm test
git diff --check
git status --short
git rev-parse HEAD
~~~

静态校验的 Node.js 只需要在工作站/CI 安装，服务器运行模块不需要。取得本次远端只读授权后，核实目标的以下信息；涉及 docker info/inspect 时只输出所需字段，避免整体打印容器环境变量。

~~~bash
uname -m
docker version --format '{{.Server.Version}}'
docker compose version --short
docker info --format '{{.DockerRootDir}}'
free -h
vmstat 1 3
df -h /home/data /var/lib/docker
ss -ltn
~~~

磁盘命令按实际部署目录与 DockerRootDir 调整。设置本次 shell 变量，后续示例均在目标 Linux Bash 中执行：

~~~bash
skw_root=/home/data/skw
skw_business_network=实际业务网络名称
docker network inspect "$skw_business_network" --format '{{.Name}}'
docker ps -a --filter label=com.docker.compose.project=skw --format '{{.Names}} {{.Status}}'
~~~

核对目录真实路径、符号链接、文件和数据是否存在，记录业务容器及已有观测容器的 ID、StartedAt、health。按模板内存预算和实际空闲、Swap 活动、磁盘余量判断容量；已有 unhealthy 先记录基线，不借部署顺手修复。

完成条件：本地校验通过，目标容量与端口可用，网络存在，修改范围与现有部署无冲突。Docker 不可用时先说明安装/权限缺口，不自行升级 Docker 或调整系统。

## 3. 发布审核过的配置

首次部署：确认路径归属后创建部署根目录及 config/、data/banyandb/、data/ui/、downloads/。只发布以下文件，保持相对路径：

- compose.yaml
- .env.example
- config/horizon.yaml
- config/layers/general.i18n.zh-CN.json（GENERAL 层中文显示名称）
- scripts/init-mcp.py（首次生成 MCP 专用凭据，须授权执行）
- README.md、DEPLOYMENT.md，以及按需使用的 examples/、docs/

可用 SCP 逐项复制，或从本机导出审核过的 Git 版本后传输。对待发布文件计算本地/远端 SHA256，核对一致。发布实际 Git commit；若含已审核未提交修改，明确记录文件哈希，不将其标成纯 commit 部署。

已有部署：先在部署目录外创建受限权限备份目录，备份上述配置、实际 .env 和容器基线。保留已有 .env、data/、Agent、日志与密码文件；只替换本次审核过的配置文件。备份含凭据时权限为 0700/0600，不放入 Git。新机器已有数据却无明确版本来源时先停止覆盖。

完成条件：配置文件哈希一致；新目录已准备或旧部署备份已核实。发布不含依赖目录、运行数据、下载包和开发测试工具。

## 4. 准备镜像

优先在服务器按模板三个固定镜像逐一拉取。每个 pull 必须核对退出码；超时不代表镜像已就绪，以 image inspect 为准。已验证同版镜像存在时复用，不反复下载。

~~~bash
docker pull apache/skywalking-oap-server:11.1.0
docker pull apache/skywalking-banyandb:0.11.0
docker pull ghcr.io/apache/skywalking-horizon-ui:1.1.0
~~~

直拉超时或失败时，进入 [离线镜像准备与传输](docs/image-transfer.md)。本机 Docker 引擎不可用时使用该页 crane 分支，无需为导出镜像强行启动/安装引擎。

完成条件：三个 image inspect 均成功，平台匹配目标，记录标签、image ID 和可获得的 RepoDigest。离线 load 后 RepoDigests 可能为空；用来源 manifest、归档配置 ID 和传输 SHA256 证明身份，不能编造 registry digest。

## 5. 创建环境参数和账号

首次部署在 skw_root 下复制 .env.example 为 .env，权限设为 0600；已有部署只按键修改。核对：

- SKW_ROOT 与部署根一致；BUSINESS_NETWORK 为目标实际网络。
- UI_BIND_IP 默认 127.0.0.1；获准内网访问才填写服务器实际内网 IP。HTTP 仅用于可信网络；非可信入口先配置 HTTPS。
- UI_PORT 无冲突；保留固定版本和已经确认的资源/TTL 设置。
- HORIZON_ADMIN_HASH 使用单引号包住的 Argon2id 哈希，保留美元符号；.env 是 Compose 输入，不用 shell source 执行。

管理员账号有两种路径：维护人员输入既定密码时按 [账号准备](README.md#ui-账号准备) 生成哈希；AI 自动部署时可在目标机用下列 Python 3 代码生成随机密码并直接写本地文件，避免将密码/哈希输出到会话。代码仅适用于首次空账号初始化，重复运行会拒绝覆盖：

~~~python
import json, os, re, secrets, subprocess
root = '/home/data/skw'  # 替换为已确认的 SKW_ROOT
env_path = root + '/.env'
password_path = root + '/.ui-admin-password'
if os.path.realpath(root) != root or os.path.islink(env_path):
    raise SystemExit('Unexpected deployment path')
with open(env_path) as f:
    content = f.read()
if len(re.findall(r'^HORIZON_ADMIN_HASH=$', content, re.M)) != 1 or os.path.lexists(password_path):
    raise SystemExit('Existing credentials or unexpected environment template')
password = secrets.token_urlsafe(24)
node = 'let p="";process.stdin.setEncoding("utf8");process.stdin.on("data",s=>p+=s);process.stdin.on("end",async()=>{try{console.log(await require("argon2").hash(p,{type:require("argon2").argon2id}))}catch{process.exitCode=1}})'
result = subprocess.run([
    'docker', 'run', '--rm', '--pull=never', '--network', 'none', '-i',
    '--entrypoint', 'node', 'ghcr.io/apache/skywalking-horizon-ui:1.1.0', '-e', node,
], input=password, capture_output=True, text=True, timeout=45)
if result.returncode or not result.stdout.strip().startswith('$argon2id$'):
    raise SystemExit('Hash generation failed; output suppressed')
content = re.sub(r'^HORIZON_ADMIN_HASH=$', "HORIZON_ADMIN_HASH='" + result.stdout.strip() + "'", content, flags=re.M)
with os.fdopen(os.open(password_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'w') as f:
    f.write(password + '\n')
with os.fdopen(os.open(env_path, os.O_WRONLY | os.O_TRUNC), 'w') as f:
    os.fchmod(f.fileno(), 0o600)
    f.write(content)
print(json.dumps({'credentials_created': True, 'mode': '0600'}))
~~~

AI 只向维护人员告知密码文件路径与安全读取方式。已有账号验证失败先调查变量插值和权限，不自动轮换密码。

当前模板另启用只读 MCP：首次部署或已有环境首次开启时，按 [MCP 初始化与连接](docs/mcp.md) 执行 scripts/init-mcp.py，准备 HORIZON_MCP_VIEWER_HASH 与 secrets/api-tokens.json；完成后再执行下方 Compose 校验和启动。此操作修改 .env 并创建凭据，先备份且不能重复覆盖已有 token。后续更新保留 secrets/ 和 .mcp-viewer-token，不从工程覆盖。只更新 MCP 时仅重建 UI，不修改业务探针。

使用已缓存 UI 镜像核对运行身份：

~~~bash
docker run --rm --pull=never --network none --entrypoint id ghcr.io/apache/skywalking-horizon-ui:1.1.0
~~~

当前实测 UID:GID 为 100:101；仍以实际镜像为准。将 data/ui 的属主设置为此身份；若当前用户不能 chown，可在获准范围内用同一镜像临时 root 容器，仅挂载已确认的 data/ui 路径后执行 chown。BanyanDB 按实际镜像用户核对 data/banyandb 写权限。只调整模块自己的目录，不使用 777，也不递归修改整个部署根。

完成条件：账号本地保存且未泄露，.env 权限正确，数据目录可写；在部署目录执行 docker compose --env-file .env -f compose.yaml config --quiet 成功。不要输出完整 config，里面含账号哈希。

## 6. 启动或应用变更

首次部署，在配置与目录权限均确认后执行：

~~~bash
cd "$skw_root"
docker compose --env-file .env -f compose.yaml up -d --pull never --wait --wait-timeout 300
docker compose --env-file .env -f compose.yaml ps
~~~

BanyanDB 健康后启动 OAP；OAP 首次会安装大量 schema，耗时不能仅凭安静日志判断卡死；查询端口就绪后 UI 启动。超过等待上限时记录状态、有限时间日志、OOM/退出码和资源压力，定位后再决定下一动作，不自动重复 up 或重启业务。

已有部署仅按获准变更更新目标组件。UI 绑定或 UI 配置更新使用 [仅 UI 更新流程](README.md#ui-访问方式)。BanyanDB/OAP 升级先核实 API 和数据兼容及备份恢复，不能套用 UI 的快速重建流程。

完成条件：三个组件 running/healthy，重启次数没有持续增长。健康检查通过只是后续验收的前提。

## 7. 验证与交接

先验证观测栈，不通过就不扩大到业务：

1. 核对 UI 宿主机绑定等于指定 IP/端口，OAP/BanyanDB 无宿主机发布；核对非目标业务容器 ID 和 StartedAt 未变。
2. 在实际访问客户端绕过不适用的 HTTP 代理，验证首页和 /api/health 返回 200。loopback 通过隧道，内网绑定通过节点 IP；只从服务器自身 curl 成功不能证明客户端可达。
3. 用远端本地密码在远端内存中请求 POST /api/auth/login，JSON 为 username/password，Origin 为 UI 实际 URL；通过 CookieJar 验证 GET /api/auth/me 返回 200，匿名应为 401。仅输出状态、布尔结果，不输出请求体、Cookie、密码或用户数据。
4. 在 UI 容器中用 Node fetch 请求 http://oap:12800/graphql，POST JSON query 为下方查询；确认 HTTP 200 且无 errors。初次未接入 Agent，GENERAL 服务列表为空可以成立，不等于 trace 验收通过。
5. 采样三个组件 CPU/内存、主机 Swap/磁盘，检查有限时间错误日志。持久化目录应出现 measure/property/stream/trace；目录存在不证明 trace 恢复已验证。

~~~graphql
{ version listLayers listServices(layer: "GENERAL") { id name } }
~~~

业务 Agent 是独立实施边界：只有明确获准修改业务 Compose、短暂中断且安全请求已选定时，才按 [Agent 接入与验收](README.md#启动观测栈与业务接入) 继续。Agent 制品需另行准备和校验；仅有这三个服务镜像不能替代 Agent。接入后的真实 trace、延迟影响及重建后数据恢复分别取得证据。

需要核对已部署业务目录的文件改动，或新增另一个容器服务接入时，读 [业务 Compose 改动清单与新增服务指南](docs/product-compose-changes.md)，按文件清单、服务名和最小变更集合实施。

BanyanDB API 0.11 的实际 trace 查询使用 queryTraces；旧 queryBasicTraces 返回 UnsupportedOperationException，不能据此认定没有采集。先通过 OAP schema 核对 TraceList/TraceV2/spans 字段。Duration 的无时区时间字符串应与部署 OAP 时区一致（本模板为 Asia/Shanghai），使用 UTC 字符串可能查询到错误时间窗。查询只输出数量、组件类型和错误计数，不输出 SQL、报文或业务标识。

每次交接使用下表，远端物理信息只写本地部署记录；工程仅保留脱敏结论：

| 项目 | 必填结果 |
| --- | --- |
| 来源 | commit/已审核文件哈希、组件版本、镜像 ID、配置是否与本地一致 |
| 部署 | 目录和备份位置、实际执行动作、各组件 state/health/restart count |
| 访问 | 入口 URL、客户端位置、首页/健康/匿名/登录/会话结果；密码仅告知保存位置 |
| 查询 | OAP 版本、GraphQL 是否成功、服务数、真实 trace 是否执行 |
| 影响 | 哪些容器重建，非目标容器基线是否保持，资源/日志异常 |
| 结论 | passed / failed / not executed，未决项及最小下一步 |

## 8. 停止与回滚

首次试点无法继续时，仅停止本次新建栈，保留配置、镜像和 data，记录失败证据。已有 Agent 时先评估采集失败和丢数影响；需要完全撤回时先按原边界卸载 Agent。业务异常只回退本次 Agent 变更，不重启整个业务栈。

仅 UI 配置回退：恢复本次备份中的绑定参数/配置，再仅重建 ui。数据卷保留，登录会话可能需要重新建立。

存储升级失败：按已验证备份恢复流程处理，不在升级后的数据目录直接降级镜像。详细风险见 [验收与回滚](README.md#验收与回滚)。本手册不执行数据删除、Docker prune、down -v、防火墙修改或系统升级。
