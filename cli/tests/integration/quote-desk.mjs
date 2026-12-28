import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {legacyWorkbook,withLegacyPicture} from '../../../tests/helpers/ie-legacy-workbook-fixture.mjs';

const prefix=['engineering','ie-quotes'];
const commandName=name=>[...prefix,name].join(' ');
export const quoteDeskCommands=['legacy-preview','legacy-apply','desk-list','desk-show','desk-review','legacy-download'].map(commandName);

function checkRecord(detail,flow,id,color){
  for(const {record} of [detail,flow]){
    assert.equal(record.id,id);
    assert.equal(record.color,color);
    assert.equal(record.draftVersion,1);
  }
  assert.equal(detail.origin.original.cny,15.6);
  assert.equal(detail.materials.length,1);
  assert.equal(detail.origin.canDownload,true);
  assert.equal(flow.review.stage,'draft');
  assert.deepEqual(flow.review.history,[]);
}

export async function verifyQuoteDesk({services,dir,snapshot}){
  const admin=services.admin_test.foundation,engineer=services.sales_a.foundation,denied=services.unassigned.foundation;
  const model='SYN-DESK-CLI',team='t1',file=path.join(dir,'desk-source.xlsx');
  const bytes=Buffer.from(withLegacyPicture(legacyWorkbook({customerCode:'C1',model,pages:[{name:'col.01'},{name:'col.02'}]})));
  const sha256=createHash('sha256').update(bytes).digest('hex');
  await writeFile(file,bytes,{flag:'wx'});
  const before=snapshot();
  await assert.rejects(denied.quoteDesk().list({team}),{code:'FORBIDDEN'});
  await assert.rejects(engineer.quoteLegacyImport().preview({team,file}),{code:'FORBIDDEN'});
  const preview=await admin.quoteLegacyImport().preview({team,file});
  assert.deepEqual(preview.rows.map(row=>row.status),['ready','ready']);
  const params={team,file,previewKey:preview.previewKey,sheets:'2',confirm:true};
  await assert.rejects(engineer.quoteLegacyImport().import(params),{code:'FORBIDDEN'});
  await assert.rejects(admin.quoteLegacyImport().import({...params,confirm:false}),{code:'CONFIRMATION_REQUIRED'});
  assert.deepEqual(snapshot(),before);

  const id=preview.rows[0].id,applied=await admin.quoteLegacyImport().import(params);
  assert.deepEqual(applied.insertedIds,[id]);
  assert.equal(applied.replayed,false);
  const after=snapshot();
  assert.equal((await admin.quoteLegacyImport().import(params)).replayed,true);
  const desk=admin.quoteDesk(),output=path.join(dir,'desk-copy.xlsx');
  const list=await desk.list({team,search:model});
  assert.deepEqual(list.page.rows.map(row=>row.id),[id]);
  checkRecord(await desk.show(id,{team}),await desk.review(id,{team}),id,'01');
  await assert.rejects(denied.quoteDesk().show(id,{team}),{code:'FORBIDDEN'});
  await assert.rejects(desk.show(id,{team:'t2'}),{code:'FORBIDDEN'});
  await assert.rejects(engineer.quoteDesk().download(id,{team,output}),{code:'NOT_IN_SCOPE'});
  assert.equal((await desk.download(id,{team,output})).file.sha256,sha256);
  assert.deepEqual(await readFile(output),bytes);
  assert.deepEqual(snapshot(),after);

  // Use the other color through real Windows CLI processes and the administrator's test session.
  return async (run,adminState)=>{
    const tested=[];
    function invoke(name,...args){
      const result=run([...prefix,name,...args,'--team',team],adminState);
      assert.equal(result.ok,true);
      assert.equal(result.command,commandName(name));
      assert.equal(result.data.scope.teamId,team);
      tested.push(result.command);
      return result.data;
    }
    const start=snapshot();
    const check=invoke('legacy-preview','--file',file);
    assert.deepEqual(check.rows.map(row=>row.status),['existing','ready']);
    assert.deepEqual(snapshot(),start);
    const second=check.rows[1].id;
    const created=invoke('legacy-apply','--file',file,'--preview-key',check.previewKey,'--sheets','3','--confirm');
    assert.deepEqual(created.insertedIds,[second]);
    const stable=snapshot();
    const matches=invoke('desk-list','--search',model);
    assert.deepEqual(matches.page.rows.map(row=>row.id).sort(),[id,second].sort());
    checkRecord(invoke('desk-show',second),invoke('desk-review',second),second,'02');
    const destination=path.join(dir,'desk-windows.xlsx');
    const original=invoke('legacy-download',second,'--output',destination);
    assert.equal(original.file.sha256,sha256);
    assert.deepEqual(await readFile(destination),bytes);
    assert.deepEqual(snapshot(),stable);
    assert.deepEqual(tested,quoteDeskCommands);
    return tested;
  };
}
