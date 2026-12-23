import React, { Component } from 'react';
import { Menu, RetinaImg, BoldedSearchResult } from 'mailspring-component-kit';
import {
  Utils,
  localized,
  Actions,
  Task,
  TaskQueue,
  Thread,
  Account,
  AccountStore,
  Category,
  CategoryStore,
  Folder,
  SyncbackCategoryTask,
  ChangeFolderTask,
  ChangeLabelsTask,
  FocusedPerspectiveStore,
} from 'mailspring-exports';
import { Categories } from 'mailspring-observables';
import { CategoryData } from './types';

import {
  canMoveBetweenAccounts,
  moveBetweenAccounts,
  moveDestinationAccount,
  moveDestinationPath,
  reportMoveFailure,
} from '../../../src/services/move-between-accounts';

const RECENT_DESTINATIONS_KEY = 'recent-move-destinations';
const RECENT_DESTINATIONS_LIMIT = 5;

const destinationKey = (category: Category) => JSON.stringify([category.accountId, category.id]);
const canBeRecent = (category: Category) => !['trash', 'spam'].includes(category.role);

function recentDestinationKeys(): string[] {
  try {
    const keys = JSON.parse(localStorage.getItem(RECENT_DESTINATIONS_KEY));
    return Array.isArray(keys) ? keys.filter((key) => typeof key === 'string') : [];
  } catch {
    return [];
  }
}

function rememberDestination(category: Category) {
  if (!canBeRecent(category)) return;
  const key = destinationKey(category);
  const keys = [key, ...recentDestinationKeys().filter((recent) => recent !== key)];
  try {
    localStorage.setItem(
      RECENT_DESTINATIONS_KEY,
      JSON.stringify(keys.slice(0, RECENT_DESTINATIONS_LIMIT))
    );
  } catch (error) {
    AppEnv.reportError(error);
  }
}

interface MovePickerPopoverProps {
  threads: Thread[];
  account: Account;
}

interface MovePickerPopoverState {
  searchValue: string;
  categoryData: CategoryData[];
  activeDestination?: string;
}

export default class MovePickerPopover extends Component<
  MovePickerPopoverProps,
  MovePickerPopoverState
> {
  _standardFolders = [];
  _userCategories = [];
  disposables: Rx.Disposable[];

  constructor(props) {
    super(props);
    this.state = this._recalculateState(this.props, { searchValue: '' });
  }

  componentDidMount() {
    this._registerObservables();
  }

  componentDidUpdate(prevProps: MovePickerPopoverProps) {
    if (prevProps.account !== this.props.account || prevProps.threads !== this.props.threads) {
      // Re-register observables when account/threads change.
      // The subscription callback (_onCategoriesChanged) will trigger setState
      // with the new categories, so we don't need an explicit setState here.
      this._registerObservables();
    }
  }

  componentWillUnmount() {
    this._unregisterObservables();
  }

  _registerObservables = () => {
    this._unregisterObservables();
    this.disposables = [Categories.forAccount(null).sort().subscribe(this._onCategoriesChanged)];
  };

  _unregisterObservables = () => {
    if (this.disposables) {
      this.disposables.forEach((disp) => disp.dispose());
    }
  };

  _recalculateState = (props = this.props, { searchValue = this.state.searchValue || '' } = {}) => {
    const { threads, account } = props;
    if (threads.length === 0) {
      return { categoryData: [], searchValue };
    }

    const currentCategories = FocusedPerspectiveStore.current().categories() || [];
    const currentCategoryIds = currentCategories.map((c) => c.id);
    const viewingAllMail = !currentCategories.find((c) => c.role === 'spam' || c.role === 'trash');
    const hidden = ['drafts', 'sent', 'snoozed'];
    const sourceAccountIds = [...new Set(threads.map((thread) => thread.accountId))];

    if (viewingAllMail) {
      hidden.push('all');
    }

    const terms = searchValue.trim().split(/\s+/).filter(Boolean).map(Utils.wordSearchRegExp);
    let categoryData: CategoryData[] = this._standardFolders
      .concat([{ divider: true, id: 'category-divider' }])
      .concat(this._userCategories)
      .flatMap((cat) => {
        if (cat.divider) return terms.length ? [] : [cat];
        const isLocal = account?.id === cat.accountId;
        if (
          (isLocal && (currentCategoryIds.includes(cat.id) || hidden.includes(cat.role))) ||
          (!isLocal && !canMoveBetweenAccounts(sourceAccountIds, cat, currentCategories))
        ) {
          return [];
        }
        const destination = AccountStore.accountForId(cat.accountId);
        const accountName = isLocal ? undefined : destination?.label || destination?.emailAddress;
        const displayName = moveDestinationPath(cat);
        const searchText = [
          cat.displayName,
          displayName,
          moveDestinationAccount(cat.accountId),
          destination?.name,
        ].join(' ');
        if (!terms.every((term) => term.test(searchText))) return [];
        return [{ id: cat.id, category: cat, displayName, accountName }];
      });

    if (!searchValue) {
      const eligible = new Map(
        categoryData
          .filter(({ category }) => category && canBeRecent(category))
          .map((item) => [destinationKey(item.category), item])
      );
      const recent = [...new Set(recentDestinationKeys())]
        .map((key) => eligible.get(key))
        .filter(Boolean);
      if (recent.length) {
        const remaining = categoryData.filter((item) => !recent.includes(item));
        if (remaining[0]?.divider) remaining.shift();
        if (remaining[remaining.length - 1]?.divider) remaining.pop();
        categoryData = recent;
        if (remaining.length) {
          categoryData.push({ id: 'recent-divider', divider: true }, ...remaining);
        }
      }
    }

    if (searchValue.length > 0 && account) {
      const newItemData = {
        searchValue: searchValue,
        newCategoryItem: true,
        id: 'category-create-new',
      };
      categoryData.push(newItemData);
    }
    return { categoryData, searchValue };
  };

  _onCategoriesChanged = (categories: Category[]) => {
    this._standardFolders = categories.filter((c) => c.role && c instanceof Folder);
    this._userCategories = categories.filter((c) => !c.role || !(c instanceof Folder));
    // Use functional setState to preserve any pending searchValue updates from user typing
    this.setState((prevState) =>
      this._recalculateState(this.props, { searchValue: prevState.searchValue })
    );
  };

  _onActiveDestinationChange = (activeDestination: string) => this.setState({ activeDestination });

  _onEscape = () => {
    Actions.closePopover();
  };

  _onSelectCategory = (item: CategoryData) => {
    if (this.props.threads.length === 0) {
      return;
    }

    if (item.newCategoryItem) {
      this._onCreateCategory();
    } else {
      this._onMoveToCategory(item);
    }
    Actions.popSheet();
    Actions.closePopover();
  };

  _onCreateCategory = () => {
    const syncbackTask = SyncbackCategoryTask.forCreating({
      name: this.state.searchValue,
      accountId: this.props.account.id,
    });

    TaskQueue.waitForPerformRemote(syncbackTask).then(
      (finishedTask) => {
        if (finishedTask.status === Task.Status.Cancelled || !finishedTask.created) {
          AppEnv.showErrorDialog(localized('Could not create the folder. Please try again.'));
          return;
        }
        this._onMoveToCategory({ category: finishedTask.created });
      },
      (error) => AppEnv.showErrorDialog(error.message)
    );
    Actions.queueTask(syncbackTask);
  };

  _onMoveToCategory = async ({ category }: CategoryData) => {
    const { threads, account } = this.props;
    const sourceCategories = FocusedPerspectiveStore.current().categories() || [];
    if (category.accountId !== account?.id) {
      try {
        await moveBetweenAccounts(threads, category, sourceCategories);
        rememberDestination(category);
      } catch (error) {
        reportMoveFailure(error);
      }
      return;
    }

    let task: ChangeFolderTask | ChangeLabelsTask;
    if (category instanceof Folder) {
      // Move only the copies shown in the current folder, as remove / swipe / drag do
      // (see CategoryMailboxPerspective.tasksForRemovingItems).
      const currentCat = sourceCategories.find((c) => c.accountId === account.id);
      task = new ChangeFolderTask({
        source: 'Category Picker: New Category',
        threads: threads,
        folder: category,
        sourceFolderIds: currentCat instanceof Folder ? [currentCat.id] : [],
      });
    } else {
      const all = [];
      threads.forEach(({ labels }) => all.push(...labels));

      task = new ChangeLabelsTask({
        source: 'Category Picker: New Category',
        labelsToRemove: all,
        labelsToAdd: [category],
        threads: threads,
      });
    }

    try {
      const local = await TaskQueue.queueAndWaitForLocal(task);
      const finished =
        local.status === Task.Status.Remote ? await TaskQueue.waitForPerformRemote(task) : local;
      if (finished.status === Task.Status.Complete && !finished.error) {
        rememberDestination(category);
      }
    } catch (error) {
      reportMoveFailure(error);
    }
  };

  _onCompleteAutosuggest = (item: CategoryData) => {
    this.setState(this._recalculateState(this.props, { searchValue: item.displayName }));
  };

  _onSearchValueChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    this.setState(this._recalculateState(this.props, { searchValue: event.target.value }));
  };

  _renderCreateNewItem = ({ searchValue }: CategoryData) => {
    const icon =
      CategoryStore.getInboxCategory(this.props.account) instanceof Folder ? 'folder' : 'tag';

    return (
      <div className="category-item category-create-new">
        <RetinaImg
          name={`${icon}.png`}
          className={`category-create-new-${icon}`}
          mode={RetinaImg.Mode.ContentIsMask}
        />
        <div className="category-display-name">
          <strong>&ldquo;{searchValue}&rdquo;</strong> ({localized(`Create`).toLocaleLowerCase()})
        </div>
      </div>
    );
  };

  _renderItem = (item: CategoryData) => {
    if (item.divider) {
      return <Menu.Item key={item.id} divider={item.divider} />;
    } else if (item.newCategoryItem) {
      return this._renderCreateNewItem(item);
    }

    const icon =
      item.category instanceof Folder ? (
        <RetinaImg
          name={`${item.name}.png`}
          fallback={'folder.png'}
          mode={RetinaImg.Mode.ContentIsMask}
        />
      ) : (
        <RetinaImg name={`tag.png`} mode={RetinaImg.Mode.ContentIsMask} />
      );

    return (
      <div className="category-item">
        {icon}
        <div className="category-display-name">
          <BoldedSearchResult value={item.displayName} query={this.state.searchValue || ''} />
          {item.accountName && (
            <span
              className="move-destination-account"
              title={moveDestinationAccount(item.category.accountId)}
            >
              {item.accountName}
            </span>
          )}
        </div>
      </div>
    );
  };

  render() {
    const headerComponents = [
      <input
        type="text"
        autoFocus
        key="textfield"
        className="search"
        role="combobox"
        aria-label={localized('Move to...')}
        aria-expanded="true"
        aria-controls="move-destinations"
        aria-activedescendant={this.state.activeDestination || undefined}
        placeholder={localized('Move to...')}
        value={this.state.searchValue}
        onChange={this._onSearchValueChange}
      />,
    ];

    return (
      <div className="category-picker-popover move-picker-popover">
        <Menu
          headerComponents={headerComponents}
          footerComponents={[]}
          items={this.state.categoryData}
          listboxId="move-destinations"
          onActiveDescendantChange={this._onActiveDestinationChange}
          itemKey={(item) => item.id}
          itemContent={this._renderItem}
          onSelect={this._onSelectCategory}
          onExpand={this._onCompleteAutosuggest}
          onEscape={this._onEscape}
          defaultSelectedIndex={this.state.searchValue === '' ? -1 : 0}
        />
      </div>
    );
  }
}
