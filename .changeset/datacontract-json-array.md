---
'autotel-datacontract': patch
---

`auditDatabase` accepts an array promised on a `json`, `jsonb` or `VARIANT` column. Native `STRUCT`, `MAP` and `OBJECT` columns still report `physical-type-drift`.
