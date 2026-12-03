# autotel-datacontract-mongo

## 0.2.0

### Minor Changes

- 1584ee3: Add `autotel-datacontract-mongo` to hold MongoDB collections to ODCS contracts. `auditMongo` samples each collection and reports value checks, BSON type drift, unknown fields and collections with no contract. `draftContractFromMongo` drafts a contract from the documents. `contractFromMongoose` and `contractFromPrisma` build one from your models.

  `autotel-datacontract` exports `report()`, which builds a `CheckReport` and rolls up its status.

### Patch Changes

- Updated dependencies [1584ee3]
  - autotel-datacontract@0.2.0
