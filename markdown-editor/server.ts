import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { stripTypeScriptTypes } from 'node:module';
import { extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const host = '127.0.0.1';
const port = Number(process.env.PORT ?? 4173);

const pages: Record<string, string> = {
  '/': 'playground/index.html',
  '/harness.html': 'playground/harness.html',
};
const contentTypes: Record<string, string> = {
  '.css': 'text/css',
  '.html': 'text/html',
  '.ts': 'text/javascript',
};
// Without connect-src, form-action or a remote source, a page cannot send a draft anywhere.
// Email HTML carries inline styles, so style-src has to allow them.
const contentSecurityPolicy =
  "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
  "frame-src 'self'; form-action 'none'; base-uri 'none'";

function buildId() {
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  try {
    const commit = git('log', '-1', '--format=%h', '--', '.');
    return git('status', '--porcelain', '--', '.') ? `${commit} with local changes` : commit;
  } catch {
    return 'unknown';
  }
}

async function load(url: string) {
  const { pathname } = new URL(url, `http://${host}`);
  const file = fileURLToPath(new URL(pages[pathname] ?? `.${pathname}`, import.meta.url));
  const type = contentTypes[extname(file)];
  if (!type || !file.startsWith(root) || file.includes(`${sep}node_modules${sep}`)) return null;
  const text = await readFile(file, 'utf8');
  if (type === 'text/javascript') return { type, text: stripTypeScriptTypes(text) };
  return { type, text: text.replace('{{build}}', buildId) };
}

export function createPlaygroundServer() {
  return createServer(async (request, response) => {
    const found = await load(request.url ?? '/').catch((error: unknown) => {
      if (error instanceof SyntaxError) console.error(request.url, error.message);
      return null;
    });
    response.writeHead(found ? 200 : 404, {
      'content-type': `${found?.type ?? 'text/plain'}; charset=utf-8`,
      'content-security-policy': contentSecurityPolicy,
      'cache-control': 'no-store',
    });
    response.end(found?.text ?? 'Not found');
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  createPlaygroundServer().listen(port, host, () =>
    console.log(`Markdown editor playground: http://${host}:${port}`)
  );
}
