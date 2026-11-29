// One call to a connected CRM, built like a webhook delivery (webhooks/send.ts): node:https, or node:http for an
// address `allowPrivate` lets through (a company server, the tests). The connection resolves the name through our own
// lookup, which refuses a private answer and hands the checked addresses to the socket, so the address checked is the
// address connected to (no DNS rebinding). No redirect is followed; one timer covers the whole call, from the lookup
// to the answer's last byte. Unlike a delivery, the answer is read: as JSON, up to `maxBytes`.
import type { LookupAddress, LookupAllOptions, LookupOneOptions } from 'node:dns';
import { request as httpRequest, type IncomingMessage } from 'node:http';
import { request as httpsRequest, type RequestOptions } from 'node:https';
import { isIP } from 'node:net';
import { isPrivateAddress, resolveAll } from '../webhooks/target';

export type CrmMethod = 'GET' | 'POST' | 'PATCH' | 'DELETE';

export interface CrmRequestOptions {
  method: CrmMethod;
  headers: Record<string, string>;
  /** Sent as JSON. */
  body?: unknown;
  /** The whole call at most: name lookup, connection, the answer read to its end. */
  timeoutMs: number;
  /** A company server and the tests only: http, and private or local addresses. Never on hosted. */
  allowPrivate: boolean;
  /** The answer's body at most; a longer one is `too_large`. */
  maxBytes: number;
  /** Replaces DNS in tests. */
  resolve?: (host: string) => Promise<string[]>;
}

/**
 * The CRM's answer: its status and its body as JSON (null when empty or not JSON), or status 0 for none. `address`: the
 * address may not be called (not http(s), https only unless allowed, a user name in it, a private address unless
 * allowed); `network`: the name didn't resolve or the connection failed; `timeout`; `too_large`.
 */
export type CrmResponse = { status: number; json: unknown } | { status: 0; reason: 'timeout' | 'address' | 'too_large' | 'network' };

type LookupCallback = (error: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;

/** Thrown inside the lookup or by the timer, so the call fails with a code of ours. */
const refused = (code: string): NodeJS.ErrnoException => Object.assign(new Error(code), { code });

const parsed = (text: string): unknown => {
  if (text.trim() === '') return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
};

/** Never throws, and never puts a header, the body or the address into what it answers. */
export function crmRequest(url: string, options: CrmRequestOptions): Promise<CrmResponse> {
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    return Promise.resolve({ status: 0, reason: 'address' });
  }
  const isHttps = target.protocol === 'https:';
  if (!isHttps && !(options.allowPrivate && target.protocol === 'http:')) return Promise.resolve({ status: 0, reason: 'address' });
  if (target.username !== '' || target.password !== '') return Promise.resolve({ status: 0, reason: 'address' });
  const host = target.hostname.replace(/^\[(.*)\]$/, '$1');
  // An address in the URL is never looked up: it is checked here.
  if (isIP(host) !== 0 && !options.allowPrivate && isPrivateAddress(host)) return Promise.resolve({ status: 0, reason: 'address' });
  const resolve = options.resolve ?? resolveAll;

  // node:net calls this for a name (never for an address), with `all` when it tries every family.
  const lookup = (hostname: string, lookupOptions: LookupOneOptions | LookupAllOptions, callback: LookupCallback) => {
    resolve(hostname).then((addresses) => {
      if (addresses.length === 0) return callback(refused('unresolvable'), '');
      if (!options.allowPrivate && addresses.some(isPrivateAddress)) return callback(refused('private_address'), '');
      const all = addresses.map((address) => ({ address, family: isIP(address) }));
      if ((lookupOptions as LookupAllOptions).all) return callback(null, all);
      return callback(null, all[0]!.address, all[0]!.family);
    }, () => callback(refused('unresolvable'), ''));
  };

  const payload = options.body === undefined ? null : JSON.stringify(options.body);
  return new Promise<CrmResponse>((done) => {
    let settled = false;
    const finish = (answer: CrmResponse) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      done(answer);
    };
    const requestOptions: RequestOptions = {
      method: options.method, protocol: target.protocol, hostname: host, port: target.port || undefined, path: `${target.pathname}${target.search}`,
      headers: {
        accept: 'application/json', ...options.headers,
        ...(payload === null ? {} : { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(payload)) }),
      },
      // A connection of its own: a pooled socket would skip the lookup and its check.
      agent: false, lookup: lookup as RequestOptions['lookup'],
      // The name, for the certificate check, even though the socket connects to the checked address.
      ...(isHttps && isIP(host) === 0 ? { servername: host } : {}),
    };
    const req = (isHttps ? httpsRequest : httpRequest)(requestOptions, (res: IncomingMessage) => {
      const status = res.statusCode ?? 0;
      const said = Number(res.headers['content-length']);
      if (Number.isFinite(said) && said > options.maxBytes) {
        finish({ status: 0, reason: 'too_large' });
        req.destroy();
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > options.maxBytes) {
          finish({ status: 0, reason: 'too_large' });
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', () => finish({ status, json: parsed(Buffer.concat(chunks).toString('utf8')) }));
      res.on('error', () => finish({ status: 0, reason: 'network' }));
      res.on('aborted', () => finish({ status: 0, reason: 'network' }));
    });
    const timer = setTimeout(() => {
      finish({ status: 0, reason: 'timeout' });
      req.destroy(refused('timeout'));
    }, options.timeoutMs);
    req.on('error', (error: NodeJS.ErrnoException) => {
      finish(error.code === 'private_address' ? { status: 0, reason: 'address' } : { status: 0, reason: 'network' });
    });
    req.end(payload ?? undefined);
  });
}
