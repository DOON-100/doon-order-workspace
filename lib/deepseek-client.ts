import {env} from 'cloudflare:workers'

export const deepseekAvailable=()=>!!env.DOON_DEEPSEEK_API_KEY?.trim()

export async function deepseekJson(prompt:string,input:unknown):Promise<unknown>{
  const key=env.DOON_DEEPSEEK_API_KEY?.trim()
  if(!key)throw new Error('未启用 DeepSeek')
  const response=await fetch('https://api.deepseek.com/chat/completions',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},
    body:JSON.stringify({model:'deepseek-flash',thinking:{type:'disabled'},temperature:0.1,response_format:{type:'json_object'},
      messages:[{role:'system',content:prompt},{role:'user',content:JSON.stringify(input)}]})
  })
  if(!response.ok)throw new Error('模型服务暂不可用')
  const result=await response.json() as {choices:{message:{content:string}}[]}
  return JSON.parse(result.choices[0].message.content)
}
