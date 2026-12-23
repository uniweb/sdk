/**
 * Every engine fact the SDK relies on, each beside the tape step that shows the engine answering
 * it (`tests/recordings/<scenario>.json`, then the step's label). Nothing here is exported from the
 * package: a foundation works in the developer's words and never sees a route.
 */

/**
 * Methods that change state. A cookie-authenticated engine takes one only with the CSRF header,
 * any value, and refuses it without as `403 CSRF Header Required`
 * (session › a write without the CSRF header).
 */
export const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
export const CSRF_HEADER = 'x-uniweb-csrf'

/**
 * The session's routes. On a site's engine `/auth/me` carries `elevation`: `{ available,
 * has_password, email_code, until? }` (team-access › the viewer with a password, in no team · the
 * viewer made by a code, in the team · the viewer, confirmed). `available` is whether the account
 * holds anything beyond reading, a team's reach among it; `has_password` and `email_code` whether
 * the password and an emailed code confirm who they are; `until` when a confirmation ends.
 */
export const AUTH = {
  /**
   * The viewer as the engine knows them: `{ account, roles, workspace, capabilities }`, or `401`
   * with no one signed in. It takes no parameter: `?locale=` is a `400` (session › the session,
   * signed in · anonymous · with a parameter the route does not take).
   */
  me: '/auth/me',
  /** `204`, and the session is gone: `/auth/me` answers `401` after (session › signing out). */
  logout: '/auth/logout',
  /**
   * `POST` mails the account a code that confirms who they are, for this session alone:
   * `202 { challenge_token, expires_at, resend_after_seconds }`, to an account with a password
   * too (team-access › a code to confirm who they are, asked · asked by an account in no team).
   */
  elevateCode: '/auth/elevate/email-code/request',
  /**
   * `POST { challenge_token, code }`: `200 { elevated_until }`. A wrong code is `400
   * email_code_wrong` with `tries_left` (team-access › the code · a wrong code).
   */
  elevateConfirm: '/auth/elevate/email-code/confirm',
  /**
   * `POST { password }`: `200 { elevated_until }`. A wrong password is `401`, and the session stays
   * signed in (password-elevation › the password · a wrong password · the viewer after a wrong
   * password). An account with a second factor sends its code beside the password, `{ password,
   * code }` (unit-staff › the administrator confirms who they are). `DELETE`: `200 { elevated_until:
   * null }`, the confirmation ended (team-access › the team member done confirming).
   */
  elevation: '/auth/elevate',
  /**
   * `GET`, by anyone: `{ providers, signup, email, email_sign_in, password: { min_length },
   * email_code: { length, lifetime_minutes } }`, the same signed in (session › the sign-in options,
   * anonymous · signed in; members › the sign-in options).
   */
  options: '/auth/providers',
  /**
   * `POST { username, password }`, `username` the account's username, handle or address: `200 {
   * expires_at, account }` and the session's cookie, no token. A wrong password is `401`; the right
   * one for an address not yet confirmed `403 email_not_verified` (members › a sign-in · a sign-in
   * with a wrong password · a sign-in before the address is confirmed).
   */
  login: '/auth/login',
  /**
   * `POST { challenge_token, code }`: finishes a sign-in that asked for its second factor, by password
   * or by an emailed code, and answers as a sign-in does (second-factor › the code · the code after
   * the emailed one). A wrong code is `401`, and spends the challenge: the right code on it is `401`
   * too, so the sign-in starts again (second-factor › a wrong code · the right code, on the challenge
   * the wrong one spent · a sign-in again).
   */
  challenge: '/auth/login/challenge',
  /**
   * `POST { email, password }`: `202 { status: 'verification_required', email }`, and a link mailed
   * to confirm the address. A password too short is `400 password_too_short` with `min_length`
   * (members › a sign-up · a sign-up with a password too short).
   */
  register: '/auth/register',
  /** `GET ?token=`: `200 { verified: true }`; a link used or expired is `400` (members › the address confirmed · the same link again). */
  verify: '/auth/verify',
  /** `POST { username, password }`: `202 { status: 'verification_requested' }`, the link mailed again (members › the confirmation mailed again). */
  verifyAgain: '/auth/verify/request',
  /** `POST { email }`: `202 { challenge_token, expires_at, resend_after_seconds }`, a code mailed (members › a code to sign in, asked). */
  emailCode: '/auth/email-code/request',
  /** `POST { challenge_token, code }`: the session, as a sign-in's; a wrong code `400 email_code_wrong` (members › the code · a wrong code). */
  emailCodeConfirm: '/auth/email-code/confirm',
  /** `POST { token }`, the token of the link beside a code: the session (members › signed in by the mailed link). */
  emailLinkConfirm: '/auth/email-link/confirm',
  /** `POST { email }`: `202 { status: 'reset_requested' }`, a link mailed (members › a reset, asked). */
  resetRequest: '/auth/reset/request',
  /**
   * `POST { token, new_password }`: `200 { reset: true }`, and the old password signs in no more. A
   * password too short is `400 password_too_short` (members › the reset · a reset to a password too
   * short · a sign-in with the old password). An account with a second factor sends its `code` too
   * (factor-reset › the reset, with the code); without it the reset is `400 two_factor_code_invalid`,
   * and the link is spent, so the person asks for another (factor-reset › the reset, without the code
   * · the same link, with the code).
   */
  resetConfirm: '/auth/reset/confirm',
  /**
   * The Admin link: a navigation, never a fetch, for a viewer whose `capabilities.admin_app` is true.
   * A member the administration doesn't admit is `403 admin_role_required`, and a visitor not signed
   * in `401` (admin-link › the viewer · the handoff, for a member it does not admit · signed out).
   */
  memberHandoff: '/auth/member-handoff',
}

/** What the viewer's session may reach beyond the site: `capabilities.admin_app`, whether the administration admits them (admin-link › the viewer). */
export const CAPABILITY = { field: 'capabilities', adminApp: 'admin_app' }

/**
 * The keys of the sign-in routes' bodies. A sign-up may also name the account's `username`, which
 * it then signs in by, and the person's `display_name` (sign-up-names › a visitor signs up with a
 * username and a name · the member signs in by the username · who the member is). A username
 * another account holds is `409 username_taken`, naming it, and a name empty or past 100 characters
 * is `400` (sign-up-names › another sign-up with the same username · a sign-up with an empty name).
 */
export const SIGN_IN = { username: 'username', password: 'password', email: 'email', token: 'token', newPassword: 'new_password', displayName: 'display_name' }

/**
 * A sign-in, by password or by an emailed code, that asks for the account's second factor answers
 * `200 { status: 'totp_required', challenge_token }` and sets no session (second-factor › a sign-in,
 * its second factor asked · the viewer, before the second factor · the emailed code, its second
 * factor asked).
 */
export const SECOND_FACTOR = { status: 'status', totp: 'totp_required' }

/** The keys of an emailed code and of a confirmation's answer. */
export const CODE = { challenge: 'challenge_token', code: 'code', expiresAt: 'expires_at', resendAfter: 'resend_after_seconds' }
/**
 * What `/auth/me` says of confirming who the viewer is, `elevation: { available, has_password,
 * email_code, until? }`, on a member's session on a site's engine (members › who the account is ·
 * password-elevation › the viewer, confirmed). A member who holds nothing beyond reading has it with
 * `available: false`, and `until` once they confirm all the same, as for a change to how they sign in
 * (step-up › the viewer, confirmed). A session that is asked for no confirmation carries
 * none, and acts through its roles in full: an engine's own (session › the session, signed in), and
 * the one the Solution Owner Console's handoff makes for a site's owner (holders › who the owner
 * is). The owner signed in on the site's own pages has a site session like any member's, which
 * carries it, and confirms who they are before acting through their roles.
 */
export const ELEVATION = {
  me: 'elevation',
  available: 'available',
  password: 'has_password',
  emailCode: 'email_code',
  until: 'until',
  answer: 'elevated_until',
}

/**
 * Signing in through a provider the engine offers, and confirming who the viewer is through one
 * (provider-sign-in): a navigation, never a fetch.
 *
 * - `GET /auth/oauth/{provider}/authorize?redirect_uri=&state=` sends the browser to the provider,
 *   `302`, with a cookie that ties the flow to this browser (a sign-in through Google, started).
 *   `{provider}` is an `id` the sign-in options list (how visitors may sign in, through providers
 *   too). One that would come back to an address the engine doesn't allow, or through a provider it
 *   doesn't offer, is `400`, as a page (a sign-in coming back to an address the engine does not
 *   allow · a sign-in through a provider the engine does not offer).
 * - The way back is a `302` to `redirect_uri`, with the `state` sent and the answer: `error`, such
 *   as `oauth_provider_refused` for a person who turned the provider down (the way back from a
 *   provider that refused). After the provider's own sign-in, which needs a person's account there
 *   and so is on no tape: `auth=ok`, with the session's cookie, or `link=<provider>` where an
 *   account here already has the address the provider vouched for, and no session. Measured once
 *   end to end, by a person's sign-in through Google on a developer's machine: the way back carried
 *   `state=uw-signin&auth=ok`, and `/auth/me` then read the account the provider vouched for. A way back to a
 *   browser that started no sign-in is `400`, as a page (the way back to a browser that started no
 *   sign-in).
 * - `GET /auth/elevate/{provider}/authorize?redirect_uri=&state=`, signed in, starts a confirmation
 *   of who the viewer is the same way (an elevation through Google, started). It comes back with
 *   `elevate=ok`, or `error=oauth_step_up_not_linked` for an identity that isn't the account's: after
 *   the provider's own sign-in, as above.
 */
export const PROVIDER = {
  signIn: (provider) => `/auth/oauth/${encodeURIComponent(provider)}/authorize`,
  elevate: (provider) => `/auth/elevate/${encodeURIComponent(provider)}/authorize`,
  redirect: 'redirect_uri',
  state: 'state',
  returned: 'auth',
  ok: 'ok',
  link: 'link',
  error: 'error',
  elevated: 'elevate',
  notLinked: 'oauth_step_up_not_linked',
}

/**
 * The viewer's inbox, on a site's engine as on any (inbox). `GET /notifications` answers `{
 * notifications, next_cursor }`, newest first, and takes `unread=true` for the rows neither read
 * nor dismissed, `limit` and `cursor`. A list without `unread` keeps a dismissed row, with its
 * `dismissed_at` (inbox › the inbox, after the dismissal). A row is `{ id, kind, payload, read_at,
 * dismissed_at, created_at, … }`, a share's `kind` `entity_shared` with `payload: { entity_uuid,
 * entity_model, permission, actor_handle }` (inbox › the inbox, the share in it). `/count`
 * answers `{ unread }`; marking one read, dismissing one and marking every one read answer `204`.
 */
export const INBOX = {
  list: '/notifications',
  count: '/notifications/count',
  read: (id) => `/notifications/${encodeURIComponent(id)}/read`,
  dismiss: (id) => `/notifications/${encodeURIComponent(id)}/dismiss`,
  readAll: '/notifications/read-all',
  rows: 'notifications',
  next: 'next_cursor',
  unread: 'unread',
  limit: 'limit',
  cursor: 'cursor',
  dismissed: 'dismissed_at',
}

/**
 * The units the viewer is placed in: `GET /unit/mine` answers `{ units: [{ unit, id, handle,
 * depth, primary }] }`, `unit` its uuid (units › the units the viewer is placed in). A create
 * names one by that uuid as `unit`, and lands in it: the row's `unit_id` is its `id`. A unit there
 * is none of is `404 { kind: 'unit' }` (units › a note made in a unit there is none of).
 */
export const UNITS = { mine: '/unit/mine', rows: 'units', unit: 'unit' }

/** Titles that say more than their status. */
export const TITLE = {
  /** session › a write without the CSRF header */
  csrf: 'CSRF Header Required',
  /**
   * A route that weakens a sign-in, such as enrolling a second factor, asked once a sign-in is no
   * longer recent: `403`, with `has_password` and `email_code`, the ways the viewer can confirm who
   * they are. Confirming again, as an elevation, is its proof, and the route is then taken (step-up ›
   * a first second factor, long after the sign-in · the member confirms who they are · the
   * enrollment, asked again).
   */
  stepUp: 'Step-Up Required',
}

/**
 * The item's current token, on a write refused because the item changed since it was read:
 * `409 Conflict` with `item_id` and `current_updated_at`. Every other `409` carries no token
 * (entries › the same write, now stale · the same create again · a second item of a single
 * section).
 */
export const CONFLICT_TOKEN = 'current_updated_at'

/**
 * The routes of a type's entries and of its definition. A type is named in full (`@std/article`)
 * with its `@` and `/` as they are: `/models/%40std/article` is a `404` (definitions › a type
 * named with its @ percent-encoded). An entry is named by its uuid.
 */
export const ENTRIES = {
  /** `GET`: the list. `POST`: a new entry, with its items (entries › a create with its items). */
  all: '/entities',
  /** `GET`: one entry, its items with it. `DELETE`: the entry, `204` (entries › the delete). */
  one: (uuid) => `/entities/${encodeURIComponent(uuid)}`,
  /** `POST`: one op, or an array of ops taken all or nothing (item-ops). */
  items: (uuid) => `/entities/${encodeURIComponent(uuid)}/items`,
  /** `GET`: a type's definition (definitions). */
  definition: (type) => `/models/${type}`,
  /**
   * `POST` `{ uuids }`: those entries made drafts, `200 { changed }`, how many changed. A draft is
   * listed and read like any entry, its row saying `disabled: true` (entry-drafts › made a draft ·
   * listed, a draft · read, a draft). An entry already a draft and one that isn't there both
   * answer `changed: 0` (… made a draft again · an entry that is not there, made a draft). An
   * account the entry is shared with to edit is refused, `403` with no reason, and one it is shared
   * with to administer is answered (… no longer a draft, asked by the second account, who may edit
   * it · made a draft by the second account, who administers it): who may is `CAN.draft`.
   */
  draft: '/entities/disable',
  /**
   * `POST` `{ uuids }`: those entries no longer drafts, `200 { changed }`, their rows saying
   * `disabled: false` (entry-drafts › no longer a draft · listed, no longer a draft).
   */
  undraft: '/entities/enable',
}

/**
 * The parameters these routes take. Each route refuses one it doesn't take with `400 Unexpected
 * parameters` (lists › a list with a parameter it does not take), and a list or a read names its
 * type (`model`), without which it is `400 Missing required parameter: model` (lists › a list
 * naming no type).
 *
 * `locale` is a list of languages, first preferred. A localized field comes back as one value, in
 * the first language listed that it holds, a regional tag reaching its base language (`fr-CA`
 * reads `fr`), and a field holding none of them is left out (entries › a read in French · in
 * Canadian French · in German, which the entry lacks · in German, then English). With no `locale`
 * each localized field comes back whole, a value for each language (entries › a read with no
 * language).
 */
export const PARAM = {
  type: 'model',
  locale: 'locale',
  /** A page's size. With none, a list answers up to 50 (lists › a list with no limit). */
  limit: 'limit',
  offset: 'offset',
  /** `false`: the whole list in one answer, limit and offset ignored (lists › the whole list in one answer). */
  paginate: 'paginate',
  /** Whose entries: `accessible`, the default; `mine` (lists › the viewer's own); `all` (lists › every entry of the type). */
  scope: 'scope',
  /**
   * Words: the list keeps the entries one field of whose brief holds them, as the list shows the
   * brief, together and in their order, case and accents aside (entry-search › titles
   * holding "quince" · the same word in capitals · two words, as a title has them · the same two
   * words the other way round · a word without its accent · the word with its accent). A field of
   * dates is not searched (… a field of dates), and `%` is a character like any other (… a percent sign,
   * as written · a percent sign between two words). A field in several languages is searched in the
   * one the list shows it in (… a word in French, on a French page · an English word, on a French
   * page). Its order, pages and scope are the list's (… after the first · a page of one · the page
   * after it · the viewer's own holding "quince").
   */
  words: 'q',
  /**
   * An entry the viewer holds, through which they read one it points at: a pack's note is absent
   * to its buyer without it, read with it, and an entry it doesn't point at stays absent (store › a
   * note in the pack, read without naming the pack · read through it · a note read through a pack
   * it is not in).
   */
  via: 'via',
}

/** The size of a page the SDK asks for when the caller names none: what the engine answers with none. */
export const PAGE_SIZE = 50

/**
 * A list's answer: `{ entities, matched }`, newest first. Each row is the entry with its brief and
 * no items. `matched` counts the rows of this answer, a page when paging: a page of one answers
 * `matched: 1` whatever the list holds (lists › a page of one · the whole list in one answer).
 */
export const LIST = { rows: 'entities', matched: 'matched' }

/**
 * A question over the entries of a type the viewer may read, or over one section's items across
 * them: `POST /query/{languages}` with `{ query: { schema, items?, where?, sort?, whole?, narrow? } }`.
 * The key, `query`, is the SDK's own: the engine answers each key it is sent under the same key.
 *
 * `{languages}` lists the languages a text is read in, the first preferred, and may end with `*`,
 * any language a value holds. Without it, a value held in none of them is left out of its record
 * (queries › the articles, asked in English alone · the articles, by title · … asked on a French
 * page).
 *
 * The set is what the viewer's list of the type shows them, drafts among them, each record saying
 * `$disabled` (… the articles, one a draft · … drafts left out). With `items`, a section's path,
 * the answer is that section's items across the set (… the conversation's messages). A section
 * beneath another's items, and a section the type doesn't have, are `400 Validation` (… the parts
 * under the messages · a section the type does not have). A section whose items nest in each other
 * answers its top level, and with `whole` each item carries those beneath it under `$children` (…
 * the navigation's items · … whole).
 *
 * `narrow` is what a question takes of its set as it is asked: `limit`, a page's size, and
 * `cursor`, where the next page starts, from the answer's `cursors` (… a page of one · the page
 * after it); and `people`, whose entries: `{ accounts }`, those people's (… the viewer's own
 * articles), or `{ unit }`, those of the people placed in a unit or below it. A unit whose people
 * the viewer may not list, or none, is `404 { kind: 'unit' }` (… in a unit there is none of). With
 * no `narrow.limit` the whole answer comes at once, with no cursor (… every one in one answer).
 * Signed out, `401` (… asked signed out).
 */
export const QUERY = {
  route: (languages) => `/query/${languages}`,
  /** The last of `{languages}`: any language a value holds. */
  any: '*',
  key: 'query',
  type: 'schema',
  items: 'items',
  where: 'where',
  sort: 'sort',
  whole: 'whole',
  narrow: 'narrow',
  limit: 'limit',
  cursor: 'cursor',
  people: 'people',
  unit: 'unit',
  accounts: 'accounts',
}

/**
 * A question's answer: `{ data: { query: [records] }, whole?, cursors?, notes? }`, each key beside
 * `data` there only when it holds something. An entry's record is its brief's fields, bare, each
 * in the first language that holds it, with `$uuid`, `$person`, whose entry it is, and `$disabled`
 * (queries › the articles, by title); an item's record is its own fields with the same three and
 * `$entity`, the entry it is in (… the conversation's messages). `whole` says a key's records are
 * whole entries or items, as asked or because the type has no brief (… the articles, whole · the
 * navigation). `cursors` holds the next page's cursor while one remains, and `notes` why an answer
 * looks wrong: `{ code, detail, … }`, such as `kind_mismatch`, a field compared with a value of a
 * kind it never holds (… a title asked as a number · a message asked by its index as text).
 */
export const QUERY_ANSWER = { data: 'data', whole: 'whole', cursors: 'cursors', notes: 'notes' }

/**
 * One entry's read: `{ model_uuid, model_name, can_edit, can, hydrated: { entity, items } }`. The
 * entry's row is `hydrated.entity`, and each item is `{ id, section_id, parent_item_id, data,
 * item_date, order_number, updated_at }`, naming its section by id. No read carries an item's
 * uuid (item-uuids › the entry read back). An entry not there, not the viewer's to read, or not of
 * the type named is the same `404` (entries › a read naming another type · a read after the
 * delete). `can_edit` is `false` for an entry the viewer may only read (access › read by the
 * second account, shared).
 */
export const READ = {
  typeUuid: 'model_uuid',
  typeName: 'model_name',
  canEdit: 'can_edit',
  hydrated: 'hydrated',
  entity: 'entity',
  items: 'items',
}

/**
 * An item on a read. Its `updated_at` is the token a write of it is guarded by. Its `order_number`
 * places it among the items of its section under the same parent, lowest first (item-ops › the
 * entry after the move).
 */
export const ITEM = { id: 'id', section: 'section_id', parent: 'parent_item_id', token: 'updated_at', order: 'order_number' }

/**
 * What a reference holds when a read serves it whole, by its field's kind: an entry's uuid by
 * `entity`, beside its type's (`model`) and its `brief`, and a list item's by `item`, beside its
 * `brief` (references › the pack read · the note read before). One whose entry was deleted reads as
 * the bare uuid (references › the pack read after).
 */
export const REFERENCE = { entity_ref: 'entity', item_ref: 'item' }
export const REFERENCE_BRIEF = 'brief'

/**
 * A type's definition: `{ model, sections }`. A section is `{ id, name, kind, is_brief,
 * parent_section_id, fields, other_data, constraints: { rules } }`, a nested one after its parent
 * (definitions › a definition with nested sections). A field is `{ key, required, multi, type: {
 * kind, data } }`, its declaration in `type.data`. A field that takes one of a set is named by a
 * rule of its section, `{ kind: 'one_of', field }`, with the set in `values` (entries › the
 * definition in English), or in `options`, each `{ value, label }`, where the type labels its
 * choices, the labels in the language asked for (labelled-choices › the definition in French).
 */
export const DEFINITION = {
  type: 'model',
  sections: 'sections',
  id: 'id',
  name: 'name',
  kind: 'kind',
  brief: 'is_brief',
  parent: 'parent_section_id',
  fields: 'fields',
  declared: 'other_data',
  constraints: 'constraints',
  rules: 'rules',
  oneOf: 'one_of',
  values: 'values',
  choices: 'options',
  fieldType: 'type',
  declaration: 'data',
}

/**
 * A new entry: `{ uuid, items: [{ section, data, uuid, parent_item_uuid | parent_item_id }] }`,
 * each section by its name, a nested one by its path (`messages/parts`). The entry and its items
 * are made together and answered `201` with the entry's row: a read's `model_uuid` and
 * `model_name` with its `hydrated.entity` (entries › a create with its items). A uuid an entry
 * already has is `409 Schema Rule Violation`, nothing made (entries › the same create again).
 */
export const CREATE = { uuid: 'uuid', items: 'items', section: 'section', unit: 'unit' }

/** Which entries a draft's route changes: `{ uuids }`, one or more (entry-drafts › made a draft). */
export const DRAFT = { uuids: 'uuids' }

/**
 * An item op, on the items route. `create` names its section by id, and its parent by
 * `parent_item_id` or, for an item made earlier in the same write, by `parent_item_uuid`, never
 * both (item-uuids › a parent named both ways). `update`, `delete` and `move` name the item by
 * `item_id` and are guarded by `if_unmodified_since`, the item's token; with none, the last
 * write wins (item-ops › an item moved, unguarded). `update` replaces the item's data whole.
 * `move` takes a `position`, `first`, `last` or `{ after: <item id> }`, and a `parent_item_id`,
 * `null` for the top (item-ops › an item moved to the top level, first). A `create` takes the same
 * `position`, `last` when it names none, and the entry lists its items in that order (create-positions
 * › an item created first · an item created after another · an item created, no position named · the
 * entry, in its new order).
 *
 * One op answers `{ entity, item_id, item_uuid, item_updated_at, version_before, version }`; an
 * array answers `{ entity, results: [{ item_id, item_uuid, item_updated_at }, …] }`, a result for
 * each op in order. A made item's uuid comes back, the engine's own when the op gave none
 * (item-uuids › an item where a max_items rule takes one, added). A delete's result names no
 * item: `{ item_id: null, … }` (item-ops › a rewrite and a delete in one write). A move changes
 * the moved item's token alone (item-ops › the entry after the move).
 */
export const OP = {
  kind: 'kind',
  data: 'data',
  item: 'item_id',
  section: 'section_id',
  uuid: 'uuid',
  parent: 'parent_item_id',
  parentUuid: 'parent_item_uuid',
  position: 'position',
  after: 'after',
  guard: 'if_unmodified_since',
  results: 'results',
  resultUuid: 'item_uuid',
  resultToken: 'item_updated_at',
}

/** The kinds of an item op, and those guarded by the item's token. */
export const KIND = { create: 'create', update: 'update', delete: 'delete', move: 'move' }
export const GUARDED = new Set([KIND.update, KIND.delete, KIND.move])

/** Where a move puts an item among its siblings: `{ after: <item id> }`, or one of these. */
export const POSITIONS = new Set(['first', 'last'])

/**
 * The item a stale op names on its `409 Conflict`, beside `current_updated_at`. An array stops at
 * its stale op and makes nothing (item-ops › a write whose second op is stale · the entry after
 * the stale write).
 */
export const CONFLICT_ITEM = 'item_id'

/**
 * A translated value's own metadata, beside its languages: kept as written, coming back whole on a
 * read in every language, and never a language (translations › read whole · read in French).
 */
export const LANGUAGE_META = '@'

/**
 * Access to one entry, given to people and taken back (access, access-by-address). Each route on
 * the entry names its type.
 *
 * - `GET …/candidates`: the people it may be shared with, a list.
 * - `POST …/share { handle, permission }`: `{ outcome: 'grant', account_id, permission, … }`.
 * - `POST …/share { email, permission }`: the same grant, to the account that verified the address
 *   (access-by-address › shared by the address the second account verified, to read). An address
 *   no account holds is mailed an offer instead, with a `?offer=` link: `{ outcome: 'offer', offer:
 *   { id, email, kind: 'entity_grant', permission, … } }` (… shared with an address no account
 *   holds, to read), claimed as an invitation's is (`INVITES.claim`, counted in `grants`: … the
 *   first offer, claimed by the second account, signed in with another address). An
 *   organization's entry goes only to its members: an address no account here has verified is `403
 *   email_reaches_no_account`, one not yet confirmed as well (… the organization's entry, shared
 *   with an address no account holds · shared with that address before it is confirmed), a
 *   member's verified address a grant (… shared by the address the second account verified), and
 *   someone outside it, by their verified address or their handle, `409 not_an_org_member`, its
 *   `unit` where they would have to be (… shared with the address someone outside it verified ·
 *   shared with the handle of someone outside it).
 * - `GET …/access`: `{ owner, grants, pending }`, each grant `{ account_id, permission, account,
 *   granted_by_account, granted_at, … }`, `account` the person who holds it, and each pending offer
 *   as the share answered it (access-by-address › who has access, with two offers pending).
 * - `PUT /grants/{entry}/{account id} { permission }`: the grant given, or changed (access ›
 *   given again, to the account by its id · changed to edit). `DELETE` takes it back, `204`.
 * - `DELETE /offers/{id}`: an offer withdrawn, `204`, and one withdrawn already the same
 *   (access-by-address › the second offer, withdrawn · withdrawn again). One claimed already is
 *   `409 offer_claimed`, and the grant its claim made stays, among the grants (… the first offer,
 *   withdrawn after it was claimed · who has access, after).
 * - `DELETE /grants/me/{entry}`: the viewer gives up what was given them, `204`; an owner has
 *   nothing to give up, `409 owner_cannot_leave` (access › given up by the second account · given
 *   up by its owner).
 */
export const GRANTS = {
  candidates: (uuid) => `/grants/${encodeURIComponent(uuid)}/candidates`,
  share: (uuid) => `/grants/${encodeURIComponent(uuid)}/share`,
  access: (uuid) => `/grants/${encodeURIComponent(uuid)}/access`,
  one: (uuid, account) => `/grants/${encodeURIComponent(uuid)}/${encodeURIComponent(account)}`,
  mine: (uuid) => `/grants/me/${encodeURIComponent(uuid)}`,
  offer: (id) => `/offers/${encodeURIComponent(id)}`,
  handle: 'handle',
  email: 'email',
  permission: 'permission',
  account: 'account_id',
  owner: 'owner',
  grants: 'grants',
  pending: 'pending',
  /** A pending offer's id, and its kind, which for an entry's access is `entity_grant`. */
  offerId: 'id',
  offerKind: 'kind',
  entryOffer: 'entity_grant',
}

/**
 * What the viewer may create: `GET /capabilities?models=a,b` answers `{ types: { <name>: { create,
 * create_if_elevated } } }`, a name no type bears left out (account › what the viewer may create).
 */
export const CAPABILITIES = { route: '/capabilities', models: 'models', types: 'types', create: 'create', ifElevated: 'create_if_elevated' }

/**
 * What the viewer may do to an entry, on its row and its read: `can: { edit, delete, share,
 * if_elevated: { edit, delete, share } }`, now and once they confirm who they are (entries ›
 * the list, one page of two; team-access › the member's note, read by the team).
 */
export const CAN = {
  field: 'can',
  ifElevated: 'if_elevated',
  verbs: new Set(['edit', 'delete', 'share']),
  /**
   * Making an entry a draft, or no longer one, takes what a delete takes: an account the entry is
   * shared with to edit reads `delete: false` and is refused, and one it is shared with to
   * administer reads `delete: true` and is answered (entry-drafts › read by the second account, who
   * may edit it · no longer a draft, asked by the second account, who may edit it · read by the
   * second account, who administers it · made a draft by the second account, who administers it).
   */
  draft: 'delete',
}

/**
 * The member's own name, which the engine shows them by: `PUT { display_name }` answers `200 {
 * display_name }` as stored, and `/auth/me` carries it as `account.display_name`. An empty one, or
 * one over 100 characters, is `400` (account-name). Someone else reads it on the account's card,
 * `brief: { display_name }`, which is `null` for an account that has given none, and reads its
 * `handle` either way (people › the entry, read by the second account · who has access).
 */
export const ACCOUNT = { name: '/account/name', displayName: 'display_name', card: 'brief', handle: 'handle' }

/**
 * A member's upload, a plan for the files and then each file's bytes where the plan says (uploads).
 * `POST /assets { entity?, files: [{ path, sha256, size, content_type }] }` answers `{ mode,
 * serve_base, uploads: [{ path, id, ext, present, serve_url, method, url, headers }] }`, a slot for
 * each file by its `path`: the file's name, which the engine takes as sent, in any script, its accents
 * decomposed or not, and as long as a file system allows, and answers with as sent; the slot's `ext`
 * is the name's (upload names › files named in other scripts). `id` is the file's SHA-256, so a file
 * the engine holds is `present` and
 * sent no more (uploads › the same plan again). `url` is where its bytes go: through a site, a path
 * under the site's own route space, with the session and the CSRF header (uploads › a plan for two
 * files). Sending them, with the slot's `headers`, answers `{ id, size, deduped }`. `serve_url` is
 * where the file is served from, which an entry stores as it is. With no `entity`, the member's
 * own files are planned (uploads › a plan for no entry).
 *
 * The engine tells a file the type of its name's extension in the slot's `headers`, whatever type
 * the plan declares, and a field that takes some types judges the file by it: a text planned as
 * `notes.md` is `application/octet-stream`, which a conversation's `document` refuses (`400`,
 * `reason: invalid_field`, `rule: mime_type`). A name with no extension is `400` at the plan. So a
 * file the site's agent was sent is planned under the extension of its type, `extension`
 * (kept-types › files of each kind planned for it; its first exchange, naming the text planned as
 * notes.md; a text planned under a name with no extension).
 */
export const ASSETS = {
  route: '/assets',
  entity: 'entity',
  files: 'files',
  path: 'path',
  sha256: 'sha256',
  size: 'size',
  contentType: 'content_type',
  uploads: 'uploads',
  present: 'present',
  method: 'method',
  url: 'url',
  headers: 'headers',
  serveUrl: 'serve_url',
  id: 'id',
  ext: 'ext',
  extension: { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'application/pdf': 'pdf', 'text/plain': 'txt' },
}

/**
 * A field's choices. A field of kind `item_ref` names the section its choices are in by
 * `section_uuid`, in its declaration (choices › the note's definition, in English). `GET
 * /sections/{uuid}/items` answers `{ items: [{ uuid, entity, data }], next_cursor }`: every item of
 * the section the viewer may read, or one entry's with `entity`, and those whose field `field` holds
 * `q`, ignoring case (choices › the colours to choose from · the colours a search finds · one
 * list's colours · a page of one colour). A field stores the chosen item's uuid, and reads back as
 * `{ item, brief }`; a value that is no item of the section is `409 Bad Reference` (choices › the note
 * read back · a note with a colour that is no choice). A dependent list's field names a section
 * nested in another, `countries/provinces`, and `parent` keeps its items under one item of the
 * section above, each naming it in `parent`: the provinces of the country chosen
 * (dependent-choices › the provinces of the country chosen · the provinces of another country · a
 * note with a country and its province chosen).
 */
export const CHOICES = {
  route: (uuid) => `/sections/${encodeURIComponent(uuid)}/items`,
  section: 'section_uuid',
  items: 'items',
  next: 'next_cursor',
  entity: 'entity',
  parent: 'parent',
  field: 'field',
  q: 'q',
  cursor: 'cursor',
  limit: 'limit',
}

/**
 * A member's feedback to the people who run the site's engine: `POST { message, kind?, rating?,
 * page?, language? }` answers `201 { id }`. An empty message, or a rating outside 1 to 5, is `400`;
 * a `kind` other than `general`, `idea` or `problem` is `400`; a visitor not signed in `401`
 * (feedback).
 */
export const FEEDBACK = { route: '/feedback', message: 'message', kind: 'kind', rating: 'rating', page: 'page', language: 'language', id: 'id' }

/**
 * The site's agent, which a member works with on the owner's model key (solution-agent,
 * solution-agent-off, solution-agent-limits, saved-chats).
 *
 * - `GET /solution-agent` answers `{ available, can_use, tools, model, credits }`. `available` is
 *   whether the owner turned it on with a key, `false` while it is off (solution-agent-off › the
 *   door, while the owner has it off). `can_use` is whether the owner admitted this member, whatever
 *   `available` says (the door, to a member the owner admitted · did not admit · while the owner has
 *   it off). `tools` names the tools the owner offers, `null` for every one a foundation declares;
 *   `model` is the owner's; `credits` the member's month, `{ period, used, allowance }`, `null` to a
 *   member not admitted. The site's month is not on it: with the site's spent it still says the
 *   member's (solution-agent-limits › the door, the site's month spent · the member's month spent). A
 *   visitor not signed in is `401` (the door, to a visitor not signed in).
 * - `POST /solution-agent/messages { request, instructions_version }` sends `request`, a Messages
 *   API request body, to the model provider. Streamed (`stream: true`), it answers `200
 *   text/event-stream`: the provider's events as they come, each an `event:` line and a `data:` line
 *   of JSON, then the engine's own, `uniweb_credits`, `{ instructions_version, period, charged, used,
 *   allowance }` (a message, streamed). Whole, it answers `{ instructions_version, credits, message }`
 *   (a message, answered whole).
 * - The owner's instructions go first in `system`, at a version: a conversation's first call names
 *   none, and its answer names the newest, 1 or more, the owner giving instructions or none
 *   (saved-chats › a conversation's first message, streamed · … the owner giving no instructions,
 *   streamed). Every later call names that version as `instructions_version` (the next message,
 *   naming the version it began with, streamed), and a version never issued is `400` (a message
 *   naming a version never issued).
 * - The request takes `model`, `max_tokens`, `system`, `messages`, `tools`, `tool_choice`,
 *   `thinking`, `output_config`, `stop_sequences`, `stream` and `cache_control`, and another key is
 *   `400` (a message with a key the door does not take). `model` is the owner's or left out, and
 *   another is `400` (… naming a model the owner did not choose). A tool the owner does not offer
 *   is `400 tool_not_allowed`, naming it as `tool` (… offering a tool the owner does not), one the
 *   owner withdrew from a conversation's `tools` too (saved-chats › a message whose tools hold one
 *   the owner withdrew); a `system` message last in `messages` holding `{ type: 'tool_removal',
 *   tool: { type: 'tool_reference', name } }` takes it away, and the call is answered (the same
 *   message, the tool taken away last, streamed). With several withdrawn, a refusal names one, and
 *   the call that takes it away is refused for the next (a message whose tools hold two the owner
 *   withdrew · the same message, the tool its refusal named taken away last); one `system` message
 *   holding a `tool_removal` for each takes them all away (… both tools taken away last, streamed).
 *   A forced tool is the provider's refusal, `400` with its `provider_error` (… forcing a tool),
 *   and no messages is `400` (… with no messages). `thinking: { type: 'adaptive', display:
 *   'summarized' }` streams the model's thinking as words, and `output_config: { effort }` sets how
 *   hard it works (a message with its thinking summarized · at a lower effort). A tool marked
 *   `eager_input_streaming` streams its input as the model writes it (… a tool call, its input
 *   streamed as written).
 * - Refused: `403 solution_agent_not_allowed` to a member the owner did not admit (a message from a
 *   member the owner did not admit); `503` while it is off (solution-agent-off › a message, while the
 *   owner has it off); `402 agent_credits_exhausted` past a month, with `period`, `used`,
 *   `allowance`, and `limit`, `member` or `site`, the month spent (solution-agent-limits › a message
 *   past the member's month · past the site's month); `413` past the size the engine takes, a
 *   request of 33 MiB refused (… past the size the engine takes); `401` to a visitor not signed in.
 * - A call is cached as it is sent: with no `cache_control`, for five minutes, and the same
 *   conversation sent again in that time is read from the cache. A message of 80,045 tokens cost 201
 *   credits sent, and 9 sent again at once (solution-agent-limits › a long message, within the rest
 *   of the member's month · the same long message again, at once). `cache_control: { type:
 *   'ephemeral', ttl: '1h' }` keeps it an hour, its writing charged at twice the input's price:
 *   20,047 tokens, 81 credits (… a long message cached for an hour). The door takes it with
 *   instructions, tools and thinking (solution-agent, every message), and a later call reads what an
 *   earlier one kept, writing only what it adds: 570 tokens read, 48 written (saved-chats › the same
 *   message, both tools taken away last, streamed). A short call is not kept: one of 504 tokens was
 *   not (… the same message, the tool taken away last, streamed), one of 549 was (solution-agent ›
 *   the tool's answer, streamed).
 * - A reply streams as `message_start`; each content block as `content_block_start`, its
 *   `content_block_delta`s and `content_block_stop`, `index` naming it; then `message_delta`, with the
 *   reply's `stop_reason`, and `message_stop`; `ping` between. A text grows by `text_delta`s; a
 *   thinking block by `thinking_delta`s, then one `signature_delta`; a tool call's input by
 *   `input_json_delta` strings that join into its JSON. A block starts with its fields, a tool call's
 *   `id`, `name` and `caller`, and the reply goes back in the next request as it came, a thinking
 *   block with its signature (a message after a reply with its thinking). A tool call's
 *   `tool_result` goes in the member's turn after it, `is_error` when the tool refused, and the
 *   member's own words after the results in that turn (the tool's answer · an error · with the
 *   member's words after it, streamed). A reply stops `end_turn`, `tool_use`, or `max_tokens` at its
 *   bound (a message cut off at its bound); the provider documents `refusal` for a reply its
 *   safeguards decline, which no tape shows.
 * - Pictures, PDFs and texts go in a member's turn as `image` and `document` blocks: a picture's and
 *   a PDF's bytes in base64, a text as it is, a document with its `title` (a message with a picture ·
 *   with a JPEG picture · with a PDF · with a text). A picture and a PDF go by an upload's address
 *   too, as its plan gave it, in a `url` source (saved-chats › a message with a picture by its
 *   address · with a PDF by its address); a text's address is `400` (… with a text by its address).
 */
export const AGENT = {
  door: '/solution-agent',
  messages: '/solution-agent/messages',
  /** The door's answer. */
  available: 'available',
  canUse: 'can_use',
  tools: 'tools',
  /** The abilities the viewer's agent may use, such as `pictures`, each a tool's `uses`. */
  abilities: 'abilities',
  /**
   * Which of the foundation's agents a call is to, by its name: a query parameter of the door's read,
   * a key beside `request` on a message, and on a drawing. None is `default`, the one agent of a
   * foundation that declares none (agents).
   */
  agent: 'agent',
  /** The agent a call that names none is to. */
  defaultAgent: 'default',
  /** The call's one key, holding the Messages API body, and what a streamed answer comes as. */
  request: 'request',
  streamed: 'text/event-stream',
  /** The engine's own event, after the provider's. */
  creditsEvent: 'uniweb_credits',
  /**
   * The version of the owner's instructions a call carried, which the engine's event names, and
   * which every call after a conversation's first names beside `request`.
   */
  instructionsVersion: 'instructions_version',
  /** A refused month's: whose it is, `member` or `site`. */
  limit: 'limit',
  /** The tool a call is refused `tool_not_allowed` for. */
  refusedTool: 'tool',
  /** The Messages API body the SDK sends. */
  body: {
    system: 'system',
    messages: 'messages',
    tools: 'tools',
    maxTokens: 'max_tokens',
    thinking: 'thinking',
    output: 'output_config',
    effort: 'effort',
    stream: 'stream',
    cache: 'cache_control',
  },
  thinkingShown: { type: 'adaptive', display: 'summarized' },
  /** How long the provider keeps a call cached: an hour. */
  cachedAnHour: { type: 'ephemeral', ttl: '1h' },
  /** A tool as the call carries it. */
  tool: { name: 'name', description: 'description', inputSchema: 'input_schema', inputStreamed: 'eager_input_streaming' },
  /** A turn of the conversation. */
  turn: { role: 'role', content: 'content' },
  role: { member: 'user', agent: 'assistant', system: 'system' },
  /** A content block, and what each kind holds. */
  block: {
    type: 'type',
    text: 'text',
    thinking: 'thinking',
    signature: 'signature',
    toolUse: 'tool_use',
    toolResult: 'tool_result',
    image: 'image',
    document: 'document',
    id: 'id',
    name: 'name',
    input: 'input',
    toolUseId: 'tool_use_id',
    content: 'content',
    isError: 'is_error',
    source: 'source',
    title: 'title',
    citations: 'citations',
    redactedThinking: 'redacted_thinking',
    /** A redacted thinking's sealed content. */
    data: 'data',
    /** How a tool call was made, which it goes back with. */
    caller: 'caller',
    /** A tool taken away from the conversation, in a `system` message, by its reference in `tool`. */
    toolRemoval: 'tool_removal',
    tool: 'tool',
    toolReference: 'tool_reference',
  },
  /** Where a picture's or a document's bytes are: in the block, or at an upload's address, `url`. */
  source: { type: 'type', base64: 'base64', text: 'text', url: 'url', address: 'url', mediaType: 'media_type', data: 'data' },
  /**
   * The media types a picture, a PDF and a text go as. The engine passes a member's blocks to the
   * provider as they are: a PNG, a JPEG, a PDF and a text are on a tape, and GIF and WebP are the
   * other pictures the provider documents taking.
   */
  mediaType: { jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', pdf: 'application/pdf', text: 'text/plain' },
  /** The events a reply streams, and what each carries. */
  event: {
    replyStart: 'message_start',
    blockStart: 'content_block_start',
    blockDelta: 'content_block_delta',
    blockStop: 'content_block_stop',
    replyDelta: 'message_delta',
    replyStop: 'message_stop',
  },
  reply: 'message',
  /** The model that answered, on a reply's start. */
  model: 'model',
  index: 'index',
  startBlock: 'content_block',
  delta: 'delta',
  usage: 'usage',
  stopReason: 'stop_reason',
  /** A delta's kinds, and the field each grows. */
  deltaType: { text: 'text_delta', thinking: 'thinking_delta', signature: 'signature_delta', input: 'input_json_delta', citation: 'citations_delta' },
  deltaField: { text: 'text', thinking: 'thinking', signature: 'signature', input: 'partial_json', citation: 'citation' },
  stop: { done: 'end_turn', tools: 'tool_use', cut: 'max_tokens', declined: 'refusal' },
}

/**
 * The agent's pictures, drawn on the owner's key for them, for a member the owner admits to the agent
 * (solution-agent-pictures).
 *
 * - `GET /solution-agent/pictures/draw` answers the choices, `{ aspect_ratios, formats }` (the
 *   choices).
 * - `POST /solution-agent/pictures/draw` `{ description, aspect_ratio?, format? }` answers `{
 *   picture: { mime_type, data }, credits: { period, charged, used, allowance } }`, the picture's bytes
 *   in base64, and keeps nothing: the page uploads it as the member (a picture drawn).
 * - It is refused `pictures_unavailable` where the owner holds no key for pictures (a picture, with
 *   no key for pictures), as it is for a member the owner does not admit and a month spent, as a
 *   message is.
 * - The agent's door says `abilities: ["pictures"]` to a member who may draw (the door, with a key
 *   for pictures), and no `pictures` where the owner holds no key (the door, with no key for
 *   pictures).
 */
export const PICTURES = {
  ability: 'pictures',
  draw: '/solution-agent/pictures/draw',
  /** The choices. */
  aspectRatios: 'aspect_ratios',
  formats: 'formats',
  /** What a drawing takes. */
  description: 'description',
  aspectRatio: 'aspect_ratio',
  format: 'format',
  /** What a drawing answers. */
  picture: 'picture',
  mimeType: 'mime_type',
  data: 'data',
}

/**
 * A member's conversation with the site's agent, kept as an entry of the type every engine holds
 * (conversations, saved-chats): its card names the agent it is with, `solution`, and its title,
 * and one naming no agent is refused `400 invalid_field` (saved-chats › a conversation begun with
 * a card that names no agent); its setup, written once, the model and the version of the owner's
 * instructions it began with, 1 or more, and the foundation's instructions and tools as first
 * sent; its messages, each with its parts in order, and a tool result's content under its part. A
 * reply names the model that wrote it, a tool call keeps its `caller`, a document its `title`, and
 * a `system` message's `tool_removal` part names the tool it took away in `tool` (conversations ›
 * a conversation begun, with its first exchange · the next exchange added, the member's message
 * holding the files, a tool taken away before the reply). The setup may come after the card, as it
 * does where a first message holds a file, and until it does the entry read whole holds the card
 * alone (saved-chats › the conversation read whole, with its card alone · the conversation's setup
 * and first exchange added, after its card). Every section but the card only ever takes new items,
 * and the setup one (the definition). A message at a place one already holds is refused `409` with
 * `reason: duplicate_value` (conversations › a message at a place one already holds); a second
 * member reads the entry as `404` and lists none of it. A file kept with it is planned for the
 * entry, and read back from the address its plan gave, as it was sent, by anyone who holds that
 * address (the picture · the PDF · the text read back from its address).
 */
export const CONVERSATION = {
  type: '@uniweb/conversation',
  /** The card's `agent` for a conversation with a site's agent. */
  agent: 'solution',
  section: { card: 'brief', setup: 'setup', tools: 'setup/tools', messages: 'messages', parts: 'messages/parts', content: 'messages/parts/content' },
  /**
   * `solutionAgent`: which of the foundation's agents the conversation is with, by its name, written
   * once; absent for `default` (solution-agents).
   */
  card: { title: 'title', agent: 'agent', solutionAgent: 'solution_agent' },
  /** A conversation as a list gives it, latest first: its uuid, its card, and when it last changed. */
  row: { uuid: 'uuid', card: 'brief', updated: 'updated_at' },
  setup: { model: 'model', version: 'instructions_version', instructions: 'system' },
  tool: { name: 'name', description: 'description', inputSchema: 'input_schema', inputStreamed: 'eager_input_streaming' },
  message: { index: 'index', role: 'role', at: 'at', stop: 'stop_reason', model: 'model' },
  part: {
    index: 'index',
    kind: 'kind',
    text: 'text',
    image: 'image',
    document: 'document',
    thinking: 'thinking',
    signature: 'signature',
    redacted: 'redacted',
    toolUseId: 'tool_use_id',
    tool: 'tool',
    input: 'input',
    caller: 'caller',
    isError: 'is_error',
    title: 'title',
  },
  /** The longest title the card takes. */
  titleLength: 200,
  /** Another writer holds the place a message was added at. */
  taken: 'duplicate_value',
}

/**
 * The reasons a refusal names that a page words for a person, each as a tape shows it.
 *
 * - Signing in and the account (members): `password_too_short` (a sign-up with a password too short
 *   · a reset to a password too short), `email_not_verified` (a sign-in before the address is
 *   confirmed), `email_code_wrong` (a wrong code), `email_code_expired` (the code again, once used),
 *   `email_link_invalid` (the sign-in link again, once used) and `reset_link_invalid` (the reset link
 *   again, once used), `username_taken` (sign-up-names › another sign-up with the same username)
 *   and `two_factor_code_invalid` (factor-reset › the reset, without the code).
 * - The store (account, store): `no_store` (the store, on a backend with none), `not_eligible` (a
 *   checkout of an offering sold only to a team the buyer is not in), `coupon_not_applicable` (a
 *   checkout with a code no coupon has) and `already_owned` (a checkout of an offering the buyer
 *   holds).
 * - The site's agent (solution-agent, solution-agent-limits): `solution_agent_not_allowed` (a
 *   message from a member the owner did not admit), `tool_not_allowed` (a message offering a tool
 *   the owner does not) and `agent_credits_exhausted` (a message past the member's month · past the
 *   site's month).
 * - Access to an entry (access, access-by-address): `email_reaches_no_account` (the organization's
 *   entry, shared with an address no account holds), `not_an_org_member` (… shared with the address
 *   someone outside it verified), `offer_claimed` (the first offer, withdrawn after it was claimed)
 *   and `owner_cannot_leave` (given up by its owner).
 * - A coupon code, as its preview's `reason` and a refused checkout's `cause` (store): `not_found`,
 *   `not_yet_valid`, `not_allowlisted`, `inactive` and `per_user_limit` (a code previewed that no
 *   coupon has · before it may be used · that only those on its list may use · that its owner
 *   withdrew · that each account may use once, used), and `wrong_currency` (a checkout with a code
 *   for an amount in another currency).
 */
export const REASON = {
  account: {
    passwordTooShort: 'password_too_short',
    emailNotVerified: 'email_not_verified',
    codeWrong: 'email_code_wrong',
    codeExpired: 'email_code_expired',
    linkInvalid: 'email_link_invalid',
    resetLinkInvalid: 'reset_link_invalid',
    usernameTaken: 'username_taken',
    twoFactorCodeInvalid: 'two_factor_code_invalid',
  },
  store: { noStore: 'no_store', notEligible: 'not_eligible', couponNotApplicable: 'coupon_not_applicable', alreadyOwned: 'already_owned', holdsAnother: 'holds_another' },
  agent: { notAllowed: 'solution_agent_not_allowed', toolNotAllowed: 'tool_not_allowed', creditsSpent: 'agent_credits_exhausted', picturesUnavailable: 'pictures_unavailable' },
  access: {
    emailReachesNoAccount: 'email_reaches_no_account',
    notAnOrgMember: 'not_an_org_member',
    offerClaimed: 'offer_claimed',
    ownerCannotLeave: 'owner_cannot_leave',
  },
  coupon: {
    notFound: 'not_found',
    notYetValid: 'not_yet_valid',
    notAllowlisted: 'not_allowlisted',
    inactive: 'inactive',
    perUserLimit: 'per_user_limit',
    wrongCurrency: 'wrong_currency',
  },
}

/**
 * The site's store, and what a member holds (store, account).
 *
 * - `GET /store` answers `{ catalog_uuid, info, offerings, payments_ready }`, each offering `{ id,
 *   price, currency, charge_kind, promo?, entry: { uuid, model_name, brief }, owned, can_buy }`;
 *   with `entity`, only the offerings that sell that entry (the store · the store for the priced
 *   entry). A site with no store is `404 no_store` (account › the store, on a backend with none).
 * - `POST /checkout { catalog_uuid, offering_id, success_url, cancel_url, coupon? }` answers `{
 *   checkout_url }`, where the buyer pays (a checkout of the priced offering, with a code), or
 *   `null` for a free one-off, held at once, whatever code it is sent (the free offering taken, with
 *   a code no coupon has). A code that can't apply is `400 coupon_not_applicable` with its `cause`
 *   (a checkout with a code no coupon has · with a code for an amount in another currency). An
 *   offering the buyer holds is `409 already_owned`, by the rule the store's `owned` reads (a checkout
 *   of an offering the buyer holds).
 * - Asked `collection: 'in_page'` and the page's `locale`, a checkout on an engine with a payment
 *   account answers the provider's form to mount, `{ collection: { mode: 'embedded_checkout',
 *   provider: 'stripe', client_secret, publishable_key }, quote: { amount_due_cents, discount_cents,
 *   currency } }`, with no `checkout_url`, the quote discounted by a code (pay-in-page › a checkout of
 *   the priced offering, paid in the page · a checkout paid in the page, with a code). An engine
 *   that simulates payments answers its own page, `checkout_url` (a checkout paid in the page, on an
 *   engine that simulates payments). Another `collection` is `400` (pay-in-page › a checkout
 *   collected in a way the engine does not know). A checkout opened and not paid leaves the store as
 *   it was (pay-in-page › the store, after a checkout opened in the page).
 * - The provider's session is Stripe's embedded checkout page, which never redirects and tells the
 *   page it completed: the engine makes it at Stripe's API version `2026-09-30.endive`, `ui_mode:
 *   'embedded_page'`, `redirect_on_completion: 'never'` (measured in Stripe's test mode on the
 *   sessions pay-in-page made). That version's script mounts it with `createEmbeddedCheckoutPage`,
 *   and has removed `initEmbeddedCheckout` (measured in the script).
 * - `POST /billing/coupon/validate { code, for: 'store' }` previews a code with the checkout's rules:
 *   `{ valid: true, discount: { type, value, currency?, duration } }`, or `{ valid: false, reason }`
 *   (a code previewed · … for an amount in another currency · … that no coupon has · … before it may
 *   be used · … that only those on its list may use · … that its owner withdrew · … that each account
 *   may use once, used).
 * - `GET /entitlements/me` answers `{ entitlements: [{ entity, sources, since }] }` (what the buyer
 *   holds after paying).
 * - What a member holds by subscription carries its `subscriptions`, each `{ id, status,
 *   current_period_end, cancel_at_period_end }`, and `ends_at` once every way it is held is ending
 *   (subscription › what the subscriber holds, renewing · what the subscriber holds, the
 *   subscription ending).
 * - `POST /store/subscriptions/{id}/cancel` and `…/resume` change a member's own subscription and
 *   answer it, `cancel_at_period_end` `true` and then `false`; a second of either changes nothing
 *   (subscription › the subscription cancelled · cancelled again · resumed · resumed again). One
 *   that isn't theirs is `404`, `kind: 'subscription'` (a subscription cancelled that is not the
 *   buyer's · … resumed …).
 */
export const STORE = {
  route: '/store',
  entity: 'entity',
  catalog: 'catalog_uuid',
  offerings: 'offerings',
  ready: 'payments_ready',
  owned: 'owned',
  canBuy: 'can_buy',
  chargeKind: 'charge_kind',
  oneOff: 'one_off',
  price: 'price',
  currency: 'currency',
  none: REASON.store.noStore,
  checkout: '/checkout',
  collection: 'collection',
  inPage: 'in_page',
  locale: 'locale',
  mode: 'mode',
  provider: 'provider',
  clientSecret: 'client_secret',
  publishableKey: 'publishable_key',
  embeddedCheckout: 'embedded_checkout',
  stripe: 'stripe',
  stripeScript: 'https://js.stripe.com/endive/stripe.js',
  quote: 'quote',
  offering: 'offering_id',
  successUrl: 'success_url',
  cancelUrl: 'cancel_url',
  coupon: 'coupon',
  checkoutUrl: 'checkout_url',
  preview: '/billing/coupon/validate',
  code: 'code',
  couponFor: 'for',
  forStore: 'store',
  valid: 'valid',
  discount: 'discount',
  discountType: 'type',
  amount: 'amount',
  reason: 'reason',
  notApplicable: REASON.store.couponNotApplicable,
  cause: 'cause',
  wrongCurrency: REASON.coupon.wrongCurrency,
  held: '/entitlements/me',
  entitlements: 'entitlements',
  cancelSubscription: (id) => `/store/subscriptions/${encodeURIComponent(id)}/cancel`,
  resumeSubscription: (id) => `/store/subscriptions/${encodeURIComponent(id)}/resume`,
  /**
   * `POST` `{ offering }` schedules a change of the subscription to another offering of a set the
   * buyer holds one of (a blueprint's `store.one_of`), at the end of its period, and answers the
   * subscription with `change: { offering, effective_at }`, which what the buyer holds shows too;
   * `DELETE` takes it back and answers it with no `change`, a second changing nothing (plan-change
   * › the switch scheduled · what the member holds, the switch waiting · the switch taken back ·
   * taken back again). An offering the buyer may switch to reads `change: { from_subscription,
   * effective_at }` in the store, and one a buyer holding another of its set as a gift can't buy
   * reads `can_buy_reason: 'holds_another'`; a checkout of either is `409 holds_another` (the
   * store, for a member holding one of a set · … as a gift · a checkout of another of the set,
   * refused · … refused for a gift).
   */
  changeSubscription: (id) => `/store/subscriptions/${encodeURIComponent(id)}/change`,
  change: 'change',
  changeOffering: 'offering',
  fromSubscription: 'from_subscription',
  canBuyReason: 'can_buy_reason',
  holdsAnother: REASON.store.holdsAnother,
}

/**
 * How many decimals the smallest unit of a currency counts, for each that isn't two: an amount the
 * store holds is whole, in that unit. `GET /currencies` answers every currency a store can price in
 * as `{ currencies: [{ code, exponent }] }`, and each exponent is ISO 4217's (currencies › the
 * currencies).
 */
export const CURRENCY_DECIMALS = {
  0: ['BIF', 'CLP', 'DJF', 'GNF', 'ISK', 'JPY', 'KMF', 'KRW', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF'],
  3: ['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND'],
}

/**
 * A list the engine pages by `after`: `limit` to a page, 50 when it isn't said, and `after` the
 * `next` of the page before, which is `null` on the last (holders › who holds the free entry, a
 * page of one · the next page; changes › its changes, a page of four · the next page; payments ›
 * the payments, a page of one · the next page). `most` is the page asked for where a list is read
 * whole (gifts › who holds it, read whole; changes › its changes, read whole; payments › the
 * payments, read whole).
 */
export const PAGED = { after: 'after', next: 'next', limit: 'limit', most: 200 }

/**
 * Who holds an entry, having bought it or been given it; the gifts of it; and a message to whoever
 * holds it (gifts, holders, holder-messages).
 *
 * - `GET /entitlements/{entry}?model=` answers `{ holders, next, counts }` to whoever administers
 *   the entry, oldest account first, paged (`PAGED`): each `{ account: { account_id, uuid, handle,
 *   brief }, email, sources, since, ends_at? }`, `ends_at` when it ends by itself, and `counts: {
 *   active, dated }`, how many hold it, and for how many of them it ends (who holds it, until a
 *   day). With `ended_since`, it lists too whoever held it and holds it no more, since that moment:
 *   `sources: []` and `ended_at` (who holds it, and who has held it since a day, after). It is `403`
 *   to someone who reads the entry and doesn't administer it, and `404` to someone who can't read it
 *   and for an entry that isn't there (asked by someone who reads it · asked by someone who can’t
 *   read it · who holds one that isn’t there, read whole).
 * - `POST …/comps`, with one of `{ account_uuid }`, `{ handle }` and `{ email }`, gives it: for good,
 *   or with `ends_at`, until then, and answers `{ holder, counts }` (given to an account by its id ·
 *   given again, until a day · given again, by the username, for good · given again, by a verified
 *   address). Given again, it changes when it ends and keeps `since`. An `ends_at` already past is
 *   a holding that is over: `holder: null`, and `ended_since` lists it, ended then (given until a
 *   moment past). A username nobody has is `404`, and no person or an `ends_at` that is no moment
 *   `400` (given to a username nobody has · given to nobody · given until no time at all).
 * - Given to an address no account has verified, it is an offer: `{ holder: null, offered: { email,
 *   offered_at, ends_at? }, counts }`, and whoever signs up with the address holds it at once (given
 *   to an address no account has verified · what they hold). `GET …/offers?model=` lists those
 *   waiting, `{ offers }`, and `DELETE …/offers?model=&email=` withdraws one, `{ withdrawn }`, `false`
 *   for none waiting there (the offers of it · the offer withdrawn · the offer withdrawn again).
 * - `DELETE …/comps/{account}?model=` ends a gift, by the account's uuid, and answers `{ holder,
 *   counts }`, `holder` what is left of how they hold it, or `null`; ending one that has ended
 *   changes nothing, and an account nobody has is `404` (the gift ended · the gift ended again · a
 *   gift ended for an account nobody has).
 * - `POST /entitlements/messages { records, accounts?, subject, body }` writes to everyone who holds
 *   one of the entries, or to `accounts` among them, and answers `{ id, recipients, emailed,
 *   created_at }`. It leaves its sender out, and with nobody holding one it reaches `0` (a message to
 *   everyone who holds it · to one of them · to the sender alone · with nobody holding it). Each
 *   reads it in their inbox, `kind: 'holder_message'`, its payload `{ subject, body, records: [{
 *   uuid, title }], sender_name }` (the second account’s inbox, the message in it). It is `400` for
 *   an account that holds none of them, `accounts: []`, a subject that is blank or over 200
 *   characters, and no entry; `404` for one that isn't there; and `403` to someone who holds the
 *   entry and doesn't administer it.
 */
export const HOLDERS = {
  one: (uuid) => `/entitlements/${encodeURIComponent(uuid)}`,
  rows: 'holders',
  endedSince: 'ended_since',
  counts: 'counts',
  holder: 'holder',
  account: 'account',
  entry: 'entry',
  give: (uuid) => `/entitlements/${encodeURIComponent(uuid)}/comps`,
  end: (uuid, account) => `/entitlements/${encodeURIComponent(uuid)}/comps/${encodeURIComponent(account)}`,
  accountUuid: 'account_uuid',
  handle: 'handle',
  email: 'email',
  endsAt: 'ends_at',
  offered: 'offered',
  offers: (uuid) => `/entitlements/${encodeURIComponent(uuid)}/offers`,
  offerRows: 'offers',
  withdrawn: 'withdrawn',
  message: '/entitlements/messages',
  records: 'records',
  accounts: 'accounts',
  subject: 'subject',
  body: 'body',
}

/**
 * What was done to a site's entries, and by whom (changes).
 *
 * `GET /changes` answers `{ changes, next }`, newest first, paged (`PAGED`): each `{ act, at, actor,
 * entry: { uuid, model_name, title }, subject?, detail? }`, `act` one of `created`, `edited`,
 * `deleted`, `disabled` (made a draft), `enabled` (shown again), `gift.given` and `gift.ended`,
 * whose `subject` is who the gift is, `null` for an address with no account, named in `detail.email`
 * (its changes). An `edited` names its `detail.sections`, and a gift given again its
 * `detail.ends_at` and `previous_ends_at`. `model` keeps one type's changes, `entity` one entry's,
 * and `since` and `until` those from a moment on and before one (its changes, from the moment of the
 * third on · until the moment of the third · the changes of its type · of every type).
 *
 * It answers each reader the changes to the types they administer, on a session that confirmed who
 * they are, and an empty list otherwise, never a refusal (its changes, before the viewer confirms
 * who they are · read by someone who doesn’t administer it). A type nobody has is `404`, and a
 * `since` that is no moment `400` (the changes of a type nobody has · since no moment).
 */
export const CHANGE_LOG = { route: '/changes', rows: 'changes', entry: 'entity', since: 'since', until: 'until' }

/**
 * The payments the site's store took (payments).
 *
 * `GET /payments` answers `{ payments, next }`, newest first, paged (`PAGED`): each `{ kind, paid_at,
 * amount, currency, person, records: [{ uuid, model, title }] }`, `kind` `purchase`, or `first` for a
 * subscription's first payment, `amount` in the currency's smallest unit, `currency` in lower case
 * and `records` the entries it paid for (the payments). `model` keeps those for one type's entries,
 * and `since` and `until` those from a moment on and before one (the payments for the notes · for
 * the packs · from the moment of the newest on · until the moment of the newest).
 *
 * The site's owner reads them all, and a member those for the types whose payments a blueprint gave
 * their team, on a session that confirmed who they are. Anyone else reads an empty list, never a
 * refusal, the buyer included (the payments, before the viewer confirms who they are · read by the
 * buyer). A type nobody has is `404`, and a `since` that is no moment `400`.
 */
export const PAYMENTS = { route: '/payments', rows: 'payments', since: 'since', until: 'until' }

/**
 * Running the site's integrations from its pages (integrations).
 *
 * - `GET /integrations` answers `{ integrations: [{ uuid, name, direction, model, shape,
 *   needs_target, max_bytes, media_type, extension, can_run, can_run_if_elevated }] }`: each
 *   switched on that a person runs by hand, `direction` `import`, `export` or `send` (the
 *   integrations the member may run · integration-send › the integrations the member may run). Every
 *   member is offered it, unless it names a role (below). One that runs on its own, on an event, is
 *   not listed.
 * - `POST /integrations/{integration}/imports[?entity=]` takes the vendor's file as it is and
 *   answers a run, `status: 'previewed'`, whose `changeset` holds `counts` and each entry's `key`,
 *   `action` (`new`, `changed`, `unchanged`, `invalid`, `refused`, `missing`) and `entity` (a file of
 *   two notes, previewed · the file again, one note changed and one gone, previewed). A file the
 *   mapping can't read, and an import through an exporting integration, are `400` (a file the
 *   mapping cannot read · an import through the integration that exports); one there is none of is
 *   `404` (an import through an integration there is none of).
 * - `GET /imports/{run}` answers the run (the run, read). `POST /imports/{run}/apply`, with `{
 *   withdraw: [entity], delete: [item] }` or nothing, answers it `status: 'applied'`, its `outcome` an
 *   entry's `key`, `entity` and `result` (`created`, `updated`, `withdrawn`, …) (the run, applied ·
 *   that run, applied, withdrawing the gone one).
 * - `POST /integrations/{integration}/exports { entities }` answers the file, its media type and,
 *   in `Content-Disposition`, its name (the notes, written out to a file).
 * - `POST /integrations/{integration}/send { entity }` answers `{ queued }`, the messages it queued
 *   (integration-send › a send). While no address it mails may receive it, `409` (a send, with no
 *   address that may receive it · a send, the address unsubscribed); an entry of another type than
 *   the integration's, `400` (a send of an entry of another type).
 */
export const INTEGRATIONS = {
  list: '/integrations',
  rows: 'integrations',
  /**
   * An integration may name the role a person needs to run it, `requires_role`; each row then says
   * whether the member runs it now, `can_run`, and once they confirm who they are,
   * `can_run_if_elevated`, and one they could run neither way is not listed. A run without the role
   * is `403 role_required`, with `role`, `rule: 'requires_role'` and `integration`
   * (integration-roles › the integrations, for an editor not yet confirmed · an import that needs the
   * role, before the editor confirms who they are · the integrations, for the editor confirmed · the
   * integrations, for a member with no role · an import that needs the role, by a member with no role).
   */
  requiresRole: 'requires_role',
  canRun: 'can_run',
  canRunIfElevated: 'can_run_if_elevated',
  imports: (uuid) => `/integrations/${encodeURIComponent(uuid)}/imports`,
  exports: (uuid) => `/integrations/${encodeURIComponent(uuid)}/exports`,
  run: (uuid) => `/imports/${encodeURIComponent(uuid)}`,
  apply: (uuid) => `/imports/${encodeURIComponent(uuid)}/apply`,
  target: 'entity',
  mediaType: 'media_type',
  withdraw: 'withdraw',
  delete: 'delete',
  entity: 'entity',
  entities: 'entities',
  changeset: 'changeset',
  model: 'model',
  send: (uuid) => `/integrations/${encodeURIComponent(uuid)}/send`,
  queued: 'queued',
}

/**
 * A mapping a site's foundation installs, found by its registry name and imported through
 * (installed-mapping). `GET /mappings?package=<@scope/name>` answers its card, `{ uuid, name, model,
 * direction, shape, package }`, to whoever may run it: whoever may create every type it writes.
 * Anyone else, and a name no mapping bears, is `404`, `kind: 'mapping'`; no name is `400` (the
 * mapping, found by its registry name · a name no mapping bears · no name). `POST
 * /mappings/{uuid}/imports` takes the file and answers a run, previewed, as an integration's import
 * does, and `/imports/{run}/apply` applies it, its `outcome` a list of `{ key, entity, result }` (a
 * file of two notes, previewed through it · the run, applied).
 */
export const MAPPINGS = {
  find: '/mappings',
  name: 'package',
  imports: (uuid) => `/mappings/${encodeURIComponent(uuid)}/imports`,
}

/**
 * The addresses an integration mails, as their holders answer them (integration-send). An
 * integration that emails an address other than its owner's asks that address first, with an
 * offer mailed to it, which its holder claims signed in (`INVITES.claim`, counting it in
 * `recipients`).
 *
 * - `GET /integration-recipients` answers `{ recipients: [{ id, integration, integration_name,
 *   address, state }] }`, the addresses the signed-in member controls (the addresses the holder
 *   controls).
 * - `PATCH /integration-recipients/{id} { state }` answers the row, `state` `active` once accepted
 *   and `unsubscribed` once the holder unsubscribes (the address, accepted by its holder · the
 *   address, unsubscribed by its holder).
 */
export const RECIPIENTS = {
  list: '/integration-recipients',
  rows: 'recipients',
  answer: (id) => `/integration-recipients/${encodeURIComponent(id)}`,
  state: 'state',
  active: 'active',
  unsubscribed: 'unsubscribed',
}

/**
 * A visitor's request (visitor-request). Where a site's host protects its forms, its page names the
 * `requests` service: an `endpoint` and a `challenge` on the host, and a `confirm` on the engine.
 *
 * - `POST <endpoint> { type, data: { <section>: { <field>: value } }, email }`, with the proof of
 *   work the host's challenge asks in `X-Proof`, answers `202 { expires_at, resend_after_seconds }`,
 *   the same for every address, and mails a link to confirm (a visitor's request, sent). Without a
 *   proof, and with one used already, the host answers `403` and names it in `X-Uniweb-Error`,
 *   `proof-missing` and `proof-replayed` (a request with no proof · the same proof, sent again). A
 *   second request from the address at once is `429 visitor_request_throttled` with
 *   `retry_after_seconds` (the same request, sent again at once); a field the type keeps for its
 *   staff is `400 visitor_request_invalid` with `section` and `field` (a request filling a field the
 *   type keeps for its staff); a type that takes none is `404 visitor_request_closed` (a request for
 *   a type that takes none).
 * - `POST <confirm> { token }` answers `200 { confirmed: true }` (the request, confirmed from the
 *   link), and a link used already is `400 visitor_request_link_invalid` (the link again, once used).
 */
export const VISITOR = {
  service: 'requests',
  endpoint: 'endpoint',
  challenge: 'challenge',
  confirm: 'confirm',
  type: 'type',
  data: 'data',
  email: 'email',
  token: 'token',
  expiresAt: 'expires_at',
  resendAfter: 'resend_after_seconds',
}

/**
 * Invitations to join a unit, as a member answers them (invitations).
 *
 * - `GET /invitations/me` answers `{ invitations: [{ id, unit_uuid, unit_handle, unit_name,
 *   invited_by_account_id, created_at }] }`, those still waiting (the invitations waiting).
 * - `POST /unit/invitations/{id}/accept` and `…/decline`, with no body, answer the invitation, its
 *   `status` `accepted` or `declined` (the invitation, accepted · the claimed invitation, declined).
 *   One answered already is `409` (the invitation, accepted again); one that isn't the viewer's is
 *   `404`, `kind: 'invitation'` (an invitation that isn't theirs, accepted).
 * - An invitation sent to an address with no account is an offer, mailed with a `?offer=` link.
 *   `POST /offers/claim { token }`, signed in, answers counts, `{ invitations, grants, recipients }`,
 *   the invitations it leaves waiting for the viewer, whatever the viewer's own address (the offer,
 *   claimed by a member signed in with another address · the offer, claimed again). Claimed by
 *   another account, or with a token no offer has, it is `404`, `kind: 'offer'` (the offer, claimed
 *   by another account · an offer no one sent, claimed).
 */
export const INVITES = {
  mine: '/invitations/me',
  rows: 'invitations',
  accept: (id) => `/unit/invitations/${encodeURIComponent(id)}/accept`,
  decline: (id) => `/unit/invitations/${encodeURIComponent(id)}/decline`,
  claim: '/offers/claim',
  token: 'token',
}

/**
 * A unit's administration (unit-staff): its roles, its entry grants and its archive, each answering
 * only an administrator of the unit whose session is elevated; to anyone else, and before, the unit
 * is `404` (the course's roles, before they confirm who they are).
 *
 * - `GET /unit/{unit}/roles` answers `{ roles: [{ account, account_id, handle, role }] }` (the
 *   course's roles). `PUT` and `DELETE /unit/{unit}/roles/{account}/{role}` give and take back
 *   `content_reader`, `content_editor` or `unit_admin`, `204` (a content editor given at the course ·
 *   the editor's role, taken back); `unit_admin` to someone not placed in the unit is `409
 *   not_an_org_member` (the course's administration, given to someone with no second factor).
 * - `GET /unit/{unit}/entry-grants?model=` answers `{ entry_grants: [{ model, unit, holder,
 *   account_id?, permission, … }] }` (the course's entry grants on notes, given). `PUT
 *   …/entry-grants/accounts/{account}`, `…/teams/{id}` or `…/members`, `?model=`, `{ permission }`,
 *   answers the grant, and `DELETE` the same is `204` (notes at the course, given to the member to
 *   read · given to the course's members to edit · the member's grant, taken back).
 * - `PUT /unit/{unit}/archive` answers `{ archived: true, archived_at }`; `DELETE` answers `{
 *   archived: false }` (the course archived · the course restored). In an archived unit a write is
 *   `409 unit_archived`, `unit` naming it, and the unit leaves `GET /unit/mine` (the note, written
 *   in the archived course · the units, the course archived).
 */
export const UNIT_ADMIN = {
  roles: (unit) => `/unit/${encodeURIComponent(unit)}/roles`,
  rolesList: 'roles',
  role: (unit, account, role) => `/unit/${encodeURIComponent(unit)}/roles/${encodeURIComponent(account)}/${encodeURIComponent(role)}`,
  entryGrants: (unit) => `/unit/${encodeURIComponent(unit)}/entry-grants`,
  grantsList: 'entry_grants',
  entryGrantTo: (unit, to) => {
    const at = `/unit/${encodeURIComponent(unit)}/entry-grants`
    if (to.account != null) return `${at}/accounts/${encodeURIComponent(to.account)}`
    if (to.team != null) return `${at}/teams/${encodeURIComponent(to.team)}`
    return `${at}/members`
  },
  permission: 'permission',
  archive: (unit) => `/unit/${encodeURIComponent(unit)}/archive`,
  archived: 'archived',
  archivedAt: 'archived_at',
}
