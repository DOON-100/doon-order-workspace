export {GET,POST} from '../app/api/workspace/[action]/route';
export {runMesDashboardWorker} from '../lib/mes-dashboard-api';
export {probeIntegration} from '../lib/integration-probes';
export {archiveLocalArHistoryWorkbook} from '../lib/ar-history-maintenance-api';
import {commands} from '../cli/src/catalog';
import {routes} from '../cli/src/routes';

export const cliRegistry = {
  names: new Set(commands.map(command => command.name)),
  endpoints: new Map(Object.entries(routes).map(([key, route]) => [
    route.method+' '+('path' in route ? route.path : key), route,
  ])),
};
