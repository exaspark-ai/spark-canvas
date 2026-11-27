import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp,mkdir,realpath,rm,stat,symlink,writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { emptyDesignCanvasManifest } from '../src/design/canvas-document';

test('hosted canvas requires its private token and only opens managed worktrees', {timeout:30000}, async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(),'spark-hosted-')));
  const managed = join(root,'managed'); const first = join(managed,'first'); const second = join(managed,'second'); const outside = join(root,'outside');
  for (const workspace of [first,second,outside]) {
    await mkdir(join(workspace,'design'),{recursive:true});
    await writeFile(join(workspace,'design/canvas.json'),JSON.stringify({...emptyDesignCanvasManifest(),title:'Synthetic cloud canvas'}));
  }
  await symlink(outside,join(managed,'outside-link'));
  const token = 'synthetic-private-token-for-tests-only-1234567890';
  const child = spawn(process.execPath,['--import','tsx','server/local.ts','--dev','--workspace',first,'--port','0'],{
    cwd:fileURLToPath(new URL('../..',import.meta.url)),stdio:['ignore','pipe','pipe'],
    env:{...process.env,SPARK_CANVAS_STATE_PATH:join(root,'recents.json'),SPARK_CANVAS_HOSTED_ROOT:managed,SPARK_CANVAS_SERVICE_TOKEN:token},
  });
  try {
    const base = await new Promise<string>((resolve,reject) => {
      let output=''; child.stdout.on('data',data => { output+=data; const match=/Spark Canvas: (http:\/\/127\.0\.0\.1:\d+)/.exec(output); if(match) resolve(match[1]); });
      child.stderr.on('data',data => {output+=data;});child.on('error',reject);child.on('exit',() => reject(new Error(output)));
    });
    assert.equal((await fetch(base+'/api/host/health')).status,401);
    assert.equal((await fetch(base+'/api/host/health',{headers:{Authorization:'Bearer wrong'}})).status,401);
    const headers={Authorization:'Bearer '+token,'Content-Type':'application/json','X-Spark-Canvas':'local',Origin:base};
    const open = (path:string) => fetch(base+'/api/projects/open',{method:'POST',headers,body:JSON.stringify({root:path,canvasDirectory:'design'})});
    assert.equal((await open(outside)).status,403);
    assert.equal((await open(join(managed,'outside-link'))).status,403);
    const opened=await open(second); assert.equal(opened.status,200); const binding=await opened.json();
    assert.equal((await fetch(base+'/api/host/contexts/'+binding.id,{headers})).status,200);
    const endpoint=base+'/api/projects/'+binding.id+'/design/canvas';
    const document=await (await fetch(endpoint,{headers})).json();
    const saved=await fetch(endpoint,{method:'PUT',headers,body:JSON.stringify({...document,expectedRevision:document.revision,manifest:{...document.manifest,title:'Saved in cloud'}})});
    assert.equal(saved.status,200,await saved.clone().text());
    assert.equal((await stat(join(second,'design/canvas.json'))).mode & 0o777,0o660);
    const cross=await fetch(endpoint,{method:'PUT',headers:{...headers,Origin:'https://foreign.example'},body:'{}'});assert.equal(cross.status,403);
  } finally {
    if (child.exitCode===null) {child.kill('SIGTERM');await once(child,'exit');}
    await rm(root,{recursive:true,force:true});
  }
});
