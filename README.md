# @uniweb/sdk

The Solution Development Kit: what a Uniweb foundation uses to build a site's web app on its
Application Engine, the site's `backend` service.

With an engine, a site's members sign in, keep entries of their own and share them, and read their
inbox. Your foundation builds every screen they use with this package and the site's
`blueprint.yml`. It names types, entries and people; it writes no routes, tokens or fetch code, and
handles no cookies. On a site without an engine the package does nothing, so the same foundation
serves a site that has one and a site that doesn't.

The first release is in development and not on npm yet.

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
| a read | `loading`, `ready`, `absent`, `forbidden` or `error` |
| an action | `idle`, `working`, `done` or `error` |
| the session | `loading`, then `anonymous` or `authenticated` |

`absent` is one answer for nothing there and nothing this viewer may read, on purpose: draw your
sign-up or your "not yours" screen on it, and never say "deleted". A read answers `absent` too for a
visitor who isn't signed in and on a site with no engine, and asks nothing.

The page a visit lands on is prerendered with its signed-in parts `loading`, and the browser asks
once the page is live. A site is a single-page app: what a member reads is kept for the rest of the
visit, shared by every component that shows it, and read again after a write changes it. A read
that is read again shows its last answer meanwhile, with `refreshing: true`.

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
| `disabled` | the site has no engine |

```js
try {
  await signIn({ username, password })
} catch (error) {
  if (error.reason === 'email_not_verified') return showResend()
  if (error.kind === 'auth') return showWrongPassword()
  throw error
}
```

---

## Signing in

```jsx
import { useSession, useSignIn, useSignUp, useEmailSignIn, usePasswordReset, useSignInOptions } from '@uniweb/sdk'

const { status, viewer, signOut } = useSession()   // viewer.account: { uuid, handle, email, display_name }
const { options } = useSignInOptions()              // how the site's owner lets visitors sign in
const { signIn, status: signing, error } = useSignIn()
await signIn({ username, password })                // a username, a handle or an address
```

`useSignInOptions` says what to draw: whether signing up is `open`, whether the site signs in by
email (`email_sign_in`), the password's `min_length` and an emailed code's `length`. It is the same
for every visitor, and is read before anyone signs in.

- **Signing up:** `useSignUp().signUp({ email, password })`. The engine mails a link to confirm the
  address, and the account signs in once it is confirmed. It answers the same for an address
  already taken, so it never says who has an account. A password too short is `invalid`, with
  `reason: 'password_too_short'` and `extensions.min_length`.
- **By an emailed code:** `requestCode({ email })`, then `confirmCode(code)`, from
  `useEmailSignIn`. A wrong code is `invalid`, with `reason: 'email_code_wrong'` and
  `extensions.tries_left`.
- **A password reset:** `usePasswordReset()`: `request({ email })` mails a link, and
  `confirm({ token, password })` sets the new one.
- **The member's own name:** `useSession().setName(name)`, for a step after signing up or a "my
  account" screen.

The links the engine mails land on your site's root, the token in one parameter. `useMailedLink`
finishes what each came to do, on the page it lands on: it confirms an address, or signs in from the
link beside a code, and for a reset link it waits for the new password. Then it takes the token off
the page's address.

```jsx
function Welcome() {
  const link = useMailedLink()
  if (link.step === 'verify' && link.status === 'done') return <p>Your address is confirmed. Sign in to start.</p>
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
  `via` (why the viewer may read it: `owner` for their own, `grant` for one shared with them) and
  `can`, what they may do with it. Lists come newest first, a page at a time: the engine counts no
  total while paging, so `hasMore` says the page came back full, and `offset` reads the next.
  `all: true` reads the whole list in one answer. `scope: 'mine'` lists the viewer's own.
- **An entry** comes with its items, each `{ id, section, data, … }`. `section` is its section's
  name, or a nested one's path (`steps/notes`), which is the name a write takes.
- **Its type's definition**, `useDefinition({ schema })`, gives the sections, their fields and the
  rules the engine applies to every write, as a form reads them, its labels in the page's language
  where the type translates them.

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
await course.update(lesson.id, { ...lesson.data, title: 'Knots and hitches' })
await course.move(lesson.id, { after: other.id })
await course.remove(lesson.id)
```

Several changes go in one write with `writeItems({ schema, uuid, ops })`, taken all or nothing.
Each write is guarded by the version of the item the viewer was shown: if someone changed it since,
nothing is written and the error's `kind` is `conflict`. Then the next write of that item is guarded
by its current version; whether to write again, over their change, is yours to decide, which usually
means telling the person. A write the type's rules refuse is `rule` or `invalid`, never `conflict`.

`deleteEntity({ uuid, schema })` deletes an entry and its items. From then on it reads as `absent`.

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

---

## Confirming who you are

On a site's engine, a member's session reads everything their teams reach, and changes nothing
through them until they confirm who they are, for a while. Their own entries they edit, delete and
share as always. A team the blueprint gives `edit` over every entry of a type reads them until then.

```jsx
const { available, elevated, ways, elevate, requestCode, elevateWithCode, lower } = useElevation()
if (available && !elevated) {
  return ways.password
    ? <ConfirmPassword onSubmit={(password) => elevate({ password })} />
    : <ConfirmByCode onAsk={requestCode} onCode={(code) => elevateWithCode({ code })} />
}
```

`available` says the account holds something beyond reading. `elevated` turns false by itself when
the confirmation ends, at `until`. After each change, every entry and list on the page is read
again, since what the viewer may do to each changed.

What the viewer may do, to draw a control by:

```js
mayDo(entry, 'edit')                                   // 'now', 'once-elevated', 'no', or null
const { types } = useMayCreate({ schemas: ['@/course'] }) // the same, for creating, by type
```

A hint, never a guard: the action's own answer decides.

---

## Access to an entry

The engine calls each of these a grant: `read`, `edit` or `admin` on one entry, held by one person.
What your site calls it is yours: shared with, enrolled, course staff.

```jsx
const { status, owner, grants, grant, revoke, leave } = useAccess({ schema: '@/course', uuid })
if (status !== 'ready') return null // 'forbidden': not this viewer's to give
await grant({ handle: 'ada' }, 'read')
await grant(grants[0].account, 'edit')
await revoke(grants[0])
```

`grant` takes a person by their handle alone, or by their account id: a candidate from
`listAccessCandidates`, or a grant's `account`. `leave()` gives up what the viewer was given; an
owner has nothing to give up (`reason: 'owner_cannot_leave'`).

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

---

## Outside React

`@uniweb/sdk/client` holds every function with no React, for code outside a component or an event
handler: the same answers as the hooks, with each read's `status` and each refusal thrown.

```js
import { listEntities, writeItems } from '@uniweb/sdk/client'
```

What the package doesn't wrap yet, `request(method, path, { query, body })` reaches, against the
engine's own routes. Use it only when nothing here does what you need.

---

## See also

- [Building a Solution](https://github.com/uniweb/docs/blob/main/web-apps/building-a-solution.md)
- [Blueprint](https://github.com/uniweb/docs/blob/main/reference/blueprint.md)
- [Data Schemas](https://github.com/uniweb/docs/blob/main/development/data-schemas.md)

## License

Apache-2.0
