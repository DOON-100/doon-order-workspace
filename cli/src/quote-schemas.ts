import type {WriteField, WriteSchema} from './write-input.js';

const integerMin0 = () => ({type: "number", integer: true, min: 0} satisfies WriteField);
const textMax240 = () => ({type: "string", max: 240} satisfies WriteField);
const text = () => ({type: "string"} satisfies WriteField);
const requiredNullableNumberMin0Max100000000 = () => ({type: "number", min: 0, max: 100000000, required: true, nullable: true} satisfies WriteField);
const requiredTextMin1Max120 = () => ({type: "string", min: 1, max: 120, required: true} satisfies WriteField);
const textMax120 = () => ({type: "string", max: 120} satisfies WriteField);
const textMax1000 = () => ({type: "string", max: 1000} satisfies WriteField);
const textMax8000 = () => ({type: "string", max: 8000} satisfies WriteField);
const textMax200 = () => ({type: "string", max: 200} satisfies WriteField);
const requiredNullableIntegerMin0Max10000000 = () => ({type: "number", integer: true, min: 0, max: 10000000, required: true, nullable: true} satisfies WriteField);
const textMax4000 = () => ({type: "string", max: 4000} satisfies WriteField);
const requiredBoolean = () => ({type: "boolean", required: true} satisfies WriteField);
const nullableIntegerMin0 = () => ({type: "number", integer: true, min: 0, nullable: true} satisfies WriteField);
const nullableNumberMin0Max100000000 = () => ({type: "number", min: 0, max: 100000000, nullable: true} satisfies WriteField);
const requiredTextMin1Max1000 = () => ({type: "string", min: 1, max: 1000, required: true} satisfies WriteField);
const requiredText = () => ({type: "string", required: true} satisfies WriteField);
const requiredTextMin1Max240 = () => ({type: "string", max: 240, min: 1, required: true} satisfies WriteField);
const requiredTextMin1Max200 = () => ({type: "string", max: 200, min: 1, required: true} satisfies WriteField);
const boolean = () => ({type: "boolean"} satisfies WriteField);
const requiredTextMin1Max100 = () => ({type: "string", max: 100, min: 1, required: true} satisfies WriteField);
const requiredNullableNumberMin0Max1000000000 = () => ({type: "number", min: 0, max: 1000000000, required: true, nullable: true} satisfies WriteField);
const requiredTextMax500 = () => ({type: "string", max: 500, required: true} satisfies WriteField);
const requiredTextMax4000 = () => ({type: "string", max: 4000, required: true} satisfies WriteField);
const textMax2000 = () => ({type: "string", max: 2000} satisfies WriteField);
const requiredTextMax8000 = () => ({type: "string", max: 8000, required: true} satisfies WriteField);
const nullableTextMax8000 = () => ({type: "string", max: 8000, nullable: true} satisfies WriteField);
const nullableNumberMin0Max1000000000000 = () => ({type: "number", min: 0, max: 1000000000000, nullable: true} satisfies WriteField);
const nullableJson = () => ({type: "json", nullable: true} satisfies WriteField);

export const quoteSchemas = {
  "ie": {
    "id": {
      "type": "string",
      "min": 1,
      "max": 120
    },
    "version": integerMin0(),
    "materialPricingMode": {
      "type": "string",
      "enum": ["checklist"]
    },
    "calculationMode": {
      "type": "string",
      "enum": ["standard","source-excel-v1"]
    },
    "sourceFormula": {
      "type": "object",
      "properties": {
        "version": {
          "type": "string",
          "enum": ["ie-source-excel-v1"],
          "required": true
        },
        "sourceFilename": textMax240(),
        "sourceSha256": text(),
        "costExchangeRateCnyPerUsd": requiredNullableNumberMin0Max100000000(),
        "quoteExchangeRateCnyPerUsd": requiredNullableNumberMin0Max100000000(),
        "finalExchangeRateCnyPerUsd": requiredNullableNumberMin0Max100000000(),
        "factoryMarkupRate": requiredNullableNumberMin0Max100000000(),
        "resultBasis": {
          "type": "string",
          "enum": ["source-C73-D73"],
          "required": true
        }
      }
    },
    "customerAccountId": requiredTextMin1Max120(),
    "quoteNo": textMax120(),
    "quoteDate": text(),
    "validUntil": text(),
    "batchId": textMax120(),
    "exchangeRateCnyPerUsd": requiredNullableNumberMin0Max100000000(),
    "exchangeRateDate": text(),
    "exchangeRateSource": textMax1000(),
    "notes": textMax8000(),
    "lines": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": requiredTextMin1Max120(),
          "model": textMax200(),
          "customerModel": textMax200(),
          "color": textMax200(),
          "drawingNo": textMax200(),
          "drawingRevision": textMax200(),
          "quantityMin": requiredNullableIntegerMin0Max10000000(),
          "quantityMax": requiredNullableIntegerMin0Max10000000(),
          "structureNotes": textMax4000(),
          "scopeNotes": textMax4000(),
          "materials": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "id": requiredTextMin1Max120(),
                "materialCode": textMax240(),
                "name": textMax240(),
                "specification": textMax1000(),
                "unit": {
                  "type": "string",
                  "max": 40
                },
                "basePrice": requiredNullableNumberMin0Max100000000(),
                "usage": requiredNullableNumberMin0Max100000000(),
                "coefficient": requiredNullableNumberMin0Max100000000(),
                "lossRate": {
                  "type": "number",
                  "min": 0.1,
                  "max": 10
                },
                "lossAdjustmentReason": textMax1000(),
                "notApplicable": requiredBoolean(),
                "notes": textMax4000(),
                "nameReference": {
                  "type": "object",
                  "properties": {
                    "catalogId": requiredTextMin1Max120(),
                    "catalogVersion": {
                      "type": "number",
                      "integer": true,
                      "min": 0,
                      "required": true
                    },
                    "entryId": requiredTextMin1Max120(),
                    "nameUsage": {
                      "type": "string",
                      "enum": ["part-v1"]
                    }
                  }
                },
                "catalogId": textMax120(),
                "catalogVersion": nullableIntegerMin0(),
                "priceSource": textMax1000()
              },
              "required": true
            },
            "max": 200,
            "required": true
          },
          "processes": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "id": requiredTextMin1Max120(),
                "name": textMax240(),
                "parentId": textMax120(),
                "sequence": {
                  "type": "number",
                  "integer": true,
                  "min": 0,
                  "max": 10000,
                  "required": true
                },
                "standardSeconds": requiredNullableNumberMin0Max100000000(),
                "basePrice": requiredNullableNumberMin0Max100000000(),
                "difficulty": requiredNullableNumberMin0Max100000000(),
                "usage": nullableNumberMin0Max100000000(),
                "notApplicable": requiredBoolean(),
                "notes": textMax4000(),
                "catalogId": textMax120(),
                "catalogVersion": nullableIntegerMin0(),
                "priceSource": textMax1000()
              },
              "required": true
            },
            "max": 300,
            "required": true
          },
          "outsourcing": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "id": requiredTextMin1Max120(),
                "category": {
                  "type": "string",
                  "enum": ["plating","general"],
                  "required": true
                },
                "name": textMax240(),
                "part": textMax240(),
                "unitPrice": requiredNullableNumberMin0Max100000000(),
                "usage": nullableNumberMin0Max100000000(),
                "notApplicable": requiredBoolean(),
                "notes": textMax4000(),
                "catalogId": textMax120(),
                "catalogVersion": nullableIntegerMin0(),
                "priceSource": textMax1000()
              },
              "required": true
            },
            "max": 100,
            "required": true
          }
        },
        "required": true
      },
      "min": 1,
      "max": 100,
      "required": true
    },
    "tooling": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": requiredTextMin1Max120(),
          "toolingId": textMax120(),
          "name": textMax240(),
          "lineIds": {
            "type": "array",
            "items": requiredTextMin1Max120(),
            "max": 100,
            "required": true
          },
          "amount": requiredNullableNumberMin0Max100000000(),
          "chargeMode": {
            "type": "string",
            "enum": ["charge","already_charged","included_in_batch","not_applicable"],
            "required": true
          },
          "chargeQuoteId": textMax120(),
          "chargeVersion": nullableIntegerMin0(),
          "evidence": textMax4000(),
          "notes": textMax4000()
        },
        "required": true
      },
      "max": 100,
      "required": true
    },
    "manualAdjustments": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "target": requiredTextMin1Max1000(),
          "value": {
            "type": "number",
            "min": 0,
            "max": 100000000,
            "required": true
          },
          "reason": requiredTextMin1Max1000(),
          "sourceSignature": requiredText()
        },
        "required": true
      },
      "max": 60000
    }
  },
  "customer": {
    "id": {
      "type": "string",
      "max": 100,
      "min": 1
    },
    "version": integerMin0(),
    "companyEn": requiredTextMin1Max240(),
    "companyZh": requiredTextMin1Max240(),
    "collectionEn": textMax240(),
    "collectionZh": textMax240(),
    "customerCode": {
      "type": "string",
      "max": 80,
      "required": true
    },
    "customerName": requiredTextMin1Max200(),
    "customerAccountId": {
      "type": "string",
      "max": 120,
      "min": 1,
      "nullable": true
    },
    "contactName": textMax200(),
    "brand": textMax240(),
    "businessType": textMax120(),
    "quoteMode": {
      "type": "string",
      "enum": ["order","price_list"]
    },
    "pricingBasis": {
      "type": "string",
      "enum": ["row_item","whole_model","pending"]
    },
    "currencyReviewed": boolean(),
    "quoteNo": {
      "type": "string",
      "max": 120,
      "min": 1,
      "required": true
    },
    "quoteDate": requiredText(),
    "validUntil": requiredText(),
    "currency": requiredText(),
    "internalNotesZh": textMax8000(),
    "exchangeRateCnyPerUsd": {
      "type": "number",
      "min": 0,
      "max": 10000,
      "nullable": true
    },
    "internalCosts": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": requiredTextMin1Max100(),
          "label": requiredTextMin1Max240(),
          "rmb": {
            "type": "number",
            "min": 0,
            "max": 1000000000,
            "required": true
          },
          "notes": textMax4000()
        },
        "required": true
      },
      "max": 50
    },
    "customerCharges": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": requiredTextMin1Max100(),
          "labelZh": requiredTextMin1Max240(),
          "labelEn": requiredTextMin1Max240(),
          "amount": requiredNullableNumberMin0Max1000000000(),
          "basisZh": requiredTextMax500(),
          "basisEn": requiredTextMax500(),
          "conditional": requiredBoolean(),
          "needsReview": requiredBoolean()
        },
        "required": true
      },
      "max": 50
    },
    "lines": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": requiredTextMin1Max100(),
          "model": requiredTextMin1Max200(),
          "descriptionZh": requiredTextMax4000(),
          "descriptionEn": requiredTextMax4000(),
          "factoryModel": textMax200(),
          "customerModel": textMax200(),
          "materialNumber": textMax240(),
          "productType": {
            "type": "string",
            "enum": ["frame","spare_part","unknown"]
          },
          "component": textMax240(),
          "side": {
            "type": "string",
            "enum": ["left","right","none"]
          },
          "supplyStage": {
            "type": "string",
            "enum": ["raw","semi_finished","finished","unknown"]
          },
          "unit": {
            "type": "string",
            "enum": ["piece","pair","set","unknown"]
          },
          "scopeReviewed": boolean(),
          "scopeNotesZh": textMax2000(),
          "scopeNotesEn": textMax2000(),
          "quantity": requiredNullableIntegerMin0Max10000000(),
          "unitPrice": requiredNullableNumberMin0Max1000000000(),
          "toolingFee": requiredNullableNumberMin0Max1000000000(),
          "sourceFormula": {
            "type": "string",
            "max": 500
          },
          "quantityBasisZh": textMax200(),
          "quantityBasisEn": textMax200()
        },
        "required": true
      },
      "min": 1,
      "max": 200,
      "required": true
    },
    "terms": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": requiredTextMin1Max100(),
          "labelZh": requiredTextMin1Max200(),
          "labelEn": requiredTextMin1Max200(),
          "zh": requiredTextMax8000(),
          "en": requiredTextMax8000(),
          "needsReview": requiredBoolean(),
          "reviewNote": textMax4000()
        },
        "required": true
      },
      "max": 50,
      "required": true
    },
    "reviewNotes": {
      "type": "array",
      "items": requiredTextMax4000(),
      "max": 50,
      "required": true
    }
  },
  "prices": {
    "schemaVersion": {
      "type": "number",
      "enum": [1],
      "required": true
    },
    "customer": {
      "type": "object",
      "properties": {
        "code": {
          "type": "string",
          "min": 1,
          "max": 240,
          "required": true
        },
        "name": {
          "type": "string",
          "min": 1,
          "max": 240,
          "required": true
        }
      },
      "required": true
    },
    "files": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "min": 1,
            "max": 240,
            "required": true
          },
          "relativePath": nullableTextMax8000(),
          "path": nullableTextMax8000(),
          "sha256": {
            "type": "string",
            "nullable": true
          },
          "category": nullableTextMax8000(),
          "status": nullableTextMax8000()
        },
        "required": true
      },
      "max": 20000,
      "required": true
    },
    "products": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "min": 1,
            "max": 240,
            "required": true
          },
          "factoryModel": nullableTextMax8000(),
          "customerModel": nullableTextMax8000(),
          "productName": nullableTextMax8000(),
          "productType": nullableTextMax8000(),
          "sku": nullableTextMax8000(),
          "frameColor": nullableTextMax8000(),
          "lens": nullableTextMax8000(),
          "material": nullableTextMax8000(),
          "size": nullableTextMax8000(),
          "specVersion": nullableTextMax8000(),
          "activity": nullableTextMax8000(),
          "sourceRefs": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "fileId": {
                  "type": "string",
                  "min": 1,
                  "max": 240,
                  "required": true
                },
                "sheet": nullableTextMax8000(),
                "cell": nullableTextMax8000(),
                "page": nullableIntegerMin0()
              },
              "required": true
            },
            "max": 1000
          }
        },
        "required": true
      },
      "max": 100000,
      "required": true
    },
    "prices": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "min": 1,
            "max": 240,
            "required": true
          },
          "productId": {
            "type": "string",
            "min": 1,
            "max": 240,
            "required": true
          },
          "scope": {
            "type": "string",
            "enum": ["sku","model"],
            "required": true
          },
          "documentType": {
            "type": "string",
            "enum": ["invoice","quote","order","internal","charge"],
            "required": true
          },
          "documentNo": nullableTextMax8000(),
          "version": nullableTextMax8000(),
          "documentDate": nullableTextMax8000(),
          "currency": nullableTextMax8000(),
          "unit": nullableTextMax8000(),
          "configuration": nullableTextMax8000(),
          "lensVariant": nullableTextMax8000(),
          "invoiceKind": nullableTextMax8000(),
          "quantity": nullableNumberMin0Max1000000000000(),
          "quantityMin": nullableNumberMin0Max1000000000000(),
          "quantityMax": nullableNumberMin0Max1000000000000(),
          "quantityBasis": nullableTextMax8000(),
          "unitPrice": nullableNumberMin0Max1000000000000(),
          "toolingFee": nullableNumberMin0Max1000000000000(),
          "otherCharges": {
            "type": "json"
          },
          "terms": nullableTextMax8000(),
          "reviewStatus": {
            "type": "string",
            "enum": ["verified","needs_review"],
            "required": true
          },
          "sentStatus": {
            "type": "string",
            "enum": ["unknown","sent"],
            "required": true
          },
          "sourceRefs": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "fileId": {
                  "type": "string",
                  "min": 1,
                  "max": 240,
                  "required": true
                },
                "sheet": nullableTextMax8000(),
                "cell": nullableTextMax8000(),
                "page": nullableIntegerMin0()
              },
              "required": true
            },
            "max": 1000
          },
          "notes": nullableTextMax8000()
        },
        "required": true
      },
      "max": 100000,
      "required": true
    },
    "issues": {
      "type": "array",
      "items": nullableJson(),
      "max": 100000
    },
    "excluded": {
      "type": "array",
      "items": nullableJson(),
      "max": 20000
    }
  }
} satisfies Record<string, WriteSchema>;
