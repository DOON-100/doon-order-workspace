import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {createCipheriv,randomBytes} from 'node:crypto'
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises'
import path from 'node:path'

const root=path.resolve('test-output')
await mkdir(root,{recursive:true})
const dir=await mkdtemp(path.join(root,'deepseek-config-'))
const key=randomBytes(32), iv=randomBytes(12), value=randomBytes(20).toString('hex')
const cipher=createCipheriv('aes-256-gcm',key,iv)
const ciphertext=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]).toString('base64')
const record={v:1,iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),ciphertext}
const keyFile=path.join(dir,'synthetic.key'), file=path.join(dir,'synthetic.json')
const config={DOON_DEEPSEEK_SECRET_FILE:file,DOON_DEEPSEEK_KEY_FILE:keyFile}
const plain={DOON_DEEPSEEK_API_KEY:value}
function check(settings,enabled,invalid=false) {
  const validPair=enabled && !!settings.DOON_DEEPSEEK_SECRET_FILE && !!settings.DOON_DEEPSEEK_KEY_FILE
  for(const file of ['scripts/verify-deepseek-config.mjs','standalone/deepseek-config.mjs']) {
    const result=spawnSync(process.execPath,[file],{windowsHide:true,encoding:'utf8',env:settings})
    assert.equal(result.status,validPair?0:1)
    assert.ok(result.stdout.trim()===String(validPair))
    assert.ok(!result.stderr)
  }
  const script=`
    import {db,env} from './standalone/runtime.mjs'
    db.close()
    if ((env.DOON_DEEPSEEK_API_KEY || '')!==process.env.EXPECTED || Object.keys(env).includes('DOON_DEEPSEEK_API_KEY')) process.exitCode=1
  `
  const result=spawnSync(process.execPath,['--no-warnings','--input-type=module','-e',script],{
    windowsHide:true,encoding:'utf8',env:{DOON_DATA_DIR:dir,EXPECTED:enabled?value:'',...settings}
  })
  assert.equal(result.status,0)
  assert.ok(!result.stdout)
  assert.ok(result.stderr.trim()===(invalid?'DeepSeek 配置无效，已停用模型请求。':''))
}
try {
  await writeFile(file,JSON.stringify(record))
  await writeFile(keyFile,key)
  check({},false)
  check(plain,true)
  check(config,true)
  check({...config,...plain,DOON_PORT:'8797'},false)
  check({...config,...plain,DOON_REVIEW_MODE:'1'},false)
  await writeFile(file,JSON.stringify({...record,tag:randomBytes(16).toString('base64')}))
  check({...config,...plain},false,true)
  check({...config,DOON_PORT:'8797'},false)
  check({...config,DOON_REVIEW_MODE:'1'},false)
  check({DOON_DEEPSEEK_SECRET_FILE:file},false,true)
  await writeFile(file,JSON.stringify(record))
  await writeFile(keyFile,randomBytes(31))
  check(config,false,true)
  console.log('DeepSeek 配置的密文读取、认证失败及本地隔离验证通过。')
} finally {
  if (path.dirname(dir)===root) await rm(dir,{recursive:true,force:true})
}
