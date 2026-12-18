import {openNativeWorkspace,readSession} from './session-start';

const initial=readSession().then(({user,mode})=>({user,mode,opening:openNativeWorkspace(user)}));
const app=import('./main');
void initial.catch(()=>{});
void app.then(({mount})=>mount(initial)).catch(()=>{
 void initial.then(value=>value.opening?.start?.clear(),()=>{});
 const message=document.createElement('p'),retry=document.createElement('button');
 message.setAttribute('role','alert');
 message.textContent='工作台加载失败，请检查网络后重试。';
 retry.textContent='重新加载';
 retry.onclick=()=>location.reload();
 document.getElementById('root')?.replaceChildren(message,retry);
});
