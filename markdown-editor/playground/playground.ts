import { mount } from '../editor.ts';
import { renderEmail } from '../email.ts';
import type { MarkdownDocument } from '../parser.ts';
import { samples } from './samples.ts';

const inspectorDelay = 100;
const maxEvents = 100;

const get = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const onClick = (selector: string, handler: () => void) =>
  get(selector).addEventListener('click', handler);
const count = (total: number, noun: string) =>
  `${total.toLocaleString('en')} ${noun}${total === 1 ? '' : 's'}`;

const draftPicker = get<HTMLSelectElement>('#draft');
const surface = get('#surface');
const status = get('[role=status]');
const restoreButton = get('#restore');
const emailFrame = get<HTMLIFrameElement>('#panel-email iframe');
const tabs = [...document.querySelectorAll<HTMLButtonElement>('[role=tab]')];

const drafts = new Map(samples.map(({ id, text }) => [id, text]));
let draftId = 'short';
let textBeforeReset = '';
const events: { text: string; repeats: number }[] = [];
let refreshTimer = 0;

const editor = mount(get('#editor'), {
  source: '',
  label: 'Message body',
  spellcheck: true,
  readOnly: false,
  onChange(changed: MarkdownDocument) {
    drafts.set(draftId, changed.source);
    restoreButton.hidden = true;
    logEvent('Change reported');
    refreshInspector();
  },
  onFiles: showFiles,
});

// Drafts

function openDraft(id: string) {
  draftId = drafts.has(id) ? id : 'short';
  draftPicker.value = draftId;
  history.replaceState(null, '', `#${draftId}`);
  restoreButton.hidden = true;
  status.textContent = '';
  replaceText(drafts.get(draftId)!);
  surface.scrollTop = 0;
}

function replaceText(source: string) {
  drafts.set(draftId, source);
  editor.replaceDocument(source);
  refreshInspector();
}

function resetDraft() {
  const current = editor.getDocument().source;
  const original = samples.find(({ id }) => id === draftId)!.text;
  textBeforeReset = current;
  replaceText(original);
  restoreButton.hidden = current === original;
  status.textContent = 'Draft reset.';
}

function restoreDraft() {
  replaceText(textBeforeReset);
  restoreButton.hidden = true;
  status.textContent = 'Text restored.';
  editor.focus();
}

draftPicker.append(...samples.map(({ id, name }) => new Option(name, id)));
draftPicker.addEventListener('change', () => openDraft(draftPicker.value));
window.addEventListener('hashchange', () => openDraft(location.hash.slice(1)));
onClick('#reset', resetDraft);
onClick('#restore', restoreDraft);

// Settings

const bindCheckbox = (selector: string, apply: (checked: boolean) => void) => {
  const checkbox = get<HTMLInputElement>(selector);
  checkbox.addEventListener('change', () => apply(checkbox.checked));
  // Browsers restore form state on reload.
  apply(checkbox.checked);
};
const bindSelect = (selector: string, apply: (value: string) => void) => {
  const select = get<HTMLSelectElement>(selector);
  select.addEventListener('change', () => apply(select.value));
  apply(select.value);
};

bindCheckbox('#spellcheck', (on) => editor.setSpellcheck(on));
bindCheckbox('#read-only', (on) => editor.setReadOnly(on));
bindCheckbox('#show-inspector', (on) => {
  get('#inspector').hidden = !on;
  refreshInspector();
});
bindSelect('#width', (width) => get('main').classList.toggle('narrow', width === 'narrow'));
bindSelect('#theme', applyTheme);

function applyTheme(colorScheme: string) {
  for (const page of [document, emailFrame.contentDocument]) {
    page?.documentElement.style.setProperty('color-scheme', colorScheme);
  }
}

// Composer events

function requestSend() {
  const { length } = editor.getDocument().source;
  status.textContent = `Send requested with ${count(length, 'character')}. Nothing was sent.`;
  logEvent('Send requested');
}

function showFiles(files: File[]) {
  get('#files').hidden = false;
  get('#files ul').append(
    ...files.map(({ name, size }) => {
      const item = document.createElement('li');
      item.textContent = `${name}, ${count(size, 'byte')}`;
      return item;
    })
  );
  logEvent(`Received ${count(files.length, 'file')}`);
}

onClick('#send', requestSend);
onClick('#clear-files', () => {
  get('#files').hidden = true;
  get('#files ul').replaceChildren();
  editor.focus();
});
get('#composer').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey) || event.isComposing) return;
  event.preventDefault();
  requestSend();
});
surface.addEventListener('mousedown', (event) => {
  if (event.target !== surface) return;
  event.preventDefault();
  editor.focusEnd();
});
// A file dropped beside the editor would otherwise replace the page and lose the draft.
for (const type of ['dragover', 'drop']) {
  window.addEventListener(type, (event) => event.preventDefault());
}

// Inspector

function logEvent(text: string) {
  if (events[0]?.text === text) events[0].repeats++;
  else events.unshift({ text, repeats: 1 });
  events.length = Math.min(events.length, maxEvents);
  refreshInspector();
}

const panels: Record<string, () => void> = {
  'tab-source'() {
    const { source } = editor.getDocument();
    get<HTMLTextAreaElement>('#panel-source textarea').value = source;
    get('#source-size').textContent =
      `${count(source.length, 'character')}, ${count(source.split('\n').length, 'line')}`;
  },
  'tab-email'() {
    if (emailFrame.contentDocument?.body) {
      emailFrame.contentDocument.body.innerHTML = renderEmail(editor.getDocument());
    }
  },
  'tab-html'() {
    get<HTMLTextAreaElement>('#panel-html textarea').value = renderEmail(editor.getDocument());
  },
  'tab-host'() {
    get('#events').replaceChildren(
      ...events.map(({ text, repeats }) => {
        const item = document.createElement('li');
        item.textContent = repeats > 1 ? `${text} ${repeats} times` : text;
        return item;
      })
    );
  },
};

// The inspector trails typing so that it never adds to the time a keystroke takes.
function refreshInspector() {
  clearTimeout(refreshTimer);
  refreshTimer = window.setTimeout(showSelectedPanel, inspectorDelay);
}

function showSelectedPanel() {
  if (get('#inspector').hidden) return;
  panels[tabs.find((tab) => tab.ariaSelected === 'true')!.id]();
}

function selectTab(selected: HTMLButtonElement) {
  for (const tab of tabs) {
    const active = tab === selected;
    tab.ariaSelected = String(active);
    tab.tabIndex = active ? 0 : -1;
    get(`#${tab.getAttribute('aria-controls')}`).hidden = !active;
  }
  showSelectedPanel();
}

for (const tab of tabs) tab.addEventListener('click', () => selectTab(tab));
get('[role=tablist]').addEventListener('keydown', (event) => {
  const current = tabs.findIndex((tab) => tab.ariaSelected === 'true');
  const next = { ArrowRight: current + 1, ArrowLeft: current - 1, Home: 0, End: -1 }[event.key];
  if (next === undefined) return;
  event.preventDefault();
  const tab = tabs.at(next % tabs.length)!;
  selectTab(tab);
  tab.focus();
});
// Clicking a button would move the focus, which hides the markers the tester is looking at.
get('#inspector').addEventListener('mousedown', (event) => {
  if ((event.target as Element).closest('button')) event.preventDefault();
});

onClick('#echo', () => {
  editor.replaceDocument(editor.getDocument().source);
  logEvent('Host sent the same text');
});
onClick('#replace', () => {
  replaceText(`${editor.getDocument().source}\n\nSaved in another window.`);
  logEvent('Host replaced the draft');
});

function prepareEmailFrame() {
  for (const type of ['click', 'auxclick']) {
    emailFrame.contentDocument!.addEventListener(type, (event) => event.preventDefault());
  }
  applyTheme(get<HTMLSelectElement>('#theme').value);
  refreshInspector();
}
emailFrame.addEventListener('load', prepareEmailFrame);
if (emailFrame.contentDocument?.URL === 'about:srcdoc') prepareEmailFrame();

const playground = { editor };

declare global {
  interface Window {
    playground: typeof playground;
  }
}

window.playground = playground;
selectTab(tabs[0]);
openDraft(location.hash.slice(1));
editor.focus();
