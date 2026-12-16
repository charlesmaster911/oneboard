import { createElement as el } from './dom.js';

const fmt = new Intl.DateTimeFormat('ko-KR', { timeZone:'Asia/Seoul', month:'numeric',
  day:'numeric', hour:'2-digit', minute:'2-digit', hourCycle:'h23' });
const stamp = value => fmt.format(new Date(value));
const text = (tag, value) => el(tag, { text:value });
const choices = { H:'홈', O:'사무실', M:'맥북', S:'홈서버', P:'찰스 폰', 1:'회사폰 1', 2:'회사폰 2' };

export function deviceRows(data) {
  const map = new Map();
  function row(id, name, device) {
    if (!map.has(id)) map.set(id, { name, device, seen:null, logs:[] });
    return map.get(id);
  }
  for (const d of data.devices) {
    const key = d.owner === '?' ? d.name + ':' + d.device : d.owner + d.device;
    const entry = row(key, d.name, d.device);
    if (!entry.seen || entry.seen < d.seen) entry.seen = d.seen;
  }
  for (const log of data.signed) {
    const [owner,device] = log.code;
    row(log.code.slice(0,2), data.owners[owner], device).logs.push(log);
  }
  if (data.all) {
    for (const pair of ['CH','CO','CM','JO','NO','SO','CP','T1','T2']) {
      if (!map.has(pair) && !( ['1','2','P'].includes(pair[1]) && [...map.values()].some(r=>r.device===pair[1]))) {
        row(pair, data.owners[pair[0]], pair[1]).pending = true;
      }
    }
  }
  return [...map.values()];
}

export function installDevices(fetcher, root = document.getElementById('devicePanel')) {
  if (!root) return { setUser() {} };
  let stop;
  function setUser(user) {
    stop?.();
    root.replaceChildren();
    root.hidden = true;
    if (!user?.id || user.role === 'system') return;
    const key = 'oneboard.device.v1.' + user.id;
    let live = true, version = 0, registered = '';
    try { registered = localStorage.getItem(key) || ''; } catch { /* optional */ }
    if (!Object.hasOwn(choices, registered)) registered = '';
    const header = el('div', { className:'device-head' });
    const refresh = text('button','현황 새로고침');
    refresh.className = 'today-text-button';
    const heading = text('h3','기기별 접속과 AI 업무');
    header.append(heading, refresh);
    const form = el('div', { className:'device-head' });
    const select = el('select', { attributes:{ 'aria-label':'이 브라우저의 기기' } });
    select.append(new Option('기기 선택',''));
    for (const [code,label] of Object.entries(choices)) select.append(new Option(label,code));
    select.value = registered;
    const save = text('button','이 기기 등록');
    save.className = 'btn-primary';
    const clear = text('button','접속 표시 중지');
    clear.className = 'today-text-button';
    const notice = el('p',{ attributes:{role:'status'} });
    const list = el('div', {className:'device-grid'});
    const guide = el('details', {});
    guide.hidden = true;
    const scope = text('p','');
    const info = text('p','등록하면 원보드 탭이 보일 때 2분마다 접속을 알립니다. 기기명은 직접 선택하며 본인과 대표가 마지막 접속 시각을 7일간 볼 수 있습니다. AI 업무는 최근 7일 서명 기록이며 실행 중임을 보증하지 않습니다.');
    const current = text('strong','');
    function label() {
      current.textContent = registered ? '이 브라우저 · ' + choices[registered] : '이 브라우저 · 미등록';
      clear.hidden = !registered;
      save.disabled = !select.value || registered === select.value;
    }
    select.onchange = label;
    form.append(current,select,save,clear);
    root.append(header,info,form,notice,scope,list,guide);
    root.hidden = false;
    label();

    function render(data) {
      const rows = deviceRows(data);
      const now = Date.parse(data.now);
      scope.textContent = (data.all ? '전체' : '내 계정') + ' · ' + stamp(data.now) + ' 기준 (한국 시간) · 최근 접속 기준 5분 · 확인 대기는 사용 여부 미확인';
      guide.replaceChildren(text('summary','서명 읽는 법'),
        text('p','AI가 남긴 글 앞의 [CHC] 같은 세 글자는 누구의 AI가 어느 기기에서 어느 앱으로 일했는지를 뜻합니다.'),
        ...[['첫 글자, 누구의 AI', data.owners], ['둘째 글자, 기기', data.labels], ['셋째 글자, 앱', data.apps]]
          .map(([name, letters]) => text('p', name + ': ' + Object.entries(letters).map(([code, label]) => code + ' ' + label).join(', '))));
      guide.hidden = false;
      list.replaceChildren();
      if (!rows.length) list.append(text('p','등록된 접속이나 최근 서명 기록이 없습니다.'));
      for (const r of rows) {
        const card = el('article');
        const recent = r.seen && now - Date.parse(r.seen) <= 300000;
        const title = text('strong',r.name + ' · ' + data.labels[r.device]);
        const status = text('span', r.pending ? '확인 대기' : !r.seen ? '접속 기록 없음' : (recent ? '최근 접속 ' : '마지막 접속 ') + stamp(r.seen));
        if (recent) status.className = 'device-recent';
        card.append(title,status);
        for (const a of r.logs) {
          const line = text('div','[' + a.code + '] ' + data.apps[a.code[2]] + ' · ' + a.events + '회');
          line.append(text('small','마지막 업무 ' + stamp(a.last_at)));
          card.append(line);
        }
        if (!r.logs.length) card.append(text('small','최근 AI 서명 없음'));
        list.append(card);
      }
    }
    async function update(ping = false) {
      if (!live || document.hidden) return;
      const seq = ++version;
      const same = () => live && seq === version;
      try {
        let failed = false;
        if (registered && ping) {
          const result = await fetcher('/team/devices/seen', { method:'POST', authRetry:false,
            headers:{'Content-Type':'application/json'}, body:JSON.stringify({device:registered}) });
          if (!same()) return;
          failed = !result.ok;
        }
        const res = await fetcher('/team/devices',{authRetry:false});
        if (!res.ok) throw Error();
        const data = await res.json();
        if (!same()) return;
        render(data);
        notice.textContent = failed ? '이번 접속을 기록하지 못했습니다.' : '';
      } catch {
        if (same()) {
          notice.textContent = '현황을 불러오지 못했습니다. 다시 로그인하거나 새로고침해 주세요.';
          list.replaceChildren();
          scope.textContent = '';
        }
      }
    }
    function change(value) {
      try {
        if (value) localStorage.setItem(key,value);
        else localStorage.removeItem(key);
      } catch { notice.textContent = '브라우저 저장소를 사용할 수 없습니다.'; return; }
      registered = select.value = value;
      label();
      void update(true);
    }
    save.onclick = () => change(select.value);
    clear.onclick = () => change('');
    refresh.onclick = () => update(true);
    const tick = () => {
      try { registered = localStorage.getItem(key) || ''; } catch { registered = ''; }
      if (!Object.hasOwn(choices, registered)) registered = '';
      label();
      void update(true);
    };
    const changed = () => update(false);
    const timer = setInterval(tick,120000);
    document.addEventListener('visibilitychange',tick);
    globalThis.addEventListener('oneboard:team-changed',changed);
    stop = () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange',tick);
      globalThis.removeEventListener('oneboard:team-changed',changed);
    };
    void update(true);
  }
  return { setUser };
}
