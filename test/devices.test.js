import { test, expect, vi } from 'vitest';
import { choicesFor, installDevices, deviceRows } from '../modules/devices.js';
const data = {now:'2026-12-17T00:00:00Z',devices:[{owner:'C',name:'찰스',device:'H',seen:'2026-12-16T23:59:00Z'}],
  signed:[{code:'COC',events:4,last_at:'2026-12-16T22:50:00Z'}],owners:{C:'찰스'},labels:{H:'홈',O:'사무실'},apps:{C:'클로드'}};
test('access and agent activity are separate',()=>{
  const rows = deviceRows(data);
  expect(rows[0].logs).toHaveLength(0);
  expect(rows[1].seen).toBeNull();
});
test('no heartbeat until registration, account isolation, stop on logout',async()=>{
  vi.useFakeTimers();
  const root=document.createElement('section');
  const api=vi.fn(async()=>({ok:true,json:async()=>data}));
  const panel=installDevices(api,root);
  panel.setUser({id:'a'});
  await vi.advanceTimersByTimeAsync(1);
  expect(root.textContent).toContain('접속 기록 없음');
  expect(root.textContent).toContain('최근 AI 서명 없음');
  expect(root.querySelector('details').textContent).toContain('O 사무실');
  const sel=root.querySelector('select');
  sel.value='H';
  sel.dispatchEvent(new Event('change'));
  root.querySelector('.btn-primary').click();
  await vi.advanceTimersByTimeAsync(120001);
  const beats=()=>api.mock.calls.filter(([url])=>url.endsWith('/seen')).length;
  expect(beats()).toBe(2);
  panel.setUser({id:'b'});
  await vi.advanceTimersByTimeAsync(120001);
  expect(beats()).toBe(2);
  panel.setUser(null);
  const count=api.mock.calls.length;
  await vi.advanceTimersByTimeAsync(120001);
  expect(api.mock.calls.length).toBe(count);
  expect(root.textContent).toBe('');
  vi.useRealTimers();
});
test('한 브라우저는 한 기기만 남기고, 잘못 등록한 기기는 풀어 준다',async()=>{
  expect(choicesFor('Mozilla/5.0 (Windows NT 10.0; Win64)')).toEqual(['H','O','3','S']);
  expect(choicesFor('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)')).toEqual(['P','1','2']);
  expect(choicesFor('Mozilla/5.0 (Macintosh; Intel Mac OS X)')).toEqual(['M','H','O','3','S']);
  const settle=()=>new Promise(resolve=>setTimeout(resolve,0));
  const root=document.createElement('section');
  const rows={...data,labels:{...data.labels,1:'회사폰 1'},devices:[{owner:'C',name:'찰스',device:'1',seen:data.now,mine:true},{owner:'J',name:'전찬호',device:'O',seen:data.now,mine:false}]};
  let ok=true;
  const api=vi.fn(async(url,options)=>({ok:options?.method==='DELETE'?ok:true,json:async()=>rows}));
  const sent=()=>api.mock.calls.filter(([,options])=>options?.method).map(([url,{method,body}])=>method+' '+url.replace('/team/devices','')+(body||''));
  localStorage.setItem('oneboard.device.v1.c','M');
  vi.spyOn(navigator,'userAgent','get').mockReturnValue('Mozilla/5.0 (Windows NT 10.0)');
  const panel=installDevices(api,root);
  panel.setUser({id:'c'});
  await settle();
  expect(sent()).toEqual([]);
  expect(root.textContent).toContain('이 브라우저 · 미등록');
  const choose=async value=>{ const select=root.querySelector('select'); select.value=value; select.dispatchEvent(new Event('change')); root.querySelector('.btn-primary').click(); await settle(); };
  await choose('H'); await choose('O');
  expect(sent()).toEqual(['POST /seen{"device":"H"}','DELETE /H','POST /seen{"device":"O"}']);
  const erase=[...root.querySelectorAll('article button')];
  expect(erase.map(node=>node.getAttribute('aria-label'))).toEqual(['회사폰 1 접속 기록 지우기']);
  const arrive=[]; const order=[];
  api.mockImplementation((url,options)=>{ if(options?.method) order.push(options.method); return options?.method==='POST' ? new Promise(resolve=>{ arrive.push(()=>resolve({ok:true})); }) : Promise.resolve({ok,json:async()=>rows}); });
  for(let i=0;i<2;i+=1) document.dispatchEvent(new Event('visibilitychange'));
  await settle();
  root.querySelectorAll('button')[2].click(); await settle();
  arrive[1](); await settle();
  expect(order).toEqual(['POST','POST']);
  arrive[0](); await settle();
  expect(order).toEqual(['POST','POST','DELETE']);
  ok=false; [...root.querySelectorAll('article button')][0].click(); await settle();
  expect(sent().at(-1)).toBe('DELETE /1');
  expect(root.querySelector('[role=status]').textContent).toContain('지우지 못했습니다');
  panel.setUser(null); localStorage.clear(); vi.restoreAllMocks();
});
test('회사 기기는 누구 계정으로 열어도 한 칸이고, 쓰기 전에도 자리가 보인다',()=>{
  const seen=(name,owner,device,at)=>({name,owner,device,seen:at,mine:false});
  const rows=deviceRows({...data,all:true,owners:{C:'찰스',T:'회사 공용'},
    devices:[seen('찰스','C','1','2026-12-17T00:01:00Z'),seen('직원','S','1','2026-12-17T00:03:00Z')],
    signed:[{code:'T1X',events:2,last_at:data.now},{code:'C3C',events:1,last_at:data.now}]});
  const company=rows.filter(({device})=>'123'.includes(device)).map(({device,name,seen:at,logs,pending})=>[device,at&&name,logs.map(({code})=>code),Boolean(pending)]);
  expect(company.sort()).toEqual([['1','직원',['T1X'],false],['2',null,[],true],['3',null,['C3C'],false]]);
  // 다른 사람의 접속이 보일 때는 지우기가 나오지 않는다. 보이지 않는 내 옛 기록이 지워지는 일을 막는다.
  const mine={...seen('찰스','C','1','2026-12-17T00:01:00Z'),mine:true}, other=seen('직원','S','1','2026-12-17T00:03:00Z');
  for (const devices of [[mine,other],[other,mine]]) expect(deviceRows({...data,signed:[],devices})[0]).toMatchObject({name:'직원',mine:false});
  expect(deviceRows({...data,signed:[],devices:[{...mine,seen:'2026-12-17T00:05:00Z'},other]})[0]).toMatchObject({name:'찰스',mine:true});
});
test('접속을 알리지 못해도 현황은 보이고, 아직 연 적 없는 기기는 고장처럼 보이지 않게 한 줄로 모은다',async()=>{
  const settle=()=>new Promise(resolve=>setTimeout(resolve,0));
  const root=document.createElement('section');
  const all={...data,all:true,owners:{C:'찰스',J:'가',N:'나',S:'다',T:'회사 공용'},
    labels:{H:'홈',O:'사무실',M:'맥북',P:'찰스 폰',1:'회사폰 1',2:'회사폰 2',3:'회사 여분 컴퓨터'}};
  let down=false, expires='2026-12-16T00:00:00Z';
  const api=vi.fn(async(url,options)=>{
    if(url.endsWith('/seen')) throw new Error('offline');
    if(url.endsWith('/codes')) return {ok:true,json:async()=>({code:'1234567890',name:'가',expiresAt:expires})};
    return {ok:!down,json:async()=>all};
  });
  localStorage.setItem('oneboard.device.v1.d','O');
  vi.spyOn(navigator,'userAgent','get').mockReturnValue('Mozilla/5.0 (Windows NT 10.0)');
  const panel=installDevices(api,root);
  panel.setUser({id:'d',role:'owner'});
  await settle();
  const said=()=>root.querySelector('[role=status]').textContent;
  const cards=()=>[...root.querySelectorAll('article')].map(card=>card.querySelector('strong').textContent+'|'+card.querySelector('span').textContent);
  expect(said()).toBe('이번 접속을 기록하지 못했습니다.');
  expect(cards()).toEqual(['찰스 · 홈|최근 접속 12. 17. 08:59','찰스 · 사무실|접속 기록 없음','가 · 사무실|아직 연 적 없음','나 · 사무실|아직 연 적 없음',
    '다 · 사무실|아직 연 적 없음','회사폰 1|아직 연 적 없음','회사폰 2|아직 연 적 없음','회사 여분 컴퓨터|아직 연 적 없음']);
  expect(root.querySelector('.device-grid > p').textContent).toContain('아직 연 적 없는 기기: 찰스 · 맥북, 찰스 · 찰스 폰.');
  expect(root.textContent).not.toContain('확인 대기');
  // 쓸 수 있는 때가 지난 번호는 보여 주지도 복사하게 하지도 않는다.
  const make=()=>[...root.querySelectorAll('article')][2].querySelector('button');
  make().click(); await settle();
  expect(root.querySelector('.device-code')).toBeNull();
  expires='2026-12-18T00:00:00Z';
  make().click(); await settle();
  expect(root.querySelector('.device-code').textContent).toBe('123 456 7890');
  // 새로 읽지 못해도 앞서 읽은 현황은 지우지 않는다.
  down=true;
  root.querySelector('.device-head button').click(); await settle();
  expect([said(),cards().length]).toEqual(['현황을 새로 불러오지 못했습니다. 아래는 앞서 읽은 내용입니다.',8]);
  panel.setUser(null); localStorage.clear(); vi.restoreAllMocks();
});
