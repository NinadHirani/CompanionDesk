'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const CH = require('../src/chat-history');
const { createSearchTransport } = require('../src/search-transport');
const { createSearchService } = require('../src/web-search');
const { createZeroKeySearch } = require('../src/zero-key-search');

// Model the database adapter's ordered, parameter-bound reads without
// dependencies. The SQL query itself is also checked with real SQLite in
// the separate optional benchmark; the existing sql.js suite remains CI's gate.
function fixtureDb() {
  const rows = Array.from({ length: 123 }, (_, i) => ({ id: i + 1, conversation_id: 1, role: i % 2 ? 'assistant' : 'user', content: String(i + 1), created_at: '2026-12-25' }));
  rows.push({ id: 1000, conversation_id: 2, role: 'user', content: 'other' });
  return {
    all(sql, params) {
      if (sql.includes('FROM conversations')) return params[0] === 1 || params[0] === 2 ? [{ id: params[0], title: 'Test', updated_at: '2026-12-25' }] : [];
      assert.match(sql, /WHERE conversation_id = \?/);
      const result = rows.filter(r => r.conversation_id === params[0] && (!sql.includes('AND id < ?') || r.id < params[1]));
      if (sql.includes('DESC LIMIT ?')) return result.reverse().slice(0, params.at(-1));
      return result;
    },
  };
}
test('keyset pages are chronological, isolated, bounded and complete', () => {
  const db = fixtureDb();
  let cursor = null;
  const pages = [];
  do {
    const page = CH.getMessagesPage(db, 1, { pageSize: 25, beforeId: cursor });
    assert.equal(page.ok, true);
    assert.ok(page.messages.length <= 25);
    assert.deepEqual(page.messages.map(m => m.id), page.messages.map(m => m.id).sort((a,b)=>a-b));
    pages.unshift(...page.messages);
    cursor = page.nextBeforeId;
  } while (cursor !== null);
  assert.deepEqual(pages.map(m => m.id), Array.from({length:123},(_,i)=>i+1));
  assert.equal(CH.getMessagesPage(db, 2).messages[0].content, 'other');
  assert.equal(CH.getMessagesPage(db, 1, { pageSize: 1000 }).error, 'bad_request');
  assert.equal(CH.getMessagesPage(db, 1, { beforeId: '1 OR 1=1' }).error, 'bad_request');
  assert.equal(CH.getMessagesPage(db, 999).error, 'not_found');
  assert.equal(CH.readMessages(db, { id: 1 }).messages.length, 123);
  assert.equal(CH.readMessages(db, { id: 1, pageSize: 1 }).messages.length, 1);
  assert.equal(CH.contextTurns(CH.getMessagesPage(db, 1, {pageSize:CH.MAX_CONTEXT_TURNS}).messages).length, CH.MAX_CONTEXT_TURNS);
});
test('body stalls have a bounded timeout and abort; a noncooperative adapter cannot occupy unlimited slots', async () => {
  const transport = createSearchTransport({ timeoutMs: 15, maxConcurrent: 1 });
  let aborted = false;
  let finish;
  const work = transport.run('source', signal => {
    signal.addEventListener('abort', () => { aborted = true; });
    return new Promise(resolve => { finish = resolve; });
  });
  assert.equal((await work).reason, 'timeout');
  assert.equal(aborted, true);
  assert.equal((await transport.run('source', async () => ({ok:true}))).reason, 'search_busy');
  finish({ok:true});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal((await transport.run('source', async () => ({ok:true}))).ok, true);
});
test('circuit breaker opens and recovers per provider; Retry-After is honored without sleeping/retrying', async () => {
  let now = 1000;
  const transport = createSearchTransport({ now: () => now });
  let attempts = 0;
  const op = async () => { attempts++; return {ok:false, reason:'network_error'}; };
  for (let i=0;i<3;i++) assert.equal((await transport.run('broken', op)).reason,'network_error');
  assert.equal((await transport.run('broken', op)).reason,'circuit_open');
  assert.equal(attempts,3);
  assert.equal((await transport.run('other',async()=>({ok:true}))).ok,true);
  now+=30000;
  assert.equal((await transport.run('broken',async()=>({ok:true}))).ok,true);
  const response = {status:429, headers:{get:()=> '60'}};
  assert.equal((await transport.run('limited',async()=>transport.httpFailure(response))).status,429);
  assert.equal((await transport.run('limited',async()=>({ok:true}))).reason,'rate_limited');
  now+=60000;
  assert.equal((await transport.run('limited',async()=>({ok:true}))).ok,true);
});
test('search wiring enforces results limit, cancellation, and no raw provider error leakage',async()=>{
  const transport=createSearchTransport({timeoutMs:20});
  const brave=createSearchService({provider:'brave',getBraveKey:async()=> 'fixture',transport,
    fetchImpl:async(url,opts)=>{ assert.ok(opts.signal);return {ok:true,json:async()=>({web:{results:Array.from({length:10},(_,i)=>({title:'test',url:'https://example.test/'+i}))}})}; }});
  assert.equal((await brave.search('test',{maxResults:2})).results.length,2);
  assert.equal((await brave.search('x'.repeat(1001))).reason,'query_too_long');
  const failed=createSearchService({getBraveKey:async()=> 'fixture',fetchImpl:async()=>{throw new Error('secret=do-not-leak');}});
  assert.deepEqual(await failed.search('test'),{ok:false,reason:'network_error'});
  const aborted=new AbortController();aborted.abort();
  const zero=createZeroKeySearch({fetchImpl:async()=>{throw new Error('must not call');}});
  assert.equal((await zero.search('test',{signal:aborted.signal})).reason,'cancelled');
});
test('zero-key search retains independent fallback and skips challenged/rate-limited providers',async()=>{
  const zero=createZeroKeySearch({fetchImpl:async(url)=>{
    if(url.includes('wikipedia.org')) return {ok:true,json:async()=>({query:{search:[{title:'Local AI',snippet:'fixture'}]}})};
    if(url.includes('hn.algolia')) return {ok:true,json:async()=>({hits:[{title:'HN',url:'https://example.test/hn'}]})};
    return {ok:false,status:429,headers:{get:()=> '30'}};
  }});
  const r=await zero.search('local ai',{maxResults:3});
  assert.equal(r.ok,true);assert.deepEqual(r.sourcesUsed,['wikipedia','hacker_news']);assert.equal(r.results.length,2);
});
test('oversized streamed web response is rejected before parsing; authenticated search disallows redirects', async () => {
  const { MAX_BODY_BYTES } = require('../src/search-transport');
  const svc = createSearchService({ getBraveKey:async()=> 'fixture',
    fetchImpl:async(_url,opts)=> {
      assert.equal(opts.redirect,'error');
      return new Response(new Uint8Array(MAX_BODY_BYTES + 1));
    }
  });
  assert.equal((await svc.search('fixture')).reason,'response_too_large');
});
test('interactive desktop inference reserves one slot before awaits and isolates cancellation ownership', () => {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const source = fs.readFileSync('src/main.js', 'utf8');
  const start = source.indexOf('const askControllers = new Map();');
  const end = source.indexOf('let secureStore', start);
  const {claimAsk, releaseAsk, askControllers, askOwners} = vm.runInNewContext(
    source.slice(start,end) + '\n;({claimAsk, releaseAsk, askControllers, askOwners})', {AbortController});
  const sender = {};
  const first = claimAsk('request',sender);
  assert.ok(first);
  assert.equal(claimAsk('request',{}),null);
  assert.equal(claimAsk('another',sender),null);
  assert.equal(askControllers.get('request'),first);
  assert.equal(askOwners.get('request'),sender);
  releaseAsk('request');
  assert.equal(askOwners.size,0);
  assert.ok(claimAsk('another',sender));
  assert.match(source,/askOwners\.get\(id\) === \(_e && _e\.sender\)/);
});
