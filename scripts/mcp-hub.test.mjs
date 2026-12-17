import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const moduleDir = join(root, 'mcp-hub');
const template = join(moduleDir, '.env.example');
const composeFile = join(moduleDir, 'compose.yaml');
const configFile = join(moduleDir, 'mysql/config/dbhub.toml');
const defaults = parseEnv(readFileSync(template, 'utf8'));
const testEnv = { MYSQL_MCP_AUTH_TOKEN: 'static-validation-token', MYSQL_MCP_DB_PASSWORD: 'static-validation-password' };
const expectedDatabases = ['b_algorithm_gateway', 'b_inspection_platform', 'c_iot', 'c_system', 'c_tag', 'nacos', 'wvp'];

/** 仅运行 Compose config，不访问 Docker daemon 或创建容器。 */
function config(overrides = {}) {
  const result = spawnSync('docker', [
    'compose', '--env-file', template, '-f', composeFile, 'config', '--format', 'json',
  ], {
    cwd: moduleDir,
    env: { ...process.env, ...defaults, ...testEnv, ...overrides },
    encoding: 'utf8', timeout: 30_000, windowsHide: true,
  });
  if (result.error) throw result.error;
  return result;
}

function rendered(overrides = {}) {
  const result = config(overrides);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test('统一 Compose project 只渲染 mysql 服务并默认仅发布 loopback 端口', () => {
  const model = rendered();
  assert.equal(model.name, 'mcp-hub');
  assert.deepEqual(Object.keys(model.services), ['mysql']);
  const service = model.services.mysql;
  assert.equal(service.image, 'bytebase/dbhub:2.2.0');
  assert.equal(service.init, true);
  assert.equal(service.restart, 'unless-stopped');
  assert.ok(service.mem_limit > 0);
  assert.ok(Number(service.cpus) > 0);
  assert.equal(service.logging.options['max-file'], '3');
  assert.ok(service.healthcheck.test.join(' ').includes('/healthz'));
  assert.equal(service.ports.length, 1);
  assert.equal(service.ports[0].host_ip, '127.0.0.1');
  assert.equal(service.ports[0].published, '18084');
  assert.equal(service.ports[0].target, 8080);
  const mount = service.volumes.find(v => v.target === '/app/dbhub.toml');
  assert.equal(mount.type, 'bind');
  assert.equal(mount.read_only, true);
  assert.equal(mount.bind.create_host_path, false);
  assert.ok(mount.source.replaceAll('\\', '/').endsWith('/mcp-hub/mysql/config/dbhub.toml'));
  assert.deepEqual(Object.keys(service.networks), ['mysql-db']);
  assert.deepEqual(Object.keys(model.networks), ['mysql-db']);
  assert.equal(model.networks['mysql-db'].external, true);
  assert.equal(model.networks['mysql-db'].name, defaults.MYSQL_MCP_DB_NETWORK);
  assert.equal(service.environment.TRANSPORT, 'http');
  assert.equal(service.environment.PORT, '8080');
  assert.equal(service.environment.DBHUB_HOST, '0.0.0.0');
  assert.equal(service.environment.TZ, 'Asia/Shanghai');
  assert.equal(service.environment.DBHUB_AUTH_TOKEN, testEnv.MYSQL_MCP_AUTH_TOKEN);
  assert.equal(service.environment.MCP_DB_PASSWORD, testEnv.MYSQL_MCP_DB_PASSWORD);
  assert.equal(service.environment.MCP_DB_HOST, defaults.MYSQL_MCP_DB_HOST);
  assert.equal(service.environment.MCP_DB_USER, defaults.MYSQL_MCP_DB_USER);
});

test('环境模板不含真实凭据、固定镜像版本，变量按服务前缀命名并逐项注释', () => {
  assert.equal(defaults.COMPOSE_PROJECT_NAME, 'mcp-hub');
  assert.equal(defaults.MYSQL_MCP_IMAGE, 'bytebase/dbhub:2.2.0');
  assert.equal(defaults.MYSQL_MCP_DB_PASSWORD, '');
  assert.equal(defaults.MYSQL_MCP_AUTH_TOKEN, '');
  assert.equal(defaults.MYSQL_MCP_BIND_IP, '127.0.0.1');
  for (const key of Object.keys(defaults)) {
    assert.ok(key === 'COMPOSE_PROJECT_NAME' || key.startsWith('MYSQL_MCP_'), key);
  }
  const lines = readFileSync(template, 'utf8').split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const match = /^([A-Z0-9_]+)=/.exec(lines[index]);
    if (!match) continue;
    let previous = index - 1;
    while (previous >= 0 && lines[previous].trim() === '') previous -= 1;
    assert.ok(previous >= 0 && lines[previous].startsWith('#'), '缺少注释: ' + match[1]);
  }
});

test('缺少必填变量或业务网络时拒绝渲染', () => {
  for (const key of ['MYSQL_MCP_IMAGE', 'MYSQL_MCP_AUTH_TOKEN', 'MYSQL_MCP_DB_HOST', 'MYSQL_MCP_DB_USER', 'MYSQL_MCP_DB_PASSWORD', 'MYSQL_MCP_DB_NETWORK']) {
    const result = config({ [key]: '' });
    assert.notEqual(result.status, 0, key);
    assert.ok(result.stderr.includes(key), key);
  }
});

test('外部环境可覆盖绑定地址、端口和资源上限', () => {
  const model = rendered({ MYSQL_MCP_BIND_IP: '192.0.2.10', MYSQL_MCP_PORT: '19083', MYSQL_MCP_MEMORY_LIMIT: '512m' });
  const [port] = model.services.mysql.ports;
  assert.equal(port.host_ip, '192.0.2.10');
  assert.equal(port.published, '19083');
  assert.equal(port.target, 8080);
  assert.ok(model.services.mysql.mem_limit >= 512 * 1024 * 1024);
});

test('TOML 为每个业务库配置只读 execute_sql 与 search_objects，且不含明文口令', () => {
  const toml = readFileSync(configFile, 'utf8');
  const ids = [...toml.matchAll(/^id = "([^"]+)"$/gm)].map(match => match[1]);
  assert.deepEqual(ids.sort(), expectedDatabases.slice().sort());
  assert.equal((toml.match(/^\[\[sources\]\]$/gm) ?? []).length, expectedDatabases.length);
  assert.equal((toml.match(/^\[\[tools\]\]$/gm) ?? []).length, expectedDatabases.length * 2);
  assert.equal((toml.match(/^readonly = true$/gm) ?? []).length, expectedDatabases.length);
  assert.equal((toml.match(/^max_rows = 500$/gm) ?? []).length, expectedDatabases.length);
  assert.equal((toml.match(/^name = "search_objects"$/gm) ?? []).length, expectedDatabases.length);
  assert.equal((toml.match(/^timezone = "\+08:00"$/gm) ?? []).length, expectedDatabases.length);
  const passwords = [...toml.matchAll(/^password = "(.*)"$/gm)].map(match => match[1]);
  assert.equal(passwords.length, expectedDatabases.length);
  for (const value of passwords) assert.equal(value, '${MCP_DB_PASSWORD}');
  const users = [...toml.matchAll(/^user = "(.*)"$/gm)].map(match => match[1]);
  assert.equal(users.length, expectedDatabases.length);
  for (const value of users) assert.equal(value, '${MCP_DB_USER}');
  const hosts = [...toml.matchAll(/^host = "(.*)"$/gm)].map(match => match[1]);
  assert.equal(hosts.length, expectedDatabases.length);
  for (const value of hosts) assert.equal(value, '${MCP_DB_HOST}');
  for (const database of expectedDatabases) {
    assert.equal((toml.match(new RegExp('^source = "' + database + '"$', 'gm')) ?? []).length, 2, database);
  }
  for (const database of ['mysql', 'performance_schema', 'sys', 'information_schema']) {
    assert.ok(!ids.includes(database), database);
  }
});

test('服务子目录按需收敛，不预建占位服务；README 登记表覆盖每个服务与文档入口', () => {
  const dirs = readdirSync(moduleDir, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name);
  assert.deepEqual(dirs.sort(), ['docs', 'mysql']);
  const model = rendered();
  assert.deepEqual(Object.keys(model.services).sort(), ['mysql']);
  for (const service of Object.keys(model.services)) {
    assert.ok(existsSync(join(moduleDir, service, 'config')), service);
  }
  const readme = readFileSync(join(moduleDir, 'README.md'), 'utf8');
  for (const service of Object.keys(model.services)) {
    assert.ok(new RegExp('^\\|\\s*`' + service + '`\\s*\\|', 'm').test(readme), service);
  }
  for (const link of ['docs/deployment.md', 'docs/access.md', 'docs/access/codex.md', 'docs/access/magpie.md', '../skywalking/docs/mcp.md']) {
    assert.ok(readme.includes('(' + link + ')'), link);
    assert.ok(existsSync(join(moduleDir, link)), link);
  }
  const docs = readFileSync(join(moduleDir, 'docs/deployment.md'), 'utf8');
  for (const key of Object.keys(defaults)) assert.ok(docs.includes('`' + key + '`'), key);
  for (const link of ['access.md', 'access/codex.md', 'access/magpie.md', 'deployment.md']) {
    assert.ok(existsSync(join(moduleDir, 'docs', link)), link);
  }
});
