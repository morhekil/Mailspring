# From field in the composer

The From row places the label and sender in the interface's reading order. The
plain sender, dropdown button and menu isolate the left-to-right
`Name <address>` text so both brackets stay beside the address.

Run the [From field smoke test](../../playwright/tests/compose-from-field-rtl.spec.ts)
with `npm run test:e2e -- compose-from-field-rtl.spec.ts`. It opens an inline
reply in English and Arabic, checks the space after the label and measures where
each bracket renders. With aliases configured, it checks the menu and the sender
after selecting an alias.
