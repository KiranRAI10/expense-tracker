# Shared household budgets

Collaborative budgets with member roles, shared totals and safe handling of
simultaneous updates. The feature is fully wired in: the API is mounted at `/api/households`, the pages are routed
at `/households` and `/households/:id`, and **Household** appears in the sidebar.

No new npm packages and no new environment variables are needed – it uses your
existing `MONGO_URI`, `JWT_SECRET` and socket.io setup.

## New files

| Backend (`server/`) | Purpose |
|---|---|
| `models/Household.js` | household, members + roles, invite code, version counters |
| `models/HouseholdExpense.js` | shared entries (income / expense) |
| `models/HouseholdBudget.js` | shared monthly category limits |
| `controllers/householdController.js` | create / join / members / roles / ownership |
| `controllers/householdFinanceController.js` | entries, budgets, shared totals |
| `routes/householdRoutes.js` | everything under `/api/households` |
| `middleware/householdAccess.js` | membership + permission check per request |
| `middleware/simpleRateLimit.js` | throttles invite-code guessing |
| `utils/householdRoles.js` | the role/permission rules (pure functions) |
| `utils/householdEvents.js` | real-time push to members via existing socket rooms |
| `utils/httpError.js` | error helper that can carry the "current version" on a 409 |
| `tests/householdRoles.test.js` | unit tests: `npm test` |
| `scripts/householdConcurrencyCheck.js` | live check against a running server |

| Frontend (`client/src/`) | Purpose |
|---|---|
| `pages/Households.jsx` | list, create, join by code |
| `pages/HouseholdDetail.jsx` | shared totals, who-spent-what, budgets, entries, members |
| `components/household/*` | `RoleBadge`, `MembersPanel`, `HouseholdExpenseForm` |
| `services/householdApi.js` | API wrapper (re-uses your axios instance) |

Styling uses only your existing Tailwind tokens (`ink`, `paper`, `ledger`, `rust`,
`amber`, Fraunces / Inter / IBM Plex Mono) and the same card, form, badge and
modal patterns as Budgets / Transactions. It re-uses `Layout`, `MonthSwitcher`,
`SummaryCards`, `FormattedAmount` and `Confirm`. Amounts are shown through
`FormattedAmount`, so they follow the user's chosen currency like the rest of the app.

## Roles

| | viewer | member | admin | owner |
|---|:-:|:-:|:-:|:-:|
| View totals, budgets, entries | ✓ | ✓ | ✓ | ✓ |
| Add entries | | ✓ | ✓ | ✓ |
| Edit / delete own entries | | ✓ | ✓ | ✓ |
| Edit / delete anyone's entries | | | ✓ | ✓ |
| Set / delete budgets, rename, invite code | | | ✓ | ✓ |
| Change member ↔ viewer, remove them | | | ✓ | ✓ |
| Promote to / demote admin, remove admins | | | | ✓ |
| Transfer ownership, delete household | | | | ✓ |

Joining with an invite code makes you a **member**. The owner can't leave without
transferring ownership first.

## How simultaneous updates are handled

* **Entries and budgets** carry a `version`. An edit or delete must quote the
  version it saw; the database write is `update … where _id = X and version = N`
  and bumps the version. If two people edit at once, one wins and the other gets
  **409** with the latest data – the UI loads it into the edit form so nothing is
  silently overwritten.
* **Membership changes** (join, role change, remove, transfer) use a
  compare-and-swap on `membersVersion` with an automatic re-read/re-check loop, so
  two admins acting at the same moment can't overwrite each other or sneak past a
  permission check. Joining twice adds you once.
* **Creating the same budget twice at once** is stopped by a unique index
  (household + category + month); the loser gets a 409.
* **Double-submitted entries** are ignored thanks to a `clientRequestId`.
* **Shared totals are never stored** – they're aggregated from the entries on
  every read, so they can't drift under concurrent writes.
* Every change is pushed to all members through socket.io (`household:update`
  to their existing `user:<id>` room), and open pages refresh automatically.

## API (all under `/api/households`, JWT required)

```
GET    /                            my households
POST   /                            { name }
POST   /join                        { inviteCode }
GET    /:id                         details, members, my permissions
PATCH  /:id                         { name, version }
DELETE /:id                         owner only
POST   /:id/invite/regenerate
PATCH  /:id/members/:userId         { role }
DELETE /:id/members/:userId         remove (or leave, when it's yourself)
POST   /:id/transfer-ownership      { userId }
GET    /:id/categories
GET    /:id/summary?month=YYYY-MM   shared totals, per-member spend, budgets vs actual
GET    /:id/expenses?month=&page=&limit=&type=&category=&member=
POST   /:id/expenses                { amount, type, category, description, date, clientRequestId }
PATCH  /:id/expenses/:expenseId     { version, ...fields }
DELETE /:id/expenses/:expenseId?version=N
POST   /:id/budgets                 { category, month, monthlyLimit, version? }
DELETE /:id/budgets/:budgetId?version=N
```

## Change history

Household changes (entries, budgets, members, ownership, name, invite code) are written to the
append-only audit log with a `householdId`. They appear on the existing Activity page with the
household and the person's name, and only current members can see them. Deleting a household
hides its history; the owner keeps a "Deleted the household" entry. Changes made before this
was added are not recorded.

## Testing

```bash
cd server
npm test                                  # role rules + audit log rules, no database needed
npm run dev                               # in another terminal
node scripts/householdConcurrencyCheck.js # needs `npm run seed` done once
```

The concurrency script creates two throw-away users (`zz-concurrency-…`) and a
household in whatever database your `.env` points to, fires simultaneous
requests, and deletes the household afterwards. Point it at a local/dev database
rather than production data if you can.
