/* eslint no-irregular-whitespace: 0 */
import fs from 'fs';
import { removeTrackingPixels } from '../lib/main';
import { ExtensionRegistry, Message } from 'mailspring-exports';
import PackageManager from '../../../src/package-manager';

const readFixture = (name) => {
  return fs.readFileSync(`${__dirname}/fixtures/${name}`).toString().trim();
};

describe('TrackingPixelsExtension', function trackingPixelsExtension() {
  it("should splice all tracking pixels from emails I've sent", () => {
    const before = readFixture('a-before.txt');
    const expected = readFixture('a-after.txt');

    const message = {
      body: before,
      accountId: '1234',
      isFromMe: () => true,
    };
    removeTrackingPixels(message as Message);
    expect(message.body).toEqual(expected);
  });

  it('should always splice Mailspring read receipts for the current account id ', () => {
    const before = readFixture('b-before.txt');
    const expected = readFixture('b-after.txt');

    const message = {
      body: before,
      accountId: '1234',
      isFromMe: () => false,
    };
    removeTrackingPixels(message as Message);
    expect(message.body).toEqual(expected);
  });

  ['default', 'thread-popout'].forEach((windowType) => {
    it(`strips read receipts from drafts created at ${windowType} startup`, () => {
      const manager = new PackageManager({
        configDirPath: AppEnv.getConfigDirPath(),
        resourcePath: AppEnv.getLoadSettings().resourcePath,
        devMode: false,
        safeMode: true,
        specMode: false,
      });
      const pkg = manager.getPackageNamed('remove-tracking-pixels');
      manager.available = { [pkg.name]: pkg };
      const inlineImage = '<img src="cid:photo@example.test">';
      const pixel = '<img src="https://getmailspring.com/open/MAIL1">';
      const draft = new Message({
        accountId: 'mail1',
        draft: true,
        body: `<blockquote>${inlineImage}${pixel}</blockquote>`,
      });

      try {
        manager.activatePackages(windowType);
        ExtensionRegistry.Composer.extensions().forEach((extension) =>
          extension.prepareNewDraft?.({ draft })
        );
        expect(draft.body).toBe(`<blockquote>${inlineImage}</blockquote>`);
      } finally {
        manager.getActivePackages().forEach((active) => active.deactivate());
      }
    });
  });
});
