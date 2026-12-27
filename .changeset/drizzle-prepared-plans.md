---
'autotel-drizzle': patch
---

With `explain` on, Postgres plans each statement with the values you ran it with. This covers `sql.placeholder()` values passed to `execute()` and direct `query(text, values)` calls. `db.plan.blocks` reports the whole plan's buffer total, as Postgres counts it.
