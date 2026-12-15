import {mesText, type MesRow} from './mes-dashboard';
import {groupByKey} from './mes-dashboard-analytics';

export type MesDepartmentGroup = {
  key: string;
  label: string;
  department: MesRow;
  staff: MesRow[];
  parentKey?: string;
};

export function mesDepartmentStaff(departments: MesRow[], users: MesRow[]) {
  const groups: MesDepartmentGroup[] = departments.map((department, index) => ({
    department, staff: [], key: 'row:' + index, label: mesText(department.departmentName) || '未命名部门',
  }));
  const byId = groupByKey(groups, group => mesText(group.department.did));
  const byName = groupByKey(groups, group => mesText(group.department.departmentName));
  function departmentById(value: unknown) {
    const matches = byId.get(mesText(value));
    return matches?.length === 1 ? matches[0] : undefined;
  }
  for (const group of groups) {
    const id = mesText(group.department.did);
    if (departmentById(id) === group) group.key = 'did:' + id;
    if (byName.get(mesText(group.department.departmentName))?.length !== 1) {
      group.label += id ? ' · ID ' + id : ' · 缺少 ID';
    }
  }
  for (const group of groups) {
    const parent = departmentById(group.department.parentDid);
    if (parent && parent !== group) group.parentKey = parent.key;
  }

  const unmatched: MesRow[] = [];
  for (const user of users) {
    const group = departmentById(user.did);
    if (group) group.staff.push(user);
    else unmatched.push(user);
  }
  return {groups, unmatched, departmentById};
}

export type MesDepartmentStaff = ReturnType<typeof mesDepartmentStaff>;
