# SkyWalking 单机链路追踪

本模块部署 BanyanDB standalone、SkyWalking OAP、Horizon UI。首期让 b-inspection-platform 的 HTTP 请求、实际发生的 JDBC 和受支持客户端调用形成可查询 trace。只给该服务安装 Agent 时，不承诺下游内部 span、设备链路或所有异步任务贯通。

当前交付为本地审核版本，尚未部署或完成真实流量验收。以下部署命令均供后续批准后执行。

## 版本与兼容性

| 组件 | 固定版本 | 依据 |
| --- | --- | --- |
| OAP | 11.1.0 | bydb.yml 接受 BanyanDB API 0.11 |
| BanyanDB | 0.11.0 | 官方 release/API 对应表为 0.11 |
| Java Agent | 9.8.0 | 官方支持 JDK 8–25；业务为 Java 8 |
| Horizon UI | 1.1.0 | 独立 Node UI，监听 8081，使用 OAP 查询接口 |

不要混用 latest，不通过覆盖兼容版本变量来绕过 OAP 检查。上述组合的源码兼容依据不替代容器联合启动验证。

- [OAP bydb.yml](https://github.com/apache/skywalking/blob/v11.1.0/oap-server/server-starter/src/main/resources/bydb.yml)
- [BanyanDB API 对应表](https://github.com/apache/skywalking-banyandb/blob/v0.11.0/docs/installation/versions.md)
- [Agent 安装与 JDK 支持](https://github.com/apache/skywalking-java/blob/v9.8.0/docs/en/setup/service-agent/java-agent/README.md)
- [Horizon 镜像和配置](https://github.com/apache/skywalking-horizon-ui/blob/v1.1.0/docs/setup/container-image.md)

## 文件与运行目录

将本模块内容发布到部署目录，例如 /home/data/skw；保留 config/ 的相对位置。

~~~text
/home/data/skw/
├── compose.yaml
├── .env                        本机配置，不入 Git
├── config/horizon.yaml
├── examples/inspection-agent.patch.yaml
├── agent/skywalking-agent-9.8.0/ Agent 制品，不入 Git
├── downloads/                  下载包、校验文件，不入 Git
├── data/banyandb/               四类数据及 property 元数据
├── data/ui/                    UI 状态目录
└── logs/agent/                 业务 JVM 内 Agent 的独立日志
~~~

业务部署目录继续管理 docker-compose.yaml。本模块不复制、接管或启动整个业务栈。代码发布只更新本模块受版本控制的文件，不能覆盖既有 .env、agent/、data/ 或 logs/。备份应放在部署目录外，避免清理或发布时覆盖。

## 配置、网络和预算

复制 .env.example 为 .env，核对 SKW_ROOT、BUSINESS_NETWORK、UI_PORT 和账号哈希。模板中的网络名是巡检试点示例，迁移环境时必须改为该环境已存在的网络。独立部署观测栈前，业务网络须已存在。

- OAP 同时连接模块 storage 网络和外部业务网络，以 skw-oap:11800 接收 Agent。
- BanyanDB、UI 只连接 storage 网络。该网络是普通 bridge，不是防火墙安全边界；业务网络内的可信容器能够访问 OAP。
- 宿主机仅发布 127.0.0.1:18081。OAP 11800/12800/17128 和 BanyanDB 17912/17913 不发布。
- 只允许在同一业务网络部署一个 skw-oap 别名；多套观测环境必须改为不同别名并同步 Agent 地址。
- CPU 上限：BanyanDB 2、OAP 2、UI 1；内存上限分别为 4/3/1 GiB。OAP 堆为 2 GiB，UI Node 堆为 512 MiB。这是试点预算，不是容量保证。
- Trace/普通记录保留 3 天，分钟指标 7 天，小时/日指标 15 天。TTL 不等于磁盘配额，低磁盘余量时仍需停止扩大采集并处理容量。
- Docker 日志每组件最多 3×20 MiB，Agent 也单独轮转。首期沿用 Agent 默认采样（未启用限量），只在已确认低流量窗口接入；扩大采集前按实际 trace 数、存储增长和业务延迟决定采样。

## UI 账号准备

UI 使用本地 admin 用户和外部 Argon2id 哈希，没有默认密码。Horizon 配置文件中的变量由 Horizon 自身读取环境并展开，不是 Compose 文件插值。

在已批准拉取镜像和本地容器运行后，可用 UI 镜像内的 argon2 生成哈希。以下 Linux Bash 命令隐藏输入，不把密码放到命令参数中；密码上限 64 字符：

~~~bash
read -rsp 'UI password (1-64 chars): ' skw_ui_password
printf '\n'
printf '%s' "$skw_ui_password" | docker run --rm -i \
  --entrypoint node ghcr.io/apache/skywalking-horizon-ui:1.1.0 \
  -e 'let p="";process.stdin.setEncoding("utf8");process.stdin.on("data",s=>p+=s);process.stdin.on("end",async()=>{if(!p||p.length>64){process.exitCode=1;return}console.log(await require("argon2").hash(p,{type:require("argon2").argon2id}))})'
unset skw_ui_password
~~~

将生成结果保存到本地 .env 的 HORIZON_ADMIN_HASH，值用单引号包住以保留美元符号。不要将哈希或含哈希的 compose config 输出提交、贴到日志或会话。使用 config --quiet 校验。UI 源码关闭 AI、MCP、source-map 上传和 wire debug log，使用内置 readonly 模板；这不等于禁用所有 admin 功能。初期 UI 只通过 SSH 隧道访问。

## 部署前检查与准备

1. 重新核对资源余量、Swap 活动、磁盘类型/余量、UI 端口、Docker 网络和现有业务健康基线。若业务已有 unhealthy，不将其自动归因于 Agent；先取得一个安全只读接口的基线。
2. 审核镜像版本及目标架构；需要私有镜像仓时镜像须对应同一上游版本，不能静默替换为 latest。
3. 备份业务 Compose 和本地环境参数；发布已审核的本模块文件，再创建本地 .env。
4. 仅在目标路径已确认属于本模块时创建目录：

~~~bash
cd /home/data/skw
mkdir -p data/banyandb data/ui logs/agent agent downloads
chmod 600 .env
docker network inspect inspection-platform-product_star-network --format '{{.Name}}'
docker compose --env-file .env -f compose.yaml config --quiet
docker compose --env-file .env -f compose.yaml pull
~~~

外部网络名以 .env 为准，上方 network inspect 是试点示例。目录绑定使用 create_host_path: false，路径写错时失败而不是自动创建新目录。根据所拉镜像的运行 UID/GID，单独设置 data/banyandb、data/ui 的属主；logs/agent 必须能被业务 Java 进程写入。可以用镜像的 id 命令核实 UI UID/GID，用镜像 inspect 和实际启动用户核实其他组件。不要 chmod 777，不改动业务现有目录权限。

## Agent 制品准备

Agent 不由观测栈 Compose 自动下载，版本与目录固定为 9.8.0。部署前从 Apache 官方分发下载 TGZ、SHA512 和 ASC 校验文件：

~~~bash
cd /home/data/skw/downloads
curl --fail --location --remote-name https://archive.apache.org/dist/skywalking/java-agent/9.8.0/apache-skywalking-java-agent-9.8.0.tgz
curl --fail --location --remote-name https://archive.apache.org/dist/skywalking/java-agent/9.8.0/apache-skywalking-java-agent-9.8.0.tgz.sha512
curl --fail --location --remote-name https://archive.apache.org/dist/skywalking/java-agent/9.8.0/apache-skywalking-java-agent-9.8.0.tgz.asc
sha512sum apache-skywalking-java-agent-9.8.0.tgz
cat apache-skywalking-java-agent-9.8.0.tgz.sha512
~~~

核对 SHA512 完全一致；再用已验证的 Apache 发布签名公钥执行 gpg --verify，确认签名及签名者可信。仅从同一下载源取得哈希不能独立证明发布者身份。校验失败或无法取得对应制品时停止，不更换版本绕过。

检查 tar 包只有预期顶层目录、不含绝对路径或越界路径，再解压到新建且为空的版本目录：

~~~bash
tar -tzf apache-skywalking-java-agent-9.8.0.tgz
mkdir /home/data/skw/agent/skywalking-agent-9.8.0
tar -xzf apache-skywalking-java-agent-9.8.0.tgz \
  -C /home/data/skw/agent/skywalking-agent-9.8.0 --strip-components=1
test -f /home/data/skw/agent/skywalking-agent-9.8.0/skywalking-agent.jar
test -f /home/data/skw/agent/skywalking-agent-9.8.0/config/agent.config
~~~

保留发行包默认 plugins，先验证已有插件覆盖，按实际库版本决定 optional 插件；不将所有 optional 插件一次性启用。关闭 HTTP 参数和 SQL 参数采集不代表所有 span 都不含敏感字段：SQL 文本、URL、异常内容仍需用安全样例审核。

## 启动观测栈与业务接入

仅在部署审核和运行状态变更获准后执行：

~~~bash
cd /home/data/skw
docker compose --env-file .env -f compose.yaml up -d --wait --wait-timeout 300
docker compose --env-file .env -f compose.yaml ps
~~~

BanyanDB 健康后启动 OAP，查询端口就绪后启动 UI。健康探针只证明对应探针条件，不证明真实 trace 已写入。

审核 [巡检服务接入片段](examples/inspection-agent.patch.yaml)，合并到业务 docker-compose.yaml 的 b-inspection-platform：

- environment 和 volumes 按键及挂载目标追加，不能整块覆盖。若 JAVA_TOOL_OPTIONS 已存在，应合并并检查重复 javaagent。
- 保留业务原镜像、JAVA_OPTS、网络、端口、凭据引用与挂载。
- 在业务部署的本地 .env 添加 SKW_ROOT=/home/data/skw；观测栈的 .env 不会自动被业务 Compose 加载。
- 示例是合并说明，不是单独运行的 Compose，也不要求业务启动时额外传 -f。

~~~bash
cd /home/data/product-compose
docker compose -f docker-compose.yaml config --quiet
docker compose -f docker-compose.yaml up -d --no-deps b-inspection-platform
~~~

服务重建会短暂中断。不要对整个业务栈运行 up/down，不使用 restart 来应用 environment/volumes 变更。服务名用于 Compose 命令；实际容器名可能与服务名不同。

## 验收与回滚

验收应记录执行时间、版本和脱敏结论，不留业务 payload：

1. 检查 OAP/BanyanDB/UI 状态与有限时间日志，无版本不兼容、目录权限或持续连接错误。
2. 通过 SSH 隧道访问 UI：本机执行 ssh -N -L 18081:127.0.0.1:18081 <已配置别名>，浏览 http://127.0.0.1:18081。登录后确认服务及实例可见。
3. 执行一个已确认安全的只读业务接口，查询对应时间窗；能看到入口和该请求实际触发的 JDBC/客户端 span。
4. 比较接入前后接口行为、健康检查、CPU/内存、Swap 和错误率。现有 MDC traceId 与 SkyWalking ID 不保证相同，首期从 UI 查询；日志跳转另行设计。
5. 在获准的验证窗口重建观测容器，确认保留期内数据仍可查询。不要使用删除数据的方式验证持久化。

若 Agent 导致启动失败、业务异常、持续资源压力或不可接受的延迟，恢复业务 Compose 中此次新增的环境变量和两个挂载，保留原有其他参数，再仅重建 b-inspection-platform。单独记录并恢复本次添加的业务 .env 项，不能覆盖其他人的配置。

仅观测栈失败时优先检查该栈，不自动重启业务。停观测栈前先评估 Agent 的重试和短暂丢数；如需完全撤回，先卸载业务 Agent，再在 /home/data/skw 使用 docker compose --env-file .env -f compose.yaml stop。运行数据保留，不自动删除目录或执行 down -v。

升级前记录镜像 digest、备份配置和 BanyanDB 数据并验证恢复方法。BanyanDB 跨版本可能改变存储格式，回退镜像不代表能读取升级后的数据；不要在同一数据目录盲目降级。数据变更后的回滚需依照已验证的备份恢复流程。
