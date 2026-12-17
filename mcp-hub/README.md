# MCP Hub（本地 AI 只读 MCP 统一部署模块）

本模块是 P0-3 的 MCP 统一部署入口：用一个 Compose project（`mcp-hub`）和一份 `compose.yaml` 管理面向本地 AI 的只读 MCP 服务，当前提供服务 `mysql`（DBHub 2.2.0，只读查询 MySQL 七个业务库）。后续 redis、mq 等 MCP 在同一 compose 中追加服务；只有需要挂载配置或其它独立文件的服务才在 `mcp-hub/<service>/` 下建子文件夹。

仓库目录 `mcp-hub/` 与开发环境部署目录 `/home/data/mcp-hub/` 同构；目标机部署目录保存本机 `.env`（0600，不入 Git）、运行容器与本地差异记录。

## 文档导航

- 部署与维护：[部署手册](docs/deployment.md)。包含 hub 公共流程、`.env` 与 `compose.yaml` 逐项说明、MySQL 独占的一节（`dbhub.toml` 字段、只读账号、镜像、验收、故障、回滚与从旧 `mysql-mcp` 迁移）。
- 客户端接入：[接入公共入口](docs/access.md)（令牌、SSH 隧道、端点表、通用验证）→ [Codex](docs/access/codex.md) / [Magpie](docs/access/magpie.md)。
- SkyWalking 的 Horizon MCP 随观测栈维护，见 [SkyWalking MCP 连接说明](../skywalking/docs/mcp.md)，不并入本模块。

## 服务登记表

| 服务 | 容器 | 宿主机发布 | 外部网络 | 服务端令牌变量（`.env`） | 客户端 MCP 名称 |
| --- | --- | --- | --- | --- | --- |
| `mysql` | `mcp-hub-mysql-1` | `127.0.0.1:18084` | 目标 MySQL 所在网络 | `MYSQL_MCP_AUTH_TOKEN` | `mysql` |

端口分配：`mysql` 使用 18084（18083 已被开发机现有 EMQX 占用）。后续 redis、mq 建议顺序使用 18085、18086，但只是预留建议，部署时必须先用 `ss -ltn` 与 `docker ps` 实测未占用，再写入本表与接入端点表。新增服务时同步更新本表。

命名约定：服务名 = 被查询中间件（`mysql`/`redis`/`mq`）；环境变量用 `<SERVICE>_MCP_` 前缀（如 `MYSQL_MCP_*`），compose 内部再映射到容器使用的变量名；每服务独立令牌，不共用。

## 文件地图

~~~text
仓库 mcp-hub/（文档与编排源）
├── compose.yaml
├── .env.example
├── README.md
├── mysql/config/dbhub.toml
├── docs/deployment.md
├── docs/access.md
└── docs/access/{codex,magpie}.md

目标机 /home/data/mcp-hub/（只放运行所需文件）
├── compose.yaml                来自仓库
├── .env.example                来自仓库，仅作模板
├── .env                        本机配置，0600，不入 Git
└── mysql/config/dbhub.toml     来自仓库
~~~

仓库根 `scripts/mcp-hub.test.mjs` 等根级静态校验不部署到目标机。目标机只同步运行所需文件（`compose.yaml`、`.env.example`、各服务挂载配置），`README.md`、`docs/` 等文档只在仓库维护、不部署到目标机；目标机与仓库同名运行文件应保持同源，不覆盖 `.env`。

## 配置、网络与边界

- 单一 Compose project（`mcp-hub`）、单份 `compose.yaml` 与一份 0600 `.env`；每个服务独立前缀变量、独立令牌、独立端口、独立外部网络，不共用令牌，不互相接入对方网络。
- 服务只从本目录的 `<service>/` 子文件夹读取自己的挂载配置；没有挂载文件的服务不建空目录。MySQL 配置文件归 `mysql/config/dbhub.toml`，不放在 compose 根目录。
- 默认只发布 `127.0.0.1:<port>` loopback，本机通过 SSH 隧道访问；容器内进程监听 `0.0.0.0` 只是为了让 Docker 端口转发，宿主机暴露面由 compose `ports` 限制。改绑内网 IP 属于暴露面变更，须另批并同步 `DBHUB_ALLOWED_HOSTS` 等参数。
- 只读采用双层防护：服务侧工具白名单与只读护栏（MySQL 为 `execute_sql` 的 `readonly = true`、`max_rows = 500`、`query_timeout = 30`），数据侧为专用只读 MySQL 账号 `mcp_ro`（仅获批库 `SELECT, SHOW VIEW`）；不复用 root 或应用账号，也不把 `mysql` 等系统库设为 source。
- 共享 Bearer 令牌不是 OAuth，不提供按用户审计；只读不等于字段级脱敏。本模块面向开发/测试环境，不要把服务指向生产库或不可信网络，不要把令牌写入仓库、文档、命令历史或会话。
- 本模块不修改目标中间件的 Compose、配置、端口或数据；Redis、MQ 等接入时同样只通过各自外部网络访问。

## 新增或下线一个 MCP 服务

新增（例如 redis）按以下顺序一次改完，避免配置与文档漂移：

1. `compose.yaml`：在已确认目标中间件镜像版本后追加服务（带逐项注释），只接入目标中间件所在 external 网络，只发布 loopback 端口；不改动已有服务定义。
2. `.env.example`：追加 `<SERVICE>_MCP_*` 变量块，每个变量带作用与改动影响注释；`README` 登记表补端口与令牌变量行。
3. 仅当新服务需要挂载配置时新建 `mcp-hub/<service>/` 子目录；不需要就不建。
4. `docs/deployment.md`：追加该服务一节（版本与镜像核实、特有配置说明、只读边界、验收断言、回滚），并在公共的 `.env`/`compose` 说明中补新服务条目。
5. `docs/access.md`：更新端点表；客户端差异写进对应客户端文档，公共步骤不重复粘贴。
6. `scripts/mcp-hub.test.mjs`：补充该服务的渲染、必填变量、网络隔离、端口和只读配置断言；运行 `npm test` 与 `git diff --check`。
7. 目标机首次纳入该服务时，按部署手册先核实新端口、外部网络与镜像，再仅 `up` 该服务，不全量重建 hub。

下线：先从接入文档撤下端点与客户端条目，再删除 compose 服务块与 `.env` 变量块、按需保留/备份 `mcp-hub/<service>/` 配置，最后在目标机仅移除该服务容器（不要 `down` 整个 hub），最后同步文档与测试。

## 本地审核

需要 Node.js 22+、Docker Compose v2.20+。静态校验不需要 Docker 引擎，不拉镜像、不启动容器、不连接服务器。

~~~sh
npm ci --ignore-scripts
npm test
git diff --check
~~~
