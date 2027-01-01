# @uniweb/sdk

The Solution Development Kit: what a Uniweb foundation uses to build a site's web app on its
Application Engine, the site's `backend` service.

With an engine, a site's members sign in, keep entries of their own and share them, read their
inbox, and work with the site's agent. Your foundation builds every screen they use with this package and the site's
`blueprint.yml`. It names types, entries and people; it writes no routes, tokens or fetch code, and
handles no cookies. On a site without an engine the package does nothing, so the same foundation
serves a site that has one and a site that doesn't.

```jsx
import { SignedIn, SignedOut, useEntities } from '@uniweb/sdk'

export default function MyCourses() {
  const { status, entities } = useEntities({ schema: '@/course', scope: 'mine' })
  return (
    <>
      <SignedOut><a href="/sign-in">Sign in to see your courses</a></SignedOut>
      <SignedIn>
        {status === 'ready' && entities.map((row) => <p key={row.uuid}>{row.brief.title}</p>)}
      </SignedIn>
    </>
  )
}
```

---

## Setting up

Add the package to your foundation, as you add `@uniweb/kit`. It is bundled into the foundation
and tree-shaken to what you import; React comes from the site's runtime.

```bash
pnpm add @uniweb/sdk
```

The site asks for its engine in `site.yml`, and says how the engine starts in `blueprint.yml`: who
may sign up, its teams, and who adds and reads entries of each type.

```yaml
# site/site.yml
services:
  backend: true
```

Name your foundation's own types `@/x`, as everywhere else in a foundation: `@/course`. Your
foundation's build names them in full, in its scope, so the engine knows them. Name any other type
in full, such as `@std/article`.

---

## What a hook answers

Every hook answers a `status`, from one set of words:

| | answers |
|---|---|
| a read | `loading`, `ready`, `absent`, `forbidden`, `none` or `error` |
| an action | `idle`, `working`, `done` or `error` |
| the session | `loading`, then `anonymous` or `authenticated` |

`absent` is one answer for nothing there and nothing this viewer may read, on purpose: draw your
sign-up or your "not yours" screen on it, and never say "deleted". A read answers `absent` too for a
visitor who isn't signed in and on a site with no engine, and asks nothing. `none` is a store on a
site that sells nothing.

An engine that can't be reached leaves the session `anonymous`, with `error` beside it (`kind:
'unavailable'`), and `refresh()` asks again. Reads answer `absent` then, as for any visitor, so look at
`useSession().error` before you draw a sign-in form: it would fail the same way.

The page a visit lands on is prerendered with its signed-in parts `loading`, and the browser asks
once the page is live. A site is a single-page app: what a member reads is kept for the rest of the
visit, shared by every component that shows it, and read again after a write changes it. A read
that is read again shows its last answer meanwhile, with `refreshing: true`.

Lists change as other people act, so a component that comes to show one reads it again, unless it was
read in the last few seconds: a type's entries (`useEntities`, `useEntityQuery` and `useItemQuery`),
who holds an entry, what was done and what was paid. One entry, `useEntity`, is kept as it was read,
and its `refresh()` reads it again.

---

## Errors

Every failure is a `UniwebError`. Branch on its `kind`, and on its `reason` where the engine names
one; `detail` is prose for developers and changes.

| kind | means |
|---|---|
| `auth` | no one is signed in, or the session ended, or the credentials were refused |
| `absent` | nothing here for this viewer |
| `forbidden` | the viewer may see it, not do this to it |
| `invalid` | the request doesn't fit: content the type refuses, a wrong code, a password too short |
| `conflict` | someone changed the item since this viewer was shown it; nothing was written |
| `rule` | the write breaks a rule of the type, such as a second item where one is allowed |
| `rate-limited` | too many requests, such as codes mailed to one address; `extensions` says when to try again |
| `unavailable` | the engine couldn't be reached, or failed |
| `full` | the engine's storage is full: a new entry, item or upload is refused, while reading, editing and deleting still work |
| `spent` | what may be spent this month is spent, such as the agent's credits: `reason` names it, and `extensions` say whose month and how much of it |
| `too-large` | the request is larger than the engine takes: send less at a time, such as fewer or smaller files |
| `disabled` | the site has no engine |
| `step-up` | a change to how the viewer signs in, such as a second factor, asked long after they signed in: they confirm who they are (`useElevation`), and the change is asked again. `extensions.has_password` and `email_code` say how they can confirm |
| `csrf` | a write went without the header the SDK always sends: a defect, never a state to draw |
| `unknown` | none of the above |

```js
import { ACCOUNT_REASON } from '@uniweb/sdk'

try {
  await signIn({ username, password })
} catch (error) {
  if (error.reason === ACCOUNT_REASON.emailNotVerified) return showResend()
  if (error.kind === 'auth') return showWrongPassword()
  throw error
}
```

`ACCOUNT_REASON`, `ACCESS_REASON`, `STORE_REASON`, `COUPON_REASON` and `AGENT_REASON` name the
reasons a page words for a person: signing in, giving access to an entry, the store, why a coupon
code can't apply, and the site's agent. The engine may name others, so word a fallback.

---

## Signing in

```jsx
import { useSession, useSignIn, useSignUp, useEmailSignIn, usePasswordReset, useSignInOptions } from '@uniweb/sdk'

const { status, viewer, signOut } = useSession()   // viewer.account: { uuid, handle, email, … }
const { options } = useSignInOptions()              // how the site's owner lets visitors sign in
const { signIn, status: signing, error } = useSignIn()
await signIn({ username, password })                // a username, a handle or an address
```

`useSignInOptions` says what to draw, as the engine answers it: `signup`, `'open'` or
`'invite_only'`; `email_sign_in`, whether the site signs in by an emailed code; the `providers` it
signs in through; `password.min_length`; and `email_code.length`. `password` and `email_code` are
there only while those ways are offered. It is the same for every visitor, and is read before
anyone signs in.

- **Signing up:** `useSignUp().signUp({ email, password })`. The engine mails a link to confirm the
  address, and the account signs in once it is confirmed. It answers the same for an address
  already taken, so it never says who has an account. A password too short is `invalid`, with
  `reason: 'password_too_short'` and `extensions.min_length`. A sign-up may also choose a
  `username`, which the member then signs in by, and give a `displayName`, the person's name (1 to
  100 characters). A username another account holds is refused `rule`, with `reason:
  'username_taken'`.
- **By an emailed code:** `requestCode({ email })`, then `confirmCode(code)`, from
  `useEmailSignIn`. A wrong code is `invalid`, with `reason: 'email_code_wrong'` and
  `extensions.tries_left`.
- **Through a provider:** `useSignIn().withProvider(id)`, for each of `options.providers`, such
  as `google` or `microsoft`. The browser goes to the provider's sign-in and comes back to the page
  it left, or to `returnTo`. There, `returned` says how it went: `signed-in`, which the session
  then shows; `link`, where an account here already has the address the provider vouched for, and
  signs in by its password or an emailed code; or `error`, with a `reason` such as
  `oauth_provider_refused` when the person turned the provider down. `signInReturnPath()` reads a
  sign-in page's `?next=`, a path on your site only.
- **A second factor:** for an account with one, `signIn` and `confirmCode` answer `challenge: {
  kind: 'totp' }` and no session yet. Ask for the code the person's authenticator app shows, and
  finish with `completeChallenge(code)`, which the hooks hold too. A wrong code ends the attempt,
  and the hooks drop `challenge`, so the person signs in again.
- **A password reset:** `usePasswordReset()`: `request({ email })` mails a link, and
  `confirm({ token, password })` sets the new one. An account with a second factor gives its
  authenticator's `code` beside the password; a reset without the right one is refused with
  `reason: 'two_factor_code_invalid'` and spends the link, so the person asks for another.
- **The member's own name:** `useSession().setName(name)`, for a step after signing up or a "my
  account" screen.
- **What to call someone:** `nameOf(viewer)` for the member signed in, and `nameOf(person)` for anyone
  a row names, such as an entry's `owner` or someone who holds one. It is the name they gave, else
  their handle, and never their `username`, which is what they sign in by. It is empty once an account
  is gone, so have a word for that: `nameOf(holder) || t.formerMember`.
- **The Admin link:** `useSession().adminHref` is where a viewer the site's administration admits,
  such as its owner, goes to administer it, and `null` for everyone else. Draw it as a link; the
  engine signs them in there.

The links the engine mails land on your site's root, the token in one parameter. `useMailedLink`
finishes what each came to do, on the page it lands on. It confirms an address at once. A sign-in
from the link beside a code waits for the person's click, `confirm()`, since whatever opens a link
first, a mail scanner's prefetch included, would spend it; so does a visitor's request, and a reset
waits for the new password, `confirm(password)`, and its code for an account with a second factor,
`confirm(password, { code })`. Then it takes the token off the page's address. `dismiss()` leaves a
link unfinished: its token leaves the address, and `step` is `null`.

`from` is the page the person asked for the link on, its route with its query, so your site can take
them back to it. The link itself carries only its token, so the page is kept in the browser they asked
in, for an hour: `from` is `null` when they open the link in another one, or later. A header that sends
people on to the page that finishes the link reads both from the address, with no request:
`readMailedLink()` answers `{ step, token, from }`, or `null`.

```jsx
function Welcome() {
  const link = useMailedLink()
  if (link.step === 'verify' && link.status === 'done') return <p>Your address is confirmed. Sign in to start.</p>
  if (link.step === 'signin') return <button onClick={() => link.confirm()}>Sign in</button>
  if (link.step === 'reset') return <NewPassword onSubmit={(password) => link.confirm(password)} />
  return null
}
```

A sign-in and a sign-up are reported to the site's own tracking, where it counts them, as the
event's name alone.

---

## Entries

An entry is what a member makes of one of your types: a course, an order, a conversation. Its
content is items, each in a section of its type, and its brief is the summary a list shows.

```jsx
const { entities, hasMore } = useEntities({ schema: '@/course', limit: 20 })
const { status, entity } = useEntity({ schema: '@/course', uuid })
const lessons = entity?.hydrated.items.filter((item) => item.section === 'lessons')
```

- **A list** holds each entry's row as the engine lists it, with no items: its `uuid`, its `brief`,
  `via` (why the viewer may read it: `owner` for their own, `grant` for one shared with them),
  `can`, what they may do with it, and `disabled`, `true` for a [draft](#drafts). Lists come newest
  first, a page at a time: the engine counts no total while paging, so `hasMore` says the page came
  back full, and `offset` reads the next.
  `all: true` reads the whole list in one answer. `scope: 'mine'` lists the viewer's own.
- **A search:** `words` keeps the entries one field of whose brief holds them: together and in
  their order, case and accents aside, in the page's language. A search keeps the list's
  scope, order and pages. Each new search is read afresh, so a page that searches as the member
  types passes the words once they pause: `useEntities({ schema: '@/course', words: query })`.
- **An entry** comes with its items, each `{ id, section, data, … }`. `section` is its section's
  name, or a nested one's path (`steps/notes`), which is the name a write takes.
- **Through an entry the viewer holds:** `useEntity({ schema: '@/lesson', uuid, via: course })`
  reads a lesson through the course a buyer holds, along a reference the course's type marks
  `sold_with`. Without `via`, such an entry is `absent` to them.
- **A reference to another entry** reads `{ model, entity, brief }`: the entry named, and its brief
  to draw it by.
- **Its type's definition**, `useDefinition({ schema })`, gives the sections, their fields and the
  rules the engine applies to every write, as a form reads them, its labels in the page's language
  where the type translates them. A field that takes one of a set gives it in `enum`, each a value,
  or `{ value, label }` where the type labels its choices.

### Questions

A list shows a type's entries newest first. A question chooses them by what they hold, in the
language of a site's queries, over the entries the viewer may read, and answers records:

```jsx
const { status, records, next, more } = useEntityQuery({
  schema: '@/course', where: { level: 'beginner', $disabled: false }, sort: 'title', limit: 20,
})
const { records: short } = useItemQuery({ schema: '@/course', section: 'lessons', where: { minutes: { lte: 30 } } })
```

- **A record** is an entry's brief: its fields bare, with `$uuid`, `$person` (the account whose
  entry it is) and `$disabled`, `true` for a [draft](#drafts). `whole: true` reads each entry whole,
  every section under its own name. A type with no brief always answers whole, and the answer's
  `whole` says so.
- **Items across the entries:** `useItemQuery` answers one section's items across every entry the
  viewer may read, the lessons of all their courses, each with `$entity`, the entry it is in.
  `section` is the section's path in the entry, `lessons` or `syllabus.lessons`. With `whole: true`
  each item brings the sections beneath it, and a section whose items nest answers its top level,
  each item with those beneath it under `$children`.
- **`where` and `sort`** are a site query's: `{ price: { lte: 20 } }`, `{ or: [...] }`,
  `'date desc'`. A choice is tested by its item's uuid, `{ 'level.item': uuid }`, and a reference by
  its entry's, `{ 'teacher.entity': uuid }`. Drafts are among the entries, and `$disabled: false`
  leaves them out.
- **Pages:** 50 records at a time unless `limit` says otherwise, and `more()` reads the next page
  onto `records` while `next` isn't `null`. `all: true` reads every record in one answer.
- **Whose entries:** `people: { unit }` keeps those of the people placed in a unit or below it, and
  `people: { accounts }` those of the people named. A unit whose people the viewer may not list
  answers `absent`.
- **`note`** says why an answer looks wrong, such as `kind_mismatch`: a field compared with a value
  of a kind it never holds, `{ year: { gte: '2020' } }` on a number. Show its `detail`; never parse
  it.

A text is read in the page's language, then the site's others, then any it is held in. What a
question answers is the viewer's alone: a visitor who isn't signed in reads the site's public
queries, which the blueprint opens. Outside React, `queryEntities` and `queryItems` take the same
options, and `cursor`, a page's `next`, reads the page after.

### Making and writing

```js
import { createEntity, uuidv7 } from '@uniweb/sdk'

const uuid = uuidv7() // once, when the person starts adding the entry
await createEntity({
  schema: '@/course',
  uuid,
  items: [{ section: 'brief', data: { title: 'Intro to sailing' } }],
})
```

Give a new entry its uuid, made once when the person starts adding it, and pass the same uuid to
every create of it: a second click, or a retry after an answer that never came, then answers the
entry the first one made and makes no other. An item that others nest under is given a `uuid` of
its own, and each of them names it as its `parent`. A `unit`, from `useUnits`, places the entry in
one of the viewer's units instead of their home.

`useEntityWriter` writes one entry's items:

```js
const course = useEntityWriter({ schema: '@/course', uuid })
await course.create({ title: 'Knots' }, { section: 'lessons' })
await course.create({ title: 'Welcome' }, { section: 'lessons', position: 'first' })
await course.update(lesson.id, { ...lesson.data, title: 'Knots and hitches' })
await course.move(lesson.id, { after: other.id })
await course.remove(lesson.id)
```

A new item lands last unless its `position` says `'first'` or `{ after: <item id> }`, as a move's
does. Several changes go in one write with `writeItems({ schema, uuid, ops })`, taken all or nothing.
Each write is guarded by the version of the item the viewer was shown: if someone changed it since,
nothing is written and the error's `kind` is `conflict`. Then the next write of that item is guarded
by its current version; whether to write again, over their change, is yours to decide, which usually
means telling the person. A write the type's rules refuse is `rule` or `invalid`, never `conflict`.

`deleteEntity({ uuid, schema })` deletes an entry and its items. From then on it reads as `absent`.
A delete never waits for what points at the entry: another entry's reference to it then reads
without its brief, as the bare uuid for a field of one type, so draw a reference only where it reads
with its `brief`.

### Drafts

A member keeps an entry of theirs off the site's public pages by making it a draft:

```js
await course.setDraft(true)   // the writer's entry; setDraft(false) makes it no longer a draft
await setEntityDraft({ schema: '@/course', uuid, draft: true })
```

A draft is left out of every public query, so a visitor who isn't signed in never reads it,
whatever the blueprint opens of its type. It is otherwise an entry like any other: whoever may read
it lists and reads it, its row and its read saying `disabled: true`, and another entry's reference
to it still reads with its brief. One switch covers every type, so a type needs no field of its own
to say who may see an entry: what members may read is the engine's access, and what visitors may
read is the blueprint's public queries, less the drafts. Whoever may delete an entry may make it a
draft, or no longer one: its owner, or someone given `admin` on it. Someone it is shared with to
edit is refused with `forbidden`, so draw the switch where `mayDo(entry, 'draft')` says `now`.

### Translated fields

A field your type translates holds a value for each language. A read answers it in the page's
language, or in another of the site's languages where the item lacks the page's. To write one
language, give the update its language: the item's other languages are kept, and so is a field you
leave out.

```js
await course.update(lesson.id, { title: 'Nœuds' }, { language: 'fr' })
```

To edit every language, read with `languages: 'all'`, and use `inLanguage`, `withLanguage` and
`languagesOf` on each field. On a site with more than one language, an update without `language`
that gives a translated field one value is refused, for an item read in the page's language, since
that value would become every language's.

### A form for an entry

`useEntityForm` makes a member's form for an entry from its type: a fieldset for each single
section at the top of the type, a control for each field, each starting from what the entry holds,
a translated field in the page's language. It is an `@std/form` definition, so the site draws it
with its own form components, as it draws every other form: a field that takes one of a set offers
its choices in `enum`, each `{ value, label }`, and a file field says in `accept` what it takes.

```jsx
const { status, form, save, errors } = useEntityForm({ schema: '@/course', uuid })
const { controls, values, setValue } = useFormValues(form) // kit's, as for any form of the site
<Form controls={controls} values={values} onChange={setValue} errors={errors} onSubmit={() => save(values)} />
```

Without a `uuid`, `save` makes a new entry, once, however often it is saved; with one, it writes the
entry's items. It checks what each field declares first (`checkEntityForm`, also for drawing an
error as the member types), uploads the files the member picked, and puts the engine's own refusal
of a field beside that field in `errors`, keyed `section.field` and holding the engine's `rule`
(`required`, `format`, `one_of`, …). `formOfType` and `checkEntityForm` make the form and check it
outside React.

### Files

```jsx
const { upload, status } = useUpload({ entity: uuid })

async function picked(event) {
  const [picture] = await upload(event.target.files)
  await course.update(brief.id, { ...brief.data, image: picture.url })
}

<input type="file" onChange={picked} />
```

`uploadFiles(files, { entity })` does the same outside React. Each file is prepared first: a
picture becomes a WebP when that makes it at least 10% smaller or turns it upright, and a file kept
in its own format loses its location and camera data. Where the browser's canvas makes no WebP, a
JPEG stands in for a JPEG, HEIC or TIFF with no transparency, and any other picture is kept. What comes back, one per file, is what an
entry stores: `url`, the address the file is served from, with `assetId` and `assetExt`. `entity`
names the entry the files are for, which the member must be able to edit. `keepFormat: true` keeps
pictures in their format, for other software that fetches them by their address.

A file that went up other than as the rule would make it carries a `note` (`UPLOAD_NOTE`):
`unconverted` for a TIFF or HEIC this browser couldn't convert, which a page's picture needs
exported as a JPEG, and `unreduced` for a video outside the rule, since a browser encodes no video.
A video's result also carries `video`: its `codec`, `width`, `height`, `seconds` and `bitsPerSecond`,
and `outside`, which of `codec`, `size` and `bitrate` are outside the rule.

`@uniweb/sdk/media` gives the preparation alone, with no engine and no React, for a page that sends
files its own way: `prepareUpload(file, { keepFormat })` answers with the `file` to send and the
`name` and `type` to send it as, and `formatOf(file)` says what a file's bytes are (`'jpeg'`,
`'heic'`, `'mp4'`… or `null`), whatever its name says.

### A field's choices

A field that takes its value from a list, such as a country, offers that list's items:

```jsx
const { items, hasMore } = useChoices({ schema: '@/cv', field: 'country', q: typed, searchIn: 'name' })
// items[i].uuid is the value the field stores; items[i].data the item, in the page's language

// a dependent list: the provinces of the country chosen above, nothing until one is
const provinces = useChoices(country ? { schema: '@/cv', field: 'province', parent: country } : null)
```

A dependent list is a list nested in another in the type that holds the choices, as each
country's provinces (`options: '@/lists/countries/provinces'`). `parent` is the item chosen in the
field it depends on, and only the items under it are read.

---

## Rich text

`@uniweb/sdk/rich-text` is an editor for what a member writes, over TipTap, whose document is the
rich text a Uniweb site stores everywhere: what a member writes reads like a page's own text.

```jsx
import { useRichTextEditor, RichTextContent } from '@uniweb/sdk/rich-text'

const editor = useRichTextEditor({ value: item.data.body, onChange: (doc) => setBody(doc) })
<Toolbar editor={editor} /> // yours: editor.chain().focus().toggleBold().run()
<RichTextContent editor={editor} className="prose" />
```

TipTap is an optional peer: a foundation that imports this entry installs `@tiptap/core`,
`@tiptap/pm`, `@tiptap/react` and `@tiptap/starter-kit` (3.x), and one that doesn't loads none of
it. Put your editor in a file of its own and load it with kit's `onDemand`, so public pages carry
none of it. What the editor doesn't edit, such as an image or a table, it keeps as it was.
`richTextLength(doc)` counts what a field's `max_length` is checked by, the characters a reader sees,
for a counter that says what a save will; `isEmptyRichText(doc)` tells an empty text. The toolbar and
its words are yours.

---

## Selling

A site whose engine has a store sells entries to its members: a course, a membership, a download.
A purchase lets the buyer read the entry the offering sells. The site's owner sets the store, its
prices, its coupon codes and its payment account in the Solution Owner Console.

```jsx
function Offer({ offering }) {
  const { stateOf, buy, working } = useStore()
  const { check, coupon, applied } = useCoupon()
  const state = stateOf(offering) // 'buy', 'take', 'owned', 'change', 'holds-another', 'not-eligible' or 'not-ready'
  if (state === 'owned') return <a href={`/courses/${offering.entry.uuid}`}>Open</a>
  return <button disabled={working} onClick={() => buy(offering, { coupon: applied })}>{state === 'take' ? 'Get it free' : 'Buy'}</button>
}
```

- **The store,** `useStore()`, lists the `offerings`, each as the engine lists it, with `owned` and
  `can_buy` for the viewer. Its `status` is `none` on a site that sells nothing. `useStore({ entity
  })` keeps the offerings that sell one entry: an entry's page asks "is this for sale, and do I hold
  it?".
- **A price,** `formatMoney(offering.price, offering.currency)`, is written in the page's language:
  "$49", "$49.50", "49 €". The engine holds every amount in the currency's smallest unit, a cent or a
  yen, and this knows how many of them each currency's unit has, where a browser's own answer differs
  for some. It takes `Intl.NumberFormat`'s options: `{ currencyDisplay: 'symbol' }` tells a Canadian
  dollar from a US one, "CA$49". "/ year" is your words.
- **Buying,** `buy(offering, options)`, holds a free offering at once, and sends the buyer to pay for
  a priced one. They come back to the page they bought from, or to `successUrl` or `cancelUrl`.
  What they paid for can land a moment after they come back, as the payment reaches the engine, so
  that page reads the store again until the offering says `owned`. A checkout of an offering the
  buyer holds is refused, with `reason: 'already_owned'`.
- **Paying in the page,** `buy(offering, { inPage: true })`, opens the payment provider's form in
  the page instead, and nothing navigates. `useStore()`'s `payment` is that form until it is paid
  or cancelled: mount it in a frame of your own, `<div ref={payment.mount} />`, and close it with
  `payment.cancel()`. `payment.quote` is what it will charge, a code's discount taken off, and the
  form speaks the page's language, or `locale`. Once it is paid, the store is read until the
  offering says `owned`, and `settling` names the offering meanwhile. The provider's script loads
  from the provider the first time a form mounts. An engine with no payment account, as one that
  simulates payments on a developer's machine, answers a page to pay on instead, and the buyer is
  sent there as without `inPage`.
- **Changing plans.** Where the blueprint names a type in `store.one_of`, a member holds one
  offering of it at a time, such as one membership level. Another of the set then reads `'change'`:
  `change(offering)` switches their subscription to it when its period ends, on
  `offering.change.effective_at`, and they keep what they hold until then. `undoChange(subscription)`
  takes the switch back, and so does `useEntitlements()`'s `undoChange(id)`, where a subscription
  waiting on a change carries `change: { offering, effective_at }`. One they can't switch to, such
  as a level they hold as a gift, reads `'holds-another'`, and a checkout of either is refused with
  `reason: 'holds_another'`.

```jsx
const { buy, payment, settling } = useStore()
<button onClick={() => buy(offering, { coupon: applied, inPage: true })}>Buy</button>
{payment && (
  <Overlay onClose={payment.cancel}>
    <div ref={payment.mount} />
  </Overlay>
)}
```

- **A coupon code,** `useCoupon().check(code)`, is previewed with the rules the checkout applies:
  what a valid one takes off, or the `reason` one can't apply (`not_found`, `inactive`,
  `not_yet_valid`, `not_allowlisted`, `per_user_limit`, …). `couponReason(coupon, offering)` adds
  `wrong_currency`, for an amount off in another currency than the offering's. A checkout applies
  the rules again: a code that can't apply is refused `invalid`, with `reason:
  'coupon_not_applicable'` and `extensions.cause`.
- **What the viewer holds,** `useEntitlements()`, lists each entry they may read, with how they came
  to hold it (`sources`: `purchase`, `subscription`, `comp`). An entry held by subscription carries
  its `subscriptions`; `cancel(id)` ends one when the period paid for ends, and `resume(id)` takes
  that back while the period runs.

---

## Who holds an entry

To hold an entry is to be able to read it, having bought it or been given it: a course's learners, a
club's members. Whoever administers the entry reads who holds it, gives it to people and writes to
them.

```jsx
const { status, holders, counts, give, end } = useHolders({ schema: '@/course', uuid, all: true })
if (status !== 'ready') return null
return (
  <>
    <h2>{counts.active} learners</h2>
    {holders.map((h) => (
      <p key={h.account?.uuid}>
        {nameOf(h)}
        {h.sources.includes('comp') && <button onClick={() => end(h)}>End</button>}
      </p>
    ))}
    <GiveForm onGive={(who, until) => give(who, { until })} />
  </>
)
```

- **Each holder** is as the engine lists them: their `account` and `email`, how they came to hold it
  (`sources`: `purchase`, `subscription`, or `comp`, a gift), `since` when, and `ends_at` where it
  ends by itself. `counts` says how many hold it, `active`, and for how many of them it ends, `dated`.
- **They come a page at a time,** oldest account first, and `more()` reads the next page while `next`
  says there is one. `all: true` reads every page.
- **Whoever has stopped holding it** is listed too with `endedSince`, a day: their `sources` is empty,
  and `ended_at` says when it ended.
- **Several entries are read together** with `entries` in place of `uuid`: a club's levels, an
  instructor's courses. Each holder's `entry` says which they hold, and `entries` says each one's own
  `status` and `counts`.
- **Giving it,** `give(to, { until })`. `to` is what someone typed, a handle or an address, or any row
  that carries the person's account. `until` is the last day they hold it, and without one it is
  theirs for good. Given again, it ends when you say now, so one given for good and then until a day
  ends that day: a page that brings in a list of people leaves out a holder with no `ends_at`.
  `end(holder)` ends what they were given, and what they bought stays theirs. The engine mails nobody
  about a gift: tell them yourself.
- **Given to an address nobody has signed up with,** it waits as an offer, and whoever signs up with
  the address holds the entry from then. `useGiftOffers({ schema, uuid })` lists those waiting, and
  its `withdraw(offer)` takes one back.
- **Writing to them,** `messageHolders({ entries, subject, body })`, reaches everyone who holds one of
  the entries, once each, in their inbox and by email. `accounts` narrows it to some of them, by their
  rows. The answer's `recipients` says how many it reached.
- **It is `forbidden`** to a buyer, who reads the entry and doesn't administer it, and to a member
  whose team administers its type, until they confirm who they are.
- `listHolders`, `giveGift`, `endGift`, `listGiftOffers` and `withdrawGiftOffer` are the same steps
  outside React.

---

## What was done, and what was paid

```jsx
const { available } = useElevation()
const { status, changes, next, more } = useChanges({ schema: '@/level', since: '2027-01-01' })
if (status === 'forbidden') return available ? <ConfirmItIsYou /> : null
return changes.map((c) => (
  <p key={`${c.at} ${c.act} ${c.entry.uuid}`}>
    {nameOf(c.actor)} {words[c.act] ?? c.act} {c.entry.title}
  </p>
))
```

- **Who changed what,** `useChanges(options)`, is for whoever administers a type: its entries
  `created`, `edited`, `deleted`, made drafts (`disabled`) and shown again (`enabled`), and those given
  to someone (`gift.given`, `gift.ended`). Each says who did it (`actor`), when (`at`), to which
  `entry`, by its title then, so a deleted one still reads, and for a gift, whose it is (`subject`).
  The acts grow: word those you know, and have a sentence for the rest. `uuid` keeps one entry's.
- **The payments the store took,** `usePayments(options)`, are for the site's owner, and for the team
  the blueprint gives a type's payments to (`payments: [treasurer]` in its `access`). Each has its
  `kind` (`purchase`, or `first` and `renewal` for a subscription), `paid_at`, the `amount` in the
  currency's smallest unit, the `currency`, the `person` and the `records` it paid for, and a `refund`
  where some was given back. `formatMoney(payment.amount, payment.currency)` writes it.
- **Both** take `schema` for one type's, or none for every type the viewer may read, and `since` and
  `until`, the first day and the last. They come newest first, a page at a time (`more()` while
  `next`), or whole with `all: true`.
- **Both are `forbidden` until the viewer confirms who they are,** and read by themselves once they do.
  Offer that where `useElevation()` says `available`. Confirmed, someone who may read none of it reads
  an empty list.
- `listChanges` and `listPayments` are the same reads outside React.

---

## Integrations

A site's owner connects it to other systems in the Solution Owner Console. Most integrations run
on their own, when something happens: a feed a vendor fetches, a message sent when an entry is
made. A few are a person's to run by hand, and those are what a page offers: a vendor's file to
import, entries to export to a file, an entry to send now. Every signed-in member is offered each of
these the owner switched on, and a run acts as the member: an import adds only entries of a type
they may add, and an export or a send reads only what they may read. Which button to show is yours
to decide, with `useMayCreate` for an import's type.

```jsx
const { integrations } = useIntegrations()
const importer = integrations.find((i) => i.direction === 'import')
const { run, preview, apply } = useImport(importer)

<input type="file" accept={`.${importer.extension}`} onChange={(e) => preview(e.target.files[0])} />
{run?.status === 'previewed' && <Changes counts={run.changeset.counts} onApply={() => apply()} />}
```

- **An import is previewed first, and the preview writes nothing.** Its run's `changeset` says
  what applying would do, entry by entry: `new`, `changed`, `unchanged`, `invalid`, `refused`, or
  `missing` for one a previous file brought and this one lacks. `apply({ withdraw })` applies it.
  Nothing missing is removed on its own: `withdraw` names the missing entries to take out of every
  listing (never deleted), and `delete` the missing items to delete.
- **An export** is a file to save: `exportFile({ integration, entities })` answers it with its
  media type and the name the engine gives it.
- **A send** mails one entry now, or posts it to the system the integration posts to:
  `useSendEntry(integration).send(entry.uuid)` answers how many messages it queued. Where it goes
  is the integration's, set by the owner. An integration that emails an address other than the
  owner's asks the address first, and until its holder accepts, a send is refused, `kind: 'rule'`.
- **The holder of an address accepts its mail on your site.** The offer mailed to the address
  links to the site, where `useMailedLink()` claims it once they sign in (step `offer`), and
  `useRecipients()` lists the addresses they control, each with `accept(id)` and `unsubscribe(id)`.
- **A role narrows who runs one**, where the owner names it (`requires_role`, such as
  `content_editor`). Each integration listed says whether the member runs it now, and once they
  confirm who they are: `mayDo(integration, 'run')` answers `now`, `once-elevated` or `no`. One
  they could run neither way isn't listed, and a run without the role is refused `forbidden`, with
  `reason: 'role_required'` and the role in `extensions.role`.
- **A mapping your foundation installs** is found by its name, as its file in `src/mappings/` is
  named, and imported through as an integration is: `useMapping('@/course-import')`, then
  `useImport(mapping)`. Whoever may create every type it writes may run it, though no integration
  lists it; to anyone else it reads `absent`. A mapping of several linked types previews and
  applies whole, its `changeset.parts` as the engine sends them.
- `previewImport`, `readImport`, `applyImport`, `sendEntry`, `listIntegrations`, `readMapping`,
  `listRecipients`, `acceptRecipient` and `unsubscribeRecipient` are the same steps outside React.

---

## A visitor's request

A visitor with no account can send an entry of one of your types: an enquiry, a request for a
quote, a booking. Your type opens the fields a visitor fills, each marked `visitor_fills: true` in
its data schema, and a type that marks none takes no requests. The engine mails the address a link,
and the entry is made once the visitor confirms it. The site owns it, for its staff to read.

```jsx
const { send, status } = useVisitorRequest({ schema: '@/enquiry' })
await send({ data: { brief: { name, message } }, email })
// status 'done': ask them to check their email
```

On the page the link lands on, `useMailedLink()` answers `step: 'request'`: show a Confirm button
that calls `confirm()`. A link that is only fetched, as a mail scanner does, confirms nothing.

The site's host guards the address a request goes to with a puzzle the browser solves before
sending, as it does a contact form, and the SDK solves it. A site whose host guards no forms takes no
requests, `disabled`. The refusals say why, in `reason`: `visitor_request_invalid` for a field the
type keeps for its staff (`extensions.section` and `extensions.field`), `visitor_request_closed`
for a type that takes none, `visitor_request_throttled` for an address that sent one just now
(`extensions.retry_after_seconds`), and `visitor_request_link_invalid` for a link used or expired.
`sendVisitorRequest` and `confirmVisitorRequest` are the same steps outside React.

---

## Feedback

```js
const { send, status } = useFeedback()
await send({ message, kind: 'idea', rating: 4 })
```

What a member writes goes to the people who run the site's engine, who read it in its
administration. `kind` is `general`, `idea` or `problem`, and `page` the page it is about, this one
unless named.

---

## Confirming who you are

On a site's engine, a member's session reads everything their teams reach, and changes nothing
through them until they confirm who they are, for a while. Their own entries they edit, delete and
share as always. A team the blueprint gives `edit` over every entry of a type reads them until then.

Ask them where they act, and do what they asked for once they have confirmed:

```jsx
const { run, asking, cancel, ways, elevate, requestCode, elevateWithCode } = useElevation()
return (
  <>
    <button onClick={() => run(() => give(member), 'Give the membership')}>Give the membership</button>
    {asking && (
      <Dialog title={`Confirm it's you: ${asking}`} onClose={cancel}>
        {ways.password
          ? <PasswordForm onSubmit={(password) => elevate({ password })} />
          : <CodeForm onAsk={requestCode} onCode={(code) => elevateWithCode({ code })} />}
      </Dialog>
    )}
  </>
)
```

- **`run(work, about)`** does `work` at once for someone who needn't confirm, or already has. Otherwise
  it keeps it, and does it when they confirm. It answers what `work` answers and throws what it throws,
  and `undefined` if they never confirm. It asks whoever holds a role, whatever `work` is, so for an
  entry that may be their own ask `mayDo`, below, first: `mayDo(entry, 'delete') === 'now' ? remove() :
  run(remove, 'Delete the course')`.
- **`asking`** is what is kept: the `about` it was given, `true` with none, and `false` while nothing
  is. The dialog and its words are yours. One dialog serves a whole page: keep `useElevation()` at its
  top, and hand `run` to the screens.
- **`cancel()`** lets it go undone, for a dialog that is closed. Asking for something else, signing out
  and leaving the screen do too.
- **A sensitive change to their own account,** such as adding a second factor, the engine refuses to
  someone who signed in a while ago, with an error of kind `step-up`. `run` asks them then, and makes
  the change again.

To ask before a screen is shown, as before a long form, draw the confirmation while `available &&
!elevated`, or while `mayDo(entry, 'edit')`, below, says `once-elevated`.

An account with a second factor confirms with its code too: `elevate({ password, code })`. One that
signs in through a provider and has no password confirms there: `withProvider('google')` goes to
the provider and comes back to the page confirmed, or with an `error` whose `reason` is
`oauth_step_up_not_linked` when the identity the provider vouched for isn't the account's. What `run`
kept is lost with the page they left, so they ask for it again, and it is done at once.
`available` says the account holds something beyond reading. A session asked for no confirmation
acts through its roles in full: `elevated` is true there, and `available` false. That is the
session the Solution Owner Console makes for a site's owner; on the site's own pages, the owner
confirms who they are, as every member does. `elevated` turns false by itself when
the confirmation ends, at `until`. After each change, every entry and list on the page is read
again, since what the viewer may do to each changed.

What the viewer may do, to draw a control by:

```js
mayDo(entry, 'edit')                                   // 'now', 'once-elevated', 'no', or null; also 'delete', 'share', 'draft'
const { types } = useMayCreate({ schemas: ['@/course'] }) // the same, for creating, by type: types['@/course']
```

A hint, never a guard: the action's own answer decides.

---

## Access to an entry

The engine calls each of these a grant: `read`, `edit` or `admin` on one entry, held by one person.
What your site calls it is yours: shared with, enrolled, course staff.

```jsx
const { status, owner, grants, pending, grant, revoke, leave } = useAccess({ schema: '@/course', uuid })
if (status !== 'ready') return null // 'forbidden': not this viewer's to give
await grant({ handle: 'ada' }, 'read')
await grant({ email: 'ada@example.com' }, 'read')
await grant(grants[0].account, 'edit')
await revoke(grants[0])
```

`grant` takes a person by their handle, by an address they have verified here, or by their
account id: a candidate from `listAccessCandidates`, or a grant's `account`. An organization's
entry goes only to its members, and what a member creates on a site's engine lands in its
organization. There an address no account has verified is refused,
`reason: 'email_reaches_no_account'` (`ACCESS_REASON.emailReachesNoAccount`), a member's they
haven't verified as well as one with no account, while their handle still reaches a member; and
someone outside the organization is refused by address or handle, `reason: 'not_an_org_member'`
(`ACCESS_REASON.notAnOrgMember`), with the organization they would have to join first in
`error.extensions.unit`. Given to an entry of no organization, an address no account holds is
mailed an offer instead: the answer's `outcome` is `offer`, not `grant`, and the offer waits in
`pending` until someone signed in claims it from its link (the `offer` step of `useMailedLink`) or
`revoke(offer)` withdraws it. An offer claimed since the page read it is refused
(`ACCESS_REASON.offerClaimed`): whoever claimed it is among `grants` now, and the page reads them
again. `leave()` gives up what the viewer was given; an owner has nothing to give up
(`ACCESS_REASON.ownerCannotLeave`).

---

## Invitations

A unit's administrator invites people to it: a course its students, an organization its staff.
`useInvitations()` lists what waits for the signed-in member, with `accept(id)` and `decline(id)`.
Draw it wherever a member lands, since an invitation sent to an account waits with no link to
follow. After an accept, everything the member has read is read again, since they are now placed
in the unit.

An invitation sent to an address with no account is an offer, mailed with a link. On the page it
lands on, `useMailedLink()` answers `step: 'offer'`: once someone is signed in, or has signed up,
it claims the offer for them, whatever their own address, and the invitation then waits in
`useInvitations()`. An offer holds whatever was sent to the address: an entry shared with it,
which they read at once, and an integration's mail, which waits in `useRecipients()`.
`claimOffer(token)` is the same step outside React; another account's offer, and a token no offer
has, are `absent`.

---

## A unit's administration

From the solution's own screens, a unit's administrator staffs it, decides who reads or edits a
type's entries there, and archives it when its use ends: a course at the end of its term. Each
answers only once the administrator confirms who they are (`useElevation`). Before, and to anyone
else, the unit reads as `absent`, and it reads again by itself once they confirm.

```jsx
const staff = useUnitStaff({ unit: course.unit })
staff.roles.map((r) => <Row key={r.account + r.role} who={r.handle} role={r.role} onRemove={() => staff.revoke(r)} />)
await staff.grant({ account: ta.uuid, role: 'content_editor' })

const lessons = useUnitEntryGrants({ unit: course.unit, schema: '@/lesson' })
await lessons.grant({ members: true }, 'read')
```

- **Roles** are `content_reader`, `content_editor` and `unit_admin`, given to an account by its
  uuid. A `unit_admin` goes only to someone placed in the unit who has a second factor: otherwise
  the refusal says which, `reason: 'not_an_org_member'` or `forbidden`.
- **Entry grants** give `read`, `edit` or `admin` on a type's entries at the unit, to `{ account }`,
  `{ team }` or `{ members: true }`.
- **Archiving** (`staff.archive()`, `staff.restore()`) takes the unit and every unit below it out of
  use: their content reads, a write in them is refused with `reason: 'unit_archived'`, and they
  leave the viewer's units until restored.

---

## The inbox

```jsx
function Bell() {
  const { unread } = useNotifications({ every: 60_000, list: false })
  return unread ? <span className="badge">{unread}</span> : null
}
```

A row is what the engine sent the member, as it sends it, such as `kind: 'entity_shared'` with
its `payload`. The kinds grow: draw those you know and pass over the rest. `markRead(id)`,
`dismiss(id)` and `markAllRead()` read the count and the rows again. A dismissed row leaves the
list. Nothing is pushed, so a badge reads its count on a cadence, `every`, while the page shows.
`more()` reads the next page while `next` says there is one, `loadingMore` while it is out and
`moreError` when it failed, as `useHolders` does.

---

## The site's agent

```jsx
import { useAgent } from '@uniweb/sdk'
import draftCourse from '../../tools/draft_course.js'

function Drafting() {
  const agent = useAgent({
    name: 'drafting',
    instructions: 'You help an instructor draft a course from their notes.',
    richText: true,
    tools: { draft_course: { ...draftCourse, run: (course) => showPreview(course) } },
  })
  if (agent.status !== 'ready') return null
  return <Chat turns={agent.turns} working={agent.working} onSend={agent.send} onStop={agent.stop} />
}
```

The agent is the site owner's. In the Solution Owner Console they turn it on with their own model
key, admit the members who may use it, choose which of your foundation's tools it offers, add
instructions of their own, and limit what it may spend each month, for the site and for each
member. `status` is `ready` for a member the owner admitted, `forbidden` for one they didn't, `none`
while the owner has it off, and `absent` with no one signed in or no engine: show the agent only
where it is `ready`. `agent` is what the engine says of it: `tools`, `model` and `credits`.

Your foundation declares each tool in a file of its own in `src/tools/`, named for the tool:
`{ label, description, input_schema }`, where the label and description are what the owner chooses
by, and the description and `input_schema` what the agent reads. The page gives each tool its `run`,
which does what the agent asks, in the page, as the member: the agent can do nothing the member
couldn't do on a screen. A `run` is given an input that fits the tool's `input_schema`: one that
doesn't is answered with its problems, and the agent sends it again. It checks what a schema can't
say as it would a form's. It answers with text, or any other value, sent as JSON, and throws to
refuse, the agent then told why. To refuse for problems the agent can correct, throw an error that
holds them as `problems`, one line each naming where it is: its turn shows them, and the agent is
told them after the message.

```js
throw Object.assign(new Error('Not drafted.'), { problems: ['modules[2].title: is required'] })
```

Its second argument holds:

- `signal`, which aborts when the member stops;
- `handles`, which names entries briefly for the conversation: `handles.of(uuid)` gives an entry's
  handle, its uuid's last 8 hex digits, and `handles.uuid(text)` the entry a handle names, or a uuid
  as it is;
- `files`, the files the member attached in the conversation, a `Map` from the name the agent knows
  each by to `{ name, kind, file }`, as their turn shows it;
- `confirm(held)`, which holds the tool's work until the member answers: its turn's `status` is
  `held`, and its `held` what the tool gave, until the page calls `agent.confirm(turn.id)` or
  `agent.cancel(turn.id)`. `confirm` answers whether the member confirmed, and `false` once they
  stop, or write instead;
- `title(text)`, which names the saved conversation by what the tool made, in place of the member's
  first words, as `renameConversation` does, and answers whether it did: never where the
  conversation isn't kept, and not where the write failed, which `saveError` says.
- `agent`, the name of the agent the conversation is with, `null` for `default`.

An `input_schema` may be a function, given `{ agent }`, asked once, when the conversation's first message fixes its
tools, for a schema made from what the page reads, such as a type's definition. Only the tools the
owner offers are sent.

A foundation may offer several agents, such as one for instructors and one for students, each the
owner admits, limits and instructs apart. Declare each in a file of its own in `src/agents/`, named
for the agent, with the tools it may use: `{ label, description, tools: ['explain_lesson'] }`. A
page names the agent it talks to, `useAgent({ agent: 'tutor', tools })`, and lists its saved
conversations with `useConversations({ agent: 'tutor' })`. A foundation with no `src/agents/` has
one agent, `default`, offering every tool, which a page that names none talks to.

`turns` is the conversation as the page draws it:

| kind | holds |
|---|---|
| `member` | `text`, and `files`, each `{ name, kind, file }`, its kind `picture`, `pdf` or `text`, and its name the one the agent knows it by |
| `agent` | `text`, in Markdown, and `streaming` while it comes; with `richText: true`, `richText`, the same words as stored rich text |
| `thinking` | `text`, the agent's thinking summarized, and `streaming`, with `showThinking: true` |
| `tool` | `id`, `name`, `input`, `status` and `answer`, what the agent was told: `writing` while the agent writes the input (`written` counts it), `asked`, `working`, `held` while it waits for the member to confirm what it holds (`held`), `done`, `error`, `stopped` when the member stopped it running, or `skipped`; `problems`, with `error`, the problems its input or its `run` was refused for, each a line naming where it is, else `null`; once the member answered a hold, `confirmed` |
| `note` | `note`, why the agent stopped other than by answering: `cut-off` at the reply's length, `interrupted` when the reply broke off, such as when the connection dropped, `rounds` at the message's limit of steps, `stopped` by the member, or `declined` by the model's provider, the reply left out with what it answered: the member's message, so they can say it otherwise, or after a tool, its results |

`send(text, { files })` sends the member's words, with pictures, PDFs and texts, read by their
bytes: a picture larger than 1024 pixels goes as a smaller copy, and one that size or smaller as it
is, without its location and camera data. Each file is named once in the
conversation, by its own name, or where an earlier file has that name, by it with a number
(`photo (2).jpg`), and the agent is told each name, so it can give a tool the file. `working` is
true while the agent answers or a tool runs, and `actionError` says why the last message failed.
`stop()` stops the reply or the tool running, `retry()` asks again where the last message went
unanswered, and `canRetry` says when that may bring the answer: after a failure a moment may change,
such as the model's provider busy, never one it doesn't, such as the month's credits spent or the
agent turned off. `reset()` starts over, and `confirm(id)` and `cancel(id)` answer a tool turn that is
`held`. A message sent while a turn is `held` is the member's answer to it, as a person says "no,
make it…": the work is cancelled, and any the turn's tools would hold before the message is in, each
tool told so as when the member cancels, and the message goes after the tools' answers as the turn
goes on. A message while the agent answers and nothing is held is refused `invalid`. The conversation is kept for the visit under its `name`, so a member who leaves the page and
comes back finds it, until they sign out. `maxTokens`, `effort`, `showThinking` and `maxRounds` (20)
shape each reply.

A reply that ends early stays in the conversation as far as it came, whether the member stopped it,
the connection dropped or it reached `maxTokens`, so what the page shows is what the agent will be
sent, and the member goes on from it, such as by asking the agent to carry on: `retry()` then asks
nothing. Thinking that came without its signature can't be sent back, so it is left out of both. A
tool call the reply was still writing is answered as not run, the agent told why, and the calls it
finished run, unless the member stopped it. A call that brought nothing, because the model's
provider was busy, the engine couldn't be reached or the reply broke off before any of it came, is
made again after a second, and again after three more, before `actionError` says why and
`canRetry` is true; stopping ends the wait. A tool's answer is sent whole up to 100,000 characters, and cut there, the agent told how
long it was.

`@uniweb/sdk/tools` holds the tools an agent needs for a type's entries, and what a tool of your
own is written with, with no React. `entryTools(schema)` makes the first, each from its declaration
in `src/tools/`, which needs no `input_schema`:

```jsx
import { useAgent } from '@uniweb/sdk'
import { entryTools } from '@uniweb/sdk/tools'
import findTasks from '../../tools/find_tasks.js'
import readTask from '../../tools/read_task.js'
import addTask from '../../tools/add_task.js'
import changeTask from '../../tools/change_task.js'
import removeTask from '../../tools/remove_task.js'

const tasks = entryTools('@/task')
const agent = useAgent({
  name: 'tasks',
  instructions: 'You help a member plan their tasks.',
  tools: {
    find_tasks: tasks.find(findTasks),
    read_task: tasks.read(readTask),
    add_task: tasks.add(addTask),
    change_task: tasks.change(changeTask),
    remove_task: tasks.remove(removeTask, { confirm: true }),
  },
})
```

| tool | the agent sends | it does |
|---|---|---|
| `find` | `words`, `mine`, `offset` | lists the entries the member may read, newest first, 50 at a time, each by its handle and its brief; with `words`, those with a field of their brief that holds them as given: together and in that order, case and accents ignored |
| `read` | `entry`, a handle or a uuid | answers the entry as `entryText` sets it out |
| `add` | a draft of the entry, as `draftSchema` describes it | makes the entry |
| `change` | `entry`, and `changes` | sets fields, and adds, removes and moves items, all in one write or none of it |
| `remove` | `entry` | removes the entry, with its items |

A change names an item by its id, as the entry's text shows it (`# item 10`), and a section by its
name as the text sets it out:

| change | does |
|---|---|
| `{ op: 'set', item: 10, fields }` | writes the fields named, and keeps the rest: `null` clears one, and a section the item holds is set by its name, as an object, made where the item has none |
| `{ op: 'set', section: 'brief', fields }` | the same, for a section that holds one item, with `under` for one under an item |
| `{ op: 'add', section: 'steps', after: 10, fields }` | a new item, written as a draft writes it, with the items under it: `under` names the item a list is under, and `after` is `first`, `last` or an item's id |
| `{ op: 'remove', item: 10 }` | the item, and the items under it |
| `{ op: 'move', item: 9, under: null, after: 'first' }` | the item elsewhere in its list, or under another item, `null` for the top |

Each tool answers in a few lines: what it did, the ids of the items it made, or each problem where
it is, with nothing written. A write is guarded by the items as the agent or the member was last
shown them, so a change over someone else's is answered with what to read again, and the engine
checks every write as the member's. `confirm: true`, for all of a type's tools or for one, holds each
write for the member: the turn holds `{ action: 'add', schema, items }`, `{ action: 'change',
schema, entry, brief, ops }` or `{ action: 'remove', schema, entry, brief }`, `entry` the entry's
uuid, until the page confirms or cancels it. `add` also takes the `unit` the entry lands in.

A file field takes a file's address, or the name of a file the member attached, such as a photo for
a listing. The file is uploaded once the member has confirmed the write and just before it: for the
entry a change writes, and as the member's own for an entry an add makes, as a form uploads a new
entry's files. Until then, what a held write holds has the file in the field, `{ name, kind, file }`
as the member's turn shows it, so the page can show the picture it would save.

A tool of your own is written with these:

| | |
|---|---|
| `richTextOf(markdown)` | what the agent writes as stored rich text, read as a project's files are, HTML in it staying the text it is |
| `markdownOf(doc)` | a stored rich text as Markdown, for the agent to read |
| `entryText(entity, definition, { handles })` | an entry as short YAML for the agent to read, set out as a draft of it is written: each list item with its id in a comment, each reference by its handle with what its brief says, a rich text as Markdown, never a secret |
| `draftSchema(definition)` | the JSON Schema of a draft of an entry of a type, for a tool's `input_schema`, each field in the type's own words |
| `itemsOfDraft(definition, draft, { handles, files })` | a draft checked against its type: `{ items, problems }`, the items `createEntity` takes, and each problem where it is, in words the agent corrects the draft by; with `files`, a file field may name a file the member attached, which the items hold in its place |
| `uploadAttached(items, { entity })` | the items, or a write's ops, with each file the member attached that they hold uploaded and its address in its place; `entity` the entry the files are for, left out for an entry not made yet |
| `Handles` | what a `run` is given as `handles`, for a tool's own tests |
| `pictureTool` | a whole tool, `run` included, that draws a picture on the owner's key for pictures, uploads it as the member and answers `{ url, type }`; it `uses: 'pictures'`, so a conversation sends it only to a member whose agent may draw. Offer it with `src/tools/draw_picture.js`: `export { pictureTool as default } from '@uniweb/sdk/tools'` |

```jsx
import { createEntity, readDefinition, uuidv7 } from '@uniweb/sdk/client'
import { draftSchema, itemsOfDraft, uploadAttached } from '@uniweb/sdk/tools'
import draftCourse from '../../tools/draft_course.js'

const draft_course = {
  ...draftCourse,
  input_schema: async () => draftSchema(await readDefinition({ schema: '@/course' })),
  run: async (draft, { handles, files, confirm }) => {
    const definition = await readDefinition({ schema: '@/course' })
    const { items, problems } = await itemsOfDraft(definition, draft, { handles, files })
    if (problems.length) throw Object.assign(new Error('Not saved.'), { problems })
    if (!(await confirm({ items }))) return 'The instructor kept it unsaved.'
    const uuid = uuidv7()
    await createEntity({ schema: '@/course', uuid, items: await uploadAttached(items) })
    return `Saved the course ${handles.of(uuid)}.`
  },
}
```

A draft is set out as its type, and as `entryText` shows an entry, so what the agent reads of an
entry is what it writes of one: each section at the top by its name, a single section as an object
of its fields, a list section as a list of them, and a binder as an object of its sections. An item
holds the sections under it by name, and an item of a section whose items nest under each other
holds its own under the section's name. A rich text is Markdown, a translated field is written in
the page's language, a reference is the handle or the uuid of what it names, and a file is its
address or the name of a file the member attached. A secret is never drafted, nor yet a reference
that admits entries of more than one type. `itemsOfDraft` checks what the type declares of each
field and the rules of its sections that a draft can break on its own, such as a value two items may
not share; the engine checks every write.

The Markdown reader and writer load the first time one is used, so a page that runs no tool
carries neither. The agent's own words are Markdown too. With `richText: true`, `useAgent` reads
them with the same reader, and each agent turn holds them as stored rich text, `turn.richText`, which
kit's `<Prose>` draws as it draws every rich text, HTML in them staying the text it is. The reader
loads as the first message is sent, or a saved conversation reopened: until it has, the first time,
`richText` is `null`, and the page shows `turn.text` as it is. A page that doesn't ask loads no
reader.

Every message sends the whole conversation, files included, so a file costs again with each one:
send it once, and keep what the agent made of it. Each call asks the model's provider to keep what
it sends cached for an hour, so a call within the hour is charged a small part of what came before
it, and one after it the whole: a long conversation costs most when its member comes back to it
later, so offer a new conversation for a new task. `credits` is the member's month, `{ period, used,
allowance }`. A message past it, or past the site's, is refused `spent`, `extensions.limit` saying
whose month ran out. A conversation larger than the engine takes is refused `too-large`, and the
message is left out, so the member can send it with less.

What the agent did stays in the conversation: a reply, once taken, is never taken back. A reply
declined after a tool, or a call refused `too-large` there, leaves out only the tool's results,
and the member's next message tells the agent its call's result is not in the conversation.

### Saved conversations

With `save: true`, a member's conversation is kept on the engine as it goes, as an entry of the
conversation type every engine holds. The member reads it, and so do the people who administer the
member's organization. To any other member it is `absent`, and their list holds none of it. Anyone
else reads it only once it is shared with them, and a file kept with it is read by whoever holds the
file's address. After each reply, the messages up to it are
added, and the files the member attached are kept with it, each as the agent was sent it: a picture
or a PDF is uploaded for the conversation before the agent is asked, and goes to it by its address;
a text goes as its words. `useConversations()` lists the member's conversations, latest first, and
`resume(id)` reopens one to go on with it:

```jsx
import { useAgent, useConversations } from '@uniweb/sdk'

function Assistant() {
  const agent = useAgent({ name: 'assistant', save: true, tools })
  const { conversations, rename, remove } = useConversations()
  return (
    <>
      <ul>
        {conversations.map(({ id, title }) => (
          <li key={id} aria-current={agent.saved?.id === id} onClick={() => agent.resume(id)}>{title}</li>
        ))}
      </ul>
      <Chat turns={agent.turns} working={agent.working} onSend={agent.send} onNew={agent.reset} />
    </>
  )
}
```

`saved` is the open conversation as it is kept, `{ id, title }`, once its first exchange is. It is
titled with the member's first words, and `rename(id, title)` gives it another title, up to 200
characters. `remove(id)` deletes it and frees its files, which the engine may then delete in its own
time: as with any file, don't count on a link to one going dead at once. But for a file's upload, the
agent is asked without waiting for a save, and a save that fails is tried again with the next reply:
`saveError` says why the last one failed. Saving stops at a conversation that went on elsewhere,
such as in another tab (`conflict`), and at a reply holding a value the saved conversation has no
place for (`invalid`): `saveStopped` is then true, and the conversation goes on unsaved.

A reopened conversation is sent to the agent again exactly as it was first sent: its messages, its
instructions and its tools' declarations, since the model's provider binds the agent's earlier
reasoning to everything sent before it. Its tools take the `run`s the page gives now. One whose
page closed before the agent's first reply holds no messages, and begins with what the page gives
now, as a new conversation does. `listConversations`, `resumeConversation`, `renameConversation` and
`removeConversation` do the same outside React.

A conversation, saved or not, goes on as it began when the owner changes the agent. It keeps the
version of the owner's instructions it began with. A tool the owner stops offering is taken away
from it before its next call, and it goes on without that tool.

### A ready-made panel

`@uniweb/sdk/agent-panel` draws a member's conversation with the agent from what `useAgent` and
`useConversations` answer, in your site's theme and in your words:

```jsx
import { useAgent, useConversations } from '@uniweb/sdk'
import { AgentPanel } from '@uniweb/sdk/agent-panel'

function Assistant({ words, welcome, suggestions }) {
  const agent = useAgent({ name: 'assistant', save: true, richText: true, instructions, tools })
  const conversations = useConversations()
  return <AgentPanel agent={agent} conversations={conversations} words={words} welcome={welcome} suggestions={suggestions} />
}
```

From the top, it shows the member's saved conversations, folded, and once a conversation has begun,
New conversation; before the first message, `welcome` and the `suggestions`; the conversation; why the last message failed, with
Try again where `canRetry` says asking again may bring the answer; why the conversation isn't saved;
and the box. It draws nothing until `status` is `ready`.

- The conversation scrolls, following its end as it grows unless the member has scrolled up to read.
- The agent's words are rich text, drawn by kit's `Prose`, where the page asks `useAgent` for
  `richText`, and its thinking is folded where the page asks for `showThinking`.
- A tool's turn is a line: its state as a symbol, the tool's word and its state's. Work a tool holds
  shows what `renderHeld` draws of it, with Confirm and Cancel, and the box stays open meanwhile: a
  message the member sends then is their answer.
- ⌘-Enter or Ctrl-Enter sends. A message refused for its size, or for a file the agent can't read,
  comes back to the box, with its files but that one.
- A saved conversation reopens at a click, in place of the one open, which the list marks. Renaming
  happens in place, and deleting asks for a second click. Deleting the open conversation starts a new
  one.
- Numbers and dates are written in the site's language.

| prop | |
|---|---|
| `agent` | what `useAgent` answers |
| `conversations` | what `useConversations` answers, where the page saves the conversation; without it, no saved conversations are listed |
| `words` | the panel's words, below |
| `welcome` | what the panel shows before the first message |
| `suggestions` | messages the member can send with a click before the first, as strings |
| `renderTool(turn, line)` | a tool's line: given the line the panel draws, add to it or draw another, by `turn.name`. Return `line` to keep it |
| `renderHeld(turn)` | what the work a tool holds would do, from `turn.held`, as the tool gave it to `confirm` |
| `className` | merged with the panel's own classes, yours winning where they conflict |

Its parts are exported too, for a page that places them apart or draws one of its own:
`AgentTurns`, the conversation (`agent`, `words`, `renderTool`, `renderHeld`); `AgentInput`, the box
(`agent`, `words`); and `AgentConversations`, the saved conversations (`agent`, `conversations`,
`words`, and `onReopen(id)`, which is `agent.resume(id)` unless given). Each takes a `className`.
`AgentTurns` scrolls itself, at most 28rem high unless its `className` says otherwise.

The panel is drawn with Tailwind and kit's theme tokens, so it takes the site's colors, light and
dark. Your foundation's stylesheet imports the panel's, which has Tailwind read the panel's files
wherever your package manager put them, and kit's `prose-tokens.css`, for the agent's words:

```css
@import "@uniweb/kit/theme-tokens.css";
@import "@uniweb/kit/prose-tokens.css";
@import "@uniweb/sdk/agent-panel.css";
```

#### The panel's words

The panel brings no words of its own: every word it shows is yours, in `words`, and where you give
none it shows a symbol or nothing. A word is a string, with `{name}` where it shows a value, or a
function of the values. A number is written in the site's language. `placeholder` and the words a
screen reader says (`conversation`, `suggestions`, `removeFile`, `rename`, `remove`) give a string. The words a section
draws are content, which a site translates with the page: [An Agent for Your
Members](https://github.com/uniweb/docs/blob/main/web-apps/an-agent-for-members.md) shows a section
type keeping them in a data block.

| words | their values |
|---|---|
| `removeFile` | `file` |
| `toolWriting` … `toolSkipped`, and a tool's word given as a function | `status`, and `written`, the characters of its input written so far |
| `spentMember`, `spentSite` | `used`, `allowance`, and `period`, the month as the engine names it (`2026-12`) |
| `unreadable` | `file` |
| `rename`, `remove` | `title`, the conversation's, else the word `untitled` |

`tools` holds each tool's word by its name: a string, shown before its state's word, or a function
of `{ status, written }` that says the whole line. Every word, in English:

```js
export default {
  // The box
  placeholder: 'Ask the assistant…',
  send: 'Send',
  stop: 'Stop',
  attach: 'Attach files',
  filesNote: 'PDFs, pictures and text files',
  removeFile: 'Remove {file}',

  // The conversation
  conversation: 'Your conversation with the assistant',
  attached: 'Attached:',
  working: 'Working…',
  thinking: 'Thinking',
  tools: { draft_course: 'Drafting the course' },
  toolWriting: 'writing…',
  toolAsked: 'starting…',
  toolWorking: 'working…',
  toolHeld: 'waits for you',
  toolDone: 'done',
  toolError: 'failed',
  toolStopped: 'stopped',
  toolSkipped: 'skipped',
  confirm: 'Confirm',
  cancel: 'Cancel',
  cutOff: 'The answer reached its length limit. Ask the assistant to go on.',
  interrupted: 'The answer broke off. Ask the assistant to go on.',
  rounds: 'The assistant took as many steps as one message may. Ask it to go on.',
  stopped: 'Stopped.',
  declined: 'The assistant couldn’t answer that. Try saying it another way.',

  // Before the first message
  suggestions: 'Suggestions',

  // Why the last message failed
  again: 'Try again',
  spentMember: 'You’ve used this month’s allowance: {used} of {allowance}.',
  spentSite: 'The assistant has used this month’s allowance for the site.',
  notAdmitted: 'You can’t use the assistant.',
  tooLarge: 'That message is too large to send. Send it with less.',
  busy: 'The assistant is busy. Try again in a moment.',
  unavailable: 'The assistant can’t be reached just now.',
  signedOut: 'Sign in again to go on.',
  unreadable: 'The assistant can’t read {file}.',
  failed: 'Something went wrong.',
  notReopened: 'That conversation couldn’t be opened.',

  // Why the conversation isn't saved
  notSavedYet: 'Not saved yet: it will be with the next answer.',
  savedElsewhere: 'This conversation went on elsewhere, so it isn’t saved here any more.',
  notSaved: 'This conversation isn’t saved any more.',

  // The saved conversations
  savedConversations: 'Your conversations',
  newConversation: 'New conversation',
  untitled: 'Untitled',
  rename: 'Rename “{title}”',
  remove: 'Delete “{title}”',
  removeOne: 'Delete',
  keep: 'Keep',
  more: 'Show more',
  notRenamed: 'The conversation couldn’t be renamed.',
  notRemoved: 'The conversation couldn’t be deleted.',
}
```

---

## Outside React

`@uniweb/sdk/client` holds every function with no React, for code outside a component or an event
handler: the same answers as the hooks, with each read's `status` and each refusal thrown.

```js
import { listEntities, writeItems } from '@uniweb/sdk/client'
```

What the package doesn't wrap yet, `request(method, path, { query, body })` reaches, against the
engine's own routes. Use it only when nothing here does what you need. After a write through it,
every read kept on the page is read again.

---

## See also

- [Building a Solution](https://github.com/uniweb/docs/blob/main/web-apps/building-a-solution.md)
- [An Agent for Your Members](https://github.com/uniweb/docs/blob/main/web-apps/an-agent-for-members.md)
- [Blueprint](https://github.com/uniweb/docs/blob/main/reference/blueprint.md)
- [Data Schemas](https://github.com/uniweb/docs/blob/main/development/data-schemas.md)

## License

Apache-2.0
