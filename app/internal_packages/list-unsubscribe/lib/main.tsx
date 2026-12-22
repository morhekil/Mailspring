import * as React from 'react';
import { LRUCache } from 'lru-cache';
import { Message, ComponentRegistry } from 'mailspring-exports';
import { UnsubscribeHeader } from './unsubscribe-header';
import {
  UnsubscribeOption,
  parseListUnsubscribeHeader,
  supportsOneClick,
  getBestUnsubscribeOption,
} from './unsubscribe-service';

const regexps = [
  // English
  /unsubscribe/gi,
  /unfollow/gi,
  /opt[ -]{0,2}out/gi,
  /email preferences/gi,
  /subscription/gi,
  /notification settings/gi,
  /Remove yourself from this mailing/gi,
  // Danish
  /afmeld/gi,
  /afmelden/gi,
  /af te melden voor/gi,
  // Spanish
  /darse de baja/gi,
  // French
  /désabonnement/gi,
  /désinscrire/gi,
  /désinscription/gi,
  /désabonner/gi,
  /préférences d'email/gi,
  /préférences d'abonnement/gi,
  // Russian - this is probably wrong:
  /отказаться от подписки/gi,
  // Serbian
  /одјавити/gi,
  // Icelandic
  /afskrá/gi,
  // Hebrew
  /לבטל את המנוי/gi,
  // Creole (Haitian)
  /koupe abònman/gi,
  // Chinese (Simplified)
  /退订/gi,
  // Chinese (Traditional)
  /退訂/gi,
  // Arabic
  /إلغاء الاشتراك/gi,
  // Armenian
  /պետք է նախ միանալ/gi,
  // German
  /abbestellen/gi,
  /abbestellung/gi,
  /abmelden/gi,
  /abmeldung/gi,
  /ausschreiben/gi,
  /austragen/gi,
  // Swedish
  /avprenumerera/gi,
  /avregistrera/gi,
  /prenumeration/gi,
  /notisinställningar/gi,
];

/** Cache for body-parsed unsubscribe links (limited to prevent memory growth) */
const bodyLinkCache = new LRUCache<string, string | null>({ max: 150 });

interface UnsubscribeAction {
  href: string;
  innerText: string;
}

/**
 * Parses the email body to find unsubscribe links.
 * Used as fallback when List-Unsubscribe header is not available.
 */
function findBodyUnsubscribeLink(message: Message): string | null {
  if (bodyLinkCache.has(message.id)) {
    return bodyLinkCache.get(message.id);
  }

  let result: string | null = null;

  // Only check the body if it has been downloaded already
  if (message.body) {
    const links = _getLinks(message.body);

    for (const link of links) {
      for (const re of regexps) {
        if (re.test(link.href)) {
          // If the URL contains e.g. "unsubscribe" we assume that we have correctly
          // detected the unsubscribe link.
          bodyLinkCache.set(message.id, link.href);
          return link.href;
        }
        if (re.test(link.innerText)) {
          // If the URL does not contain "unsubscribe", but the text around the link contains
          // it, it is a possible candidate, we still check all other links for a better match
          result = link.href;
        }
      }
    }

    bodyLinkCache.set(message.id, result);
  }

  return result;
}

type UnsubscribeMethod = 'one-click' | 'mailto' | 'web' | 'body-link';

interface UnsubscribeInfo {
  option: UnsubscribeOption;
  method: UnsubscribeMethod;
}

/**
 * Determines the best unsubscribe method for a message.
 *
 * Priority order:
 * 1. Header-based one-click (RFC 8058) - HTTPS with List-Unsubscribe-Post
 * 2. Header-based mailto - opens composer
 * 3. Header-based web - opens browser
 * 4. Body-parsed link - fallback, opens browser
 */
function getUnsubscribeInfo(message: Message): UnsubscribeInfo | null {
  // 1. Try header-based unsubscribe (RFC 2369 / RFC 8058)
  if (message.listUnsubscribe) {
    const headerOptions = parseListUnsubscribeHeader(message.listUnsubscribe);
    const hasOneClickSupport = supportsOneClick(message.listUnsubscribePost);

    const best = getBestUnsubscribeOption(headerOptions, hasOneClickSupport);
    if (best) {
      return {
        option: best.option,
        method: best.method,
      };
    }
  }

  // 2. Fall back to body-parsed link
  const bodyLink = findBodyUnsubscribeLink(message);
  if (bodyLink) {
    return {
      option: { type: 'https', uri: bodyLink },
      method: 'body-link',
    };
  }

  return null;
}

/**
 * Container component that determines the best unsubscribe method
 * and renders the UnsubscribeHeader component.
 */
const UnsubscribeHeaderContainer: React.FunctionComponent<{ message: Message }> = ({ message }) => {
  const info = getUnsubscribeInfo(message);

  if (!info) {
    return null;
  }

  return <UnsubscribeHeader option={info.option} method={info.method} />;
};

UnsubscribeHeaderContainer.displayName = 'UnsubscribeContainer';

export function activate() {
  ComponentRegistry.register(UnsubscribeHeaderContainer, { role: 'message:BodyHeader' });
}

export function deactivate() {
  ComponentRegistry.unregister(UnsubscribeHeaderContainer);
}

// Keep the surrounding sentence for links like "To unsubscribe, click here."
function _getLinks(body: string): UnsubscribeAction[] {
  // An inert document keeps images and tracking pixels from loading.
  const doc = document.implementation.createHTMLDocument('');
  doc.body.innerHTML = body;
  const parents = new Set<Element>();
  for (const anchor of doc.querySelectorAll('a:not(blockquote a)')) {
    parents.add(anchor.parentElement);
  }

  const links = [];
  for (const parent of Array.from(parents).reverse()) {
    let link: string | false = false;
    let leftoverText = '';
    for (const child of parent.childNodes) {
      if (child instanceof Element && child.localName === 'a') {
        if (link !== false && leftoverText.length > 0) {
          links.push({
            href: link,
            innerText: leftoverText,
          });
          leftoverText = '';
        }
        link = child.getAttribute('href');
      }
      const text = child.nodeType === Node.COMMENT_NODE ? '' : child.textContent;
      const re = /(.*[.!?](?:\s|$))/g;
      if (re.test(text)) {
        const splitup = text.split(re);
        for (let i = 0; i < splitup.length; i += 1) {
          if (splitup[i] !== '' && splitup[i] !== undefined) {
            if (link !== false) {
              const fullLine = leftoverText + splitup[i];
              links.push({
                href: link,
                innerText: fullLine,
              });
              link = false;
              leftoverText = '';
            } else {
              leftoverText += splitup[i];
            }
          }
        }
      } else {
        leftoverText += text;
      }
      leftoverText += ' ';
    }
    if (link !== false && leftoverText.length > 0) {
      links.push({
        href: link,
        innerText: leftoverText,
      });
    }
  }
  return links;
}
