import type {ProcessKind,ProcessEntry} from './ie-process-settings';

type Column=[keyof ProcessEntry,string,string?];
export const processColumns:Record<ProcessKind,Column[]>={
 labor:[['name','工序 / 工艺路线','工序|工序名称|工艺路线'],['price','基准人工','人工单价|基准人工费|基准价'],
  ['factor','默认难度系数','难度系数|工序系数'],['remark','工艺描述','工艺分析|难度说明|备注']],
 out:[['name','外发项目','加工项目|外发工序'],['part','货物名称','货品名称'],['unit','计数单位','单位|计量单位'],
  ['price','一般报价（元）','一般报价|未税单价|单价'],['vendor','供应商']],
 difficulty:[['code','编号','档位编号|难度编号'],['name','难度等级','难度名称|难度|等级'],['factor','难度系数','系数']],
 plate:[['code','颜色编号','颜色编码'],['name','电镀部位 / 中文描述','电镀部位|中文描述|中文名称'],['remark','英文描述','英文名称']],
 fixed:[['name','费用项目','固定项目|项目'],['price','金额 / 副','单价|金额']],
 condition:[['vendor','供应商'],['name','电镀条件'],['factor','加价率 %','加收百分比'],['remark','适用条件','说明']],
 rate:[['vendor','供应商'],['name','颜色 / 工艺要求','工艺|颜色|工艺要求'],['part','适用部位','电镀部位'],
  ['unit','报价单位','单位'],['price','原单价','单价|原价'],['tax','税别'],['bespoke','按款询价'],['remark','报价来源','备注']]
};
