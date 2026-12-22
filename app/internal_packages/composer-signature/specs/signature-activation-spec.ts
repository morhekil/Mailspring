import { ExtensionRegistry, Message, SignatureStore } from 'mailspring-exports';
import PackageManager from '../../../src/package-manager';

describe('composer-signature activation', function () {
  let manager: PackageManager;

  beforeEach(() => {
    manager = new PackageManager({
      configDirPath: AppEnv.getConfigDirPath(),
      resourcePath: AppEnv.getLoadSettings().resourcePath,
      devMode: false,
      safeMode: true,
      specMode: false,
    });
    const pkg = manager.getPackageNamed('composer-signature');
    manager.available = { [pkg.name]: pkg };
  });

  afterEach(() => manager.getActivePackages().forEach((pkg) => pkg.deactivate()));

  ['default', 'composer', 'thread-popout'].forEach((windowType) => {
    it(`signs a draft created as soon as a ${windowType} window starts`, () => {
      spyOn(SignatureStore, 'signatureForEmail').andReturn({ id: 'startup', body: 'Startup sig' });
      const draft = new Message({ draft: true, from: ['one@example.test'], body: 'Hi' });

      // No clock advance: deferred packages are still waiting at this point.
      manager.activatePackages(windowType);
      ExtensionRegistry.Composer.extensions().forEach((extension) =>
        extension.prepareNewDraft({ draft })
      );

      expect(draft.body).toContain('<signature id="startup">Startup sig</signature>');
    });
  });
});
