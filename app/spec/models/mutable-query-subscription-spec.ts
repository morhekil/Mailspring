import DatabaseStore from '../../src/flux/stores/database-store';
import { MutableQuerySubscription } from '../../src/flux/models/mutable-query-subscription';
import { QueryResultSet } from '../../src/flux/models/query-result-set';
import { Thread } from '../../src/flux/models/thread';

describe('MutableQuerySubscription scroll windows', () => {
  let models: Thread[];
  let subscription: MutableQuerySubscription<Thread>;
  let result: QueryResultSet<Thread>;
  let resolvePage: () => void;
  let holdRefresh: boolean;

  beforeEach(() => {
    result = undefined;
    resolvePage = undefined;
    holdRefresh = false;
    models = Array.from({ length: 1200 }, (_, index) => new Thread({ id: `row-${index}` }));
    const query = DatabaseStore.findAll<Thread>(Thread).order(Thread.attributes.id.ascending());
    spyOn(DatabaseStore, 'run').andCallFake((query) => {
      if (query.range().isInfinite()) {
        return Promise.resolve(models.filter((model) => model.matches(query.matchers())));
      }
      const { start, end } = query.range();
      const page = models.slice(start, end);
      const rows = query._returnIds ? page.map((model) => model.id) : page;
      if (!resolvePage && (end === 450 || holdRefresh)) {
        return new Promise((resolve) => {
          resolvePage = () => resolve(rows);
        });
      }
      return Promise.resolve(rows);
    });
    subscription = new MutableQuerySubscription<Thread>(query.clone().page(0, 20), {
      emitResultSet: true,
    });
    subscription.addCallback((next) => {
      result = next as QueryResultSet<Thread>;
    });
  });

  it('reuses the previously loaded rows when a pending forward page would evict them', () => {
    waitsFor(() => result?.range().end === 200);
    for (const end of [250, 300, 350, 400]) {
      runs(() => subscription.replaceRange({ start: end - 70, end: end - 50 }, 200));
      waitsFor(() => result?.range().end === end);
    }
    runs(() => subscription.replaceRange({ start: 380, end: 400 }, 200));
    waitsFor(() => !!resolvePage);

    runs(() => {
      subscription.replaceRange({ start: 0, end: 20 }, 200);
      expect(result.modelAtOffset(0)?.id).toBe('row-0');
      expect(result.modelAtOffset(399)?.id).toBe('row-399');
      expect((DatabaseStore.run as jasmine.Spy).callCount).toBe(6);
      resolvePage();
    });
    waitsFor(() => !subscription._updateInFlight);
    runs(() => {
      expect(result.modelAtOffset(0)?.id).toBe('row-0');
      subscription.replaceRange({ start: 950, end: 970 }, 200);
    });
    waitsFor(() => result?.modelAtOffset(950)?.id === 'row-950');
    runs(() => {
      expect(result.modelCacheCount()).toBeLessThan(401);
      expect(result.modelAtOffset(0)).toBeUndefined();
    });
  });

  it('refreshes the scroll window when it supersedes a pending mailbox change', () => {
    waitsFor(() => result?.range().end === 200);
    runs(() => {
      holdRefresh = true;
      const inserted = new Thread({ id: 'new-top-row' });
      models.unshift(inserted);
      subscription.applyChangeRecord({
        objectClass: 'Thread',
        type: 'persist',
        objects: [inserted],
      } as any);
    });
    waitsFor(() => !!resolvePage);
    runs(() => subscription.replaceRange({ start: 180, end: 200 }, 200));
    waitsFor(() => result?.range().end === 250);
    runs(() => {
      expect(result.modelAtOffset(180)?.id).toBe('row-179');
      expect(result.modelAtOffset(249)?.id).toBe('row-248');
      resolvePage();
    });
  });
});
