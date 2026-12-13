import {buildClient} from './build-client.mjs';
import {buildServer} from './build-server.mjs';
import {buildNative} from './build-output.mjs';

await buildNative('all', async options => {
  await buildClient(options);
  await buildServer(options);
});
