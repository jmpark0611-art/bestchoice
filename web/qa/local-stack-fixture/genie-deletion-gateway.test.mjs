import {test} from 'node:test';
import assert from 'node:assert/strict';
import {deletionFixtureHandler} from './genie-deletion-gateway.mjs';

const ref='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1';
const base='http://127.0.0.1:55321/genie-fixture/deletion';
let submitted=0;
const handler=deletionFixtureHandler({
  verify: async token=>token==='test-a' ? 'guest-a' : token==='test-b' ? 'guest-b' : null,
  submit: async()=>{submitted++;return {requestId:ref,status:'received'}},
  status: async (who,id)=>who==='guest-a' && id===ref ? {requestId:ref,status:'complete'} : null,
});
const run=(url,method,token,body)=>handler(new Request(url,{
  method,headers:token?{authorization:'Bearer '+token}:undefined,body,
}));
test('rejects nonlocal or unexpected URLs before session lookup or submission',async()=>{
  for(const host of ['http://localhost:55321','https://example.invalid','http://127.0.0.1:55322']){
    assert.equal((await run(host+'/genie-fixture/deletion','POST','test-a')).status,404);
  }
  assert.equal((await run(base+'?scope=toss','POST','test-a')).status,404);
  assert.equal(submitted,0);
});
test('requires an existing session and refuses client-provided deletion scope',async()=>{
  assert.equal((await run(base,'POST',null)).status,401);
  assert.equal((await run(base,'POST','invalid')).status,401);
  assert.equal((await run(base,'POST','test-a',JSON.stringify({scope:'toss'}))).status,400);
  assert.equal(submitted,0);
});
test('starts an authenticated request and never makes the private receipt cacheable',async()=>{
  const response=await run(base,'POST','test-a');
  assert.equal(response.status,200);
  assert.equal(response.headers.get('cache-control'),'no-store');
  assert.deepEqual(await response.json(),{requestId:ref,status:'received'});
  assert.equal(submitted,1);
});
test('status lookup does not create a request and is limited to the owner',async()=>{
  assert.equal((await run(base+'/'+ref,'GET','test-b')).status,404);
  const response=await run(base+'/'+ref,'GET','test-a');
  assert.deepEqual(await response.json(),{requestId:ref,status:'complete'});
  assert.equal(submitted,1);
});