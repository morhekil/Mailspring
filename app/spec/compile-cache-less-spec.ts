import fs from 'fs';
import os from 'os';
import path from 'path';

import LessCompileCache from '../src/compile-cache-less';

describe('LessCompileCache', () => {
  let profile: string;

  beforeEach(() => {
    profile = fs.mkdtempSync(path.join(os.tmpdir(), 'mailspring-less-cache-'));
  });

  afterEach(() => {
    fs.rmSync(profile, { recursive: true, force: true });
  });

  it('compiles styles when another renderer invalidates the cache during startup', () => {
    const styles = path.join(profile, 'styles');
    fs.mkdirSync(styles);
    const options = { configDirPath: profile, resourcePath: profile, importPaths: [styles] };
    new LessCompileCache(options);
    const stylesheet = path.join(styles, 'message.less');
    fs.writeFileSync(stylesheet, '.message { color: red; }');

    const writeFile = fs.writeFileSync;
    spyOn(fs, 'writeFileSync').andCallFake((file, data, writeOptions) => {
      if (typeof file === 'string' && path.basename(file) === 'imports.json') {
        fs.rmSync(path.dirname(file), { recursive: true, force: true });
      }
      return writeFile(file, data, writeOptions);
    });

    const cache = new LessCompileCache(options);
    expect(cache.read(stylesheet)).toContain('color: red;');
  });
});
