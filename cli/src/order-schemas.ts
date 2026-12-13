import type {WriteField, WriteSchema} from './write-input.js';

const requiredText = () => ({type: "string", required: true} satisfies WriteField);
const textMin1Max160 = () => ({type: "string", min: 1, max: 160} satisfies WriteField);
const integerMin0 = () => ({type: "number", integer: true, min: 0} satisfies WriteField);
const requiredTextMin1Max160 = () => ({type: "string", min: 1, max: 160, required: true} satisfies WriteField);
const textMax160 = () => ({type: "string", max: 160} satisfies WriteField);
const requiredTextMin1Max240 = () => ({type: "string", min: 1, max: 240, required: true} satisfies WriteField);
const textMax30 = () => ({type: "string", max: 30} satisfies WriteField);
const requiredIntegerMin0 = () => ({type: "number", integer: true, min: 0, required: true} satisfies WriteField);
const textMax6000 = () => ({type: "string", max: 6000} satisfies WriteField);
const requiredTextMin1Max300 = () => ({type: "string", max: 300, min: 1, required: true} satisfies WriteField);
const requiredTextMax1000 = () => ({type: "string", max: 1000, required: true} satisfies WriteField);
const textMin1Max300 = () => ({type: "string", max: 300, min: 1} satisfies WriteField);
const requiredTextMax4000 = () => ({type: "string", max: 4000, required: true} satisfies WriteField);
const requiredTextMax500 = () => ({type: "string", max: 500, required: true} satisfies WriteField);
const requiredNullableTextMax32000 = () => ({type: "string", max: 32000, required: true, nullable: true} satisfies WriteField);
const nullableTextMax32000 = () => ({type: "string", max: 32000, nullable: true} satisfies WriteField);
const requiredTextMax10 = () => ({type: "string", max: 10, required: true} satisfies WriteField);
const requiredTextMax100 = () => ({type: "string", max: 100, required: true} satisfies WriteField);
const requiredTextMax200 = () => ({type: "string", max: 200, required: true} satisfies WriteField);
const requiredTextMax40 = () => ({type: "string", max: 40, required: true} satisfies WriteField);
const requiredTextMax30 = () => ({type: "string", max: 30, required: true} satisfies WriteField);
const textMax10 = () => ({type: "string", max: 10} satisfies WriteField);
const textMax500 = () => ({type: "string", max: 500} satisfies WriteField);
const textMax3000 = () => ({type: "string", max: 3000} satisfies WriteField);
const textMax240 = () => ({type: "string", max: 240} satisfies WriteField);
const textMax10000 = () => ({type: "string", max: 10000} satisfies WriteField);
const textMax120 = () => ({type: "string", max: 120} satisfies WriteField);
const textMax20 = () => ({type: "string", max: 20} satisfies WriteField);
const textMax1000 = () => ({type: "string", max: 1000} satisfies WriteField);
const textMax12000 = () => ({type: "string", max: 12000} satisfies WriteField);

export const orderSchemas = {
  "save": {
    "token": requiredText(),
    "id": textMin1Max160(),
    "expectedVersion": integerMin0(),
    "kind": {
      "type": "string",
      "enum": ["source","document"],
      "required": true
    },
    "type": {
      "type": "string",
      "min": 1,
      "max": 100,
      "required": true
    },
    "customerId": requiredTextMin1Max160(),
    "projectId": textMax160(),
    "orderId": textMax160(),
    "number": requiredTextMin1Max240(),
    "fields": {
      "type": "json",
      "required": true
    },
    "lines": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "orderLineId": textMax160(),
          "description": {
            "type": "string",
            "min": 1,
            "max": 1000,
            "required": true
          },
          "quantity": {
            "type": "number",
            "integer": true,
            "min": 0,
            "max": 100000000,
            "required": true
          },
          "unitPrice": textMax30()
        },
        "required": true
      },
      "max": 50,
      "required": true
    },
    "originRefs": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": requiredTextMin1Max160(),
          "kind": {
            "type": "string",
            "enum": ["order","engineering_drawing","service_record"],
            "required": true
          },
          "version": requiredIntegerMin0()
        },
        "required": true
      },
      "max": 50
    },
    "sourceRefs": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": requiredTextMin1Max160(),
          "version": requiredIntegerMin0()
        },
        "required": true
      },
      "max": 50,
      "required": true
    }
  },
  "action": {
    "token": requiredText(),
    "id": requiredTextMin1Max160(),
    "expectedVersion": requiredIntegerMin0(),
    "note": textMax6000()
  },
  "generate": {
    "token": requiredText(),
    "sourceId": requiredTextMin1Max160(),
    "sourceVersion": requiredIntegerMin0(),
    "type": {
      "type": "string",
      "enum": ["pi","invoice","packing","paymentrequest","waybill"],
      "required": true
    },
    "number": requiredTextMin1Max240(),
    "piId": textMax160(),
    "piVersion": integerMin0(),
    "targetId": textMin1Max160(),
    "expectedVersion": integerMin0()
  },
  "source": {
    "schemaVersion": {
      "type": "number",
      "enum": [1],
      "required": true
    },
    "orderNo": requiredTextMin1Max300(),
    "customer": requiredTextMin1Max300(),
    "productType": {
      "type": "string",
      "max": 300,
      "required": true
    },
    "customerPO": requiredTextMax1000(),
    "documentType": {
      "type": "string",
      "enum": ["Sales Order Confirmation"],
      "required": true
    },
    "source": {
      "type": "object",
      "properties": {
        "filename": requiredTextMin1Max300(),
        "sha256": requiredText(),
        "sheet": requiredTextMin1Max300(),
        "detailRange": requiredTextMin1Max300()
      },
      "required": true
    },
    "dictionaryVersion": textMin1Max300(),
    "dictionarySha256": {
      "type": "string"
    },
    "warnings": {
      "type": "array",
      "items": requiredTextMax4000(),
      "max": 300,
      "required": true
    },
    "lines": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "max": 160,
            "min": 1,
            "required": true
          },
          "sourceRow": {
            "type": "number",
            "integer": true,
            "min": 1,
            "max": 1048576,
            "required": true
          },
          "drawing": requiredTextMax500(),
          "model": requiredTextMax500(),
          "color": requiredTextMax500(),
          "sku": requiredTextMax500(),
          "quantity": {
            "type": "number",
            "min": 0,
            "max": 1000000000,
            "required": true
          },
          "unit": {
            "type": "string",
            "max": 80,
            "min": 1,
            "required": true
          },
          "sampleQuantity": {
            "type": "number",
            "min": 0,
            "max": 1000000000,
            "required": true,
            "nullable": true
          },
          "unitPrice": requiredTextMax500(),
          "deliveryText": requiredTextMax4000(),
          "colorFields": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "sourceColumn": requiredText(),
                "sourceLabel": requiredTextMax1000(),
                "sourceCell": requiredTextMin1Max300(),
                "value": requiredNullableTextMax32000(),
                "status": {
                  "type": "string",
                  "enum": ["adopted","pending","composite"],
                  "required": true
                },
                "standardZh": requiredTextMax1000(),
                "standardEn": requiredTextMax1000(),
                "qualifier": requiredTextMax4000(),
                "candidates": {
                  "type": "array",
                  "items": {
                    "type": "string",
                    "max": 1000,
                    "min": 1,
                    "required": true
                  },
                  "max": 100,
                  "required": true
                }
              },
              "required": true
            },
            "max": 300,
            "required": true
          },
          "rawFields": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "column": requiredText(),
                "label": requiredTextMax1000(),
                "cell": requiredTextMin1Max300(),
                "value": requiredNullableTextMax32000(),
                "sourceAnchor": textMin1Max300(),
                "sourceRange": {
                  "type": "string",
                  "max": 300,
                  "min": 1,
                  "nullable": true
                },
                "formula": nullableTextMax32000(),
                "cachedValue": nullableTextMax32000(),
                "hidden": {
                  "type": "boolean"
                }
              },
              "required": true
            },
            "max": 300,
            "required": true
          },
          "notes": {
            "type": "array",
            "items": requiredTextMax4000(),
            "max": 100,
            "required": true
          }
        },
        "required": true
      },
      "min": 1,
      "max": 1000,
      "required": true
    }
  },
  "kingdee": {
    "billDate": requiredTextMax10(),
    "customerNumber": requiredTextMax100(),
    "employeeName": requiredTextMax200(),
    "currencyName": requiredTextMax100(),
    "exchangeRate": requiredTextMax40(),
    "businessType": requiredTextMax30(),
    "taxMode": {
      "type": "string",
      "enum": ["","exclusive","inclusive"],
      "required": true
    },
    "customerPO": requiredTextMax1000(),
    "remark": {
      "type": "string",
      "max": 2000,
      "required": true
    },
    "lines": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "sourceLineId": {
            "type": "string",
            "max": 160,
            "min": 1,
            "required": true
          },
          "categoryCode": requiredTextMax30(),
          "drawing": requiredTextMax100(),
          "customerModel": requiredTextMax100(),
          "finishCode": requiredTextMax200(),
          "color": requiredTextMax100(),
          "quantity": requiredTextMax40(),
          "unitName": {
            "type": "string",
            "max": 80,
            "required": true
          },
          "unitPrice": requiredTextMax40(),
          "taxRate": requiredTextMax40(),
          "isFree": {
            "type": "boolean",
            "required": true
          },
          "deliveryDate": requiredTextMax10(),
          "remark": requiredTextMax1000()
        },
        "required": true
      },
      "min": 1,
      "max": 1000,
      "required": true
    }
  }
} satisfies Record<string, WriteSchema>;
export const businessForms = {
  "po": {
    "date": textMax10(),
    "currency": {
      "type": "string",
      "enum": ["","CNY","USD","EUR","GBP","HKD"]
    },
    "buyer": textMax500(),
    "seller": textMax500(),
    "billingAddress": textMax6000(),
    "shippingAddress": textMax6000(),
    "paymentTerms": textMax6000(),
    "depositPercent": textMax30(),
    "tradeTerms": textMax3000(),
    "paymentDueDate": textMax10(),
    "delivery": textMax3000(),
    "path": textMax3000(),
    "confirmedBy": textMax240(),
    "notes": textMax10000(),
    "reference": textMax240()
  },
  "engineering_drawing": {
    "path": textMax3000(),
    "confirmedBy": textMax240(),
    "notes": textMax10000(),
    "style": textMax240(),
    "versionLabel": textMax120(),
    "title": textMax500(),
    "drawingNumber": textMax240(),
    "date": textMax10(),
    "customerConfirmation": textMax6000(),
    "productionAdoption": textMax6000(),
    "linkedDrawingId": textMax160()
  },
  "engineering_quote": {
    "path": textMax3000(),
    "confirmedBy": textMax240(),
    "notes": textMax10000(),
    "style": textMax240(),
    "versionLabel": textMax120(),
    "title": textMax500(),
    "date": textMax10(),
    "currency": {
      "type": "string",
      "enum": ["","CNY","USD","EUR","GBP","HKD"]
    },
    "salesReferencePrice": textMax30()
  },
  "production_order": {
    "path": textMax3000(),
    "confirmedBy": textMax240(),
    "notes": textMax10000(),
    "style": textMax240(),
    "dueDate": textMax10(),
    "pmcId": textMax160(),
    "requirements": textMax10000(),
    "materials": textMax6000(),
    "depositPercent": textMax30(),
    "receivableId": textMax160(),
    "depositEvidence": textMax6000(),
    "engineeringTaskId": textMax160(),
    "materialState": {
      "type": "string",
      "enum": ["未开始","备料中","缺料","物料齐备"]
    },
    "purchaseState": {
      "type": "string",
      "enum": ["未开始","采购中","待到料","采购完成","无需采购"]
    },
    "materialDue": textMax10(),
    "plannedStart": textMax10(),
    "progressNote": textMax6000()
  },
  "production_shipment": {
    "path": textMax3000(),
    "confirmedBy": textMax240(),
    "notes": textMax10000(),
    "shippingContact": textMax240(),
    "shippingPhone": textMax240(),
    "courierAccount": textMax240(),
    "cartonCount": textMax20(),
    "netWeight": textMax30(),
    "grossWeight": textMax30(),
    "cartonDimensions": textMax1000(),
    "cartonDetails": textMax6000(),
    "date": textMax10(),
    "shippingAddress": textMax6000(),
    "piId": textMax160()
  },
  "finance_file": {
    "path": textMax3000(),
    "confirmedBy": textMax240(),
    "notes": textMax10000(),
    "date": textMax10(),
    "currency": {
      "type": "string",
      "enum": ["","CNY","USD","EUR","GBP","HKD"]
    },
    "category": {
      "type": "string",
      "enum": ["deposit","balance","refund","statement","taxinvoice","other"],
      "required": true
    },
    "amount": textMax30(),
    "actualState": {
      "type": "string",
      "enum": ["客户付款凭证","退款申请","对账资料","税务发票资料","其他资料"]
    },
    "period": textMax240()
  },
  "finance_request": {
    "path": textMax3000(),
    "confirmedBy": textMax240(),
    "notes": textMax10000(),
    "dueDate": textMax10(),
    "recipientId": textMax160(),
    "requestType": {
      "type": "string",
      "enum": ["收款核对","对账","退款核对"],
      "required": true
    },
    "body": textMax12000(),
    "result": textMax12000()
  },
  "document": {
    "date": textMax10(),
    "currency": {
      "type": "string",
      "enum": ["","CNY","USD","EUR","GBP","HKD"]
    },
    "buyer": textMax500(),
    "seller": textMax500(),
    "billingAddress": textMax6000(),
    "shippingAddress": textMax6000(),
    "paymentTerms": textMax6000(),
    "depositPercent": textMax30(),
    "tradeTerms": textMax3000(),
    "paymentDueDate": textMax10(),
    "delivery": textMax3000(),
    "shippingContact": textMax240(),
    "shippingPhone": textMax240(),
    "courierAccount": textMax240(),
    "cartonCount": textMax20(),
    "netWeight": textMax30(),
    "grossWeight": textMax30(),
    "cartonDimensions": textMax1000(),
    "cartonDetails": textMax6000(),
    "reference": textMax240(),
    "notes": textMax10000(),
    "templateLabel": textMax500(),
    "manualBasis": textMax6000()
  }
} satisfies Record<string, WriteSchema>;
