---
'autotel-datacontract-mongo': minor
'autotel-datacontract': minor
---

Add `autotel-datacontract-mongo` to hold MongoDB collections to ODCS contracts. `auditMongo` samples each collection and reports value checks, BSON type drift, unknown fields and collections with no contract. `draftContractFromMongo` drafts a contract from the documents. `contractFromMongoose` and `contractFromPrisma` build one from your models.

`autotel-datacontract` exports `report()`, which builds a `CheckReport` and rolls up its status.
