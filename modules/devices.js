import { createElement as el } from './dom.js';

const fmt = new Intl.DateTimeFormat('ko-KR', { timeZone:'Asia/Seoul', month:'numeric',
  day:'numeric', hour:'2-digit', minute:'2-digit', hourCycle:'h23' });
const stamp = value => fmt.format(new Date(value));
const text = (tag, value) => el(tag, { text:value });
const choices = { H:'홈', O:'사무실', M:'맥북', S:'홈서버', P:'찰스 폰', 1:'회사폰 1', 2:'회사폰 2', 3:'회사 여분 컴퓨터' };
// 사람마다 나누지 않고 회사 기기로 한 칸씩 보여 준다. 누구 계정으로 열어도 같은 칸이다.
const COMPANY = ['1','2','3'];
// 구글 계정 없이 들어올 로그인 번호를 만들 수 있는 자리. 서버의 loginCodes.js와 같다.
const CODE_SEATS = ['JO','NO','SO','T1','T2','T3'];
const spaced = code => code.replace(/(\d{3})(\d{3})(\d{4})/,'$1 $2 $3');

export function inviteText({ who, where, code, until, origin }) {
  return [who + ' 원보드 로그인',
    '1. ' + where + '의 크롬에서 아래 주소를 엽니다.',
    origin + '/#login=' + code,
    '2. 「들어가기」를 한 번 누르면 끝입니다. 기기 등록도 같이 됩니다.',
    '주소가 안 눌리면 ' + origin + ' 을 열고 번호 ' + spaced(code) + ' 을 넣어 주세요.',
    '한 번만 쓸 수 있고 ' + until + '까지 됩니다. 다른 사람에게 전하지 마세요.'].join('\n');
}

// 이 브라우저에서 고를 수 있는 기기만 보여 준다. 윈도 PC에서 맥북이나 폰을 고르지 못한다.
export function choicesFor(userAgent = navigator.userAgent) {
  if (/iPhone|iPad|Android/.test(userAgent)) return ['P','1','2'];
  if (/Windows/.test(userAgent)) return ['H','O','3','S'];
  return ['M','H','O','3','S'];
}

export function deviceRows(data) {
  const map = new Map();
  function row(id, name, device) {
    if (!map.has(id)) map.set(id, { name, device, seat:COMPANY.includes(id) ? 'T' + id : id, seen:null, logs:[] });
    return map.get(id);
  }
  for (const d of data.devices) {
    const key = COMPANY.includes(d.device) ? d.device : d.owner === '?' ? d.name + ':' + d.device : d.owner + d.device;
    const entry = row(key, d.name, d.device);
    // 지우기는 본인 기록만 되므로, 화면에 보이는 그 접속이 본인 것일 때만 mine이다.
    if (!entry.seen || entry.seen < d.seen) Object.assign(entry, { seen:d.seen, name:d.name, mine:d.mine });
  }
  for (const log of data.signed) {
    const [owner,device] = log.code;
    row(COMPANY.includes(device) ? device : log.code.slice(0,2), data.owners[owner], device).logs.push(log);
  }
  if (data.all) {
    for (const pair of ['CH','CO','CM','JO','NO','SO','CP']) {
      if (!map.has(pair) && !(pair[1] === 'P' && [...map.values()].some(r=>r.device==='P'))) {
        row(pair, data.owners[pair[0]], pair[1]).pending = true;
      }
    }
    for (const device of COMPANY) if (!map.has(device)) row(device, '', device).pending = true;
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
    let live = true, version = 0, registered = '', pinging = null;
    try { registered = localStorage.getItem(key) || ''; } catch { /* optional */ }
    const allowed = choicesFor();
    // 이 기기일 수 없는 이름으로 등록돼 있으면 풀고 다시 고르게 한다. 그 이름의 진짜 기기 기록일 수 있어 지우지는 않는다.
    if (!allowed.includes(registered)) registered = '';
    const header = el('div', { className:'device-head' });
    const refresh = text('button','현황 새로고침');
    refresh.className = 'today-text-button';
    const heading = text('h3','기기별 접속과 AI 업무');
    header.append(heading, refresh);
    const form = el('div', { className:'device-head' });
    const select = el('select', { attributes:{ 'aria-label':'이 브라우저의 기기' } });
    select.append(new Option('기기 선택',''));
    for (const code of allowed) select.append(new Option(choices[code],code));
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
    const info = text('p','지금 보고 있는 이 기기 하나만 고르세요. 다른 기기는 그 기기에서 원보드를 열고 등록합니다. 등록하면 원보드 탭이 보일 때 2분마다 접속을 알리고, 본인과 대표가 마지막 접속 시각을 7일간 볼 수 있습니다. AI 업무는 최근 7일 서명 기록이며 실행 중임을 보증하지 않습니다.');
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

    const codes = new Map();
    let shown = null;
    function addCode(card, r, title) {
      const made = codes.get(r.seat);
      // 그 번호로 들어와 접속이 찍혔거나 쓸 수 있는 때가 지났으면 번호를 치운다.
      if (made && ((r.seen && Date.parse(r.seen) > Date.parse(made.expiresAt) - 86400000)
        || Date.parse(made.expiresAt) <= Date.parse(shown.now))) codes.delete(r.seat);
      const now = codes.get(r.seat);
      if (now) {
        const until = stamp(now.expiresAt);
        const number = text('strong', spaced(now.code));
        number.className = 'device-code';
        const box = el('div');
        box.append(number, text('small','로그인 번호 · 한 번만, ' + until + '까지'));
        const copy = text('button','보낼 안내 글 복사');
        copy.className = 'today-text-button';
        copy.setAttribute('aria-label', title + ' 안내 글 복사');
        copy.onclick = async () => {
          const company = COMPANY.includes(r.device);
          try {
            await navigator.clipboard.writeText(inviteText({ who:company ? choices[r.device] : now.name + ' 님', where:company ? choices[r.device] : '사무실 컴퓨터', code:now.code, until, origin:location.origin }));
            notice.textContent = title + ' 안내 글을 복사했습니다. 그 사람에게만 보내 주세요.';
          } catch { notice.textContent = '복사하지 못했습니다. 화면의 번호를 직접 알려 주세요.'; }
        };
        box.append(copy);
        card.append(box);
      }
      const make = text('button', now ? '새 번호로 바꾸기' : '로그인 번호 만들기');
      make.className = 'today-text-button';
      make.setAttribute('aria-label', title + ' ' + make.textContent);
      make.onclick = async () => {
        make.disabled = true;
        let message = '';
        try {
          const res = await fetcher('/team/devices/codes', { method:'POST',
            headers:{'Content-Type':'application/json'}, body:JSON.stringify({seat:r.seat}) });
          const body = await res.json();
          if (!live) return;
          if (res.ok) codes.set(r.seat, body);
          else message = body.error;
        } catch { message = '로그인 번호를 만들지 못했습니다. 다시 눌러 주세요.'; }
        if (!live) return;
        if (shown) render(shown);
        notice.textContent = message;
      };
      card.append(make);
    }

    function render(data) {
      shown = data;
      const rows = deviceRows(data);
      const now = Date.parse(data.now);
      scope.textContent = (data.all ? '전체' : '내 계정') + ' · ' + stamp(data.now) + ' 기준 (한국 시간) · 최근 접속은 5분 안 · 최근 7일 기록';
      guide.replaceChildren(text('summary','서명 읽는 법'),
        text('p','AI가 남긴 글 앞의 [CHC] 같은 세 글자는 누구의 AI가 어느 기기에서 어느 앱으로 일했는지를 뜻합니다.'),
        ...[['첫 글자, 누구의 AI', data.owners], ['둘째 글자, 기기', data.labels], ['셋째 글자, 앱', data.apps]]
          .map(([name, letters]) => text('p', name + ': ' + Object.entries(letters).map(([code, label]) => code + ' ' + label).join(', '))));
      guide.hidden = false;
      list.replaceChildren();
      if (!rows.length) list.append(text('p','등록된 접속이나 최근 서명 기록이 없습니다.'));
      // 아직 한 번도 연 적 없는 기기는 고장이 아니다. 로그인 번호를 만들 수 있는 자리만 칸으로 두고 나머지는 한 줄로 모은다.
      const unopened = rows.filter(r => r.pending && !(data.all && CODE_SEATS.includes(r.seat)));
      const name = r => COMPANY.includes(r.device) ? data.labels[r.device] || choices[r.device] : r.name + ' · ' + data.labels[r.device];
      for (const r of rows.filter(r => !unopened.includes(r))) {
        const card = el('article');
        const recent = r.seen && now - Date.parse(r.seen) <= 300000;
        const title = text('strong', name(r));
        const status = text('span', r.pending ? '아직 연 적 없음' : !r.seen ? '접속 기록 없음' : (recent ? '최근 접속 ' : '마지막 접속 ') + stamp(r.seen));
        if (recent) status.className = 'device-recent';
        card.append(title,status);
        if (r.seen && COMPANY.includes(r.device)) card.append(text('small', r.name + ' 계정으로 접속'));
        for (const a of r.logs) {
          const line = text('div','[' + a.code + '] ' + data.apps[a.code[2]] + ' · ' + a.events + '회');
          line.append(text('small','마지막 업무 ' + stamp(a.last_at)));
          card.append(line);
        }
        if (!r.logs.length && !r.pending) card.append(text('small','최근 AI 서명 없음'));
        if (data.all && CODE_SEATS.includes(r.seat)) addCode(card, r, title.textContent);
        if (r.mine && r.device !== registered) {
          const erase = text('button','이 접속 기록 지우기');
          erase.className = 'today-text-button';
          erase.setAttribute('aria-label', title.textContent + ' 접속 기록 지우기');
          erase.onclick = async () => {
            const done = await forget(r.device);
            await update(false);
            if (!done) notice.textContent = '접속 기록을 지우지 못했습니다. 다시 눌러 주세요.';
          };
          card.append(erase);
        }
        list.append(card);
      }
      if (unopened.length) {
        list.append(text('p','아직 연 적 없는 기기: ' + unopened.map(name).join(', ') + '. 그 기기에서 원보드를 열고 「이 기기 등록」을 누르면 여기에 나옵니다.'));
      }
    }
    async function update(ping = false) {
      if (!live || document.hidden) return;
      const seq = ++version;
      const same = () => live && seq === version;
      try {
        let failed = false;
        if (registered && ping) {
          const ask = fetcher('/team/devices/seen', { method:'POST', authRetry:false,
            headers:{'Content-Type':'application/json'}, body:JSON.stringify({device:registered}) });
          // 끝난 알림의 답을 쥐고 있지 않게 결과는 버린다.
          pinging = Promise.allSettled([pinging, ask]).then(() => {});
          // 접속을 알리지 못해도 현황은 읽는다.
          const result = await ask.catch(() => null);
          if (!same()) return;
          failed = !result?.ok;
        }
        const res = await fetcher('/team/devices',{authRetry:false});
        if (!res.ok) throw Error();
        const data = await res.json();
        if (!same()) return;
        render(data);
        notice.textContent = failed ? '이번 접속을 기록하지 못했습니다.' : '';
      } catch {
        if (same()) {
          // 앞서 읽은 현황이 있으면 지우지 않는다. 위의 기준 시각으로 언제 것인지 알 수 있다.
          notice.textContent = shown
            ? '현황을 새로 불러오지 못했습니다. 아래는 앞서 읽은 내용입니다.'
            : '현황을 불러오지 못했습니다. 다시 로그인하거나 새로고침해 주세요.';
        }
      }
    }
    async function forget(device) {
      try {
        // 먼저 보낸 접속 알림이 지운 뒤에 도착하면 되살아나므로 끝나기를 기다린다.
        await pinging;
        if (!live) return true;
        return (await fetcher('/team/devices/' + device, { method:'DELETE', authRetry:false })).ok;
      } catch { return false; }
    }
    async function change(value) {
      const before = registered;
      try {
        if (value) localStorage.setItem(key,value);
        else localStorage.removeItem(key);
      } catch { notice.textContent = '브라우저 저장소를 사용할 수 없습니다.'; return; }
      registered = select.value = value;
      label();
      // 한 브라우저는 한 기기다. 바꾸거나 중지하면 앞에 고른 기기의 접속 기록을 지운다.
      const done = !before || before === value || await forget(before);
      if (!live) return;
      await update(true);
      if (live && !done) notice.textContent = '앞 기기의 접속 기록을 지우지 못했습니다. 그 칸의 「이 접속 기록 지우기」를 눌러 주세요.';
    }
    save.onclick = () => change(select.value);
    clear.onclick = () => change('');
    refresh.onclick = () => update(true);
    const tick = () => {
      try { registered = localStorage.getItem(key) || ''; } catch { registered = ''; }
      if (!allowed.includes(registered)) registered = '';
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
