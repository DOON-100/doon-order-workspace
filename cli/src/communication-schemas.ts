import type {WriteField, WriteSchema} from './write-input.js';

const textMin1Max160 = () => ({type: "string", min: 1, max: 160} satisfies WriteField);
const requiredTextMin1Max120 = () => ({type: "string", min: 1, max: 120, required: true} satisfies WriteField);
const requiredTextMin1Max160 = () => ({type: "string", min: 1, max: 160, required: true} satisfies WriteField);
const requiredBoolean = () => ({type: "boolean", required: true} satisfies WriteField);
const requiredTextMin1Max3000 = () => ({type: "string", min: 1, max: 3000, required: true} satisfies WriteField);
const textMax160 = () => ({type: "string", max: 160} satisfies WriteField);
const textMax400 = () => ({type: "string", max: 400} satisfies WriteField);
const requiredTextMin1Max300 = () => ({type: "string", min: 1, max: 300, required: true} satisfies WriteField);
const textMax100000 = () => ({type: "string", max: 100000} satisfies WriteField);
const textMax3000 = () => ({type: "string", max: 3000} satisfies WriteField);
const requiredText = () => ({type: "string", required: true} satisfies WriteField);
const textMax6000 = () => ({type: "string", max: 6000} satisfies WriteField);

export const communicationSchemas = {
  "account": {
    "id": textMin1Max160(),
    "channel": {
      "type": "string",
      "enum": ["email","whatsapp"],
      "required": true
    },
    "label": requiredTextMin1Max120(),
    "address": {
      "type": "string",
      "min": 1,
      "max": 200,
      "required": true
    },
    "ownerId": requiredTextMin1Max160(),
    "active": requiredBoolean(),
    "reason": requiredTextMin1Max3000(),
    "grants": {
      "type": "json"
    }
  },
  "message": {
    "id": textMin1Max160(),
    "accountId": requiredTextMin1Max160(),
    "customerId": textMax160(),
    "projectId": textMax160(),
    "orderId": textMax160(),
    "direction": {
      "type": "string",
      "enum": ["incoming","outgoing"],
      "required": true
    },
    "sender": textMax400(),
    "recipient": textMax400(),
    "conversationType": {
      "type": "string",
      "enum": ["direct","customer_group","internal_group"],
      "required": true
    },
    "conversation": textMax400(),
    "occurredAt": {
      "type": "string",
      "min": 1,
      "max": 30,
      "required": true
    },
    "title": requiredTextMin1Max300(),
    "sourceText": textMax100000(),
    "draftText": textMax100000(),
    "sourceNote": textMax3000(),
    "missingInfo": textMax3000()
  },
  "link": {
    "id": requiredTextMin1Max160(),
    "customerId": requiredTextMin1Max160(),
    "projectId": textMax160(),
    "orderId": textMax160(),
    "reason": requiredTextMin1Max3000()
  },
  "process": {
    "id": requiredTextMin1Max160(),
    "processed": requiredBoolean()
  },
  "bind": {
    "id": requiredTextMin1Max160(),
    "accountId": requiredTextMin1Max160(),
    "reason": requiredTextMin1Max3000()
  },
  "receive": {
    "id": requiredTextMin1Max160()
  },
  "unified": {
    "id": textMin1Max160(),
    "customerId": requiredTextMin1Max160(),
    "projectId": textMax160(),
    "orderId": textMax160(),
    "channel": {
      "type": "string",
      "enum": ["email","whatsapp","wechat","phone","meeting","other"],
      "required": true
    },
    "title": requiredTextMin1Max300(),
    "sourceText": textMax100000(),
    "sourceReference": textMax3000(),
    "occurredAt": {
      "type": "string",
      "max": 10
    },
    "draftText": textMax100000(),
    "internalNote": {
      "type": "string",
      "max": 10000
    }
  },
  "submit": {
    "id": requiredTextMin1Max160(),
    "expectedSourceHash": requiredText(),
    "expectedContentHash": requiredText(),
    "comment": textMax6000()
  },
  "return": {
    "id": requiredTextMin1Max160(),
    "expectedSourceHash": requiredText(),
    "expectedContentHash": requiredText(),
    "comment": {
      "type": "string",
      "min": 1,
      "max": 6000,
      "required": true
    }
  },
  "complete-review": {
    "id": requiredTextMin1Max160(),
    "expectedSourceHash": requiredText(),
    "expectedContentHash": requiredText(),
    "comment": textMax6000()
  },
  "mailbox": {
    "memberId": requiredTextMin1Max120(),
    "email": {
      "type": "string",
      "max": 254,
      "required": true
    },
    "confirmed": {
      "type": "boolean",
      "enum": [true],
      "required": true
    }
  },
  "push": {
    "target": {
      "type": "string",
      "enum": ["engineering","sales_approval"]
    },
    "quoteId": requiredTextMin1Max120(),
    "quoteVersion": {
      "type": "number",
      "integer": true,
      "min": 0,
      "required": true
    },
    "fingerprint": requiredText()
  }
} satisfies Record<string, WriteSchema>;
export const knowledgeRuleIds = ["rule-01","rule-02","rule-03","rule-04","rule-05","rule-06","rule-07","rule-08","rule-09","rule-10","rule-11","rule-12","rule-13","rule-14","rule-15","rule-16","rule-17","source-research","source-reply","source-nda","context-linking","context-review"] as const;
