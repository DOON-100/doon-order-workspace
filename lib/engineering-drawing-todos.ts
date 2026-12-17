import type {Member} from './domain';
import type {EngineeringDrawing} from './engineering-drawings';

export type DrawingTodo={
 kind:'review'|'assigned';
 record:Pick<EngineeringDrawing,'id'|'customerCode'|'drawingType'|'modelNo'|'assignee'|'deadline'|'completedDate'|'submittedBy'|'submittedAt'>;
};
export type DrawingTodoFeed={memberId:string;revision:number;todos:DrawingTodo[]};

export function canReadDrawingTodos(member:Member){
 return member.active&&member.role!=='supplier'&&(member.role==='admin'||
  !!member.departments?.some(department=>department==='engineering'||department==='engineering_review'));
}
