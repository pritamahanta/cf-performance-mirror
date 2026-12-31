import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { ProblemsetEnhancements } from '../src/components/ProblemsetEnhancements.tsx';
import { ProfilePerformance } from '../src/components/ProfilePerformance.tsx';
import { mountProblemsetHost } from '../src/content/problemsetMount.ts';

test('native filter UI updates one existing table and restores original rows', async () => {
  const dom = new JSDOM(`<div id="sidebar"><div class="roundbox" id="native-filter" style="background-color:#fff;border:1px solid #b9b9b9"><div class="caption">→ Filter Problems</div><form style="font-family:Arial;font-size:13px"><input name="tags"><label><input type="checkbox" name="hideSolved">Hide solved problems</label><input type="submit" value="Apply" style="font-family:Arial;font-size:13px;background-color:rgb(239,239,239);color:rgb(20,20,20);border:1px solid rgb(118,118,118);padding:1px 6px;border-radius:2px"></form></div></div><div id="pageContent"><div class="second-level-menu"><ul class="second-level-menu-list"><li><a href="/problemset">Problems</a></li><li><a href="/problemset/submit">Submit</a></li></ul></div><table class="problems"><tr><th>ID</th><th>Name</th><th>Actions</th><th>Rating</th><th>Solved</th></tr><tr id="native-row"><td class="id"><a href="/problemset/problem/100/A">100A</a></td><td><a href="/problemset/problem/100/A">Native A</a></td><td><button id="favorite">Star</button></td><td><span class="ProblemRating">1500</span></td><td><a href="/problemset/status/100/problem/A">1</a></td></tr></table><div class="pagination"><a id="native-next">Next</a></div></div>`, {url:'https://codeforces.com/problemset?tags=dp', pretendToBeVisual:true});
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
  const apiCalls: string[] = [];
  setGlobal('fetch',async (url: string) => {
    apiCalls.push(url);
    let result: unknown;
    if (url.includes('/user.status')) result = [{id:2,problem:b,contestId:200,creationTimeSeconds:1500,verdict:'WRONG_ANSWER',author:{participantType:'CONTESTANT'}},{id:3,problem:c,contestId:300,creationTimeSeconds:1500,verdict:'OK',author:{participantType:'CONTESTANT'}}];
    else if (url.includes('/contest.list')) result = [100,200,300].map(id => ({id,name:'Round (Div. 2)',startTimeSeconds:id === 100 ? 1200 : 1000,durationSeconds:1000}));
    else if (url.includes('/problemset.problems')) result = {problems:[a,b,c],problemStatistics:[]};
    else throw new Error('unexpected fetch '+url);
    return new Response(JSON.stringify({status:'OK',result}));
  });
  w.sessionStorage.setItem('cfpm:problemset:filters:example', JSON.stringify({enabled:false,filters:{exclude:['dp'],errorsFirst:false,source:'rated',months:'1'}}));
  const table = w.document.querySelector<HTMLTableElement>('table.problems')!;
  const nativeRow = w.document.getElementById('native-row');
  const favorite = w.document.getElementById('favorite');
  const host = mountProblemsetHost(table,w.document)!;
  // Simulate the slightly wider secondary menu and the native Apply size.
  let tableRight = 893;
  table.getBoundingClientRect = () => new w.DOMRect(20, 50, tableRight - 20, 500);
  host.getBoundingClientRect = () => new w.DOMRect(820 - (parseFloat(host.style.right) || 0), 20, 80, 26);
  const nativeApply = w.document.querySelector<HTMLInputElement>('#sidebar input[value="Apply"]')!;
  nativeApply.getBoundingClientRect = () => new w.DOMRect(950, 100, 64, 19);
  const root = createRoot(host);
  const button = (label: string) => Array.from(w.document.querySelectorAll('#cfpm-ps-filter-panel button')).find(b => b.textContent === label)!;
  // Wait for observable progress instead of assuming timers fire within 350ms
  // when the other test files are running at the same time.
  async function waitFor(predicate: () => boolean, message: string) {
    const deadline = Date.now() + 20_000;
    while (!predicate() && Date.now() < deadline) {
      await act(async () => { await new Promise(r => setTimeout(r, 50)); });
    }
    assert.ok(predicate(), message);
  }
  try {
    await act(async () => {root.render(createElement(ProblemsetEnhancements,{table,handle:'Example'}));});
    assert.ok(host.parentElement?.classList.contains('second-level-menu'));
    assert.ok(host.classList.contains('cfpm-ps-menu-host'));
    assert.equal(host.style.right,'7px');
    tableRight = 887;
    await act(async () => w.dispatchEvent(new w.Event('resize')));
    assert.equal(host.style.right,'13px');
    assert.equal(host.parentElement?.nextElementSibling,table);
    assert.equal(host.parentElement?.querySelectorAll('ul li a').length,2);
    const sidebar = w.document.getElementById('sidebar')!;
    const sidebarMarkup = sidebar.innerHTML;
    const trigger = host.querySelector<HTMLButtonElement>('.cfpm-ps-trigger')!;
    const activeBadge = () => host.querySelector('.cfpm-ps-count');
    const quickReset = () => host.querySelector<HTMLButtonElement>('.cfpm-ps-quick-reset');
    assert.equal(trigger.getAttribute('aria-expanded'),'false');
    assert.equal(trigger.getAttribute('aria-label'),'Filters');
    assert.equal(activeBadge(),null);
    assert.equal(quickReset(),null);
    assert.equal(w.document.getElementById('cfpm-ps-filter-panel'),null);
    // Intending to open Filters starts the same load; clicking while it
    // is in flight must not start a duplicate or save an opt-in prematurely.
    await act(async () => {
      trigger.dispatchEvent(new w.MouseEvent('pointerover', { bubbles: true }));
    });
    await waitFor(() => apiCalls.some(url => url.includes('/user.status')), 'hover should start prefetch');
    assert.equal(w.document.getElementById('cfpm-ps-filter-panel'),null);
    assert.equal(JSON.parse(w.localStorage.getItem('cfpm:problemset:filters:example')!).enabled,false);
    await act(async () => trigger.click());
    await waitFor(() => Boolean(button('Apply')), 'filter controls should load');
    for (const method of ['/user.status','/contest.list','/problemset.problems']) {
      assert.equal(apiCalls.filter(url=>url.includes(method)).length,1,method);
    }
    assert.equal(apiCalls.some(url=>url.includes('/user.rating')),false);
    const upgraded = JSON.parse(w.localStorage.getItem('cfpm:problemset:filters:example')!);
    assert.equal(upgraded.enabled,true);
    assert.equal('source' in upgraded.filters,false);
    assert.equal('months' in upgraded.filters,false);
    assert.equal(table.rows.length,2);
    assert.equal(table.rows[1].cells.length,5);
    assert.equal(sidebar.innerHTML,sidebarMarkup);
    assert.equal(w.document.querySelectorAll('#cfpm-ps-filter-panel details[open]').length,0);
    const initialProgress = w.document.querySelector<HTMLElement>('#cfpm-ps-filter-panel [role="progressbar"]')!;
    assert.equal(initialProgress.getAttribute('aria-valuetext'),'0% solved');
    assert.equal(initialProgress.parentElement?.getAttribute('data-band'),'red');
    assert.equal(initialProgress.parentElement?.querySelector('.cfpm-ps-progress-label')?.textContent,'0%');
    const initialFill = initialProgress.querySelector<HTMLElement>('.cfpm-ps-progress-fill')!;
    assert.equal(initialFill.style.backgroundColor,'rgb(211, 47, 47)');
    assert.equal(initialFill.style.width,'0%');
    assert.equal(initialProgress.getAttribute('aria-valuenow'),'0');
    assert.equal(initialProgress.getAttribute('aria-valuemax'),'2');

    const status = w.document.querySelector<HTMLSelectElement>('#cfpm-ps-filter-panel select')!;
    assert.deepEqual(Array.from(status.options).map(o=>o.textContent),['All','Untouched','Touched','Unsolved','Solved']);
    // Progress remains visible for solved and unsolved statuses, with the
    // denominator based on the currently matching problems.
    const progressBar = () => w.document.querySelector<HTMLElement>('#cfpm-ps-filter-panel [role="progressbar"]')!;
    await act(async () => {
      w.history.replaceState(null, '', '/problemset?tags=math');
      sidebar.dispatchEvent(new w.Event('change', { bubbles: true }));
      status.value='solved'; status.dispatchEvent(new w.Event('change', { bubbles: true }));
    });
    assert.equal(progressBar().getAttribute('aria-valuetext'),'100% solved');
    assert.equal(progressBar().parentElement?.getAttribute('data-band'),'green');
    assert.equal(progressBar().querySelector<HTMLElement>('.cfpm-ps-progress-fill')?.style.width,'100%');
    await act(async () => {
      w.history.replaceState(null, '', '/problemset?tags=dp');
      sidebar.dispatchEvent(new w.Event('change', { bubbles: true }));
      status.value='attempted-unsolved'; status.dispatchEvent(new w.Event('change', { bubbles: true }));
    });
    assert.equal(progressBar().getAttribute('aria-valuetext'),'0% solved');
    assert.equal(progressBar().getAttribute('aria-valuemax'),'1');
    assert.equal(progressBar().parentElement?.getAttribute('data-band'),'red');
    assert.equal(progressBar().parentElement?.querySelector<HTMLElement>('.cfpm-ps-progress-label')?.style.color,'rgb(211, 47, 47)');
    await act(async () => { status.value='all'; status.dispatchEvent(new w.Event('change', { bubbles: true })); });

    // Main actions share the same native typography and colours. Border
    // geometry is normalized by the shared CSS rather than copying UA borders.
    assert.equal(button('Apply').style.fontFamily,'Arial');
    assert.equal(button('Apply').style.backgroundColor,'rgb(239, 239, 239)');
    assert.equal(button('Apply').style.borderColor,'rgb(118, 118, 118)');
    assert.equal(button('Apply').style.borderWidth,'');
    for (const label of ['Clear filters','Apply','Random unsolved problem','Refresh history']) {
      const action = button(label);
      assert.ok(action.classList.contains('cfpm-ps-action-button'));
      assert.equal(action.style.backgroundColor,button('Apply').style.backgroundColor);
      assert.equal(action.style.borderColor,button('Apply').style.borderColor);
    }
    const filterPanel = w.document.getElementById('cfpm-ps-filter-panel')!;
    assert.equal(filterPanel.style.background,'rgb(255, 255, 255)');
    assert.equal(filterPanel.style.borderColor,'rgb(185, 185, 185)');
    assert.equal(w.document.querySelector<HTMLElement>('#cfpm-ps-filter-panel')!.style.fontSize,'');
    const scopeSelect = () => Array.from(w.document.querySelectorAll<HTMLLabelElement>('#cfpm-ps-filter-panel label')).find(l=>l.textContent?.startsWith('When'))?.querySelector('select');
    assert.equal(scopeSelect(),undefined);
    const control = (label: string) => Array.from(w.document.querySelectorAll<HTMLLabelElement>('#cfpm-ps-filter-panel label')).map(l => ({label: l, input: l.querySelector('input, select')})).find(({label:l,input})=>input?.getAttribute('aria-label') === label || (!input?.hasAttribute('aria-label') && l.textContent?.trimStart().startsWith(label)))?.input;
    const selectValue = async (label: string, value: string) => await act(async () => {
      const select = control(label) as HTMLSelectElement;
      select.value = value; select.dispatchEvent(new w.Event('change',{bubbles:true}));
    });
    const fieldRow = (label: string) => control(label)?.closest('.cfpm-ps-field-row');
    assert.equal(control('Submission activity'),undefined);
    assert.equal(control('Submission period'),undefined);
    assert.ok(fieldRow('Minimum wrong attempts'));
    assert.equal(fieldRow('Minimum wrong attempts'),fieldRow('Include topics'));
    const topicSelect = control('Include topics') as HTMLSelectElement;
    assert.ok(Array.from(topicSelect.options).some(o=>o.value==='dp'));
    assert.equal(control('Exclude topics'),undefined);
    const sortRating = () => control('Sort by ratings') as HTMLInputElement | undefined;
    const sortErrors = () => control('Sort by wrong attempts') as HTMLInputElement | undefined;
    const sortDirection = (kind:'ratings' | 'wrong attempts') => w.document.querySelector<HTMLButtonElement>(`#cfpm-ps-filter-panel .cfpm-ps-sort-direction[aria-label^="Sort by ${kind}:"]`);
    const ratingDirection = () => sortDirection('ratings');
    const errorDirection = () => sortDirection('wrong attempts');
    assert.equal(sortRating()?.checked,false);
    assert.equal(sortErrors()?.checked,false);
    assert.equal(ratingDirection(),null);
    assert.equal(errorDirection(),null);
    const sortRelease = () => control('Sort by release date') as HTMLSelectElement;
    const sortGroup = w.document.querySelector('#cfpm-ps-filter-panel [role="group"][aria-label="Sort by"]')!;
    const hideGroup = w.document.querySelector('#cfpm-ps-filter-panel [role="group"][aria-label="Hide"]')!;
    assert.equal(sortGroup.parentElement, hideGroup.parentElement);
    assert.ok(sortGroup.parentElement?.classList.contains('cfpm-ps-option-grid'));
    // A previous extension version may overwrite the shared CSS. The
    // panel must own these rules and remove them when the portal closes.
    const optionLayoutStyle = () => w.document.querySelector('style[data-cfpm-ps-option-layout]');
    const legacyStyle = w.document.createElement('style');
    legacyStyle.id = 'cfpm-toggle-style-v2';
    legacyStyle.textContent = '.cfpm-ps-controls label { display:grid; } .cfpm-ps-controls .cfpm-ps-check { display:flex; gap:6px; }';
    w.document.head.append(legacyStyle);
    assert.ok(optionLayoutStyle());
    const verifyOptionLayout = () => {
      const groups = w.document.querySelectorAll<HTMLElement>('.cfpm-ps-option-grid > .cfpm-ps-option-group');
      assert.equal(groups.length, 2);
      assert.equal(w.getComputedStyle(groups[0].parentElement!).display, 'flex');
      assert.equal(w.getComputedStyle(groups[0].parentElement!).flexWrap, 'wrap');
      for (const group of groups) {
        assert.equal(w.getComputedStyle(group).flexBasis, '128px');
        assert.equal(w.getComputedStyle(group).display, 'grid');
      }
      assert.equal(w.getComputedStyle(groups[0].querySelector('.cfpm-ps-option-heading')!).fontWeight, '600');
    };
    verifyOptionLayout();
    legacyStyle.textContent = '.cfpm-ps-controls label { display:grid; }';
    verifyOptionLayout();
    assert.ok(sortGroup.contains(sortRating()!));
    assert.ok(sortGroup.contains(sortErrors()!));
    assert.ok(sortGroup.contains(sortRelease()));
    for (const name of ['Hide problem positions','Hide ratings','Hide solved count']) assert.ok(hideGroup.contains(control(name)!));
    assert.deepEqual(Array.from(sortRelease().options).map(o => [o.value,o.textContent]), [['off','Off'],['desc','Latest first'],['asc','Oldest first']]);
    const ids = () => Array.from(table.rows).slice(1).map(row => row.cells[0].textContent?.trim());
    assert.equal(sortRelease().value,'off');
    await selectValue('Sort by release date','desc');
    assert.equal(sortRelease().selectedOptions[0].textContent,'Latest first');
    assert.deepEqual(ids(),['100A']); // Draft only.
    await act(async () => button('Apply').click());
    assert.deepEqual(ids(),['100A','200B']);
    assert.equal(optionLayoutStyle(),null);
    assert.equal(activeBadge()?.textContent,'1');
    // Older shared styles must not turn the corner action back into a
    // full-height split button or remove the badge's reserved clearance.
    legacyStyle.textContent += ' .cfpm-ps-quick-reset { width:20px; border-radius:0 3px 3px 0; } .cfpm-ps-trigger-group[data-active="true"] .cfpm-ps-trigger { padding-right:0; }';
    const corner = quickReset()!;
    assert.equal(corner.parentElement,trigger.parentElement);
    assert.equal(trigger.contains(corner),false);
    assert.equal(w.getComputedStyle(corner.parentElement!).position,'relative');
    const cornerStyle = w.getComputedStyle(corner);
    assert.equal(cornerStyle.position,'absolute');
    assert.equal(cornerStyle.top,'0px');
    assert.equal(cornerStyle.right,'0px');
    assert.equal(cornerStyle.width,'16px');
    assert.equal(cornerStyle.height,'16px');
    assert.ok(parseFloat(w.getComputedStyle(trigger).paddingRight) > parseFloat(cornerStyle.width));
    assert.equal(corner.querySelector('svg')?.getAttribute('width'),'10');
    assert.equal(corner.getAttribute('aria-label'),'Clear active CFPM filters');
    assert.equal(JSON.parse(w.localStorage.getItem('cfpm:problemset:filters:example')!).filters.releaseOrder,'desc');
    await act(async () => trigger.click());
    assert.equal(sortRelease().value,'desc');
    verifyOptionLayout();
    await selectValue('Sort by release date','asc');
    assert.equal(sortRelease().selectedOptions[0].textContent,'Oldest first');
    assert.deepEqual(ids(),['100A','200B']);
    await act(async () => button('Apply').click());
    assert.deepEqual(ids(),['200B','100A']);
    assert.equal(JSON.parse(w.localStorage.getItem('cfpm:problemset:filters:example')!).filters.releaseOrder,'asc');
    await act(async () => quickReset()!.click());
    assert.equal(table.rows[1], nativeRow);
    assert.equal(activeBadge(),null);
    assert.equal(JSON.parse(w.localStorage.getItem('cfpm:problemset:filters:example')!).filters.releaseOrder,'off');
    await act(async () => trigger.click());
    assert.equal(sortRelease().value,'off');
    await selectValue('Include topics','dp');
    assert.ok(button('dp ×'));
    await act(async () => button('dp ×').click());
    await selectValue('Include topics','math');
    assert.match(w.document.querySelector('#cfpm-ps-filter-panel')!.textContent ?? '',/No matching problems/);
    assert.equal(progressBar().getAttribute('aria-valuetext'),'No matching problems');
    assert.equal(progressBar().parentElement?.querySelector('.cfpm-ps-progress-label')?.textContent,'0%');
    await act(async () => button('math ×').click());
    await act(async () => sortErrors()!.click());
    assert.equal(sortErrors()?.checked,true);
    assert.equal(sortRating()?.checked,false);
    assert.equal(errorDirection()?.textContent,'↓');
    await act(async () => errorDirection()!.click());
    assert.equal(errorDirection()?.textContent,'↑');
    await act(async () => sortRating()!.click());
    assert.equal(sortErrors()?.checked,true);
    assert.equal(sortRating()?.checked,true);
    assert.equal(ratingDirection()?.textContent,'↑');
    assert.equal(errorDirection()?.textContent,'↑');
    await act(async () => ratingDirection()!.click());
    assert.equal(ratingDirection()?.textContent,'↓');
    assert.equal(errorDirection()?.textContent,'↑');
    await act(async () => errorDirection()!.click());
    assert.equal(errorDirection()?.textContent,'↓');
    await act(async () => sortErrors()!.click());
    assert.equal(errorDirection(),null);
    assert.equal(ratingDirection()?.textContent,'↓');
    await act(async () => sortErrors()!.click());
    assert.equal(errorDirection()?.textContent,'↓');
    await act(async () => button('Apply').click());
    const bothSaved = JSON.parse(w.localStorage.getItem('cfpm:problemset:filters:example')!);
    assert.equal(bothSaved.filters.ratingOrder,'desc');
    assert.equal(bothSaved.filters.attemptOrder,'desc');
    await act(async () => trigger.click());
    assert.equal(ratingDirection()?.textContent,'↓');
    assert.equal(errorDirection()?.textContent,'↓');
    const statusBeforeUntouched = w.document.querySelector<HTMLSelectElement>('#cfpm-ps-filter-panel select')!;
    await act(async () => {statusBeforeUntouched.value='untouched';statusBeforeUntouched.dispatchEvent(new w.Event('change',{bubbles:true}));});
    for (const label of ['Submission activity','Submission period','Minimum wrong attempts','Show attempts']) {
      assert.equal(control(label),undefined,label);
    }
    assert.ok(control('Include topics'));
    assert.equal(fieldRow('Include topics')?.children.length,1);
    assert.ok(control('Hide ratings'));
    assert.ok(control('Hide solved count'));
    assert.equal(sortErrors(),undefined);
    assert.ok(sortRelease());
    assert.equal(errorDirection(),null);
    assert.equal(sortRating()?.checked,true);
    assert.equal(ratingDirection()?.textContent,'↓');
    await act(async () => (control('Hide ratings') as HTMLInputElement).click());
    await act(async () => (control('Hide solved count') as HTMLInputElement).click());
    assert.equal(progressBar().getAttribute('aria-valuetext'),'0% solved');
    assert.equal(progressBar().parentElement?.getAttribute('data-band'),'red');
    assert.match(w.document.querySelector('#cfpm-ps-filter-panel')!.textContent ?? '',/1 matching/);
    assert.equal(button('Apply').disabled,false);
    await act(async () => button('Apply').click());
    assert.equal(table.rows[1],nativeRow);
    const saved = JSON.parse(w.localStorage.getItem('cfpm:problemset:filters:example')!);
    assert.equal('source' in saved.filters,false);
    assert.equal('months' in saved.filters,false);
    assert.equal(saved.filters.minErrors,0);
    assert.equal(saved.filters.ratingOrder,'desc');
    assert.equal(saved.filters.attemptOrder,'off');
    assert.equal(saved.filters.include.length,0);
    assert.equal('exclude' in saved.filters,false);
    assert.ok(table.classList.contains('cfpm-ps-hide-rating'));
    assert.ok(table.classList.contains('cfpm-ps-hide-solved-count'));
    assert.equal(table.rows[1].cells.length,5);
    assert.equal(activeBadge()?.textContent,'4');
    assert.equal(trigger.getAttribute('aria-label'),'Filters, 4 active');
    assert.ok(quickReset());
    await act(async () => trigger.click());
    const statusAfterUntouched = w.document.querySelector<HTMLSelectElement>('#cfpm-ps-filter-panel select')!;
    await act(async () => {statusAfterUntouched.value='attempted';statusAfterUntouched.dispatchEvent(new w.Event('change',{bubbles:true}));});
    assert.equal(control('Submission activity'),undefined);
    assert.equal(control('Submission period'),undefined);
    assert.equal((control('Minimum wrong attempts') as HTMLInputElement).value,'0');
    assert.equal(sortRating()?.checked,true);
    assert.equal(sortErrors()?.checked,false);
    assert.equal(ratingDirection()?.textContent,'↓');
    await act(async () => sortRating()!.click());
    assert.equal(ratingDirection(),null);
    await act(async () => sortRating()!.click());
    await act(async () => ratingDirection()!.click());
    await act(async () => {statusAfterUntouched.value='solved';statusAfterUntouched.dispatchEvent(new w.Event('change',{bubbles:true}));});
    assert.equal(button('Random unsolved problem'),undefined);
    const nativeHide = w.document.querySelector<HTMLInputElement>('input[name="hideSolved"]')!;
    await act(async () => nativeHide.click());
    assert.equal(Array.from(statusAfterUntouched.options).find(o=>o.value==='solved')?.disabled,true);
    assert.equal(button('Apply').disabled,true);
    assert.match(w.document.querySelector('#cfpm-ps-filter-panel [role="alert"]')?.textContent ?? '',/Hide solved/);
    await act(async () => nativeHide.click());
    assert.equal(button('Apply').disabled,false);
    await act(async () => {statusAfterUntouched.value='solved';statusAfterUntouched.dispatchEvent(new w.Event('change',{bubbles:true}));});
    assert.deepEqual(Array.from(scopeSelect()!.options).map(o=>o.textContent),['All','In contest','Out of contest']);
    await act(async () => {scopeSelect()!.value='practice';scopeSelect()!.dispatchEvent(new w.Event('change',{bubbles:true}));});
    await act(async () => {statusAfterUntouched.value='attempted';statusAfterUntouched.dispatchEvent(new w.Event('change',{bubbles:true}));});
    assert.equal(scopeSelect(),undefined);
    await act(async () => {statusAfterUntouched.value='attempted-unsolved';statusAfterUntouched.dispatchEvent(new w.Event('change',{bubbles:true}));});
    assert.equal(scopeSelect()!.value,'all');
    await act(async () => {scopeSelect()!.value='contest';scopeSelect()!.dispatchEvent(new w.Event('change',{bubbles:true}));});
    await act(async () => {button('Apply').click();});
    assert.equal(w.document.getElementById('cfpm-ps-filter-panel'),null);
    assert.equal(trigger.getAttribute('aria-expanded'),'false');
    assert.equal(w.document.querySelectorAll('table').length,1);
    assert.equal(w.document.querySelector('table'),table);
    assert.equal(table.rows.length,2);
    assert.match(table.rows[1].textContent ?? '',/Archive B/);
    assert.ok(table.rows[1].classList.contains('rejected-problem'));
    assert.equal(table.rows[1].cells.length,5);
    assert.equal(w.document.getElementById('native-next')?.hidden,true);
    await act(async () => trigger.click());
    assert.equal(scopeSelect()?.value,'contest');
    const show = Array.from(w.document.querySelectorAll('#cfpm-ps-filter-panel label')).find(l => l.textContent?.includes('Show attempts'))!.querySelector('input')!;
    await act(async () => show.click());
    await act(async () => button('Apply').click());
    assert.equal(table.rows[0].cells[3].textContent,'Rating');
    assert.equal(table.rows[0].cells[4].textContent,'Solved');
    assert.equal(table.rows[1].cells.length,5);
    const titleCell = table.rows[1].cells[1];
    const attempts = titleCell.querySelector<HTMLButtonElement>('.cfpm-ps-attempts')!;
    assert.ok(attempts);
    assert.equal(attempts.textContent,'1·1');
    assert.equal(attempts.querySelector('span')?.style.color,'rgb(85, 85, 85)');
    assert.match(attempts.title,/Attempted/);
    assert.equal(titleCell.querySelector('a[href*="/problemset/problem/"]')?.nextElementSibling?.className,'cfpm-ps-attempt-host');
    assert.equal(table.rows[1].cells[3].textContent,'1600');
    await act(async () => trigger.click());
    await act(async () => button('Clear filters').click());
    assert.equal(table.rows[1],nativeRow);
    assert.equal(w.document.getElementById('favorite'),favorite);
    assert.equal(table.rows[1].querySelector('.cfpm-ps-attempt-host'),null);
    assert.equal(w.document.getElementById('native-next')?.hidden,false);
    assert.equal(table.classList.contains('cfpm-ps-hide-rating'),false);
    assert.equal(table.classList.contains('cfpm-ps-hide-solved-count'),false);
    assert.equal(activeBadge(),null);
    assert.equal(quickReset(),null);
    await act(async () => Array.from(w.document.querySelectorAll('#cfpm-ps-filter-panel label')).find(l => l.textContent?.includes('Show attempts'))!.querySelector('input')!.click());
    await act(async () => button('Apply').click());
    assert.equal(table.rows[1].cells.length,5);
    assert.equal(sidebar.innerHTML,sidebarMarkup);
    await act(async () => trigger.click());
    await act(async () => w.document.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true})));
    assert.equal(trigger.getAttribute('aria-expanded'),'false');
    const profile = w.document.createElement('div');w.document.body.append(profile);
    const profileRoot = createRoot(profile);
    await act(async () => {profileRoot.render(createElement(ProfilePerformance,{handle:'Example'}));});
    assert.equal(profile.textContent,'Timings');
    await act(async () => profileRoot.unmount());

    const style = w.document.createElement('style');
    style.textContent = readFileSync(new URL('../src/styles/performance-mirror.css', import.meta.url), 'utf8');
    w.document.head.append(style);
    const idLink = () => table.rows[1].cells[0].querySelector('a')!;
    const nameLink = () => table.rows[1].cells[1].querySelector('a')!;

    // Toolbar disabling unmounts while custom rows, hidden columns and the
    // overlay are present. Native DOM identity and settings must survive.
    await act(async () => trigger.click());
    await selectValue('Status','attempted');
    const hideRating = control('Hide ratings') as HTMLInputElement;
    if (!hideRating.checked) await act(async () => hideRating.click());
    const hidePositions = () => control('Hide problem positions') as HTMLInputElement;
    assert.equal(hidePositions().checked, false);
    await act(async () => hidePositions().click());
    assert.equal(idLink().querySelector('.cfpm-ps-position-suffix'), null); // Draft only.
    const showAttempts = () => control('Show attempts') as HTMLInputElement;
    if (!showAttempts().checked) await act(async () => showAttempts().click());
    await act(async () => button('Apply').click());
    assert.match(table.rows[1].textContent ?? '', /Archive B/);
    assert.equal(table.classList.contains('cfpm-ps-hide-rating'), true);
    assert.equal(w.document.getElementById('native-next')?.hidden, true);
    assert.equal(activeBadge()?.textContent,'3');
    assert.equal(trigger.getAttribute('aria-label'),'Filters, 3 active');
    assert.equal(w.getComputedStyle(idLink()).visibility, 'visible');
    assert.equal(idLink().textContent?.trim(), '200B');
    const suffix = idLink().querySelector<HTMLElement>('.cfpm-ps-position-suffix')!;
    assert.equal(suffix.textContent, 'B');
    assert.equal(w.getComputedStyle(suffix).display, 'none');
    assert.equal(w.getComputedStyle(nameLink()).visibility, 'visible');
    assert.equal(nameLink().getAttribute('href'), '/problemset/problem/200/B');
    assert.equal(table.rows[1].cells.length, 5);
    assert.equal(JSON.parse(w.localStorage.getItem('cfpm:problemset:filters:example')!).filters.hidePositions, true);
    assert.equal(quickReset()?.disabled,false);

    // Quick reset works without opening the dropdown, preserves the native
    // filter settings and the applied Show attempts preference, and sends
    // no additional API requests.
    await act(async () => nativeHide.click());
    assert.equal(nativeHide.checked,true);
    const nativeUrl = w.location.href;
    const beforeQuickReset = apiCalls.length;
    await act(async () => quickReset()!.click());
    assert.equal(w.document.getElementById('cfpm-ps-filter-panel'),null);
    assert.equal(w.document.activeElement,trigger);
    assert.equal(activeBadge(),null);
    assert.equal(quickReset(),null);
    assert.equal(table.rows[1],nativeRow);
    assert.equal(w.document.getElementById('favorite'),favorite);
    assert.equal(w.document.getElementById('native-next')?.hidden,false);
    assert.equal(table.classList.contains('cfpm-ps-hide-rating'),false);
    assert.equal(nativeHide.checked,true);
    assert.equal(w.location.href,nativeUrl);
    const resetSaved = JSON.parse(w.localStorage.getItem('cfpm:problemset:filters:example')!);
    assert.equal(resetSaved.filters.status,'all');
    assert.equal(resetSaved.filters.statusScope,'all');
    assert.equal(resetSaved.filters.hideRating,false);
    assert.equal(resetSaved.filters.hidePositions,false);
    assert.equal(idLink().querySelector('.cfpm-ps-position-suffix'), null);
    assert.equal(w.getComputedStyle(idLink()).visibility, 'visible');
    assert.equal(resetSaved.filters.showSubmissions,true);
    assert.equal(apiCalls.length,beforeQuickReset);
    await act(async () => nativeHide.click());

    // Reapply, edit the draft without applying, and reset from the open
    // panel. The badge must reflect applied settings, not the draft.
    await act(async () => trigger.click());
    await selectValue('Status','attempted');
    await act(async () => (control('Hide ratings') as HTMLInputElement).click());
    await act(async () => button('Apply').click());
    await act(async () => trigger.click());
    await selectValue('Status','all');
    await act(async () => showAttempts().click());
    assert.equal(showAttempts().checked,false);
    assert.equal(activeBadge()?.textContent,'2');
    await act(async () => quickReset()!.click());
    assert.equal(w.document.getElementById('cfpm-ps-filter-panel'),null);
    assert.equal(activeBadge(),null);
    assert.equal(JSON.parse(w.localStorage.getItem('cfpm:problemset:filters:example')!).filters.showSubmissions,true);
    assert.equal(apiCalls.length,beforeQuickReset);

    // Leave real custom rows and hidden fields present for the original
    // widget-unmount regression check below.
    await act(async () => trigger.click());
    await selectValue('Status','attempted');
    await act(async () => (control('Hide ratings') as HTMLInputElement).click());
    await act(async () => hidePositions().click());
    await act(async () => button('Apply').click());
    assert.match(table.rows[1].textContent ?? '', /Archive B/);
    assert.equal(table.classList.contains('cfpm-ps-hide-rating'),true);
    assert.equal(w.getComputedStyle(idLink()).visibility, 'visible');
    assert.equal(w.getComputedStyle(idLink().querySelector<HTMLElement>('.cfpm-ps-position-suffix')!).display, 'none');
    await act(async () => trigger.click());
    const savedBeforeDisable = w.localStorage.getItem('cfpm:problemset:filters:example');
    await act(async () => root.unmount());
    assert.equal(table.rows[1], nativeRow);
    assert.equal(w.document.getElementById('favorite'), favorite);
    assert.equal(w.document.getElementById('native-next')?.hidden, false);
    assert.equal(table.classList.contains('cfpm-ps-hide-rating'), false);
    assert.equal(table.classList.contains('cfpm-ps-hide-positions'), false);
    assert.equal(idLink().querySelector('.cfpm-ps-position-suffix'), null);
    assert.equal(w.getComputedStyle(idLink()).visibility, 'visible');
    assert.equal(w.document.getElementById('cfpm-ps-filter-panel'), null);
    assert.equal(w.document.querySelector('.cfpm-ps-attempt-host'), null);
    assert.equal(w.localStorage.getItem('cfpm:problemset:filters:example'), savedBeforeDisable);
  } finally {
    await act(async () => root.unmount());
    w.close();
    for(const [key,desc] of previous) {if(desc) Object.defineProperty(globalThis,key,desc);else delete (globalThis as any)[key];}
  }
});
