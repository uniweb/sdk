import access from './access.js'
import accountName from './account-name.js'
import adminLink from './admin-link.js'
import account from './account.js'
import choices from './choices.js'
import dependentChoices from './dependent-choices.js'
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
import holders from './holders.js'
import integrationSend from './integration-send.js'
import payInPage from './pay-in-page.js'
import providerSignIn from './provider-sign-in.js'
import integrations from './integrations.js'
import invitations from './invitations.js'
import references from './references.js'
import secondFactor from './second-factor.js'
import session from './session.js'
import visitorRequest from './visitor-request.js'
import store from './store.js'
import subscription from './subscription.js'
import teamAccess from './team-access.js'
import translations from './translations.js'
import types from './types.js'
import unitStaff from './unit-staff.js'
import units from './units.js'
import uploadNames from './upload-names.js'
import uploads from './uploads.js'

/**
 * Every scenario, in the order a full recording runs them. From `store` on, each needs a site's own
 * engine made from the fixture (`recorder/fixture/`); `pay-in-page`, `subscription` and `holders` need
 * the second site's, whose owner connected a payment account in test mode. `provider-sign-in` needs
 * an engine that offers sign-in through Google and Microsoft.
 */
export const scenarios = [session, account, definitions, entries, lists, itemUuids, itemOps, access, translations, fieldRefusals, uploadNames, members, teamAccess, passwordElevation, accountName, inbox, units, types, uploads, choices, dependentChoices, feedback, adminLink, store, references, integrations, secondFactor, integrationRoles, visitorRequest, unitStaff, invitations, integrationSend, payInPage, subscription, holders, providerSignIn]
