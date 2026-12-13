import {randomInt} from 'node:crypto';
import {createServer} from 'node:net';

export async function testHttpPort(){
 for(let attempt=0;attempt<32;attempt++){
  const port=randomInt(20000,65000);
  const available=await new Promise((resolve,reject)=>{
   const probe=createServer();
   probe.once('error',error=>['EADDRINUSE','EACCES'].includes(error.code)?resolve(false):reject(error));
   probe.listen(port,'127.0.0.1',()=>probe.close(error=>error?reject(error):resolve(true)));
  });
  if(available)return port;
 }
 throw Error('No free loopback port for HTTP tests');
}
