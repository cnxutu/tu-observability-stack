#!/usr/bin/env bash
# Redis MCP（stdio）启动器：在 150 上以标准输入/输出方式运行上游现成镜像 mcp/redis。
# 用法（客户端经 SSH 调用）：ssh -T <150 的 SSH 别名> /home/data/mcp-hub/redis/redis-mcp.sh <150|123>
#
# 为什么用 stdio + 现成镜像：
# - mcp/redis:latest 镜像本身只支持 stdio（默认 CMD），没有 HTTP 传输/令牌/工具白名单；
#   本次先用开发环境把流程跑通，接受它暴露全部 53 个工具（含 set/del/expire 等写工具）。
# - 镜像按 manifest digest 固定，避免 latest 漂移；内网镜像站 192.168.1.156:54083 已有该镜像。
# - 连接参数不写在本脚本里：从 0600 的 env 文件经 docker --env-file 传入（不进入命令行参数）。
set -euo pipefail

node="${1:-}"
case "$node" in
  150)
    # 150 Redis 与 150 MySQL 同处 inspection-platform-product_star-network，可用容器名 redis 连接。
    env_file=/home/data/mcp-hub/redis/redis-mcp-150.env
    network_args=(--network inspection-platform-product_star-network)
    ;;
  123)
    # 123 Redis 在另一台主机；走 docker 默认 bridge 出网 NAT 访问 192.168.1.123:6379（依赖 123 既有 6379 发布）。
    env_file=/home/data/mcp-hub/redis/redis-mcp-123.env
    network_args=()
    ;;
  *)
    echo "usage: $0 <150|123>" >&2
    exit 2
    ;;
esac

[ -r "$env_file" ] || { echo "missing or unreadable env file: $env_file" >&2; exit 1; }

exec docker run --rm -i "${network_args[@]}" --env-file "$env_file" \
  192.168.1.156:54083/mcp/redis@sha256:e886a7e9990a084a20d46adcea8e7c89d539271f1b453ffabdce4c3f96f27fa0
