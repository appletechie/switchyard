// Provision a dedicated Compose service on the Dokploy server itself.
// Only the four validated runtime settings below are sent to the service.
import { isIPv4 } from 'node:net';
import { pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';
import { readFileSync } from 'node:fs';

const source = {
  sourceType: 'git',
  customGitUrl: 'https://github.com/appletechie/switchyard.git',
  customGitBranch: 'main',
  composePath: './compose.yaml',
  autoDeploy: false
};
const name = 'Switchyard';
const service = 'switchyard';
const fields = ['SWITCHYARD_BIND_IP', 'SWITCHYARD_SITE', 'SWITCHYARD_HASH_B64', 'SWITCHYARD_CONNECTOR_ENCRYPTION_KEY'];

function privateAddress(ip) {
  const [a, b] = ip.split('.').map(Number);
  return isIPv4(ip) && (ip === '127.0.0.1' || (a === 100 && b >= 64 && b <= 127));
}

export function runtimeConfig(env) {
  const [address, site, hash, key] = fields.map(f => env[f] || '');
  if (!privateAddress(address)) throw Error('Expected a loopback or Tailscale IPv4 bind address.');
  if (!/^[a-z0-9][a-z0-9.-]*:8787$/.test(site)) throw Error('Expected a lowercase hostname with port 8787.');
  if (!/^[A-Za-z0-9+/=]+$/.test(hash) ||
      !/^\$2[aby]\$\d\d\$[./a-zA-Z0-9]{53}$/.test(Buffer.from(hash, 'base64').toString('utf8').trim())) {
    throw Error('Expected a base64-encoded bcrypt digest for the gateway.');
  }
  if (!/^[a-f0-9]{64}$/i.test(key)) throw Error('Expected a stable 32-byte hex connector key.');
  return fields.map(f => f + '=' + env[f]).join('\n');
}

export function client(origin, key) {
  const base = new URL(origin);
  if (!(base.protocol === 'https:' || (base.protocol === 'http:' && privateAddress(base.hostname))) ||
      base.username || base.password || base.pathname !== '/' || base.search || base.hash) {
    throw Error('Use the Dokploy HTTPS origin or the loopback/Tailscale IPv4 HTTP origin.');
  }
  if (!key?.trim()) throw Error('Supply DOKPLOY_API_KEY privately.');
  return async (route, body, query) => {
    const url = new URL('/api/' + route, base);
    if (query) url.search = new URLSearchParams(query).toString();
    const response = await fetch(url, {
      headers: { 'x-api-key': key.trim(), 'content-type': 'application/json' },
      method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(30000), redirect: 'error'
    });
    // Avoid printing error responses, which can include full service environments.
    if (!response.ok) throw Error(route + ' returned HTTP ' + response.status);
    const content = await response.text();
    return content ? JSON.parse(content) : null;
  };
}

export async function deploy(api, settings) {
  const env = runtimeConfig(settings);
  const projects = (await api('project.all')).filter(p => p.name === name);
  if (projects.length > 1) throw Error('Multiple Switchyard projects found.');
  const created = projects.length ? null : await api('project.create', { name });
  const projectId = (projects[0] || created?.project || created)?.projectId;
  if (!projectId) throw Error('Missing project ID.');
  const environments = await api('environment.byProjectId', null, { projectId });
  const production = environments.filter(e => e.name === 'production');
  if (production.length !== 1 || !production[0].environmentId) throw Error('Missing unique production environment.');
  const { environmentId } = production[0];
  const details = await api('environment.one', null, { environmentId });
  if (!Array.isArray(details.compose)) throw Error('Cannot verify existing services in this environment.');
  const matching = details.compose.filter(c => c.name === service);
  if (matching.length > 1) throw Error('Multiple matching services found.');
  const item = matching[0] || await api('compose.create', {
    name: service, environmentId, composeType: 'docker-compose', sourceType: 'git'
  });
  const composeId = item?.composeId;
  if (!composeId) throw Error('Missing Compose ID.');
  const inspect = () => api('compose.one', null, { composeId });
  if (matching.length) {
    const current = await inspect();
    if (current.customGitUrl !== source.customGitUrl || current.serverId || current.composeStatus === 'running') {
      throw Error('Refusing to change a different, remote, or busy Compose deployment.');
    }
    const old = parseEnv(current.env || '');
    if (Object.keys(old).some(k => !fields.includes(k)) ||
        (old.SWITCHYARD_CONNECTOR_ENCRYPTION_KEY && old.SWITCHYARD_CONNECTOR_ENCRYPTION_KEY !== settings.SWITCHYARD_CONNECTOR_ENCRYPTION_KEY)) {
      throw Error('Existing environment has other settings or a different encryption key. Preserve the original configuration.');
    }
  }
  await api('compose.update', { composeId, ...source });
  await api('compose.saveEnvironment', { composeId, env, createEnvFile: true });
  const configured = await inspect();
  if (configured.serverId || configured.sourceType !== 'git' || configured.customGitUrl !== source.customGitUrl ||
      configured.customGitBranch !== source.customGitBranch || configured.composePath !== source.composePath ||
      runtimeConfig(parseEnv(configured.env || '')) !== env) {
    throw Error('Dokploy did not confirm the expected deployment configuration.');
  }
  await api('compose.deploy', { composeId });
  return { projectId, environmentId, composeId };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (!process.argv[2]) throw Error('Supply the path of a private runtime env file.');
    const api = client(process.env.DOKPLOY_URL, process.env.DOKPLOY_API_KEY);
    const result = await deploy(api, parseEnv(readFileSync(process.argv[2], 'utf8')));
    console.log('Deployment queued for Compose service', result.composeId);
  } catch (error) {
    console.error(error instanceof SyntaxError ? 'Invalid configuration or response.' : error.message);
    process.exitCode = 1;
  }
}
