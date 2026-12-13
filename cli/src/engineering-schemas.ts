import type {WriteField, WriteSchema} from './write-input.js';

const textMax160 = () => ({type: "string", max: 160} satisfies WriteField);
const textMax120 = () => ({type: "string", max: 120} satisfies WriteField);
const text = () => ({type: "string"} satisfies WriteField);
const nullableIntegerMin0Max100000 = () => ({type: "number", integer: true, min: 0, max: 100000, nullable: true} satisfies WriteField);
const textMax3000 = () => ({type: "string", max: 3000} satisfies WriteField);
const textMax12000 = () => ({type: "string", max: 12000} satisfies WriteField);
const textMax500 = () => ({type: "string", max: 500} satisfies WriteField);
const requiredTextMin1Max160 = () => ({type: "string", min: 1, max: 160, required: true} satisfies WriteField);
const textMax16000 = () => ({type: "string", max: 16000} satisfies WriteField);
const textMax6000 = () => ({type: "string", max: 6000} satisfies WriteField);
const integerMin0 = () => ({type: "number", integer: true, min: 0} satisfies WriteField);
const textMin8Max160 = () => ({type: "string", min: 8, max: 160} satisfies WriteField);
const requiredTextMin1Max240 = () => ({type: "string", min: 1, max: 240, required: true} satisfies WriteField);
const requiredText = () => ({type: "string", required: true} satisfies WriteField);
const requiredTextMin1Max800 = () => ({type: "string", min: 1, max: 800, required: true} satisfies WriteField);
const requiredIntegerMin0 = () => ({type: "number", integer: true, min: 0, required: true} satisfies WriteField);
const textMax10 = () => ({type: "string", max: 10} satisfies WriteField);
const requiredTextMin3Max3000 = () => ({type: "string", min: 3, max: 3000, required: true} satisfies WriteField);
const requiredIntegerMin0Max10000000 = () => ({type: "number", integer: true, min: 0, max: 10000000, required: true} satisfies WriteField);

export const engineeringSchemas = {
  "drawing": {
    "customerId": textMax160(),
    "customerCode": textMax160(),
    "drawingType": textMax120(),
    "requestedDate": text(),
    "newCount": nullableIntegerMin0Max100000(),
    "revisionCount": nullableIntegerMin0Max100000(),
    "requester": textMax160(),
    "modelNo": textMax3000(),
    "drawingNotes": textMax12000(),
    "assigneeId": textMax160(),
    "assignee": textMax500(),
    "assignees": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": textMax160(),
          "name": requiredTextMin1Max160()
        },
        "required": true
      },
      "max": 20
    },
    "deadline": text(),
    "completedDate": text(),
    "approval": {
      "type": "string",
      "enum": ["待审核","通过","退回"]
    },
    "status": {
      "type": "string",
      "enum": ["待分配","画图中","待审核","已完成","已交接","已取消","历史待核对"]
    },
    "sheetStatus": {
      "type": "string",
      "enum": ["⌛️","❗❗"]
    },
    "upstreamDepartment": textMax120(),
    "priority": {
      "type": "string",
      "enum": ["普通","紧急"]
    },
    "requirement": textMax16000(),
    "downstream": textMax160(),
    "deliveredDate": text(),
    "deliveryNote": textMax6000()
  },
  "drawingSave": {
    "customerId": textMax160(),
    "customerCode": textMax160(),
    "drawingType": textMax120(),
    "requestedDate": text(),
    "newCount": nullableIntegerMin0Max100000(),
    "revisionCount": nullableIntegerMin0Max100000(),
    "requester": textMax160(),
    "modelNo": textMax3000(),
    "drawingNotes": textMax12000(),
    "assigneeId": textMax160(),
    "assignee": textMax500(),
    "assignees": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": textMax160(),
          "name": requiredTextMin1Max160()
        },
        "required": true
      },
      "max": 20
    },
    "deadline": text(),
    "completedDate": text(),
    "approval": {
      "type": "string",
      "enum": ["待审核","通过","退回"]
    },
    "status": {
      "type": "string",
      "enum": ["待分配","画图中","待审核","已完成","已交接","已取消","历史待核对"]
    },
    "sheetStatus": {
      "type": "string",
      "enum": ["⌛️","❗❗"]
    },
    "upstreamDepartment": textMax120(),
    "priority": {
      "type": "string",
      "enum": ["普通","紧急"]
    },
    "requirement": textMax16000(),
    "downstream": textMax160(),
    "deliveredDate": text(),
    "deliveryNote": textMax6000(),
    "id": {
      "type": "string",
      "min": 1,
      "max": 800
    },
    "version": integerMin0(),
    "token": textMin8Max160(),
    "tableEntry": {
      "type": "boolean"
    }
  },
  "drawingImport": {
    "format": {
      "type": "string",
      "enum": ["doon-engineering-drawing-import-v1"],
      "required": true
    },
    "source": {
      "type": "object",
      "properties": {
        "filename": requiredTextMin1Max240(),
        "sheet": requiredTextMin1Max160(),
        "sha256": requiredText()
      },
      "required": true
    },
    "rows": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "customerId": textMax160(),
          "customerCode": textMax160(),
          "drawingType": textMax120(),
          "requestedDate": text(),
          "newCount": nullableIntegerMin0Max100000(),
          "revisionCount": nullableIntegerMin0Max100000(),
          "requester": textMax160(),
          "modelNo": textMax3000(),
          "drawingNotes": textMax12000(),
          "assigneeId": textMax160(),
          "assignee": textMax500(),
          "assignees": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "id": textMax160(),
                "name": requiredTextMin1Max160()
              },
              "required": true
            },
            "max": 20
          },
          "deadline": text(),
          "completedDate": text(),
          "approval": {
            "type": "string",
            "enum": ["待审核","通过","退回"]
          },
          "status": {
            "type": "string",
            "enum": ["待分配","画图中","待审核","已完成","已交接","已取消","历史待核对"]
          },
          "sheetStatus": {
            "type": "string",
            "enum": ["⌛️","❗❗"]
          },
          "upstreamDepartment": textMax120(),
          "priority": {
            "type": "string",
            "enum": ["普通","紧急"]
          },
          "requirement": textMax16000(),
          "downstream": textMax160(),
          "deliveredDate": text(),
          "deliveryNote": textMax6000(),
          "sourceRow": {
            "type": "number",
            "integer": true,
            "min": 1,
            "max": 1000000,
            "required": true
          },
          "rawColumns": {
            "type": "json",
            "required": true
          },
          "qualityIssues": {
            "type": "array",
            "items": {
              "type": "string",
              "max": 500,
              "required": true
            },
            "max": 100
          }
        },
        "required": true
      },
      "min": 1,
      "max": 5000,
      "required": true
    }
  },
  "sopCreate": {
    "drawingRecordId": requiredTextMin1Max800(),
    "modelNo": {
      "type": "string",
      "min": 1,
      "max": 3000,
      "required": true
    },
    "targetVersion": textMax120(),
    "requirement": {
      "type": "string",
      "min": 1,
      "max": 12000,
      "required": true
    },
    "token": {
      "type": "string",
      "min": 8,
      "max": 160,
      "required": true
    }
  },
  "sopAction": {
    "id": requiredTextMin1Max800(),
    "version": requiredIntegerMin0()
  },
  "process": {
    "id": {
      "type": "string",
      "min": 1,
      "max": 160
    },
    "version": integerMin0(),
    "token": textMin8Max160(),
    "type": {
      "type": "string",
      "enum": ["rfq","sample","engineering-change","iqc","material-kit","warehouse","first-article","process-quality","outsourcing-quality","oqc","packaging","shipment-release","supplier-reconciliation","complaint"],
      "required": true
    },
    "customerId": textMax160(),
    "orderId": textMax160(),
    "teamId": textMax160(),
    "title": requiredTextMin1Max240(),
    "batch": textMax160(),
    "ownerId": textMax160(),
    "responsibleId": textMax160(),
    "plannedDate": text(),
    "actualDate": text(),
    "status": {
      "type": "string",
      "enum": ["待处理","进行中","受阻","待核实","已完成","已取消"]
    },
    "inputBasis": textMax6000(),
    "inputVersion": {
      "type": "string",
      "max": 240
    },
    "outputEvidence": textMax6000(),
    "gateStatus": {
      "type": "string",
      "enum": ["待核实","待检","通过","不通过","不适用"]
    },
    "blocker": textMax6000(),
    "nextAction": textMax3000(),
    "nextOwnerId": textMax160(),
    "nextDueDate": text(),
    "notes": textMax6000(),
    "details": {
      "type": "json"
    }
  }
} satisfies Record<string, WriteSchema>;
export const projectEngineeringSchemas = {
  "drawing": {
    "token": requiredText(),
    "projectId": requiredTextMin1Max160(),
    "roundId": requiredTextMin1Max160(),
    "itemIds": {
      "type": "array",
      "items": requiredTextMin1Max160(),
      "max": 300
    },
    "type": {
      "type": "string",
      "enum": ["customer","2d","3d","artwork","packing"],
      "required": true
    },
    "drawingNo": requiredTextMin1Max160(),
    "revision": requiredTextMin1Max160(),
    "previousId": textMax160(),
    "pairedDrawingId": textMax160(),
    "attachmentIds": {
      "type": "array",
      "items": requiredTextMin1Max160(),
      "max": 300
    },
    "changeNote": textMax3000()
  },
  "drawing-withdraw": {
    "id": requiredTextMin1Max160(),
    "version": requiredIntegerMin0(),
    "reason": {
      "type": "string",
      "min": 3,
      "max": 2000,
      "required": true
    }
  },
  "confirmation": {
    "token": requiredText(),
    "projectId": requiredTextMin1Max160(),
    "roundId": requiredTextMin1Max160(),
    "drawingId": requiredTextMin1Max160(),
    "itemIds": {
      "type": "array",
      "items": requiredTextMin1Max160(),
      "max": 300
    },
    "decision": {
      "type": "string",
      "enum": ["approved","conditional","rejected"],
      "required": true
    },
    "contact": requiredTextMin1Max160(),
    "date": textMax10(),
    "evidence": requiredTextMin3Max3000(),
    "conditions": textMax3000(),
    "attachmentIds": {
      "type": "array",
      "items": requiredTextMin1Max160(),
      "max": 300
    }
  },
  "quote-link": {
    "token": requiredText(),
    "projectId": requiredTextMin1Max160(),
    "roundId": requiredTextMin1Max160(),
    "itemIds": {
      "type": "array",
      "items": requiredTextMin1Max160(),
      "max": 300
    },
    "quoteId": requiredTextMin1Max160(),
    "quoteVersion": requiredIntegerMin0(),
    "lineIds": {
      "type": "array",
      "items": requiredTextMin1Max160(),
      "max": 300
    },
    "acceptedBy": requiredTextMin1Max160(),
    "acceptedDate": textMax10(),
    "evidence": requiredTextMin3Max3000()
  },
  "sample-release": {
    "token": requiredText(),
    "projectId": requiredTextMin1Max160(),
    "roundId": requiredTextMin1Max160(),
    "roundVersion": requiredIntegerMin0(),
    "purpose": {
      "type": "string",
      "enum": ["development","revision","color","sales_sample","preproduction"],
      "required": true
    },
    "scope": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "itemId": requiredTextMin1Max160(),
          "quantity": requiredIntegerMin0Max10000000()
        },
        "required": true
      },
      "min": 1,
      "max": 300,
      "required": true
    },
    "drawingIds": {
      "type": "array",
      "items": requiredTextMin1Max160(),
      "max": 300
    },
    "quoteLinkId": textMax160(),
    "ownerId": requiredTextMin1Max160(),
    "requiredDate": textMax10(),
    "note": textMax3000()
  },
  "sample-update": {
    "id": requiredTextMin1Max160(),
    "version": requiredIntegerMin0(),
    "status": {
      "type": "string",
      "enum": ["pending","accepted","making","qc","ready","closed","cancelled"],
      "required": true
    },
    "plannedDate": textMax10(),
    "note": textMax3000()
  },
  "sample-promise": {
    "id": requiredTextMin1Max160(),
    "version": requiredIntegerMin0(),
    "promisedDate": textMax10(),
    "promiseNote": requiredTextMin3Max3000()
  },
  "sample-dispatch": {
    "token": requiredText(),
    "projectId": requiredTextMin1Max160(),
    "sampleId": requiredTextMin1Max160(),
    "lines": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "itemId": requiredTextMin1Max160(),
          "quantity": requiredIntegerMin0Max10000000()
        },
        "required": true
      },
      "min": 1,
      "max": 300,
      "required": true
    },
    "carrier": requiredTextMin1Max160(),
    "trackingNo": requiredTextMin1Max160(),
    "recipient": requiredTextMin1Max160(),
    "address": textMax3000(),
    "shipDate": textMax10(),
    "receivedDate": textMax10(),
    "note": textMax3000(),
    "attachmentIds": {
      "type": "array",
      "items": requiredTextMin1Max160(),
      "max": 300
    }
  },
  "dispatch-receive": {
    "id": requiredTextMin1Max160(),
    "version": requiredIntegerMin0(),
    "receivedDate": textMax10()
  },
  "sample-feedback": {
    "token": requiredText(),
    "projectId": requiredTextMin1Max160(),
    "sampleId": requiredTextMin1Max160(),
    "itemId": requiredTextMin1Max160(),
    "decision": {
      "type": "string",
      "enum": ["approved","conditional","revise","rejected"],
      "required": true
    },
    "contact": requiredTextMin1Max160(),
    "date": textMax10(),
    "evidence": requiredTextMin3Max3000(),
    "note": textMax3000(),
    "attachmentIds": {
      "type": "array",
      "items": requiredTextMin1Max160(),
      "max": 300
    }
  },
  "bulk-link": {
    "token": requiredText(),
    "projectId": requiredTextMin1Max160(),
    "roundId": requiredTextMin1Max160(),
    "roundVersion": requiredIntegerMin0(),
    "orderLinks": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "itemId": requiredTextMin1Max160(),
          "orderId": requiredTextMin1Max160(),
          "quantity": requiredIntegerMin0Max10000000(),
          "orderVersion": requiredIntegerMin0()
        },
        "required": true
      },
      "min": 1,
      "max": 300,
      "required": true
    },
    "drawingIds": {
      "type": "array",
      "items": requiredTextMin1Max160(),
      "max": 300
    },
    "quoteLinkId": textMax160()
  }
} satisfies Record<string, WriteSchema>;
export const engineeringProcessDetails = {
  "sample": {
    "gateReason": textMax3000(),
    "documentRef": textMax3000(),
    "sampleVersion": textMax3000(),
    "sampleQuantity": {
      "type": "number",
      "integer": true,
      "min": 0,
      "max": 10000000
    },
    "sampleResult": textMax3000(),
    "signoffRef": textMax3000()
  },
  "engineering-change": {
    "gateReason": textMax3000(),
    "documentRef": textMax3000(),
    "previousVersion": textMax3000(),
    "newVersion": textMax3000(),
    "changeReason": textMax3000(),
    "impactScope": textMax3000(),
    "approvalRef": textMax3000()
  }
} satisfies Record<string, WriteSchema>;
