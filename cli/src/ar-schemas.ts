import type {WriteField, WriteSchema} from './write-input.js';

const requiredText = () => ({type: "string", required: true} satisfies WriteField);
const textMin1Max160 = () => ({type: "string", min: 1, max: 160} satisfies WriteField);
const integerMin0 = () => ({type: "number", integer: true, min: 0} satisfies WriteField);
const requiredTextMin1Max160 = () => ({type: "string", min: 1, max: 160, required: true} satisfies WriteField);
const requiredIntegerMin0 = () => ({type: "number", integer: true, min: 0, required: true} satisfies WriteField);
const textMax160 = () => ({type: "string", max: 160} satisfies WriteField);
const boolean = () => ({type: "boolean"} satisfies WriteField);
const text = () => ({type: "string"} satisfies WriteField);
const requiredNullableIntegerMin0Max100000000000 = () => ({type: "number", integer: true, min: 0, max: 100000000000, required: true, nullable: true} satisfies WriteField);
const requiredTextMin1Max100 = () => ({type: "string", min: 1, max: 100, required: true} satisfies WriteField);
const textMax10000 = () => ({type: "string", max: 10000} satisfies WriteField);
const requiredTextMax2000 = () => ({type: "string", max: 2000, required: true} satisfies WriteField);
const requiredTextMin2Max3000 = () => ({type: "string", min: 2, max: 3000, required: true} satisfies WriteField);
const requiredTextMax160 = () => ({type: "string", max: 160, required: true} satisfies WriteField);

export const arSchemas = {
  "source-binding": {
    "token": requiredText(),
    "id": textMin1Max160(),
    "version": integerMin0(),
    "sourceKind": {
      "type": "string",
      "enum": ["project_charge","project_receipt","project_refund","project_allocation","service_record","service_receipt","handoff_business_source"],
      "required": true
    },
    "sourceId": requiredTextMin1Max160(),
    "sourceVersion": requiredIntegerMin0(),
    "customerId": requiredTextMin1Max160(),
    "teamId": textMax160(),
    "canonicalKey": {
      "type": "string",
      "max": 500
    },
    "reason": {
      "type": "string",
      "min": 2,
      "max": 1000,
      "required": true
    },
    "shipmentVerified": boolean(),
    "shipmentAmountCents": {
      "type": "number",
      "integer": true,
      "min": 0,
      "max": 100000000000
    },
    "currency": {
      "type": "string",
      "enum": ["CNY","USD","EUR","GBP","HKD","JPY","AUD","CAD"]
    }
  },
  "document-review": {
    "token": requiredText(),
    "sourceKind": {
      "type": "string",
      "enum": ["project_billing_document"],
      "required": true
    },
    "sourceId": requiredTextMin1Max160(),
    "expectedVersion": requiredIntegerMin0(),
    "teamId": requiredTextMin1Max160(),
    "paymentTermId": requiredTextMin1Max160(),
    "category": {
      "type": "string",
      "enum": ["sample","mold","bulk"],
      "required": true
    },
    "reviewId": textMin1Max160()
  },
  "document-issue": {
    "token": requiredText(),
    "sourceKind": {
      "type": "string",
      "enum": ["project_billing_document"],
      "required": true
    },
    "sourceId": requiredTextMin1Max160(),
    "expectedVersion": requiredIntegerMin0(),
    "teamId": requiredTextMin1Max160(),
    "paymentTermId": requiredTextMin1Max160(),
    "category": {
      "type": "string",
      "enum": ["sample","mold","bulk"],
      "required": true
    },
    "reviewId": textMin1Max160()
  },
  "milestone": {
    "token": requiredText(),
    "sourceKind": {
      "type": "string",
      "enum": ["project_billing_document"],
      "required": true
    },
    "sourceId": requiredTextMin1Max160(),
    "sourceVersion": requiredIntegerMin0(),
    "version": integerMin0(),
    "plannedShipDate": text(),
    "actualShipDate": text()
  },
  "invoice-import": {
    "customerId": requiredTextMin1Max160(),
    "sourceCutoff": text(),
    "scopeMode": {
      "type": "string",
      "enum": ["sequence","explicit"]
    },
    "sourceAsOf": {
      "type": "string",
      "required": true,
      "nullable": true
    },
    "invoices": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "invoiceNo": requiredTextMin1Max160(),
          "documentType": {
            "type": "string",
            "enum": ["PI","INVOICE","UNKNOWN"],
            "required": true
          },
          "invoiceDate": requiredText(),
          "currency": {
            "type": "string",
            "enum": ["CNY","USD","EUR","GBP","HKD","JPY","AUD","CAD",""],
            "required": true
          },
          "amountCents": requiredNullableIntegerMin0Max100000000000(),
          "sourceSheet": requiredTextMin1Max100(),
          "sourceCells": {
            "type": "array",
            "items": {
              "type": "string",
              "max": 100,
              "required": true
            },
            "max": 200,
            "required": true
          },
          "remarks": textMax10000(),
          "issues": {
            "type": "array",
            "items": requiredTextMax2000(),
            "max": 200,
            "required": true
          }
        },
        "required": true
      },
      "min": 1,
      "max": 200,
      "required": true
    },
    "statementRows": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "sourceRow": requiredIntegerMin0(),
          "invoiceNo": textMax160(),
          "date": {
            "type": "string",
            "max": 120
          },
          "chargeCents": requiredNullableIntegerMin0Max100000000000(),
          "receiptCents": requiredNullableIntegerMin0Max100000000000(),
          "balanceCents": {
            "type": "number",
            "integer": true,
            "min": -100000000000,
            "max": 100000000000,
            "required": true,
            "nullable": true
          },
          "remark": textMax10000()
        },
        "required": true
      },
      "max": 10000,
      "required": true
    },
    "issues": {
      "type": "array",
      "items": requiredTextMax2000(),
      "max": 1000,
      "required": true
    }
  },
  "invoice-note": {
    "id": requiredTextMin1Max160(),
    "version": requiredIntegerMin0(),
    "token": requiredText(),
    "note": textMax10000()
  },
  "invoice-reconcile": {
    "id": requiredTextMin1Max160(),
    "version": requiredIntegerMin0(),
    "token": requiredText(),
    "receivedCents": {
      "type": "number",
      "integer": true,
      "min": 0,
      "max": 100000000000,
      "required": true
    },
    "reason": {
      "type": "string",
      "min": 2,
      "max": 10000,
      "required": true
    }
  },
  "statement": {
    "customerId": requiredTextMin1Max160(),
    "currency": {
      "type": "string",
      "enum": ["CNY","USD","EUR","GBP","HKD","JPY","AUD","CAD"],
      "required": true
    },
    "asOf": requiredText(),
    "teamId": textMax160(),
    "token": requiredText()
  },
  "profile": {
    "customerId": requiredTextMin1Max160(),
    "version": requiredIntegerMin0(),
    "token": requiredText(),
    "documentTitle": requiredTextMin1Max160(),
    "language": {
      "type": "string",
      "enum": ["zh","en","bilingual"],
      "required": true
    },
    "statementColumns": {
      "type": "array",
      "items": requiredTextMin1Max160(),
      "min": 5,
      "max": 40,
      "required": true
    },
    "customFields": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "key": requiredText(),
          "labelZh": {
            "type": "string",
            "min": 1,
            "max": 80,
            "required": true
          },
          "labelEn": requiredTextMin1Max100(),
          "type": {
            "type": "string",
            "enum": ["text","number","date"],
            "required": true
          },
          "required": boolean()
        },
        "required": true
      },
      "max": 20,
      "required": true
    },
    "note": textMax10000()
  },
  "invoice-link": {
    "action": {
      "type": "string",
      "enum": ["link"],
      "required": true
    },
    "invoiceId": requiredTextMin1Max160(),
    "version": requiredIntegerMin0(),
    "token": requiredText(),
    "targetKind": {
      "type": "string",
      "enum": ["order","customer_project","project_billing_document","handoff_business_document","service_record","ar_invoice"],
      "required": true
    },
    "targetId": requiredTextMin1Max160(),
    "targetVersion": requiredIntegerMin0(),
    "note": requiredTextMin2Max3000()
  },
  "invoice-link-cancel": {
    "action": {
      "type": "string",
      "enum": ["cancel"],
      "required": true
    },
    "invoiceId": requiredTextMin1Max160(),
    "version": requiredIntegerMin0(),
    "token": requiredText(),
    "linkId": requiredTextMin1Max160(),
    "note": requiredTextMin2Max3000()
  },
  "invoice-extra": {
    "invoiceId": requiredTextMin1Max160(),
    "invoiceVersion": requiredIntegerMin0(),
    "version": requiredIntegerMin0(),
    "profileVersion": requiredIntegerMin0(),
    "token": requiredText(),
    "values": {
      "type": "json",
      "required": true
    }
  },
  "master-register": {
    "sourceIds": {
      "type": "array",
      "items": requiredTextMin1Max160(),
      "max": 500,
      "required": true
    },
    "invoiceCustomerIds": {
      "type": "array",
      "items": requiredTextMin1Max160(),
      "max": 100
    },
    "previewHash": requiredText(),
    "token": requiredText()
  },
  "master-save": {
    "id": requiredTextMin1Max160(),
    "version": requiredIntegerMin0(),
    "sourceHash": requiredText(),
    "token": requiredText(),
    "customerId": requiredTextMax160(),
    "teamId": requiredTextMax160(),
    "currency": {
      "type": "string",
      "enum": ["CNY","USD","EUR","GBP","HKD","JPY","AUD","CAD",""],
      "required": true
    },
    "amountBasis": {
      "type": "string",
      "enum": ["unknown","gross_receivable","opening_balance"],
      "required": true
    },
    "asOf": {
      "type": "string",
      "max": 10,
      "required": true,
      "nullable": true
    },
    "amountCents": {
      "type": "number",
      "integer": true,
      "min": -100000000000,
      "max": 100000000000,
      "required": true,
      "nullable": true
    },
    "receivedCents": {
      "type": "number",
      "integer": true,
      "min": -100000000000,
      "max": 100000000000,
      "required": true,
      "nullable": true
    },
    "balanceCents": {
      "type": "number",
      "integer": true,
      "min": -100000000000,
      "max": 100000000000,
      "required": true,
      "nullable": true
    },
    "reviewStatus": {
      "type": "string",
      "enum": ["pending","confirmed"],
      "required": true
    },
    "exchangeRate": {
      "type": "string",
      "max": 40
    },
    "receivingEntity": {
      "type": "string",
      "enum": ["doon_cn","moni_cn","doon_hk","doon_jp",""]
    },
    "paymentMethod": {
      "type": "string",
      "enum": ["bank_transfer","cash","wechat","alipay","cheque","platform","letter_of_credit",""]
    },
    "baseAmountCents": {
      "type": "number",
      "integer": true,
      "min": -100000000000,
      "max": 100000000000,
      "nullable": true
    },
    "baseBalanceCents": {
      "type": "number",
      "integer": true,
      "min": -100000000000,
      "max": 100000000000,
      "nullable": true
    },
    "note": textMax10000(),
    "reason": requiredTextMin2Max3000()
  },
  "master-link": {
    "id": requiredTextMin1Max160(),
    "version": requiredIntegerMin0(),
    "sourceHash": requiredText(),
    "token": requiredText(),
    "action": {
      "type": "string",
      "enum": ["link"],
      "required": true
    },
    "relation": {
      "type": "string",
      "enum": ["origin","same_receivable"],
      "required": true
    },
    "targetKind": {
      "type": "string",
      "enum": ["order","customer_project","project_billing_document","handoff_business_document","service_record","ar_invoice","project_charge","ar_order_pi"],
      "required": true
    },
    "targetId": requiredTextMin1Max160(),
    "targetVersion": requiredIntegerMin0(),
    "reason": requiredTextMin2Max3000()
  },
  "master-link-cancel": {
    "id": requiredTextMin1Max160(),
    "version": requiredIntegerMin0(),
    "sourceHash": requiredText(),
    "token": requiredText(),
    "action": {
      "type": "string",
      "enum": ["cancel"],
      "required": true
    },
    "linkId": requiredTextMin1Max160(),
    "reason": requiredTextMin2Max3000()
  }
} satisfies Record<string, WriteSchema>;
export const arPublicFields = ["CNY","EUR","GBP","HKD","USD","action","active","actorId","actualShipDate","additionalSources","after","allowed","amountBasis","amountCents","asOf","asOfDates","attachmentId","attachments","attribution","attributionBasis","balance","balanceCents","basis","batch","batchId","batches","before","beforeOrder","boundary","byCurrency","byCustomer","byTeam","canConfigure","canExport","canIssue","canReview","canSetMilestone","canWrite","cancelEvents","candidates","canonicalKey","cash","cashCents","cashEventCount","cashSign","category","chargeCents","chargeIds","company","confirmed","confirmedAmountCents","confirmedBalanceCents","confirmedCount","confirmedForStatement","confirmedReceivedCents","contentType","contributesToCash","contributesToProductionBalance","coreColumns","count","counts","createdAt","createdById","createdEntryIds","currency","customFields","customer","customerCode","customerId","customerLabel","customerPO","customers","dataQuality","date","details","documentDate","documentNo","documentTitle","documentType","documents","drawing","dueDate","dueDateRaw","duplicateConflict","duplicateCount","duplicateSources","end","entryCount","entryId","entryVersion","eventType","excluded","excludedLinkedCount","existingEntryCount","existingEntryIds","expectedVersion","exportCompany","exportTeamIds","extraValues","extraValuesId","filename","filter","generatedAt","hash","historicalAmounts","historicalBalanceCents","historicalReceivedCents","history","id","includedCount","includedInTotals","index","invoiceCount","invoiceCustomerIds","invoiceDate","invoiceDateRaw","invoiceGroupCount","invoiceId","invoiceNo","invoiceVersion","invoices","issueId","issuedAt","issues","item","key","kind","knownAmountCents","knownBalanceCents","knownReceivableCents","knownReceivedCents","label","labelEn","labelZh","language","legacyEntryCount","lines","link","linkId","linkedCount","links","members","message","milestone","milestoneVersion","mixedAsOf","name","negativeSourceCount","netCashCents","netCents","newEntryCount","note","offsetDays","openCount","optionalColumns","orderId","orderNo","originalAmountDecimal","originalDate","overdueCents","overlapCount","paymentRemark","paymentStatus","paymentTermId","paymentTermName","paymentTermsRaw","payments","pending","pendingCount","pendingDueCents","performance","period","periodType","plan","plannedShipDate","poPlRaw","precisionIssueCount","prepayCents","preview","previewHash","previousId","profile","profileId","profileVersion","profiles","projectId","projectNo","proofCount","quantity","readOnly","reason","receiptCents","receipts","receiptsCents","receivableCents","receivables","receivedCents","recordId","refundsCents","registeredCount","registration","relation","relations","remark","remarkRaw","remarks","required","reviewId","reviewStatus","reviewedAt","reviewerId","rows","schemaSnapshot","scope","selected","settledCount","shipment","shipmentAmountCents","shipmentCents","shipmentCount","shipmentVerified","shipments","size","sourceAmountCents","sourceAmountExactCents","sourceAmountIssue","sourceAsOf","sourceAttachmentId","sourceBalanceCents","sourceBatchSnapshots","sourceCells","sourceChanged","sourceChangedCount","sourceCutoff","sourceHash","sourceId","sourceIds","sourceIssues","sourceKind","sourceReceivedCents","sourceRow","sourceSheet","sourceSnapshot","sourceSnapshots","sourceVersion","start","statement","statementColumns","statementIssue","statementRows","statements","status","targetChanged","targetId","targetKind","targetUnavailable","targetVersion","teamId","teamIds","teamName","teams","title","totals","totalsByCurrency","traceLinks","trigger","type","undatedCashCount","unknownAsOfCount","unknownBalanceCount","unknownReceivableCount","unknownReceivedCount","unregisteredCount","unvaluedShipmentCount","updatedAt","updatedById","values","version","view","warnings"] as const;
