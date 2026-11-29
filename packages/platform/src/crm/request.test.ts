import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { crmRequest } from './request';

/** A local server that notes each request and answers as `answer` says. */
async function server(answer: (req: IncomingMessage, res: ServerResponse) => void) {
  const seen: Array<{ method?: string; url?: string; headers: IncomingMessage['headers']; body: string }> = [];
  const s: Server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => { seen.push({ method: req.method, url: req.url, headers: req.headers, body }); answer(req, res); });
  });
  await new Promise<void>((resolve) => s.listen(0, '127.0.0.1', resolve));
  servers.push(s);
  return { port: (s.address() as AddressInfo).port, seen };
}

const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => new Promise((resolve) => { s.closeAllConnections(); s.close(resolve); })));
});

const to = (...addresses: string[]) => vi.fn(async () => addresses);
const json = (status: number, body: unknown) => (_req: IncomingMessage, res: ServerResponse) => {
  res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
};
const base = { method: 'GET' as const, headers: { authorization: 'Bearer pd-test-key' }, timeoutMs: 2_000, maxBytes: 64 * 1024 };

describe('crmRequest', () => {
  it('connects to the address its own lookup answered and gives the status and the JSON answer', async () => {
    const { port, seen } = await server(json(200, { data: { opportunities: [] } }));
    const resolve = to('127.0.0.1');
    expect(await crmRequest(`http://crm.test:${port}/rest/opportunities?limit=1`, { ...base, allowPrivate: true, resolve }))
      .toEqual({ status: 200, json: { data: { opportunities: [] } } });
    expect(resolve).toHaveBeenCalledWith('crm.test');
    expect(seen).toEqual([expect.objectContaining({ method: 'GET', url: '/rest/opportunities?limit=1', body: '' })]);
    expect(seen[0]!.headers).toMatchObject({ host: `crm.test:${port}`, authorization: 'Bearer pd-test-key', accept: 'application/json' });
  });

  it('sends a body as JSON, and answers a body that isn’t JSON, or none, as null', async () => {
    const { port, seen } = await server((req, res) => {
      if (req.method === 'PATCH') res.writeHead(200, { 'content-type': 'text/html' }).end('<html>oops</html>');
      else res.writeHead(204).end();
    });
    const url = `http://127.0.0.1:${port}/rest/metadata/fields`;
    expect(await crmRequest(url, { ...base, method: 'POST', body: { name: 'partner' }, allowPrivate: true })).toEqual({ status: 204, json: null });
    expect(await crmRequest(`${url}/f_1`, { ...base, method: 'PATCH', body: { options: [] }, allowPrivate: true })).toEqual({ status: 200, json: null });
    expect(seen.map((s) => [s.method, s.body, s.headers['content-type']])).toEqual([
      ['POST', '{"name":"partner"}', 'application/json'], ['PATCH', '{"options":[]}', 'application/json'],
    ]);
  });

  it('sends a DELETE with its query and no body', async () => {
    const { port, seen } = await server(json(200, { data: { deleteOpportunity: { id: 'o_1' } } }));
    expect(await crmRequest(`http://127.0.0.1:${port}/rest/opportunities/o_1?soft_delete=true`, { ...base, method: 'DELETE', allowPrivate: true }))
      .toEqual({ status: 200, json: { data: { deleteOpportunity: { id: 'o_1' } } } });
    expect(seen).toEqual([expect.objectContaining({ method: 'DELETE', url: '/rest/opportunities/o_1?soft_delete=true', body: '' })]);
    expect(seen[0]!.headers).toMatchObject({ authorization: 'Bearer pd-test-key' });
    expect(seen[0]!.headers['content-type']).toBeUndefined();
  });

  it('refuses a private address unless allowed: in the address, behind a name, or over plain http, before any connection', async () => {
    const { port, seen } = await server(json(200, {}));
    const refused = { status: 0, reason: 'address' };
    expect(await crmRequest(`https://127.0.0.1:${port}/client-config`, { ...base, allowPrivate: false, resolve: to('127.0.0.1') })).toEqual(refused);
    expect(await crmRequest(`https://[::1]:${port}/client-config`, { ...base, allowPrivate: false })).toEqual(refused);
    expect(await crmRequest(`https://crm.test:${port}/client-config`, { ...base, allowPrivate: false, resolve: to('93.184.215.14', '10.0.0.5') })).toEqual(refused);
    expect(await crmRequest(`http://crm.test:${port}/client-config`, { ...base, allowPrivate: false, resolve: to('93.184.215.14') })).toEqual(refused);
    // Never another scheme, nor a user name in the address, allowed or not; nor an address that isn't one.
    expect(await crmRequest(`ftp://127.0.0.1:${port}/x`, { ...base, allowPrivate: true })).toEqual(refused);
    expect(await crmRequest(`http://admin:pw@127.0.0.1:${port}/x`, { ...base, allowPrivate: true })).toEqual(refused);
    expect(await crmRequest('not an address', { ...base, allowPrivate: true })).toEqual(refused);
    expect(seen).toEqual([]);
    // Allowed (a company server, the tests), the same address answers.
    expect(await crmRequest(`http://crm.test:${port}/client-config`, { ...base, allowPrivate: true, resolve: to('127.0.0.1') })).toEqual({ status: 200, json: {} });
  });

  it('follows no redirect: the 3xx is the answer', async () => {
    const { port, seen } = await server((_req, res) => { res.writeHead(302, { location: 'http://169.254.169.254/latest' }).end(); });
    expect(await crmRequest(`http://127.0.0.1:${port}/client-config`, { ...base, allowPrivate: true })).toEqual({ status: 302, json: null });
    expect(seen).toHaveLength(1);
  });

  it('gives too_large for an answer past maxBytes, whether it says its length or not', async () => {
    const big = JSON.stringify({ data: 'x'.repeat(2_000) });
    const { port } = await server((req, res) => {
      if (req.url === '/said') res.writeHead(200, { 'content-type': 'application/json', 'content-length': String(big.length) }).end(big);
      else {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.write(big.slice(0, 1_000));
        res.end(big.slice(1_000));
      }
    });
    for (const path of ['/said', '/unsaid']) {
      expect(await crmRequest(`http://127.0.0.1:${port}${path}`, { ...base, maxBytes: 1_024, allowPrivate: true })).toEqual({ status: 0, reason: 'too_large' });
    }
    expect(await crmRequest(`http://127.0.0.1:${port}/said`, { ...base, maxBytes: 4_096, allowPrivate: true })).toMatchObject({ status: 200 });
  });

  it('gives timeout after timeoutMs, for a server that never answers and for one that never finishes its answer', async () => {
    const { port } = await server((req, res) => {
      if (req.url === '/slow-body') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.write('{"data":');
      }
    });
    for (const path of ['/silent', '/slow-body']) {
      const started = Date.now();
      expect(await crmRequest(`http://127.0.0.1:${port}${path}`, { ...base, timeoutMs: 200, allowPrivate: true })).toEqual({ status: 0, reason: 'timeout' });
      expect(Date.now() - started).toBeLessThan(1_500);
    }
  });

  it('gives network for a name that resolves to nothing or fails, and for a refused connection', async () => {
    expect(await crmRequest('http://crm.test:9/x', { ...base, allowPrivate: true, resolve: to() })).toEqual({ status: 0, reason: 'network' });
    expect(await crmRequest('http://crm.test:9/x', { ...base, allowPrivate: true, resolve: async () => { throw new Error('ENOTFOUND'); } }))
      .toEqual({ status: 0, reason: 'network' });
    const { port } = await server(() => {});
    await new Promise((resolve) => servers.pop()!.close(resolve));
    expect(await crmRequest(`http://127.0.0.1:${port}/x`, { ...base, allowPrivate: true })).toEqual({ status: 0, reason: 'network' });
  });
});
