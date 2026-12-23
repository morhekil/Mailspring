import * as Attributes from '../attributes';
import { AttributeValues } from '../models/model';
import { Task } from './task';

export class ImportMessagesTask extends Task {
  static attributes = {
    ...Task.attributes,
    categoryId: Attributes.String({ modelKey: 'categoryId' }),
    items: Attributes.Collection({ modelKey: 'items' }),
    verified: Attributes.Boolean({ modelKey: 'verified' }),
  };

  verified: boolean;

  constructor(data: AttributeValues<typeof ImportMessagesTask.attributes> = {}) {
    super(data);
  }
}
