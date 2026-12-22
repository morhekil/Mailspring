import PackageManager from '../src/package-manager';

describe('PackageManager startup', () => {
  it('lets the renderer handle input between expensive deferred packages', () => {
    const manager = new PackageManager({
      configDirPath: AppEnv.getConfigDirPath(),
      resourcePath: AppEnv.getLoadSettings().resourcePath,
      devMode: false,
      safeMode: true,
      specMode: false,
    });
    const first = manager.getPackageNamed('unsubscribe');
    const second = manager.getPackageNamed('views');
    manager.available = { first, second };

    const events: string[] = [];
    let now = 0;
    spyOn(performance, 'now').andCallFake(() => now);
    spyOn(manager, 'activatePackage').andCallFake((pkg) => {
      events.push(pkg.name);
      if (pkg === first) {
        setTimeout(() => events.push('input'), 0);
        now += 60;
      }
    });

    manager.activatePackages('default');
    expect(events).toEqual([]);
    advanceClock(800);
    advanceClock();
    expect(events).toEqual(['unsubscribe', 'input', 'views']);
  });
});
