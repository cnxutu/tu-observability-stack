"""仅在已批准的部署目录首次生成 MCP 凭据；不打印密码、哈希或令牌。"""
import argparse
import datetime
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import subprocess


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', required=True, help='已确认的观测栈绝对部署目录')
    parser.add_argument('--image', default='ghcr.io/apache/skywalking-horizon-ui:1.1.0')
    args = parser.parse_args()
    root = Path(args.root)
    if not root.is_absolute() or root.resolve() != root or not root.is_dir():
        raise SystemExit('部署目录必须已存在，且不经过符号链接')
    env_path = root / '.env'
    secret_dir = root / 'secrets'
    raw_path = root / '.mcp-viewer-token'
    if not env_path.is_file() or env_path.is_symlink():
        raise SystemExit('缺少普通 .env 文件')
    if os.path.lexists(secret_dir) or os.path.lexists(raw_path):
        raise SystemExit('已有 MCP 凭据或目录；停止以防覆盖，按维护手册轮换')
    content = env_path.read_text()
    values = re.findall(r'^HORIZON_MCP_VIEWER_HASH=(.*)$', content, re.M)
    if len(values) > 1 or (values and values[0].strip()):
        raise SystemExit('MCP viewer 哈希已配置或重复，停止覆盖')

    def run(command, **kwargs):
        result = subprocess.run(command, capture_output=True, text=True, timeout=60, **kwargs)
        if result.returncode:
            raise SystemExit('凭据初始化依赖命令失败；输出已隐藏，检查镜像和目录权限')
        return result.stdout.strip()

    base = ['docker', 'run', '--rm', '--pull=never', '--network', 'none']
    uid = int(run(base + ['--entrypoint', 'id', args.image, '-u']))
    gid = int(run(base + ['--entrypoint', 'id', args.image, '-g']))
    node = 'let p="";process.stdin.setEncoding("utf8");process.stdin.on("data",s=>p+=s);process.stdin.on("end",async()=>{try{console.log(await require("argon2").hash(p,{type:require("argon2").argon2id}))}catch{process.exitCode=1}})'
    # 独立随机密码只用于生成有效哈希，随后丢弃；此账号使用 API token。
    password_hash = run(base + ['-i', '--entrypoint', 'node', args.image, '-e', node], input=secrets.token_urlsafe(32))
    if not password_hash.startswith('$argon2id$'):
        raise SystemExit('未获得预期 Argon2id 哈希')
    token_id, secret = secrets.token_hex(6), secrets.token_urlsafe(32)
    now = datetime.datetime.now(datetime.timezone.utc)
    expires = now + datetime.timedelta(days=90)
    entry = {
        'id': token_id, 'label': 'local-ai / observability-readonly',
        'username': 'mcp-viewer', 'roles': ['viewer'],
        'hash': 'sha256:' + hashlib.sha256(secret.encode()).hexdigest(),
        'created': now.isoformat(), 'expires': expires.isoformat(),
    }
    secret_dir.mkdir(mode=0o700)

    def write_private(path, value):
        with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'w') as stream:
            stream.write(value)

    write_private(secret_dir / 'api-tokens.json', json.dumps([entry]) + '\n')
    write_private(raw_path, 'hzn_' + token_id + '_' + secret + '\n')
    # 仅给该镜像的运行身份读取此凭据目录，不改其他业务或数据目录。
    run(base + ['--user', '0', '--mount', 'type=bind,src=' + str(secret_dir) + ',dst=/secret',
                '--entrypoint', 'sh', args.image, '-c',
                'chown ' + str(uid) + ':' + str(gid) + ' /secret /secret/api-tokens.json && chmod 700 /secret && chmod 600 /secret/api-tokens.json'])
    line = "HORIZON_MCP_VIEWER_HASH='" + password_hash + "'"
    if values:
        content = re.sub(r'^HORIZON_MCP_VIEWER_HASH=.*$', lambda _: line, content, flags=re.M)
    else:
        content = content.rstrip() + '\n' + line + '\n'
    with env_path.open('w') as stream:
        os.fchmod(stream.fileno(), 0o600)
        stream.write(content)
    print(json.dumps({'created': True, 'user': 'mcp-viewer', 'roles': ['viewer'],
                      'expires': expires.isoformat(), 'uid': uid, 'gid': gid, 'raw_token_file': str(raw_path)}))


if __name__ == '__main__':
    main()
