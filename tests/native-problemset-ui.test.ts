import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { ProblemsetEnhancements } from '../src/components/ProblemsetEnhancements.tsx';
import { ProfilePerformance } from '../src/components/ProfilePerformance.tsx';
import { mountProblemsetHost } from '../src/content/problemsetMount.ts';

test('native filter UI updates one existing table and restores original rows', async () => {
  const dom = new JSDOM(`<div id="sidebar"><div class="roundbox" id="native-filter"><div class="caption">→ Filter Problems</div><form><input name="tags"></form></div></div><div id="pageContent"><table class="problems"><tr><th>ID</th><th>Name</th><th>Actions</th><th>Rating</th><th>Solved</th></tr><tr id="native-row"><td class="id"><a href="/problemset/problem/100/A">100A</a></td><td><a href="/problemset/problem/100/A">Native A</a></td><td><button id="favorite">Star</button></td><td><span class="ProblemRating">1500</span></td><td><a href="/problemset/status/100/problem/A">1</a></td></tr></table><div class="pagination"><a id="native-next">Next</a></div></div>`, {url:'https://codeforces.com/problemset?tags=dp', pretendToBeVisual:true});
  const w = dom.window;
  const previous = new Map<string, PropertyDescriptor | undefined>();
  function setGlobal(name: string, value: unknown) {
    previous.set(name,Object.getOwnPropertyDescriptor(globalThis,name));
    Object.defineProperty(globalThis,name,{configurable:true,writable:true,value});
  }
  for(const key of ['window','document','location','localStorage','sessionStorage','MutationObserver']) setGlobal(key, key === 'window' ? w : (w as any)[key]);
  setGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  const a = {contestId:100,index:'A',name:'Native A',tags:['dp'],rating:1500};
  const b = {contestId:200,index:'B',name:'Archive B',tags:['dp'],rating:1600};
  const c = {contestId:300,index:'C',name:'Excluded C',tags:['math'],rating:1600};
  setGlobal('fetch',async (url: string) => {
    let result: unknown;
    if (url.includes('/user.status')) result = [{id:2,problem:b,contestId:200,creationTimeSeconds:1500,verdict:'WRONG_ANSWER',author:{participantType:'CONTESTANT'}}];
    else if (url.includes('/user.rating')) result = [];
    else if (url.includes('/contest.list')) result = [100,200,300].map(id => ({id,name:'Round (Div. 2)',startTimeSeconds:1000,durationSeconds:1000}));
    else if (url.includes('/problemset.problems')) result = {problems:[a,b,c],problemStatistics:[]};
    else throw new Error('unexpected fetch '+url);
    return new Response(JSON.stringify({status:'OK',result}));
  });
  const table = w.document.querySelector<HTMLTableElement>('table.problems')!;
  const nativeRow = w.document.getElementById('native-row');
  const favorite = w.document.getElementById('favorite');
  const host = mountProblemsetHost(table,w.document)!;
  const root = createRoot(host);
  const button = (label: string) => Array.from(host.querySelectorAll('button')).find(b => b.textContent === label)!;
  try {
    await act(async () => {root.render(createElement(ProblemsetEnhancements,{table,handle:'Example'}));});
    assert.equal(host.parentElement?.id,'native-filter');
    await act(async () => {button('Show personal stats').click();});
    for (let i=0;i<100 && !button('Apply extra filters');i++) await act(async () => {await new Promise(r=>setTimeout(r,100));});
    assert.ok(button('Apply extra filters'));
    assert.equal(table.rows.length,2);
    assert.match(table.rows[1].textContent ?? '',/Untouched/);
    const status = host.querySelector('select')!;
    await act(async () => {status.value='pending';status.dispatchEvent(new w.Event('change',{bubbles:true}));});
    await act(async () => {button('Apply extra filters').click();});
    assert.equal(w.document.querySelectorAll('table').length,1);
    assert.equal(w.document.querySelector('table'),table);
    assert.equal(table.rows.length,2);
    assert.match(table.rows[1].textContent ?? '',/Archive B/);
    assert.match(table.rows[1].textContent ?? '',/Attempted/);
    assert.equal(w.document.getElementById('native-next')?.hidden,true);
    await act(async () => {button('Clear extra filters').click();});
    assert.equal(table.rows[1],nativeRow);
    assert.equal(w.document.getElementById('favorite'),favorite);
    assert.equal(w.document.getElementById('native-next')?.hidden,false);
    const profile = w.document.createElement('div');w.document.body.append(profile);
    const profileRoot = createRoot(profile);
    await act(async () => {profileRoot.render(createElement(ProfilePerformance,{handle:'Example'}));});
    assert.equal(profile.textContent,'Timings');
    await act(async () => profileRoot.unmount());
  } finally {
    await act(async () => root.unmount());
    w.close();
    for(const [key,desc] of previous) {if(desc) Object.defineProperty(globalThis,key,desc);else delete (globalThis as any)[key];}
  }
});
