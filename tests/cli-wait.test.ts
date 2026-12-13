import { expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';

it('keeps a single long wait open without the fetch headers deadline and exits 6 on timeout', async () => {
  const requests: unknown[] = [];
  const server: Server = createServer(async (req, res) => {
    let data = '';
    for await (const chunk of req) data += chunk;
    requests.push(JSON.parse(data));
    res.end(JSON.stringify({ timedOut: true }));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const port = (server.address() as { port: number }).port;
    const preload = 'data:text/javascript,' + encodeURIComponent('globalThis.fetch = async () => { throw Error("headers timeout") }');
    const result = await promisify(execFile)(process.execPath, ['--import', preload, join(process.cwd(), 'bin/chort.mjs'), 'wait', '--timeout', '1800', '--pick', '--json'],
      { env: { ...process.env, CHORT_PORT: String(port) }, timeout: 5000 }).catch(error => error);
    expect(result.stderr).toBe('');
    expect(result.code).toBe(6);
    expect(JSON.parse(result.stdout)).toEqual({ timedOut: true });
    expect(requests).toEqual([{ timeoutMs: 1_800_000, includePick: true }]);
  } finally { server.close(); }
});
