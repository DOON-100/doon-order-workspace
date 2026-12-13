import type {WriteField, WriteSchema} from './write-input.js';

const textMax160 = () => ({type: "string", max: 160} satisfies WriteField);
const text = () => ({type: "string"} satisfies WriteField);
const textMax6000 = () => ({type: "string", max: 6000} satisfies WriteField);
const textMax3000 = () => ({type: "string", max: 3000} satisfies WriteField);
const integerMin0Max10000000 = () => ({type: "number", integer: true, min: 0, max: 10000000} satisfies WriteField);

export const processFields = {
  "id": {
    "type": "string",
    "min": 1,
    "max": 160
  },
  "version": {
    "type": "number",
    "integer": true,
    "min": 0
  },
  "token": {
    "type": "string",
    "min": 8,
    "max": 160
  },
  "type": {
    "type": "string",
    "enum": ["rfq","sample","engineering-change","iqc","material-kit","warehouse","first-article","process-quality","outsourcing-quality","oqc","packaging","shipment-release","supplier-reconciliation","complaint"],
    "required": true
  },
  "customerId": textMax160(),
  "orderId": textMax160(),
  "teamId": textMax160(),
  "title": {
    "type": "string",
    "min": 1,
    "max": 240,
    "required": true
  },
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
} satisfies WriteSchema;
export const processDetails = {
  "iqc": {
    "gateReason": textMax3000(),
    "documentRef": textMax3000(),
    "inspectedQuantity": integerMin0Max10000000(),
    "acceptedQuantity": integerMin0Max10000000(),
    "rejectedQuantity": integerMin0Max10000000(),
    "inspectionRef": textMax3000(),
    "processName": textMax3000(),
    "supplierName": textMax3000(),
    "lotNo": textMax3000()
  },
  "material-kit": {
    "gateReason": textMax3000(),
    "documentRef": textMax3000(),
    "requiredQuantity": integerMin0Max10000000(),
    "readyQuantity": integerMin0Max10000000(),
    "shortageNote": textMax3000(),
    "materialListRef": textMax3000()
  },
  "warehouse": {
    "gateReason": textMax3000(),
    "documentRef": textMax3000(),
    "movementType": textMax3000(),
    "quantity": integerMin0Max10000000(),
    "warehouseName": textMax3000(),
    "sourceDocumentRef": textMax3000()
  },
  "first-article": {
    "gateReason": textMax3000(),
    "documentRef": textMax3000(),
    "inspectedQuantity": integerMin0Max10000000(),
    "acceptedQuantity": integerMin0Max10000000(),
    "rejectedQuantity": integerMin0Max10000000(),
    "inspectionRef": textMax3000(),
    "processName": textMax3000()
  },
  "process-quality": {
    "gateReason": textMax3000(),
    "documentRef": textMax3000(),
    "inspectedQuantity": integerMin0Max10000000(),
    "acceptedQuantity": integerMin0Max10000000(),
    "rejectedQuantity": integerMin0Max10000000(),
    "inspectionRef": textMax3000(),
    "processName": textMax3000()
  },
  "outsourcing-quality": {
    "gateReason": textMax3000(),
    "documentRef": textMax3000(),
    "inspectedQuantity": integerMin0Max10000000(),
    "acceptedQuantity": integerMin0Max10000000(),
    "rejectedQuantity": integerMin0Max10000000(),
    "inspectionRef": textMax3000(),
    "processName": textMax3000(),
    "supplierName": textMax3000(),
    "lotNo": textMax3000()
  },
  "oqc": {
    "gateReason": textMax3000(),
    "documentRef": textMax3000(),
    "inspectedQuantity": integerMin0Max10000000(),
    "acceptedQuantity": integerMin0Max10000000(),
    "rejectedQuantity": integerMin0Max10000000(),
    "inspectionRef": textMax3000(),
    "processName": textMax3000()
  },
  "packaging": {
    "gateReason": textMax3000(),
    "documentRef": textMax3000(),
    "quantity": integerMin0Max10000000(),
    "cartons": integerMin0Max10000000(),
    "packingSpec": textMax3000(),
    "packingListRef": textMax3000()
  },
  "shipment-release": {
    "gateReason": textMax3000(),
    "documentRef": textMax3000(),
    "quantity": integerMin0Max10000000(),
    "logisticsRef": textMax3000(),
    "releaseRef": textMax3000()
  },
  "supplier-reconciliation": {
    "gateReason": textMax3000(),
    "documentRef": textMax3000(),
    "supplierName": textMax3000(),
    "statementRef": textMax3000(),
    "invoiceRef": textMax3000(),
    "currency": {
      "type": "string",
      "max": 12
    },
    "amount": {
      "type": "number",
      "min": 0,
      "max": 1000000000
    }
  },
  "complaint": {
    "gateReason": textMax3000(),
    "documentRef": textMax3000(),
    "complaintRef": textMax3000(),
    "cause": textMax3000(),
    "correction": textMax3000(),
    "verification": textMax3000(),
    "customerConfirmation": textMax3000()
  }
} satisfies Record<string, WriteSchema>;
