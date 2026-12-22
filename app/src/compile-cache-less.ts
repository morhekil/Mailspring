import fs from 'fs';
import _ from 'underscore';
import path from 'path';
import LessCache from 'less-cache';
import rtlcss from 'rtlcss';

import { isRTL } from './intl';

class SharedLessCache extends LessCache {
  constructor(options: ConstructorParameters<typeof LessCache>[0]) {
    super(options);
  }

  writeJson(filePath: string, data: object) {
    try {
      return super.writeJson(filePath, data);
    } catch (error) {
      if (error.code === 'ENOENT') return;
      // Electron can report EINVAL when another renderer removes the cache before open.
      if (
        error.code === 'EINVAL' &&
        error.syscall === 'open' &&
        !fs.existsSync(path.dirname(filePath))
      ) {
        return;
      }
      throw error;
    }
  }
}

// {LessCache} wrapper used by {ThemeManager} to read stylesheets.
export default class LessCompileCache {
  lessSearchPaths: string[];
  cache: LessCache;

  constructor({ configDirPath, resourcePath, importPaths = [] }) {
    this.lessSearchPaths = [
      path.join(resourcePath, 'static', 'style'),
      path.join(resourcePath, 'static', 'style', 'base'),
    ];

    this.cache = new SharedLessCache({
      cacheDir: path.join(configDirPath, 'compile-cache', isRTL ? 'less-rtl' : 'less'),
      fallbackDir: path.join(resourcePath, 'less-compile-cache'),
      importPaths: importPaths.concat(this.lessSearchPaths),
      resourcePath: resourcePath,
    });

    // swizzle the LessCache parseLess method to perform rtl conversion
    // on the final CSS, and THEN save the cached result / return the CSS
    if (isRTL) {
      const original = this.cache.parseLess;
      this.cache.parseLess = (filePath, contents) => {
        const { imports, css } = original.call(this.cache, filePath, contents);
        return { imports, css: rtlcss.process(css) };
      };
    }
  }

  // Setting the import paths is a VERY expensive operation (200ms +)
  // because it walks the entire file tree and does a file state for each
  // and every importPath. If we already have the imports, then load it
  // from our backend FileListCache.
  setImportPaths(importPaths: string[] = []) {
    const fullImportPaths = importPaths.concat(this.lessSearchPaths);
    if (!_.isEqual(fullImportPaths, this.cache.importPaths)) {
      this.cache.setImportPaths(fullImportPaths);
    }
  }

  read(stylesheetPath: string) {
    return this.cache.readFileSync(stylesheetPath);
  }

  cssForFile(stylesheetPath: string, lessContent: string) {
    return this.cache.cssForFile(stylesheetPath, lessContent);
  }
}
