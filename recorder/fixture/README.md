# The engine fixture

The scenarios that need a site's own engine run against a site made from this directory: a
foundation that defines the two types in `schemas/`, and a site that asks for its `backend`
service with `blueprint.yml` beside its `site.yml`.

- **`note`**: every signed-in member adds one, and the team `editors` edits every one, once its
  member confirms who they are. It is what the access, team and inbox scenarios write.
- **`task`**: a list section, `steps`, holding at most one step marked current, each step with a
  section of its own beneath it, `note`, which holds one item; and its labels in French. It is what
  the type scenarios write.

To make it, copy `schemas/` into a foundation and `blueprint.yml` into its site, set the site's
`services: { backend: true }`, and publish it in an organization. Then, as the site's owner, put
the second account in the team `editors`, which a blueprint never does: who is in a team belongs to
people. Record with the organization's scope:

```bash
SDK_RECORD_LOGIN='{"username":"<member>","password":"<password>"}' \
pnpm record --base https://<site>/_api --scope @<org> --mailbox '<url with {to}>' \
  --second-code <second's address> team-access inbox units types
```

The second account signs in by a code because it has no password, which is what the team
scenario measures. An engine mails an address only so many codes in an hour, and a recording
spends two of the second account's and one of the member's, so the member signs in by password.
