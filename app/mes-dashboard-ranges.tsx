import type {MesTimeRange} from '@/lib/mes-dashboard-analytics';

export const recordRanges = {'1d': '今天', '7d': '近7天', '30d': '近30天', all: '全部'};
export const dashboardRanges: Record<MesTimeRange, string> = {
  '1d': '近1天', '7d': '近7天', '30d': '近30天', '90d': '近90天', '180d': '近半年', all: '全部',
};

export function MesRangeButtons<K extends MesTimeRange>({labels, value, onChange}: {
  labels: Record<K, string>;
  value?: K;
  onChange: (range: K) => void;
}) {
  return <div className="pmc-dash-seg" role="group" aria-label="统计时间范围">
    {(Object.keys(labels) as K[]).map(key => <button key={key} type="button"
      aria-pressed={key === value} className={key === value ? 'is-active' : ''} onClick={() => onChange(key)}>
      {labels[key]}
    </button>)}
  </div>;
}
