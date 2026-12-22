import fs from 'fs';
import os from 'os';
import path from 'path';

import LessCompileCache from '../src/compile-cache-less';

describe('LessCompileCache', () => {
  let profile: string;
  let options: { configDirPath: string; resourcePath: string; importPaths: string[] };
  let stylesheet: string;

  beforeEach(() => {
    profile = fs.mkdtempSync(path.join(os.tmpdir(), 'mailspring-less-cache-'));
    const styles = path.join(profile, 'styles');
    fs.mkdirSync(styles);
    options = { configDirPath: profile, resourcePath: profile, importPaths: [styles] };
    new LessCompileCache(options);
    stylesheet = path.join(styles, 'message.less');
    fs.writeFileSync(stylesheet, '.message { color: red; }');
  });

  afterEach(() => {
    fs.rmSync(profile, { recursive: true, force: true });
  });

  it('compiles styles when another renderer invalidates the cache during startup', () => {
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

  it('compiles styles when opening a cache file in a removed directory returns EINVAL', () => {
    const writeFile = fs.writeFileSync;
    spyOn(fs, 'writeFileSync').andCallFake((file, data, writeOptions) => {
      if (typeof file === 'string' && path.basename(file) === 'imports.json') {
        fs.rmSync(path.dirname(file), { recursive: true });
        throw Object.assign(new Error(`EINVAL: invalid argument, open '${file}'`), {
          code: 'EINVAL',
          syscall: 'open',
        });
      }
      return writeFile(file, data, writeOptions);
    });

    const cache = new LessCompileCache(options);
    expect(cache.read(stylesheet)).toContain('color: red;');
  });

  ['EINVAL', 'EACCES'].forEach((code) => {
    it(`reports ${code} when the cache directory is still present`, () => {
      const error = Object.assign(new Error(`${code} opening imports.json`), {
        code,
        syscall: 'open',
      });
      spyOn(fs, 'writeFileSync').andCallFake(() => {
        throw error;
      });

      expect(() => new LessCompileCache(options)).toThrow(error);
    });
  });
});
