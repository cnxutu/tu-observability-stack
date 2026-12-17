# tu-observability-stack

可观测性部署工程，按能力独立维护版本、配置、部署和回滚。当前提供 [SkyWalking + BanyanDB](skywalking/README.md) 与 [MCP Hub（本地 AI 只读 MCP 统一编排，当前含 MySQL 节点 150/123 与 Redis stdio 节点 150/123）](mcp-hub/README.md)；EFK、指标栈在实际接入时新增模块，不预建空目录。

新机器部署或让 AI 接续部署时，SkyWalking 从 [SkyWalking 部署手册](skywalking/DEPLOYMENT.md) 开始，MCP Hub 从 [MCP Hub 部署手册](mcp-hub/docs/deployment.md) 开始；两个入口均包含逐步完成条件，SkyWalking 另有离线镜像分支。MCP Hub 在开发环境部署到 `/home/data/mcp-hub/`（150），用一个 Compose project 统一管理：当前 `mysql` 为单 DBHub 容器同时承载 150、123 两个 MySQL 节点（工具名以 `_150`/`_123` 后缀区分），`redis-150`/`redis-123` 为上游现成镜像 stdio 形态（`mcp-hub/redis/redis-mcp.sh` 经 SSH 按会话拉起，无端口/令牌，53 个工具含写工具，开发环境边界），后续 mq 等按模块追加。

先了解组件关系和操作顺序，可阅读 [SkyWalking 接入图与分步讲解](skywalking/docs/deployment-walkthrough.md)。

本地 AI 查询服务、指标和链路，见 [Horizon MCP 初始化与连接](skywalking/docs/mcp.md)；通过 MCP Hub 只读查询 MySQL 等中间件，从 [MCP Hub 接入公共入口](mcp-hub/docs/access.md) 开始（[Codex 接入](mcp-hub/docs/access/codex.md)、[Magpie 接入](mcp-hub/docs/access/magpie.md)）。

~~~text
skywalking/          观测栈部署、配置和业务接入示例
mcp-hub/             本地 AI 只读 MCP 统一编排、部署与客户端接入文档
scripts/             本地与 CI 共用的静态配置验证
docs/                本地交付计划与验证记录
~~~

仓库保存部署定义和维护说明；服务器部署目录保存本地环境参数、Agent 制品和运行数据。业务 Compose 中的 Agent 挂载和 JVM 参数由业务工程维护，本工程只提供接入示例。

## 本地审核

需要 Node.js 22+、Docker Compose v2.20+。静态校验不需要 Docker 引擎，不拉镜像、不启动容器、不连接服务器。

~~~sh
npm ci --ignore-scripts
npm test
git diff --check
~~~

GitHub Actions 使用相同校验，不自动部署。容器启动、资源消耗、存储持久化和业务 trace 必须在后续获准的 Runtime 验证中确认。当前交付状态见 [验证记录](docs/verification.md)。

## 维护边界

- 当前 SkyWalking 模块为单机开发/测试试点，不提供高可用或生产容量承诺。
- 版本、端口、路径、网络和资源预算集中在模块环境模板中；真实 .env 不入 Git。
- 本工程不迁移现有指标工程，不修改业务源码，不自动修改业务部署。
- 发布前审核最终配置；部署、服务重建和远端状态变更需单独授权。
