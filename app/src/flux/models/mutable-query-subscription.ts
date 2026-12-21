import { QuerySubscription } from './query-subscription';
import { Model } from './model';
import ModelQuery from './query';

export class MutableQuerySubscription<T extends Model> extends QuerySubscription<T> {
  replaceQuery(nextQuery: ModelQuery<T> | ModelQuery<T[]>) {
    if (this._query && this._query.sql() === nextQuery.sql()) {
      return;
    }

    let rangeIsOnlyChange = false;
    if (this._query) {
      rangeIsOnlyChange =
        this._query.clone().offset(0).limit(0).sql() === nextQuery.clone().offset(0).limit(0).sql();
    }

    this.cancelPendingUpdate();

    nextQuery.finalize();
    this._query = nextQuery;
    if (!(this._set && rangeIsOnlyChange)) {
      this._set = null;
    }
    this.update();
  }

  replaceRange = ({ start, end }, retainBefore = 0) => {
    if (!this._query) {
      return;
    }

    const next = this._query.clone().page(start, end);
    if (retainBefore) {
      const page = next.range();
      const cacheStart = Math.max(0, page.start - retainBefore);
      const loaded = this._set?.range();
      if (loaded && loaded.start <= cacheStart && loaded.end >= page.end) {
        next.offset(loaded.start).limit(loaded.limit);
      } else {
        next.offset(cacheStart).limit(page.end - cacheStart);
      }
    }
    if (!next.range().isEqual(this._query.range())) {
      this.replaceQuery(next);
    }
  };
}
