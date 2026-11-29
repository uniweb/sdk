import access from './access.js'
import accountName from './account-name.js'
import adminLink from './admin-link.js'
import account from './account.js'
import choices from './choices.js'
import definitions from './definitions.js'
import entries from './entries.js'
import feedback from './feedback.js'
import fieldRefusals from './field-refusals.js'
import inbox from './inbox.js'
import itemOps from './item-ops.js'
import itemUuids from './item-uuids.js'
import lists from './lists.js'
import members from './members.js'
import passwordElevation from './password-elevation.js'
import integrationRoles from './integration-roles.js'
import integrations from './integrations.js'
import references from './references.js'
import secondFactor from './second-factor.js'
import session from './session.js'
import visitorRequest from './visitor-request.js'
import store from './store.js'
import teamAccess from './team-access.js'
import translations from './translations.js'
import types from './types.js'
import units from './units.js'
import uploadNames from './upload-names.js'
import uploads from './uploads.js'

/**
 * Every scenario, in the order a full recording runs them. The last eighteen need a site's own engine
 * made from the fixture (`recorder/fixture/`).
 */
export const scenarios = [session, account, definitions, entries, lists, itemUuids, itemOps, access, translations, fieldRefusals, uploadNames, members, teamAccess, passwordElevation, accountName, inbox, units, types, uploads, choices, feedback, adminLink, store, references, integrations, secondFactor, integrationRoles, visitorRequest]
