import { mount } from '../editor.ts';
import { renderEmail } from '../email.ts';
import { parse } from '../parser.ts';

const harness = { mount, parse, renderEmail };

declare global {
  interface Window {
    harness: typeof harness;
  }
}

window.harness = harness;
