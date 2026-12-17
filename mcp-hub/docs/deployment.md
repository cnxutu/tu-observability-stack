# MCP Hub 部署与维护手册

本手册用于在开发/测试机首次部署、恢复部署上下文、从旧 `mysql-mcp` 模块迁移以及日常更新 `mcp-hub`。先读仓库根 `AGENTS.md` 与模块 [README](../README.md)，再执行本页。

部署位置约定：`/home/data/mcp-hub/`（目标机部署目录）与仓库 `mcp-hub/` 同构。一个 Compose project（`mcp-hub`）、一份 `compose.yaml`、一份 0600 `.env` 管理所有只读 MCP 服务；变量以 `<SERVICE>_MCP_` 前缀区分；令牌每服务独立；只有需要挂载配置或其它独立文件的服务才建 `<service>/` 子目录。

本手册按服务分节：第 1–4、6–8 节是 hub 公共内容；第 5 节是当前唯一已接入服务 `mysql` 的专属配置与验收。后续 redis、mq 等在同一 compose 追加服务时，按 README 的“新增或下线一个 MCP 服务”清单执行，并在此追加同名一节与公共 `.env`/`compose` 条目。部署中的实际主机、连接、路径与凭据只保存在本地与目标环境，不写入工程。

## 1. 输入与前置条件

部署或迁移前确认以下事实，缺项先只读核实而不是假设：

- 目标主机 SSH alias/用途，以及 `/home/data/mcp-hub/`（或可创建的父目录）对目标账号可写；本地编辑与静态校验不代表获准部署。
- 目标机 Docker Compose v2.20+，本地静态校验需 Node.js 22+。
- 目标中间件事实（当前为 MySQL）：容器名、版本、所在 Docker 网络与网段、可读库范围。当前开发环境已知事实为 MySQL 5.7.44、容器 `mysql`、网络 `inspection-platform-product_star-network`（`172.12.5.0/24`），迁移到其它环境以只读勘察结果为准。
- 最近一次全容器 ID/StartedAt/image 基线，用于在迁移或更新后证明只变化本模块目标服务。
- 目标机端口占用：用 `ss -ltn` 与 `docker ps` 核实本轮服务的 `MYSQL_MCP_PORT`（模板 18084；18083 已被开发机现有 EMQX 占用）。冲突时改本地 `.env` 并同步模板、测试与文档，不占用其它服务端口。后续服务的建议端口为 18085、18086，仅是预留建议，使用前同样实测。
- 镜像：固定 tag 已缓存/可拉取（当前 DBHub 2.2.0）；拉取或导入路径见 5.4，不使用 `latest`。
- 现有部署形态：决定走首次部署、迁移还是日常更新——是否存在旧 `/home/data/mcp-hub/mysql-mcp/`（旧独立 project 目录）与旧的 `/home/data/mcp-hub/README.md` 本地清单。
- 操作授权：创建或修改 MySQL 账号、停止旧 Compose project、启动或重建容器属于 Planned Runtime Change，需任务阶段明确批准；本手册不自动授权。

## 2. 部署目录与文件对照

~~~text
仓库 mcp-hub/（文档与编排源）          目标机 /home/data/mcp-hub/（只放运行所需文件）
├── compose.yaml                      compose.yaml                统一编排：services.mysql（redis/mq 后续追加）
├── .env.example                      .env.example                模板（不覆盖 .env）
├── mysql/config/dbhub.toml           mysql/config/dbhub.toml     仅 mysql 需要的挂载配置
├── README.md                         —— 不同步
├── docs/deployment.md                —— 不同步
├── docs/access.md                    —— 不同步
└── docs/access/{codex,magpie}.md     —— 不同步
                                      .env                        本机配置，0600，不入 Git
~~~

- 只同步运行所需文件到目标机：`compose.yaml`、`.env.example`、各服务挂载配置（当前 `mysql/config/dbhub.toml`）；不覆盖既有 `.env`。
- 文档（`README.md`、`docs/**`）只在仓库维护，不部署到目标机；目标机不放 README、README.local.md 或 docs/。仓库根 `scripts/`、`docs/verification.md` 同样不部署。
- 更新或迁移前先备份目标机的 `compose.yaml`、各服务配置与 `.env`。旧部署遗留的 `/home/data/mcp-hub/README.md` 等文档在迁移或清理时一并备份后移除，不保留在部署根。

## 3. `.env` 逐项说明

模板：[../.env.example](../.env.example)。复制为 `/home/data/mcp-hub/.env` 后设 `0600`；随机凭据在目标机生成或从旧部署迁移，不打印到屏幕、日志或会话。每个变量在模板中都有对应注释，修改模板时保持注释与变量一一对应。

| 变量 | 必填 | 模板默认 | 作用 | 改动影响 |
| --- | --- | --- | --- | --- |
| `COMPOSE_PROJECT_NAME` | 是 | `mcp-hub` | 统一 Compose project 名；容器名为 `mcp-hub-<service>-1` | 改变会让旧容器成为另一个 project 的孤儿；迁移时由 `mysql-mcp` 固定改为 `mcp-hub` |
| `MYSQL_MCP_IMAGE` | 是 | `bytebase/dbhub:2.2.0` | mysql 服务的 DBHub 镜像（固定 tag，不用 `latest`） | 升级前核对上游只读实现/配置字段，换值后仅重建 `mysql` |
| `MYSQL_MCP_MEMORY_LIMIT` | 否 | `256m` | mysql 容器内存上限（空载约 65 MiB） | 调大需宿主余量；变化后重建 `mysql` |
| `MYSQL_MCP_BIND_IP` | 否 | `127.0.0.1` | 宿主机发布地址，默认仅 loopback 经 SSH 隧道访问 | 改内网 IP 属暴露面变更，须另批并配置 `DBHUB_ALLOWED_HOSTS` |
| `MYSQL_MCP_PORT` | 否 | `18084` | 宿主机发布端口，映射容器 8080 | 部署前核实未占用；改动要同步测试、接入端点表与客户端配置 |
| `MYSQL_MCP_DB_NETWORK` | 是 | 开发环境 MySQL 网络示例 | mysql 服务接入的外部 Docker 网络（已存在，本模块不创建） | 改后重建 `mysql`；只读账号来源网段须与新网络子网匹配 |
| `MYSQL_MCP_DB_HOST` | 是 | `mysql` | 同一外部网络内的目标 MySQL 容器名/主机名 | 换库换环境时同步 dbhub.toml 与只读账号授权 |
| `MYSQL_MCP_DB_USER` | 是 | `mcp_ro` | 专用只读 MySQL 账号（仅获批库 `SELECT, SHOW VIEW`） | 不复用 root 或应用账号；改后重建 `mysql` |
| `MYSQL_MCP_DB_PASSWORD` | 是 | 空（必填） | 只读账号口令，本地生成写入 | 轮换时同步 MySQL 账号与 `.env` 后仅重建 `mysql` |
| `MYSQL_MCP_AUTH_TOKEN` | 是 | 空（必填） | mysql 服务 HTTP Bearer 令牌，容器内映射为 `DBHUB_AUTH_TOKEN`；支持逗号分隔多值轮换 | 客户端侧环境变量名为 `MYSQL_MCP_TOKEN`；改动后重建 `mysql` 并同步轮换流程 |

后续服务在本表下方追加自己的 `<SERVICE>_MCP_*` 行块，不修改 mysql 变量名。

## 4. `compose.yaml` 逐项说明

文件：[../compose.yaml](../compose.yaml)。每个字段的作用与改动注意事项已写在文件注释内；下表用于维护时集中查对。

| 项 | 当前值/来源 | 作用与为什么 | 修改时注意 |
| --- | --- | --- | --- |
| `name` | `${COMPOSE_PROJECT_NAME:-mcp-hub}` | 固定 project 名，容器名由它派生（`mcp-hub-mysql-1`） | 不逐服务改 project，所有 MCP 服务同属 `mcp-hub` |
| `x-logging` | json-file，`max-size: 20m`、`max-file: 3` | 所有服务共用的日志轮转，防日志占满磁盘 | 各服务通过 `logging: *logging` 引用 |
| `services.mysql.image` | `${MYSQL_MCP_IMAGE:?}` | 固定 DBHub 镜像；`:?` 缺变量时渲染失败，避免带空值启动 | 不用 `latest`；升级核对上游后只重建 `mysql` |
| `init` | `true` | 容器内初始化进程处理信号/回收子进程，避免 `docker stop` 等待超时 | 保持开启 |
| `restart` | `unless-stopped` | 异常退出或宿主重启后拉起，人工 stop 后不自动恢复 | 与仓库其它开发模块一致 |
| `mem_limit` / `cpus` | 256m / 0.5 | 资源上限，防止空载小服务异常膨胀影响宿主 | 按负载评估后同时更新 `.env` 与本节 |
| `environment.TRANSPORT` | `http` | DBHub 以 Streamable HTTP 运行 | 不改为 stdio（服务端常驻形态不适用） |
| `environment.PORT` | `8080` | 容器内监听端口，由 `ports` 映射到宿主机 | 改它须同步 `ports` 右侧与 healthcheck URL |
| `environment.DBHUB_HOST` | `0.0.0.0` | 容器内监听地址，让 Docker 端口转发可达 | 宿主机暴露面由 `ports` 控制；不要改成 `127.0.0.1`（端口转发收不到） |
| `environment.DBHUB_AUTH_TOKEN` | `${MYSQL_MCP_AUTH_TOKEN:?}` | HTTP Bearer 令牌；`/healthz` 免鉴权，其余 `POST /mcp` 需令牌 | 令牌轮换后仅重建 `mysql` |
| `environment.TZ` | `Asia/Shanghai` | 容器时区，配合 `dbhub.toml` 的 `timezone="+08:00"` 解释 DATETIME | 两者保持一致 |
| `environment.MCP_DB_HOST/USER/PASSWORD` | `${MYSQL_MCP_DB_*:?}` | 供 `dbhub.toml` 中 `${MCP_DB_*}` 插值；容器内变量名与 TOML 引用保持不变 | 不要把口令直接写进 TOML 或 compose |
| `command` | `['--config', '/app/dbhub.toml']` | 只加载挂载的 TOML，`--config` 不与 `--dsn` 同用 | 保持显式加载，不依赖默认发现 |
| `ports` | `${MYSQL_MCP_BIND_IP:-127.0.0.1}:${MYSQL_MCP_PORT:-18084}:8080` | 宿主机 loopback 到容器 8080 | 只发布 loopback；改绑内网 IP 需另批并配置 `DBHUB_ALLOWED_HOSTS` |
| `volumes` | `./mysql/config/dbhub.toml` → `/app/dbhub.toml` 只读，`create_host_path: false` | 只读挂载本服务配置；路径错误时不自动建空目录/空文件 | 子目录归属：仅需挂载配置的服务才有 `<service>/` 目录 |
| `networks`（service） | `[mysql-db]` | 只接入目标 MySQL 所在外部网络；服务间不共用网络 | 每服务只接自己的目标网络，不加入其它 MCP 网络 |
| `healthcheck` | 容器内 Node `fetch` `/healthz`，15s 间隔、5s 超时、10 次重试、15s 启动宽限 | 以 200 判定健康；用镜像自带 Node，不依赖 curl/wget | 改端口同步 URL；探针通过不等于业务查询已验证 |
| `networks.mysql-db` | `external: true`，`name: ${MYSQL_MCP_DB_NETWORK:?}` | 引用已存在的外部网络，本模块不创建/修改 | 网络不存在会启动失败；不改为 `docker network create` 由本模块建 |
| 后续 redis/mq 服务 | — | 在 `services` 下追加并逐项注释 | 各自只接目标中间件 external 网络、各自前缀变量、无挂载需求不建子目录 |

## 5. MySQL 服务（`mysql`）专属

### 5.1 `mysql/config/dbhub.toml` 逐项说明

文件：[../mysql/config/dbhub.toml](../mysql/config/dbhub.toml)。口令与连接目标不写入本文件，全部经容器环境变量插值。

| 项 | 值/来源 | 作用与为什么 | 修改时注意 |
| --- | --- | --- | --- |
| `[[sources]].id` | 库名（如 `b_inspection_platform`） | source 唯一标识，进入工具名后缀与日志 | 改名会改变客户端工具名；字母/数字/下划线 |
| `description` | 固定文本 | 给模型看的数据源说明，注明只读库 | 不放凭据或敏感连接信息 |
| `type` | `mysql` | 数据库驱动类型 | 当前 DBHub 场景不使用其它类型 |
| `host` / `port` | `${MCP_DB_HOST}` / `3306` | 目标 MySQL 地址与端口（容器网络内） | 与 `.env` 的 `MYSQL_MCP_DB_HOST` 一致 |
| `database` | 与 `id` 同名 | 目标库名 | 与 id 保持一致，便于把工具名对应回库 |
| `user` / `password` | `${MCP_DB_USER}` / `${MCP_DB_PASSWORD}` | 只读账号凭据（环境变量插值） | 禁止明文；账号不复用 root/应用账号 |
| `connection_timeout` | `10` | 建连超时秒数 | 跨网络慢环境才调大 |
| `query_timeout` | `30` | 单条查询最长执行秒数（MySQL 5.7 经 `max_execution_time` 生效） | 与客户端 `tool_timeout_sec` 的等待预期协调 |
| `pool_max_connections` | `3` | 每 source 连接池上限 | 开发机多库共用小池，防止占满 MySQL 连接数 |
| `lazy` | `true` | 惰性建连，首次调用该 source 工具时才连接 | 避免启动依赖每个库在线 |
| `timezone` | `"+08:00"` | DATETIME 解释时区 | 与容器 `TZ=Asia/Shanghai` 一致，按实际数据样本核对 |
| `[[tools]].name` | `execute_sql` 或 `search_objects` | 白名单工具；某 source 出现任意 `[[tools]]` 后只暴露列出的工具，因此二者必须成对列出 | 新增/删除工具须同步验收断言 |
| `[[tools]].source` | 对应 `sources.id` | 工具所属 source | 必须与对应 source id 一致 |
| `[[tools]].readonly` | `true` | DBHub 事务级只读护栏（非权限边界，兜底靠只读账号） | 不关闭；只读边界靠双层防护 |
| `[[tools]].max_rows` | `500` | 单次结果截断上限（超出标记 `truncated`） | 调整后按大结果构造查询复验 |

多 source 命名规则：两个及以上 source 时，工具名带 `_<source_id>` 后缀（`execute_sql_<id>`、`search_objects_<id>`）。首个 source 的字段在文件内逐项注释，后续 source 只保留块标题注明归属库、字段含义相同。保留 `#` 注释，不要批量重排或抽公共片段破坏 TOML 结构。DBHub 支持 TOML 热重载，但增删 source/tools 结构后仍按本手册仅重建 `mysql` 并复验 `tools/list`。

### 5.2 当前数据源清单

按开发环境范围配置七个业务库，每个库一个 source：`b_algorithm_gateway`、`b_inspection_platform`、`c_iot`、`c_system`、`c_tag`、`nacos`、`wvp`。`mysql`、`performance_schema`、`sys` 等系统库不作为 source。

### 5.3 只读 MySQL 账号（唯一数据库变更，迁移时无需重建）

用 MySQL 管理员身份创建专用只读账号，只授予获批业务库的 `SELECT, SHOW VIEW`，并把来源地址限定为 MySQL 所在 Docker 网络子网（不匹配 `%`，如无法限制再说明原因）。开发环境已建账号为 `mcp_ro@172.12.5.%`；**从旧 `mysql-mcp` 迁移到 `mcp-hub` 时不改动账号、授权与口令**，新容器接入同一外部网络、来源网段不变。

首次部署或新增库时的 SQL 形状（口令占位，实际值从 `.env` 读取且不输出）：

~~~sql
CREATE USER 'mcp_ro'@'172.12.5.%' IDENTIFIED BY '<from MYSQL_MCP_DB_PASSWORD>';
GRANT SELECT, SHOW VIEW ON `b_algorithm_gateway`.* TO 'mcp_ro'@'172.12.5.%';
GRANT SELECT, SHOW VIEW ON `b_inspection_platform`.* TO 'mcp_ro'@'172.12.5.%';
GRANT SELECT, SHOW VIEW ON `c_iot`.* TO 'mcp_ro'@'172.12.5.%';
GRANT SELECT, SHOW VIEW ON `c_system`.* TO 'mcp_ro'@'172.12.5.%';
GRANT SELECT, SHOW VIEW ON `c_tag`.* TO 'mcp_ro'@'172.12.5.%';
GRANT SELECT, SHOW VIEW ON `nacos`.* TO 'mcp_ro'@'172.12.5.%';
GRANT SELECT, SHOW VIEW ON `wvp`.* TO 'mcp_ro'@'172.12.5.%';
-- 回滚：DROP USER 'mcp_ro'@'172.12.5.%';
~~~

执行时通过 MySQL 容器内管理员环境变量认证（如 `docker exec -i mysql sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot'`），SQL 从标准输入传入；不要把管理员或新账号口令写进命令行参数、文档或对话。创建后核对 `SHOW GRANTS FOR 'mcp_ro'@'<subnet>'`，只应有目标库的 `SELECT, SHOW VIEW`（`GRANT USAGE ON *.*` 是默认空权限），没有 `FILE`、`PROCESS`、`SUPER` 等。新增/删除 source 时同步授权与 `.env`/TOML。

### 5.4 镜像准备

先用固定 tag 显式拉取，再以 `--pull never` 启动，避免运行中静默更新：

~~~bash
docker pull bytebase/dbhub:2.2.0
docker image inspect bytebase/dbhub:2.2.0 --format '{{.Id}} {{.Os}}/{{.Architecture}} {{json .RepoDigests}}'
~~~

核对平台 `linux/amd64` 或 `linux/arm64` 与 image ID/RepoDigest；升级镜像前核对上游只读实现与配置字段，不用 `latest`。目标机直拉失败或网络受限时按 [SkyWalking 离线镜像传输说明](../../skywalking/docs/image-transfer.md) 的 `docker save/load` + sha256 校验处理（开发机 150 的 DBHub 2.2.0 即经离线导入，image ID `sha256:49c1af2b...`、`linux/amd64`，离线导入后 `RepoDigests` 为空属正常）。

### 5.5 首次部署

1. 在目标机准备 `/home/data/mcp-hub/`，仅同步运行所需文件（`compose.yaml`、`.env.example`、`mysql/config/dbhub.toml`；不含 `.env`、不部署 README/docs 与仓库根 `scripts/`）。如目录已有旧 `README.md` 等文档，先备份再移除。
2. 在目标机生成 `.env`：

~~~bash
cd /home/data/mcp-hub
umask 077
cp .env.example .env
# 按实际环境修改 .env（网络/主机/端口）；用 openssl rand -hex 32 分别生成
# MYSQL_MCP_DB_PASSWORD 与 MYSQL_MCP_AUTH_TOKEN 并写入，不贴到命令历史、文档或会话。
chmod 600 .env
~~~

   `.env` 至少包含 `COMPOSE_PROJECT_NAME=mcp-hub`、`MYSQL_MCP_IMAGE=bytebase/dbhub:2.2.0`、`MYSQL_MCP_BIND_IP=127.0.0.1`、`MYSQL_MCP_PORT=18084`、`MYSQL_MCP_DB_NETWORK`、`MYSQL_MCP_DB_HOST`、`MYSQL_MCP_DB_USER=mcp_ro`、`MYSQL_MCP_DB_PASSWORD`、`MYSQL_MCP_AUTH_TOKEN`。
3. 若为全新环境：按 5.3 创建只读账号，按 5.4 准备镜像。
4. 校验并定向启动 `mysql` 服务（记录其它容器基线后再启动）：

~~~bash
cd /home/data/mcp-hub
docker compose --env-file .env -f compose.yaml config --quiet
docker compose --env-file .env -f compose.yaml up -d --no-deps --pull never --wait --wait-timeout 90 mysql
docker compose --env-file .env -f compose.yaml ps
~~~

### 5.6 从旧 `mysql-mcp` 模块迁移

适用前提：目标机旧部署为 `/home/data/mcp-hub/mysql-mcp/`（旧 Compose project `mysql-mcp`、容器 `mysql-mcp-dbhub-1`、`.env` 内为旧变量名）。迁移只换编排形态与容器名，MCP URL（`127.0.0.1:18084/mcp`）、令牌值、只读账号与口令全部保持不变，客户端无需改动；预计只是治理侧秒级重建窗口。操作前确认已获部署授权。

1. 备份与记录基线：把 `/home/data/mcp-hub/mysql-mcp/` 全目录与 `/home/data/mcp-hub/README.md`（如存在）复制到部署目录之外的备份位置（含 `.env`，备份权限 0600）；记录当前全容器 ID/StartedAt/image 基线。后续若无法一次完成，可用该备份回退。
2. 停并移除旧 project：在旧目录执行 `docker compose --env-file .env -f compose.yaml down`；确认旧容器已消失、`127.0.0.1:18084` 已无监听（`ss -ltn`），不要对 MySQL、业务或观测容器做任何操作。
3. 清理旧模块目录：`/home/data/mcp-hub/mysql-mcp/` 移出或删除（已有备份），旧 `README.md` 清单位于备份中、不保留在部署根。
4. 同步新文件到 `/home/data/mcp-hub/`：`compose.yaml`、`.env.example`、`mysql/config/dbhub.toml`（不含 `.env`，不部署 README.md、README.local.md 或 `docs/`）。
5. 生成新 `.env`（从模板复制、`0600`），把旧 `.env` 的值按前缀重命名迁入。映射固定如下，值不打印：

| 旧变量（`mysql-mcp/.env`） | 新变量（`mcp-hub/.env`） | 说明 |
| --- | --- | --- |
| `COMPOSE_PROJECT_NAME=mysql-mcp` | `COMPOSE_PROJECT_NAME=mcp-hub` | 不沿用旧值，固定改新 project 名 |
| `DBHUB_IMAGE` | `MYSQL_MCP_IMAGE` | 同值沿用 |
| `DBHUB_MEMORY_LIMIT` | `MYSQL_MCP_MEMORY_LIMIT` | 同值沿用 |
| `MCP_BIND_IP` | `MYSQL_MCP_BIND_IP` | 同值沿用 |
| `MCP_PORT` | `MYSQL_MCP_PORT` | 同值沿用（开发机为 18084） |
| `MCP_DB_NETWORK` | `MYSQL_MCP_DB_NETWORK` | 同值沿用 |
| `MCP_DB_HOST` | `MYSQL_MCP_DB_HOST` | 同值沿用 |
| `MCP_DB_USER` | `MYSQL_MCP_DB_USER` | 同值沿用 |
| `MCP_DB_PASSWORD` | `MYSQL_MCP_DB_PASSWORD` | 同值沿用（勿打印） |
| `DBHUB_AUTH_TOKEN` | `MYSQL_MCP_AUTH_TOKEN` | 同值沿用（客户端令牌不变） |

   安全迁移脚本形状（从备份中的旧 `.env` 读取，先 `cp .env.example .env && chmod 600 .env`；只输出缺失键名，不输出任何值；`old` 路径按备份位置替换）：

~~~bash
cd /home/data/mcp-hub
umask 077 && cp .env.example .env && chmod 600 .env
python3 - <<'PY'
import os, pathlib
old = pathlib.Path('<备份目录>/mysql-mcp/.env')
new = pathlib.Path('/home/data/mcp-hub/.env')
rename = {
    'DBHUB_IMAGE': 'MYSQL_MCP_IMAGE', 'DBHUB_MEMORY_LIMIT': 'MYSQL_MCP_MEMORY_LIMIT',
    'MCP_BIND_IP': 'MYSQL_MCP_BIND_IP', 'MCP_PORT': 'MYSQL_MCP_PORT',
    'MCP_DB_NETWORK': 'MYSQL_MCP_DB_NETWORK', 'MCP_DB_HOST': 'MYSQL_MCP_DB_HOST',
    'MCP_DB_USER': 'MYSQL_MCP_DB_USER', 'MCP_DB_PASSWORD': 'MYSQL_MCP_DB_PASSWORD',
    'DBHUB_AUTH_TOKEN': 'MYSQL_MCP_AUTH_TOKEN',
}
vals = dict(line.split('=', 1) for line in old.read_text().splitlines()
            if '=' in line and not line.lstrip().startswith('#'))
text = new.read_text()
for src, dst in rename.items():
    value = vals.get(src, '').strip()
    if not value:
        raise SystemExit(f'{src}: empty')
    if not any(l.startswith(dst + '=') for l in text.splitlines()):
        raise SystemExit(f'{dst}: missing in .env.example')
    text = '\n'.join(f'{dst}={value}' if l.startswith(dst + '=') else l for l in text.splitlines()) + '\n'
new.write_text(text)
os.chmod(new, 0o600)
PY
~~~

   脚本不迁移 `COMPOSE_PROJECT_NAME` 旧值（模板已为 `mcp-hub`）；执行后只核对键名齐全与非空，不要 `cat`/`echo` 值。
6. 校验并仅启动 `mysql`：

~~~bash
cd /home/data/mcp-hub
docker compose --env-file .env -f compose.yaml config --quiet
docker compose --env-file .env -f compose.yaml up -d --no-deps --pull never --wait --wait-timeout 90 mysql
docker compose --env-file .env -f compose.yaml ps
~~~

7. 按第 7 节验收并对比容器基线；新容器名为 `mcp-hub-mysql-1`，只允许它新增，MySQL、业务与观测容器 ID/StartedAt 不变。成功后若旧备份无需保留，按常规备份清理策略处理，不自动删除。

迁移回滚：在 `/home/data/mcp-hub/` 执行 `docker compose --env-file .env -f compose.yaml down`（仅新 hub）；恢复备份的旧 `/home/data/mcp-hub/mysql-mcp/` 与旧 `README.md`，在新旧目录互不混用 .env 的前提下于旧目录 `docker compose --env-file .env -f compose.yaml up -d --no-deps --pull never --wait mysql`，按第 7 节复验。新目录保留现场待排查，不自动删除。

### 5.7 日常更新

- 配置更新：先改本地仓库并跑静态校验，备份目标机 `compose.yaml`、`mysql/config/dbhub.toml`、`.env`；同步后 `docker compose --env-file .env -f compose.yaml config --quiet`，再仅重建 `mysql`：`up -d --no-deps --pull never --wait --wait-timeout 90 mysql`。TOML 支持热重载，但 `.env` 与 compose 环境变化需重建容器；不改 `compose.yaml` 结构时仅重建单服务即可，不 `down` 整个 hub。
- 目标机上运行所需文件（`compose.yaml`、`.env.example`、`mysql/config/dbhub.toml`）与仓库同名文件保持 SHA256 一致；目标机不部署 README、`docs/` 与仓库根 `scripts/`。

## 6. 定向运维命令（统一 hub 后的常用命令）

~~~bash
cd /home/data/mcp-hub
# 只校验配置，不启动容器
docker compose --env-file .env -f compose.yaml config --quiet
# 只启动/重建一个服务（新增或迁移服务时也用这个，不用全量 up）
docker compose --env-file .env -f compose.yaml up -d --no-deps --pull never --wait --wait-timeout 90 mysql
# 查看某服务状态与日志（只看最近日志，避免输出过多）
docker compose --env-file .env -f compose.yaml ps mysql
docker compose --env-file .env -f compose.yaml logs --tail 100 mysql
# 只重启或停止单个服务
docker compose --env-file .env -f compose.yaml restart mysql
docker compose --env-file .env -f compose.yaml stop mysql
~~~

`docker compose --env-file .env -f compose.yaml down` 会停整个 `mcp-hub` project；日常单服务维护不要使用它，避免连带影响后续接入的 redis、mq。任何服务操作前记录其它容器 ID/StartedAt/image 基线，操作后对比只允许目标服务变化；不重启 MySQL、不改业务 Compose、不动其它容器。

## 7. 验收清单

| 项目 | 必填结果与边界 |
| --- | --- |
| 静态/一致性 | `npm test` 通过；目标机与本地 `compose.yaml`、`.env.example`、`mysql/config/dbhub.toml` SHA256 一致，且目标机无 README 或 `docs/` 文档文件；`.env` 权限 0600 |
| 镜像/运行 | 固定 tag 的镜像 ID/平台与预期一致；`mcp-hub-mysql-1` running/healthy、重启次数 0（迁移或更新前记录基线） |
| 端口/隔离 | 宿主机只发布 `127.0.0.1:18084`（或 `.env` 指定端口）；MySQL、业务与观测容器 ID/StartedAt 未变；MySQL 端口/配置/数据未变 |
| 鉴权 | `/healthz` 无令牌 200；匿名/错误令牌 `POST /mcp` 为 401；正确令牌 `initialize`、`tools/list` 成功 |
| 工具 | 14 个工具（7 个库各 `execute_sql_<id>`、`search_objects_<id>`）；`search_objects` 与受限 `SELECT` 成功，只输出聚合/截断结果 |
| 只读边界 | `SHOW GRANTS` 仅见业务库 `SELECT, SHOW VIEW`；直接以只读账号写被 MySQL 拒绝；经 `execute_sql` 提交写/DDL 被拒绝；`max_rows`、`query_timeout`、时区按样本验证 |
| 本机接入 | 经 SSH 隧道做 HTTP MCP smoke（见 [接入公共入口](access.md)）；未授权不修改全局客户端配置 |
| 结论 | 逐项标注 passed / failed / not executed，未决项与最小下一步单列 |

## 8. 常见故障

| 现象 | 原因与处理 |
| --- | --- |
| `config` 报某变量必填缺失 | `.env` 缺少 `MYSQL_MCP_*` 变量或拼写错；模板与第 3 节名称必须一致，`:?` 会拒绝空值。 |
| 启动报端口已被占用 | 目标机 18084 被占（或迁移时旧容器未移除/其它服务用了同端口）。先 `docker ps` 与 `ss -ltn` 确认，迁移时完成旧 project `down`，不要停其它服务。 |
| `mysql` 容器启动失败、网络不存在 | `MYSQL_MCP_DB_NETWORK` 对应的外部网络不存在或名字拼错；本模块不创建网络。 |
| 镜像拉取失败/卡住 | 直拉 Docker Hub/镜像站超时或停滞；按 5.4 离线导入，不换 `latest`。 |
| 经隧道访问报 403 / DNS rebinding | 服务只绑远端 loopback 时用 `127.0.0.1` 访问；若改绑内网 IP 或别名，需显式配置 `DBHUB_ALLOWED_HOSTS`，不要用 `*` 关闭保护。 |
| 改了 `.env` 但服务行为没变 | `.env` 通过启动环境注入，必须仅重建对应服务；`docker compose` 命令要带 `--env-file .env -f compose.yaml` 并在部署目录执行。 |
| TOML 改了未生效 | DBHub 支持热重载但改后建议仅重建 `mysql` 并复验 `tools/list`；确认挂载源是 `./mysql/config/dbhub.toml`。 |
| 迁移后仍是个旧容器/端口冲突 | 旧 project `down` 未执行或未清干净；核对 `docker ps -a` 没有 `mysql-mcp-dbhub-1`，再启动 `mcp-hub-mysql-1`。 |
| 验收不通过 | 记录容器/配置/日志证据，停止扩大修改；先回退本模块（第 5.6 节或第 9 节），不通过重启 MySQL 或业务服务掩盖。 |

## 9. 停止与回滚

- 停止整个 hub：在 `/home/data/mcp-hub/` 执行 `docker compose --env-file .env -f compose.yaml down`；不执行 `down -v`、不删 MySQL 数据与业务容器。
- 单服务回滚：恢复本次备份的 `compose.yaml`、`mysql/config/dbhub.toml` 与 `.env`，仅重建 `mysql`。
- 完全撤销：`compose down` 后按需 `DROP USER 'mcp_ro'@'<subnet>';` 并移除本机令牌文件；保留 MySQL 数据与业务容器。
- 限制与边界：DBHub 只读模式与 MySQL 账号权限都不覆盖字段级脱敏；共享令牌没有按用户审计；默认仅 loopback + SSH 隧道、未配置 HTTPS；不要把服务暴露到不可信网络或生产库。
