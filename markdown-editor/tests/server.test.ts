import assert from 'node:assert/strict';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { createPlaygroundServer } from '../server.ts';

const server = createPlaygroundServer();
let address: AddressInfo;

before(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  address = server.address() as AddressInfo;
});
after(() => server.close());

// fetch() resolves ".." before sending, so traversal needs a raw request.
function get(path: string) {
  return new Promise<{ status: number; headers: Record<string, any>; body: string }>(
    (resolve, reject) => {
      request({ host: '127.0.0.1', port: address.port, path }, (response) => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', (chunk) => (body += chunk));
        response.on('end', () =>
          resolve({ status: response.statusCode!, headers: response.headers, body })
        );
      })
        .on('error', reject)
        .end();
    }
  );
}

test('serves TypeScript modules as JavaScript the browser can run', async () => {
  const { status, headers, body } = await get('/server.ts');
  assert.equal(status, 200);
  assert.match(headers['content-type'], /^text\/javascript/);
  assert.doesNotMatch(body, /: string/);
});

test('serves only files inside the project', async () => {
  for (const path of ['/../package.json', '/%2e%2e/package.json', '/..%2fREADME.md', '/%00']) {
    assert.equal((await get(path)).status, 404, path);
  }
  assert.equal((await get('/missing.ts')).status, 404);
  assert.equal((await get('/playground')).status, 404);
});

test('forbids pages from sending what the tester writes anywhere', async () => {
  const policy = (await get('/harness.html')).headers['content-security-policy'];
  assert.match(policy, /default-src 'none'/);
  assert.match(policy, /form-action 'none'/);
  assert.doesNotMatch(policy, /connect-src/);
});
