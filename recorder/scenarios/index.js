import access from './access.js'
import account from './account.js'
import definitions from './definitions.js'
import entries from './entries.js'
import itemUuids from './item-uuids.js'
import session from './session.js'

/** Every scenario, in the order a full recording runs them. */
export const scenarios = [session, account, definitions, entries, itemUuids, access]
