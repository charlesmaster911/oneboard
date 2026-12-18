/**
 * OneBoard browser application.
 *
 * Operational data has one source: the authenticated OneBoard backend. The
 * browser intentionally has no capability URL, public dataset, local business
 * preset, or detailed fallback. When an endpoint is unavailable the UI stays
 * empty or shows the permitted aggregate response.
 */

function isSessionExpired(error) {
  return error?.code === 'SESSION_EXPIRED';
}

function currentUser() {
  return window.ONEBOARD_CURRENT_USER || null;
}

function isWorkspaceManager(user = currentUser()) {
  return user?.role === 'owner' || user?.role === 'ops';
}

function mayViewDetail(user = currentUser()) {
  return ['owner', 'ops', 'marketing'].includes(user?.role);
}

function isOwnTask(task, user = currentUser()) {
  const assignedUserId = task?.assignedUserId || task?.assigned_user_id;
  return Boolean(user?.id && assignedUserId && String(assignedUserId) === String(user.id));
}

// 팀원이 직접 올린 자기 일. 내용·날짜·우선순위를 고치고 지울 수 있다(서버도 같은 규칙).
function isSelfMadeTask(task, user = currentUser()) {
  const maker = task?.created_by ?? task?.createdBy;
  return isOwnTask(task, user) && maker != null && String(maker) === String(user.id);
}

function canRestructureTask(task, user = currentUser()) {
  return isWorkspaceManager(user) || isSelfMadeTask(task, user);
}

// 날짜 옮기기. 받은 일이라도 정해진 기한이 없으면 본인이 옮긴다(「오늘」의 미루기와 같은 기준).
function canMoveTask(task, user = currentUser()) {
  return canRestructureTask(task, user) || (isOwnTask(task, user) && !(task?.due_date ?? task?.dueDate));
}

async function authenticatedResponse(path, options = {}) {
  const adapter = window.ONEBOARD_API?.fetch;
  if (typeof adapter !== 'function') throw new Error('AUTHENTICATED_API_UNAVAILABLE');
  const signal = options.signal || legacyLifecycleController?.signal;
  return adapter(path, signal ? { ...options, signal } : options);
}

const teamReadCache = new Map();
let teamCacheRevision = 0;
let teamSessionRevision = 0;

function clearTeamReadCache() {
  teamCacheRevision += 1;
  teamReadCache.clear();
}

async function apiFetch(path, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const cachedRead = method === 'GET' && /^\/team\/(tasks|minutes|roster|weekly)(\?|$)/.test(path);
  const teamWrite = method !== 'GET' && path.startsWith('/team/');
  const user = currentUser();
  const scope = JSON.stringify([user?.id, user?.role, user?.workspaceId, user?.workspace_id]);
  const key = `${scope}:${path}`;
  const session = teamSessionRevision;
  if (teamWrite) clearTeamReadCache();
  if (cachedRead) {
    const existing = teamReadCache.get(key);
    if (existing && existing.expires > Date.now()) return structuredClone(await existing.promise);
  }
  const revision = teamCacheRevision;
  const entry = { expires: Infinity, promise: null };
  const request = (async () => {
    const payload = await requestApiPayload(path, options);
    if (cachedRead && (session !== teamSessionRevision || scope !== JSON.stringify([
      currentUser()?.id, currentUser()?.role, currentUser()?.workspaceId, currentUser()?.workspace_id,
    ]))) {
      const error = new Error('SESSION_CHANGED');
      error.code = 'SESSION_EXPIRED';
      throw error;
    }
    // A refresh or write may have completed while this read was in flight.
    if (cachedRead && revision !== teamCacheRevision) return apiFetch(path, options);
    if (teamWrite) clearTeamReadCache();
    if (cachedRead && revision === teamCacheRevision) entry.expires = Date.now() + 30_000;
    return payload;
  })();
  entry.promise = request;
  if (cachedRead) {
    for (const [oldKey, oldEntry] of teamReadCache) {
      if (oldEntry.expires <= Date.now()) teamReadCache.delete(oldKey);
    }
    teamReadCache.set(key, entry);
  }
  try {
    const payload = await request;
    return cachedRead ? structuredClone(payload) : payload;
  } catch (error) {
    if (teamReadCache.get(key) === entry) teamReadCache.delete(key);
    throw error;
  }
}

async function requestApiPayload(path, options = {}) {
  const response = await authenticatedResponse(path, options);
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error('ONEBOARD_API_REQUEST_FAILED');
    error.status = response.status;
    error.code = payload?.error?.code || 'API_REQUEST_FAILED';
    error.userMessage = payload?.error?.message;
    throw error;
  }
  return payload;
}

function setText(idOrElement, value) {
  const element = typeof idOrElement === 'string'
    ? document.getElementById(idOrElement)
    : idOrElement;
  if (element) element.textContent = value == null ? '' : String(value);
  return element;
}

function createElement(tagName, className, text) {
  const element = document.createElement(tagName);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = String(text);
  return element;
}

function formatWon(value) {
  const amount = Number(value);
  return Number.isFinite(amount) ? `₩${Math.round(amount).toLocaleString('ko-KR')}` : '—';
}

function formatNumber(value) {
  const amount = Number(value);
  return Number.isFinite(amount) ? Math.round(amount).toLocaleString('ko-KR') : '—';
}

function dateRange(days = 30) {
  if (days && typeof days === 'object') return days;
  const to = seoulToday();
  const safeDays = Number.isInteger(days) && days > 0 ? days : 30;
  const from = new Date(Date.parse(`${to}T00:00:00Z`) - (safeDays - 1) * 86400000).toISOString().slice(0, 10);
  return { from, to };
}

function seoulToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
}

let selectedSalesRange = null;
let salesRequestGeneration = 0;
let pendingManualEntry = null;

function salesRange() {
  if (!selectedSalesRange) selectedSalesRange = dateRange(30);
  return { ...selectedSalesRange };
}

function showSalesRange(range) {
  for (const [id, value] of [['salesDateFrom', range.from], ['salesDateTo', range.to]]) {
    const input = document.getElementById(id);
    if (input) { input.value = value; input.max = seoulToday(); }
  }
  setText('salesPeriodLabel', `${range.from} ~ ${range.to} · 선택 기간 합계`);
  document.querySelectorAll('[data-sales-preset]').forEach(button => {
    const preset = workspaceHelpers().salesDatePreset(button.dataset.salesPreset, seoulToday());
    button.setAttribute('aria-pressed', String(preset.from === range.from && preset.to === range.to));
  });
}

async function applySalesRange(from, to) {
  const error = workspaceHelpers().validateSalesDateRange(from, to, seoulToday());
  if (error) { setText('salesDateStatus', error); return; }
  selectedSalesRange = { from, to };
  await init();
}

function openManualEntry(platform) {
  if (currentUser()?.role !== 'owner') return;
  pendingManualEntry = platform;
  document.querySelector('[data-section="settings"]')?.click();
}

let legacyLifecycleController = null;
let legacyLifecycleActive = false;
let legacyDomReady = document.readyState !== 'loading';
let allData = [];
let teamTasks = [];
let taskModalOpened = {}; // 업무 창을 열었을 때의 칸 값 (팀원은 손댄 칸만 보낸다)
let teamSelfSeat = null; // 팀원 로그인일 때 명단에서의 내 자리 이름
let teamPrivateSeats = []; // 팀원에게 일을 나눠 보이지 않는 자리(대표)
let teamRoster = [];
let teamMemberRecords = [];
let showRetiredMembers = false;
let editingMemberId = null;
let meetingMinutes = [];
let notificationPollTimer = null;
let notificationPollGeneration = 0;
let notificationVisibilityHandler = null;
let editingTaskId = null;
let editingMinutesId = null;
let selectedMinutesId = null;
let selectedTeamAssignee = '통합';
let manualDocuments = [];
let selectedManualFile = null;
const LOCAL_MANUAL_DOCUMENTS = Object.freeze([Object.freeze({
  file: 'kwon-suji-sales-ads-update.md',
  category: '🏢 팀 매뉴얼',
  title: '매출 조회와 수동 입력 안내',
  summary: '기간별 조회, 쿠팡·카카오 일별 실적 입력과 수정 방법',
  hot: true,
  content: [
    '# 매출 조회와 수동 입력 안내',
    '## 날짜별 매출 보기',
    '매출 화면에서 시작일·종료일을 선택하고 조회를 누릅니다. 하루만 보려면 두 날짜를 같게 설정하세요.',
    '플랫폼은 가로 열, 날짜는 세로 행입니다. 아래 기간 합계와 위 요약 금액은 선택한 기간 기준입니다.',
    '—는 미입력 또는 미수집이며, ₩0은 확인된 0원입니다. 일부 플랫폼이 비어 있으면 합계도 입력·수집된 금액만 포함합니다.',
    '## 매일 수동 입력할 곳',
    '1. 대표 관리자(OWNER)로 로그인합니다. 매출 화면의 입력 버튼 또는 설정 메뉴를 엽니다.',
    '2. 쿠팡 한반도·카카오 톡스토어·카카오 선물하기: 해당 판매자센터에서 확인한 날짜와 그날 매출 합계를 입력합니다.',
    '3. 카카오모먼트: 광고 관리자에서 확인한 날짜·광고비·광고 클릭·구매 전환매출을 입력합니다.',
    '4. 해당 채널 저장 버튼을 누릅니다. 저장 완료가 표시되면 매출 화면에서 해당 날짜를 조회합니다.',
    '원보드에 날짜별로 저장되어 기간 합계에 누적됩니다. 다른 날짜는 보존되며 같은 날짜·플랫폼을 다시 저장하면 기존 금액이 교체됩니다.',
    '월 누적액을 매일 입력하지 마세요. 하루 합계를 입력하고, 확인한 값이 0일 때만 0을 입력하세요.',
    '엑셀이나 외부 시트에 적기만 하면 이 수동 입력 경로에는 반영되지 않습니다. 확인한 일별 합계를 원보드 설정에 저장하세요.',
    '## 자동 연동 채널',
    '카페24·스마트스토어 매출과 메타·네이버 검색광고는 연결 상태를 확인합니다. 스마트스토어는 연결된 사무실 PC가 켜져 있어야 수집됩니다.',
    '연동정보를 변경할 때만 해당 채널 카드에 값을 저장하세요. API Secret·Token은 팀 업무·회의록·메신저에 적지 않습니다.',
  ].join('\n'),
})]);
let integratedCalendarMonth = (() => {
  const today = new Date();
  return new Date(today.getFullYear(), today.getMonth(), 1);
})();
let integratedShowArchive = false;
const expandedCalendarDays = new Set();
const expandedWeeklySlots = new Set();
const DAILY_VISIBLE = 4;

function collaborationHelpers() {
  const helpers = window.ONEBOARD_COLLABORATION;
  if (!helpers) throw new Error('COLLABORATION_HELPERS_UNAVAILABLE');
  return helpers;
}

function workspaceHelpers() {
  const helpers = window.ONEBOARD_WORKSPACE;
  if (!helpers) throw new Error('WORKSPACE_HELPERS_UNAVAILABLE');
  return helpers;
}

function defaultKpiRange() {
  const to = new Date().toISOString().slice(0, 10);
  return { from: `${to.slice(0, 7)}-01`, to };
}

async function renderKpiSection() {
  const fromField = document.getElementById('kpiFrom');
  const toField = document.getElementById('kpiTo');
  const fallback = defaultKpiRange();
  if (fromField && !fromField.value) fromField.value = fallback.from;
  if (toField && !toField.value) toField.value = fallback.to;
  const from = fromField?.value || fallback.from;
  const to = toField?.value || fallback.to;
  setText('kpiStatus', '실제 업무 데이터를 계산하고 있습니다.');
  try {
    const payload = await apiFetch(`/kpi/team?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
    const totals = payload?.totals || {};
    setText('teamKpiCompletion', `${Number(totals.completionRate || 0)}%`);
    setText('teamKpiCompleted', `완료 ${Number(totals.completed || 0)} / 전체 ${Number(totals.total || 0)}`);
    setText('teamKpiOverdue', `${Number(totals.overdue || 0)}건`);
    setText('teamKpiImportant', `${Number(totals.importantOpen || 0)}건`);
    setText('teamKpiActive', `${Number(totals.activeAssignees || 0)}명`);
    const body = document.getElementById('teamKpiTable');
    const fragment = document.createDocumentFragment();
    (payload?.byAssignee || []).forEach((row) => {
      const tr = createElement('tr');
      [
        row.assignee || '미배정',
        formatNumber(row.total),
        formatNumber(row.completed),
        `${Number(row.completionRate || 0)}%`,
        formatNumber(row.overdue),
        formatNumber(row.importantOpen),
      ].forEach((value) => tr.appendChild(createElement('td', '', value)));
      fragment.appendChild(tr);
    });
    if (!fragment.childNodes.length) {
      const tr = createElement('tr');
      const td = createElement('td', 'empty-state', '선택 기간에 등록된 업무가 없습니다.');
      td.colSpan = 6;
      tr.appendChild(td);
      fragment.appendChild(tr);
    }
    body?.replaceChildren(fragment);
    setText('kpiStatus', `${from} ~ ${to} · 인증된 팀 업무 ${Number(totals.total || 0).toLocaleString('ko-KR')}건 기준`);
  } catch (error) {
    if (isSessionExpired(error)) return;
    setText('kpiStatus', 'KPI를 불러오지 못했습니다. 날짜 범위와 서버 상태를 확인하세요.');
  }
}

function appendLinkifiedText(element, text) {
  const source = String(text || '').replace(/\*\*|__|`/g, '');
  const matches = source.matchAll(/https?:\/\/[^\s)]+/g);
  let cursor = 0;
  for (const match of matches) {
    if (match.index > cursor) element.appendChild(document.createTextNode(source.slice(cursor, match.index)));
    const anchor = createElement('a', 'manual-link', match[0]);
    anchor.href = match[0];
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    element.appendChild(anchor);
    cursor = match.index + match[0].length;
  }
  if (cursor < source.length) element.appendChild(document.createTextNode(source.slice(cursor)));
}

function renderManualContent(documentData) {
  const viewer = document.getElementById('manualViewer');
  if (!viewer) return;
  const article = createElement('div', 'manual-document');
  const header = createElement('header', 'manual-document-head');
  header.append(
    createElement('span', 'manual-doc-cat', documentData.category || '운영매뉴얼'),
    createElement('h1', '', documentData.title || '운영매뉴얼'),
    createElement('p', 'manual-doc-summary', documentData.summary || ''),
  );
  article.appendChild(header);
  const body = createElement('div', 'manual-doc-body');
  for (const block of workspaceHelpers().markdownBlocks(documentData.content)) {
    let element;
    if (block.type === 'heading') element = createElement(`h${Math.min(4, Math.max(2, block.level + 1))}`, 'manual-heading');
    else if (block.type === 'quote') element = createElement('blockquote', 'manual-quote');
    else if (block.type === 'code' || block.type === 'table-row') element = createElement('pre', 'manual-code');
    else if (block.type === 'divider') element = createElement('hr', 'manual-divider');
    else if (block.type === 'list-item') {
      element = createElement('div', 'manual-list-item');
      element.appendChild(createElement('span', 'manual-list-marker', block.checked === true ? '☑' : block.checked === false ? '☐' : block.ordered ? '•' : '•'));
    } else element = createElement('p', 'manual-paragraph');
    if (block.text !== undefined) appendLinkifiedText(element, block.text);
    body.appendChild(element);
  }
  article.appendChild(body);
  viewer.replaceChildren(article);
}

function renderManualNavigation(query = '') {
  setText('manualDocumentCount', `${manualDocuments.length} DOCUMENTS`);
  const target = document.getElementById('manualNav');
  if (!target) return;
  const filtered = workspaceHelpers().filterManualDocuments(manualDocuments, query);
  const fragment = document.createDocumentFragment();
  let category = '';
  for (const documentData of filtered) {
    if (documentData.category !== category) {
      category = documentData.category;
      fragment.appendChild(createElement('div', 'manual-group-title', category));
    }
    const button = createElement('button', `manual-item${documentData.file === selectedManualFile ? ' active' : ''}`);
    button.type = 'button';
    button.dataset.manualFile = documentData.file;
    const title = createElement('span', 'manual-item-title', `${documentData.hot ? '🔥 ' : ''}${documentData.title}`);
    const summary = createElement('span', 'manual-item-summary', documentData.summary || '');
    button.append(title, summary);
    fragment.appendChild(button);
  }
  if (!filtered.length) fragment.appendChild(createElement('div', 'empty-state', '검색 결과가 없습니다.'));
  target.replaceChildren(fragment);
}

async function openManualDocument(file) {
  selectedManualFile = file;
  renderManualNavigation(document.getElementById('manualSearch')?.value || '');
  const viewer = document.getElementById('manualViewer');
  if (viewer) viewer.replaceChildren(createElement('div', 'manual-placeholder', '문서를 불러오고 있습니다.'));
  const localDocument = LOCAL_MANUAL_DOCUMENTS.find((item) => item.file === file);
  if (localDocument) {
    renderManualContent(localDocument);
    return;
  }
  try {
    const documentData = await apiFetch(`/manuals/${encodeURIComponent(file)}`);
    renderManualContent(documentData);
  } catch (error) {
    if (isSessionExpired(error)) return;
    viewer?.replaceChildren(createElement('div', 'manual-placeholder', '문서를 불러오지 못했습니다. 다시 시도하세요.'));
  }
}

async function renderManualSection() {
  manualDocuments = [...LOCAL_MANUAL_DOCUMENTS];
  renderManualNavigation(document.getElementById('manualSearch')?.value || '');
  if (!selectedManualFile) selectedManualFile = LOCAL_MANUAL_DOCUMENTS[0].file;
  await openManualDocument(selectedManualFile);
  try {
    const payload = await apiFetch('/manuals');
    const remoteDocuments = payload?.documents || [];
    manualDocuments = [
      ...LOCAL_MANUAL_DOCUMENTS,
      ...remoteDocuments.filter((item) => !LOCAL_MANUAL_DOCUMENTS.some((local) => local.file === item.file)),
    ];
    renderManualNavigation(document.getElementById('manualSearch')?.value || '');
    if (!selectedManualFile && manualDocuments.length) selectedManualFile = manualDocuments.find((item) => item.hot)?.file || manualDocuments[0].file;
    if (selectedManualFile) await openManualDocument(selectedManualFile);
  } catch (error) {
    if (isSessionExpired(error)) return;
    renderManualNavigation(document.getElementById('manualSearch')?.value || '');
  }
}

const PLATFORM_FORMS = Object.freeze([
  {
    id: 'cafe24', label: '카페24', kind: '매출', fields: [['mall_id', '쇼핑몰 ID'], ['client_id', 'Client ID'], ['client_secret', 'Client Secret']],
    guide: { portalUrl: 'https://developers.cafe24.com/admin/apps/front/manage', path: '전체 메뉴 → Products → Apps → App 관리 → 개발정보 관리', instruction: '쇼핑몰 ID·Client ID·Client Secret 저장 후 카페24 로그인 연결 실행' },
  },
  {
    id: 'naver_store', label: '네이버 스마트스토어', kind: '매출', fields: [['client_id', 'Client ID'], ['client_secret', 'Client Secret']],
    guide: { portalUrl: 'https://apicenter.commerce.naver.com/', path: '내 스토어 애플리케이션 → 애플리케이션 등록/관리', instruction: 'Client ID와 Client Secret을 발급한 뒤 아래 입력칸에 저장' },
  },
  {
    id: 'coupang', label: '쿠팡 한반도', kind: '매출', fields: [['vendor_id', 'Vendor ID'], ['access_key', 'Access Key'], ['secret_key', 'Secret Key']],
    guide: { portalUrl: 'https://wing.coupang.com/', path: '판매자정보 → 추가판매정보 → OPEN API 키 발급', instruction: '한반도 판매자 계정의 Vendor ID·Access Key·Secret Key 저장' },
  },
  {
    id: 'meta', label: 'META 광고', kind: '광고', fields: [['ad_account_id', '광고계정 ID'], ['access_token', 'Access Token'], ['app_id', 'App ID'], ['app_secret', 'App Secret']],
    guide: { portalUrl: 'https://business.facebook.com/settings/system-users', path: '비즈니스 설정 → 사용자 → 시스템 사용자 → 자산 할당·토큰 생성', instruction: '광고계정 ID와 장기 Access Token을 우선 저장하고 앱 정보가 있으면 함께 저장' },
  },
  {
    id: 'naver_ads', label: '네이버 검색광고', kind: '광고', fields: [['customer_id', '고객 ID'], ['api_key', 'API License'], ['secret_key', 'Secret Key']],
    guide: { portalUrl: 'https://searchad.naver.com/', path: '검색광고 관리자 → 도구 → API 사용 관리', instruction: '고객 ID·API License·Secret Key를 확인해 아래 입력칸에 저장' },
  },
  {
    id: 'kakao', label: '카카오모먼트', kind: '광고', fields: [['ad_account_id', '광고계정 ID'], ['access_token', 'Business Token']],
    guide: { portalUrl: 'https://developers.kakao.com/console/app', path: '내 애플리케이션 → 비즈 앱 전환 → 추가 기능 신청 → 비즈니스 인증', instruction: '카카오모먼트 광고계정 ID와 Business Token을 확인해 아래 입력칸에 저장' },
  },
]);

function mergePlatformStates(platforms, syncRows) {
  const byPlatform = new Map((platforms || []).map((row) => [row.platform, row]));
  const bySync = new Map((syncRows || []).map((row) => [row.platform, row]));
  return PLATFORM_FORMS.map((definition) => ({
    ...definition,
    ...(byPlatform.get(definition.id) || { connectionState: 'disconnected' }),
    syncState: bySync.get(definition.id)?.status,
    errorCode: bySync.get(definition.id)?.error_code,
    errorDetail: bySync.get(definition.id)?.error_detail,
    recordsSynced: bySync.get(definition.id)?.records_synced,
    completedAt: bySync.get(definition.id)?.completed_at,
  }));
}

function manualMetricForm(platform, label) {
  const form = createElement('form', 'platform-credential-form');
  form.dataset.manualMetrics = platform;
  const fields = platform === 'kakao'
    ? [['date','날짜','date'],['ad_spend','광고비 (원)','number'],['clicks','광고 클릭','number'],['conversion_sales','구매 전환매출 (원)','number']]
    : [['date','날짜','date'],['total_sales',`${label} 매출 (원)`,'number']];
  for (const [name,text,type] of fields) {
    const field=createElement('label','platform-field');
    field.appendChild(createElement('span','',text));
    const input=createElement('input','form-input'); input.name=name; input.type=type; input.required=true;
    if(type==='number') {input.min='0';input.step='1';input.placeholder='확인한 금액·수량 입력';}
    else {input.max=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul'}).format(new Date());}
    field.appendChild(input); form.appendChild(field);
  }
  const submit=createElement('button','btn-primary',`${label} 저장`); submit.type='submit';form.appendChild(submit);
  const status=createElement('p','platform-state-action','해당 날짜의 하루 합계를 입력하세요. 저장하면 매출 화면에 누적되며, 같은 날짜를 다시 저장하면 기존 값을 교체합니다. 확인한 값이 0일 때만 0을 입력하세요.');
  status.setAttribute('role','status');form.appendChild(status);
  form.addEventListener('submit',async(event)=>{
    event.preventDefault(); submit.disabled=true;
    const body={platform};
    fields.forEach(([name,,type])=>{const value=form.elements.namedItem(name).value;body[name]=type==='number'?Number(value):value;});
    try {
      await apiFetch('/manual-metrics',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
      status.textContent=`${body.date} ${label} 저장 완료. 매출 화면에 반영됩니다.`;
      await init();
    } catch {status.textContent='저장하지 못했습니다. 날짜·입력값과 로그인 상태를 확인하세요.';}
    finally {submit.disabled=false;}
  });
  return form;
}

function renderSettingsCards(states, overviewPlatforms = []) {
  const target = document.getElementById('platformSettingsGrid');
  if (!target) return;
  const fragment = document.createDocumentFragment();
  for (const state of states) {
    const source = overviewPlatforms.find(row => row.id === state.id)?.source;
    if (source) state.source = source;
    const presentation = workspaceHelpers().platformStatePresentation(state);
    const card = createElement('article', `platform-setting-card state-${presentation.tone}`);
    card.dataset.platform = state.id;
    const head = createElement('div', 'platform-setting-head');
    const title = createElement('div');
    title.append(createElement('span', 'platform-kind', state.kind), createElement('h3', '', state.label));
    head.append(title, createElement('span', `platform-state-badge tone-${presentation.tone}`, presentation.label));
    card.append(head, createElement('p', 'platform-state-action', presentation.action));
    if (state.source === 'office_pc') {
      card.appendChild(createElement('p', 'platform-state-action', '사무실 PC: Windows 로그인 시와 이후 1시간마다 수집합니다. PC가 꺼져 있으면 다음 로그인 때 누락 기간을 보충합니다. 웹의 수동 갱신은 PC 수집을 시작하지 않습니다.'));
    }
    if (state.source === 'manual') {
      card.appendChild(manualMetricForm(state.id,state.label)); fragment.appendChild(card); continue;
    }
    if (state.lastSyncAt || state.completedAt) card.appendChild(createElement('p', 'platform-last-sync', `최근 갱신 ${new Date(state.lastSyncAt || state.completedAt).toLocaleString('ko-KR')}`));
    const identifiers = createElement('div', 'platform-identifiers');
    (state.accountIdentifiers || []).forEach((identifier) => identifiers.appendChild(createElement('span', '', `${identifier.name} ····${identifier.lastFour}`)));
    if (identifiers.childNodes.length) card.appendChild(identifiers);
    if (state.guide) {
      const guide = createElement('div', 'platform-update-guide');
      guide.append(
        createElement('strong', '', '어디서 확인하나요?'),
        createElement('span', 'platform-update-path', state.guide.path),
        createElement('small', '', state.guide.instruction),
      );
      const portal = createElement('a', 'platform-portal-link', '발급·관리 페이지 열기 ↗');
      portal.href = state.guide.portalUrl;
      portal.target = '_blank';
      portal.rel = 'noopener noreferrer';
      portal.dataset.platformPortal = state.id;
      guide.appendChild(portal);
      card.appendChild(guide);
    }
    const form = createElement('form', 'platform-credential-form');
    form.dataset.platformForm = state.id;
    form.autocomplete = 'off';
    state.fields.forEach(([name, label]) => {
      const field = createElement('label', 'platform-field');
      field.appendChild(createElement('span', '', label));
      const input = createElement('input', 'form-input');
      input.name = name;
      const secret = /secret|token|key/i.test(name);
      input.type = secret ? 'password' : 'text';
      // 크롬은 password 칸의 autocomplete=off를 무시하고 저장된 아이디·비번을 모든 카드에 채운다.
      // new-password + 포커스 전 readonly로 자동완성을 막는다 (2026-09-08 설정 카드 오염 실측).
      input.autocomplete = secret ? 'new-password' : 'off';
      input.setAttribute('data-lpignore', 'true');
      input.readOnly = true;
      input.addEventListener('focus', () => { input.readOnly = false; });
      input.placeholder = state.connectionState === 'connected' ? '변경할 때만 입력' : `${label} 입력`;
      field.appendChild(input);
      form.appendChild(field);
    });
    const submit = createElement('button', 'btn-primary', state.connectionState === 'connected' ? '연결정보 변경' : '연결정보 저장');
    submit.type = 'submit';
    form.appendChild(submit);
    card.appendChild(form);
    if (state.id === 'cafe24') {
      const oauth = createElement('button', 'btn-secondary cafe24-oauth-button', '카페24 로그인 연결');
      oauth.type = 'button';
      oauth.dataset.cafe24Oauth = 'start';
      card.appendChild(oauth);
    }
    fragment.appendChild(card);
  }
  const drive = createElement('article', 'platform-setting-card state-neutral drive-import-card');
  if (overviewPlatforms.some(row => row.id === 'kakao_talk_store' && row.source === 'manual')) {
    drive.append(createElement('h3','','카카오 톡스토어 · 선물하기 수동 매출'),
      createElement('p','platform-state-action','카카오 자동 수집은 사용하지 않습니다. 각 판매자센터에서 확인한 일별 매출을 입력하세요.'),
      manualMetricForm('kakao_talk_store','톡스토어'),manualMetricForm('kakao_gift','선물하기'));
    fragment.appendChild(drive); target.replaceChildren(fragment); return;
  }
  const driveHead = createElement('div', 'platform-setting-head');
  const driveTitle = createElement('div');
  driveTitle.append(createElement('span', 'platform-kind', '매출 · 판매자료 가져오기'), createElement('h3', '', '카카오 톡스토어 · 선물하기'));
  driveHead.appendChild(driveTitle);
  const driveStatus = createElement('div', 'drive-channel-states');
  [
    ['kakao_talk_store', '톡스토어'],
    ['kakao_gift', '선물하기'],
  ].forEach(([id, label]) => {
    const state = overviewPlatforms.find((row) => row.id === id) || { connectionState: 'disconnected' };
    const presentation = workspaceHelpers().platformStatePresentation(state);
    driveStatus.appendChild(createElement('span', `platform-state-badge tone-${presentation.tone}`, `${label} · ${presentation.label}`));
  });
  const fileGuide = createElement('div', 'drive-file-guide');
  fileGuide.append(
    createElement('code', '', 'sales_kakao_talk_store_YYYY-MM-DD.csv'),
    createElement('code', '', 'sales_kakao_gift_YYYY-MM-DD.csv'),
    createElement('small', '', '필수 열: 날짜, 매출액 · 오전 9시 자동 합산 · 처리 완료 파일은 processed 폴더로 이동'),
  );
  drive.append(
    driveHead,
    createElement('p', 'platform-state-action', 'Drive 연결 후 업로드된 판매 CSV를 매일 오전 9시에 합산합니다. 판매자센터에서 파일을 자동으로 내려받는 기능은 아직 연결되지 않았습니다.'),
    driveStatus,
    fileGuide,
  );
  fragment.appendChild(drive);
  target.replaceChildren(fragment);
}

async function renderSettingsSection() {
  if (currentUser()?.role !== 'owner') return;
  setText('settingsStatus', '연결 상태와 최근 수집 결과를 확인하고 있습니다.');
  try {
    const [platformPayload, syncRows, overview] = await Promise.all([
      apiFetch('/admin/platforms'),
      apiFetch('/sync/status').catch(() => []),
      apiFetch('/sync/overview').catch(() => ({ platforms: [] })),
    ]);
    renderSettingsCards(
      mergePlatformStates(platformPayload?.data?.platforms, syncRows),
      overview?.platforms || []
    );
    setText('settingsStatus', '수동 관리 채널은 날짜별 실적을 입력해 저장하세요. 자동 연동 채널은 변경할 연결정보만 입력하세요.');
    if (pendingManualEntry) {
      const form = [...document.querySelectorAll('[data-manual-metrics]')]
        .find(item => item.dataset.manualMetrics === pendingManualEntry);
      if (form) {
        const dateInput = form.elements.namedItem('date');
        const range = salesRange();
        if (range.from === range.to) dateInput.value = range.from;
        form.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
        dateInput?.focus({ preventScroll: true });
      }
      pendingManualEntry = null;
    }
  } catch (error) {
    if (isSessionExpired(error)) return;
    setText('settingsStatus', '연결 상태를 불러오지 못했습니다. 잠시 후 다시 시도하세요.');
  }
}

async function startCafe24OAuth() {
  const portalWindow = window.open('about:blank', '_blank');
  if (!portalWindow) {
    setText('settingsStatus', '브라우저에서 새 창이 차단되었습니다. 팝업을 허용한 뒤 다시 시도하세요.');
    return;
  }
  portalWindow.opener = null;
  setText('settingsStatus', '카페24 로그인 연결 페이지를 준비하고 있습니다.');
  try {
    const payload = await apiFetch('/admin/oauth/cafe24/url');
    if (!payload?.data?.authorizationUrl) throw new Error('CAFE24_OAUTH_URL_MISSING');
    const authorizationUrl = new URL(payload.data.authorizationUrl);
    const trustedHost = authorizationUrl.hostname === 'cafe24.com'
      || authorizationUrl.hostname.endsWith('.cafe24.com')
      || authorizationUrl.hostname.endsWith('.cafe24api.com');
    if (authorizationUrl.protocol !== 'https:' || !trustedHost) throw new Error('CAFE24_OAUTH_URL_UNTRUSTED');
    portalWindow.location.replace(authorizationUrl.href);
    setText('settingsStatus', '카페24 로그인 연결을 별도 창에서 열었습니다. OneBoard 화면은 그대로 유지됩니다.');
  } catch (error) {
    portalWindow.close?.();
    if (isSessionExpired(error)) return;
    setText('settingsStatus', '카페24 쇼핑몰 ID·Client ID·Client Secret을 먼저 저장한 뒤 다시 연결하세요.');
  }
}

async function savePlatformSettings(form) {
  const platform = form.dataset.platformForm;
  const supplied = Object.fromEntries([...new FormData(form).entries()]
    .map(([name, value]) => [name, String(value).trim()])
    .filter(([, value]) => value));
  if (!Object.keys(supplied).length) {
    setText('settingsStatus', '저장할 연결정보를 한 항목 이상 입력하세요.');
    return;
  }
  setText('settingsStatus', `${platform} 연결정보를 암호화 저장하고 있습니다.`);
  try {
    await apiFetch(`/admin/platforms/${encodeURIComponent(platform)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(supplied),
    });
    form.reset();
    setText('settingsStatus', '연결정보를 저장했습니다. 실제 데이터 확인을 위해 수동 갱신을 실행하세요.');
    await renderSettingsSection();
  } catch (error) {
    if (isSessionExpired(error)) return;
    setText('settingsStatus', '연결정보를 저장하지 못했습니다. 필수값과 권한을 확인하세요.');
  }
}

async function requestFullSync(days = 7) {
  setText('settingsStatus', `최근 ${days}일 매출·광고 데이터 수집을 요청하고 있습니다.`);
  try {
    // 오늘 하루만 보내면 어제 부분 집계가 영영 안 고쳐진다 (2026-09-09 실측) → 서울 기준 최근 7일
    const seoul = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' });
    const now = Date.now();
    await apiFetch('/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date_from: seoul.format(now - (days - 1) * 86400000), date_to: seoul.format(now) }),
    });
    setText('settingsStatus', '수집 요청을 접수했습니다. 완료 후 연결 상태 갱신을 눌러 결과를 확인하세요.');
  } catch (error) {
    if (isSessionExpired(error)) return;
    setText('settingsStatus', '수집 요청을 접수하지 못했습니다. 연결정보와 서버 상태를 확인하세요.');
  }
}

async function fetchAPIDailyData(days = 30) {
  const { from, to } = dateRange(days);
  const response = await authenticatedResponse(`/data/daily?from=${from}&to=${to}`);
  if (response.status === 403) return [];
  if (!response.ok) throw new Error('SALES_DATA_UNAVAILABLE');
  const payload = await response.json().catch(() => null);
  return (payload?.rows || []).map((row) => {
    const sales = Number(row.total_sales || 0);
    const adSpend = Number(row.ad_spend || 0);
    const conversionSales = Number(row.conversion_sales || 0);
    return {
      date: String(row.date || '').slice(0, 10),
      totalSales: sales,
      totalTraffic: Number(row.clicks || 0),
      convSales: conversionSales,
      totalAdSpend: adSpend,
      totalROAS: adSpend > 0 ? Math.round(sales / adSpend * 100) : 0,
      convROAS: adSpend > 0 ? Math.round(conversionSales / adSpend * 100) : 0,
      adRatio: sales > 0 ? Number((adSpend / sales * 100).toFixed(2)) : 0,
    };
  });
}

async function fetchPermittedSummary(days = 30) {
  const { from, to } = dateRange(days);
  const response = await authenticatedResponse(`/data/summary?from=${from}&to=${to}`);
  if (!response.ok) throw new Error('SALES_SUMMARY_UNAVAILABLE');
  const payload = await response.json().catch(() => null);
  if (!payload?.totals) throw new Error('SALES_SUMMARY_UNAVAILABLE');
  return payload.totals;
}

function renderSummary(totals, { partial = false } = {}) {
  setText('val-sales', formatWon(totals?.total_sales || 0));
  setText('val-traffic', formatNumber(totals?.clicks ?? totals?.total_traffic ?? 0));
  setText('val-adspend', formatWon(totals?.ad_spend || 0));
  setText('val-roas', totals?.roas == null ? '—' : `${Number(totals.roas).toLocaleString('ko-KR')}%`);
  setText('dataSource', partial ? '권한에 맞는 요약 데이터' : '인증된 API');
}

function renderDailyTable(rows) {
  const body = document.getElementById('tableBody');
  if (!body) return;
  const fragment = document.createDocumentFragment();
  if (!rows.length) {
    const tr = createElement('tr');
    const td = createElement('td', 'loading-row', '상세 데이터를 표시할 수 없습니다.');
    td.colSpan = 7;
    tr.appendChild(td);
    fragment.appendChild(tr);
  } else {
    for (const row of rows) {
      const tr = createElement('tr');
      [
        row.date,
        formatWon(row.totalSales),
        formatNumber(row.totalTraffic),
        formatWon(row.convSales),
        formatWon(row.totalAdSpend),
        `${row.convROAS}%`,
        `${row.adRatio}%`,
      ].forEach((value) => tr.appendChild(createElement('td', '', value)));
      fragment.appendChild(tr);
    }
  }
  body.replaceChildren(fragment);
}

async function fetchChannelMatrix(days = 30) {
  if (!mayViewDetail()) return [];
  const { from, to } = dateRange(days);
  const response = await authenticatedResponse(`/data/daily-by-platform?from=${from}&to=${to}`);
  if (!response.ok) throw new Error('PLATFORM_DATA_UNAVAILABLE');
  const payload = await response.json().catch(() => null);
  return payload?.rows || [];
}

async function renderSalesPlatformStatus() {
  try {
    const payload = await apiFetch('/sync/overview');
    workspaceHelpers().renderPlatformStatusStrip(
      document.getElementById('salesPlatformStatus'),
      payload?.platforms || []
    );
  } catch (error) {
    if (isSessionExpired(error)) return;
    workspaceHelpers().renderPlatformStatusStrip(document.getElementById('salesPlatformStatus'), []);
  }
}

function renderPlatformMatrix(prefix, matrix, platforms) {
  const head = document.getElementById(`${prefix}Head`);
  const body = document.getElementById(`${prefix}Body`);
  const foot = document.getElementById(`${prefix}Foot`);
  if (!head || !body) return;
  const headRow = createElement('tr');
  ['날짜', ...platforms.map(platform => platform.label), '합계'].forEach(label => {
    const th = createElement('th', '', label); th.scope = 'col'; headRow.appendChild(th);
  });
  head.replaceChildren(headRow);
  const fragment = document.createDocumentFragment();
  const amountCell = value => {
    const cell = createElement('td', value == null ? 'matrix-missing' : '', value == null ? '—' : formatWon(value));
    if (value == null) cell.title = '미입력 또는 미수집';
    return cell;
  };
  for (const row of matrix.rows) {
    const tr = createElement('tr');
    const date = createElement('th', '', row.date); date.scope = 'row'; tr.appendChild(date);
    platforms.forEach(platform => tr.appendChild(amountCell(row.values[platform.id])));
    tr.appendChild(amountCell(row.total));
    fragment.appendChild(tr);
  }
  if (!matrix.rows.length) {
    const tr = createElement('tr');
    const td = createElement('td', 'loading-row', '표시할 채널 데이터가 없습니다.');
    td.colSpan = platforms.length + 2;
    tr.appendChild(td);
    fragment.appendChild(tr);
  }
  body.replaceChildren(fragment);
  if (foot) {
    const tr = createElement('tr');
    const label = createElement('th', '', '기간 합계'); label.scope = 'row'; tr.appendChild(label);
    platforms.forEach(platform => tr.appendChild(amountCell(matrix.totals[platform.id])));
    tr.appendChild(amountCell(matrix.grandTotal)); foot.replaceChildren(tr);
  }
}

function renderChannelMatrix(rows, range = salesRange()) {
  const helpers = workspaceHelpers();
  renderPlatformMatrix('channelMatrix', helpers.buildPlatformMatrix(rows, helpers.SALES_PLATFORMS, 'total_sales', range), helpers.SALES_PLATFORMS);
  renderPlatformMatrix('adMatrix', helpers.buildPlatformMatrix(rows, helpers.AD_PLATFORMS, 'ad_spend', range), helpers.AD_PLATFORMS);
  setText('matrixSource', rows.length ? '인증된 API' : '빈 상태');
}

function renderDayDetail(date, rows) {
  const target = document.getElementById('dayDetailBody');
  if (!target) return;
  setText('dayDetailTitle', `📅 ${date} 채널별 상세`);
  const table = createElement('table');
  const tbody = createElement('tbody');
  for (const row of rows) {
    const tr = createElement('tr');
    const rawPlatform = String(row.platform_raw || row.platform || '');
    const platform = rawPlatform.startsWith('etc:') ? rawPlatform.slice(4) : rawPlatform;
    [platform, formatWon(row.total_sales), formatWon(row.ad_spend)]
      .forEach((value) => tr.appendChild(createElement('td', '', value)));
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  target.replaceChildren(table);
}

function closeDayDetailModal() {
  const modal = document.getElementById('dayDetailModal');
  if (modal) modal.style.display = 'none';
}
window.closeDayDetailModal = closeDayDetailModal;

async function fetchTeamTasks(from, to) {
  const query = new URLSearchParams();
  if (from) query.set('from', from);
  if (to) query.set('to', to);
  try {
    const payload = await apiFetch(`/team/tasks?${query}`);
    // 누구 일을 보일지는 서버가 고른다. 팀원에게는 자기 일과 다른 팀원의 일이 온다.
    return (payload?.tasks || []).map((task) => ({
      ...task,
      who: task.assignee,
      assignedUserId: task.assigned_user_id || null,
    }));
  } catch (error) {
    if (isSessionExpired(error)) throw error;
    return [];
  }
}

async function fetchTeamRoster() {
  try {
    const payload = await apiFetch('/team/roster');
    teamMemberRecords = Array.isArray(payload?.records) ? payload.records : [];
    teamSelfSeat = typeof payload?.self === 'string' ? payload.self : null;
    teamPrivateSeats = Array.isArray(payload?.private) ? payload.private.map(String) : [];
    return Array.isArray(payload?.members)
      ? payload.members.map((name) => String(name || '').trim()).filter(Boolean)
      : [];
  } catch (error) {
    if (isSessionExpired(error)) throw error;
    return [];
  }
}

async function createTask(payload) {
  if (!currentUser()) throw new Error('TASK_MUTATION_FORBIDDEN');
  const data = await apiFetch('/team/tasks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      date: payload.date,
      assignee: payload.who || payload.assignee,
      assigned_user_id: payload.assignedUserId || payload.assigned_user_id,
      task: payload.task,
      status: payload.status,
      priority: payload.priority,
      memo: payload.memo,
    }),
  });
  return data.task;
}

async function updateTask(id, patch) {
  const existing = teamTasks.find((task) => String(task.id) === String(id));
  const user = currentUser();
  let permitted = patch;
  if (!isWorkspaceManager(user)) {
    if (!isOwnTask(existing, user) || !['marketing', 'member'].includes(user?.role)) {
      throw new Error('TASK_MUTATION_FORBIDDEN');
    }
    const fields = isSelfMadeTask(existing, user)
      ? ['status', 'memo', 'comment', 'task', 'date', 'priority']
      : canMoveTask(existing, user) ? ['status', 'memo', 'comment', 'date'] : ['status', 'memo', 'comment'];
    permitted = Object.fromEntries(Object.entries(patch).filter(([field]) => fields.includes(field)));
    if (!Object.keys(permitted).length) throw new Error('TASK_MUTATION_FORBIDDEN');
  }
  const data = await apiFetch(`/team/tasks/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(permitted),
  });
  return data.task;
}

async function deleteTask(id) {
  const existing = teamTasks.find((task) => String(task.id) === String(id));
  if (!canRestructureTask(existing)) throw new Error('TASK_MUTATION_FORBIDDEN');
  await apiFetch(`/team/tasks/${encodeURIComponent(id)}`, { method: 'DELETE' });
  teamTasks = teamTasks.filter((task) => String(task.id) !== String(id));
}

function renderTaskList(tasks) {
  if (Array.isArray(tasks)) teamTasks = [...tasks];
  populateTaskAssigneeOptions();
  renderTeamMemberTabs();
  renderIntegratedTeamView();
}

const TEAM_COLOR_PALETTE = [
  { color: '#EF4444', background: '#FEF2F2' },
  { color: '#3B82F6', background: '#EFF6FF' },
  { color: '#10B981', background: '#F0FDF4' },
  { color: '#F59E0B', background: '#FFFBEB' },
  { color: '#8B5CF6', background: '#F5F3FF' },
  { color: '#0891B2', background: '#ECFEFF' },
];

const EMPLOYMENT_LABELS = { active: '재직', upcoming: '입사 예정', retired: '퇴사' };
let settingsMembers = [];
function updateMemberEndDate() {
  const retired = document.getElementById('memberEmploymentStatus').value === 'retired';
  const field = document.getElementById('memberEndDate');
  field.disabled = !retired;
  field.required = retired;
  if (!retired) field.value = '';
}
function resetMemberForm() {
  editingMemberId = null;
  document.getElementById('memberSettingsForm')?.reset();
  document.getElementById('memberName').readOnly = false;
  document.getElementById('cancelMemberEdit').hidden = true;
  setText('memberFormHeading', '팀원 추가');
  setText('saveMember', '팀원 추가');
  updateMemberEndDate();
}
async function loadMemberSettings() {
  if (currentUser()?.role !== 'owner') return;
  setText('memberSettingsStatus', '팀원 목록을 불러오는 중입니다.');
  try {
    const payload = await apiFetch('/team/members');
    if (!Array.isArray(payload.records)) throw new Error('팀원 목록 형식을 확인할 수 없습니다.');
    settingsMembers = payload.records;
    const list = document.getElementById('memberSettingsList');
    const fragment = document.createDocumentFragment();
    settingsMembers.forEach(row => {
      const item = createElement('div', 'member-settings-row');
      const info = createElement('div');
      info.append(createElement('strong', '', `${row.name}${row.title ? ' ' + row.title : ''}`));
      const date = row.status === 'retired' ? `퇴사일 ${String(row.end_date || '').slice(0,10)}` : row.start_month ? `입사월 ${row.start_month}` : '입사월 미등록';
      info.append(createElement('span', 'member-employment-detail', `${EMPLOYMENT_LABELS[row.status] || row.status} · ${date}`));
      const edit = createElement('button', 'btn-secondary', '수정');
      edit.type = 'button'; edit.dataset.editMember = row.id;
      edit.setAttribute('aria-label', `${row.name} 팀원 정보 수정`);
      item.append(info, edit); fragment.append(item);
    });
    list.replaceChildren(fragment);
    setText('memberSettingsStatus', `${settingsMembers.length}명 · 재직 ${settingsMembers.filter(r=>r.status==='active').length} · 입사 예정 ${settingsMembers.filter(r=>r.status==='upcoming').length} · 퇴사 ${settingsMembers.filter(r=>r.status==='retired').length}`);
  } catch (error) { setText('memberSettingsStatus', error.userMessage || '팀원 목록을 불러오지 못했습니다. 다시 시도하세요.'); }
}
function bindMemberSettings() {
  document.getElementById('taskAssignee')?.addEventListener('change', () => {
    const linkedUser = document.getElementById('taskAssignedUserId');
    if (linkedUser) linkedUser.value = '';
  });
  document.getElementById('reloadMembers')?.addEventListener('click', () => void loadMemberSettings());
  document.getElementById('cancelMemberEdit')?.addEventListener('click', resetMemberForm);
  document.getElementById('memberEmploymentStatus')?.addEventListener('change', updateMemberEndDate);
  document.getElementById('memberSettingsList')?.addEventListener('click', event => {
    const control = event.target.closest('[data-edit-member]');
    const row = settingsMembers.find(r=>r.id===control?.dataset.editMember);
    if (!row) return;
    editingMemberId = row.id;
    for (const [id,value] of Object.entries({memberName:row.name,memberTitle:row.title,memberEmploymentStatus:row.status,memberStartMonth:row.start_month,memberEndDate:String(row.end_date || '').slice(0,10)})) document.getElementById(id).value = value || '';
    document.getElementById('memberName').readOnly = true;
    document.getElementById('cancelMemberEdit').hidden = false;
    setText('memberFormHeading', `${row.name} 정보 수정`); setText('saveMember', '변경 저장');
    updateMemberEndDate(); document.getElementById('memberTitle').focus();
  });
  document.getElementById('memberSettingsForm')?.addEventListener('submit', async event => {
    event.preventDefault();
    if (currentUser()?.role !== 'owner') return;
    const button = document.getElementById('saveMember');
    if (button.disabled) return;
    button.disabled = true;
    const name = document.getElementById('memberName').value.trim();
    const payload = {name, title:document.getElementById('memberTitle').value.trim(), status:document.getElementById('memberEmploymentStatus').value, start_month:document.getElementById('memberStartMonth').value || null, end_date:document.getElementById('memberEndDate').value || null};
    setText('memberSettingsStatus', '저장 중입니다.');
    try {
      await apiFetch(editingMemberId ? `/team/members/${encodeURIComponent(editingMemberId)}` : '/team/members', {method:editingMemberId?'PATCH':'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload)});
      resetMemberForm();
      await loadMemberSettings();
      await renderTeamSection();
      setText('memberSettingsStatus', payload.status === 'retired' ? `${name} 퇴사 처리 완료 · 기존 기록은 보존됩니다.` : `${name} 저장 완료 · 로그인 계정 없이 업무에 사용할 수 있습니다.`);
    } catch(error) { setText('memberSettingsStatus', error.userMessage || '저장하지 못했습니다. 다시 시도하세요.'); }
    finally { button.disabled = false; }
  });
  document.getElementById('showRetiredMembers')?.addEventListener('change', event => {
    showRetiredMembers = event.target.checked;
    renderTeamMemberTabs(); renderIntegratedTeamView(); void renderWeeklyPanel();
  });
}

function taskAssignees() {
  if (teamMemberRecords.length) return teamMemberRecords.filter(row => row.status !== 'retired').map(row => row.name);
  if (teamRoster.length) return [...teamRoster];
  return [...new Set(teamTasks.map((task) => task.assignee || task.who).filter(Boolean))]
    .sort((left, right) => String(left).localeCompare(String(right), 'ko-KR'));
}

function populateTaskAssigneeOptions() {
  const field = taskField('taskAssignee');
  if (!field || field.tagName !== 'SELECT') return;
  const selected = field.value;
  const fragment = document.createDocumentFragment();
  const placeholder = createElement('option', '', '팀원을 선택하세요');
  placeholder.value = '';
  fragment.appendChild(placeholder);
  taskAssignees().forEach((name) => {
    const option = createElement('option', '', name);
    option.value = name;
    fragment.appendChild(option);
  });
  field.replaceChildren(fragment);
  field.value = taskAssignees().includes(selected) ? selected : '';
}

function memberStyle(name) {
  const members = taskAssignees();
  const index = Math.max(0, members.indexOf(name));
  return TEAM_COLOR_PALETTE[index % TEAM_COLOR_PALETTE.length];
}

function visibleTeamNames() {
  const names = showRetiredMembers && teamMemberRecords.length ? teamMemberRecords.map(row => row.name) : taskAssignees();
  return isWorkspaceManager() ? names : names.filter((name) => !teamPrivateSeats.includes(name));
}

function activeTeamTasks() {
  const visible = teamMemberRecords.length ? teamTasks.filter(task => visibleTeamNames().includes(task.assignee || task.who)) : teamTasks;
  return selectedTeamAssignee === '통합' ? visible : visible.filter(task => String(task.assignee || task.who) === selectedTeamAssignee);
}

function renderTeamMemberTabs() {
  const target = document.getElementById('memberTabButtons');
  if (!target) return;
  const assignees = visibleTeamNames();
  if (selectedTeamAssignee !== '통합' && !assignees.includes(selectedTeamAssignee)) selectedTeamAssignee = '통합';
  const fragment = document.createDocumentFragment();
  for (const name of ['통합', ...assignees]) {
    const button = createElement('button', `member-tab-btn${name === selectedTeamAssignee ? ' active' : ''}`, name === '통합' ? '🔗 통합' : name);
    button.type = 'button';
    const record = teamMemberRecords.find(row => row.name === name);
    if (record?.status === 'retired') button.textContent += ' · 퇴사';
    if (record?.status === 'upcoming') button.textContent += ' · 입사 예정';
    button.dataset.member = name;
    button.addEventListener('click', () => {
      selectedTeamAssignee = name;
      renderTeamMemberTabs();
      renderIntegratedTeamView();
      void renderWeeklyPanel();
    });
    fragment.appendChild(button);
  }
  target.replaceChildren(fragment);
}

function isTaskInCalendarMonth(task, month) {
  const key = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}`;
  return String(task?.date || '').slice(0, 7) === key;
}

function renderIntegratedTeamView() {
  const tasks = activeTeamTasks();
  renderPriorityPanel(tasks);
  renderIntegratedCalendar(tasks);
  renderCollaborationAlerts(tasks);
  renderIntegratedLegend(tasks);
}

function renderPriorityPanel(tasks) {
  const helpers = collaborationHelpers();
  setText('intPriorityMonth', `${integratedCalendarMonth.getFullYear()}년 ${integratedCalendarMonth.getMonth() + 1}월 기준`);
  const priorityOrder = { 높음: 0, 보통: 1, 낮음: 2 };
  const statusOrder = { 진행: 0, 예정: 1, 완료: 2 };
  const visible = tasks
    .filter((task) => isTaskInCalendarMonth(task, integratedCalendarMonth))
    .filter((task) => integratedShowArchive || helpers.normalizeTaskStatus(task.status) !== '완료')
    .sort((left, right) => {
      const priority = (priorityOrder[left.priority] ?? 1) - (priorityOrder[right.priority] ?? 1);
      if (priority) return priority;
      const status = (statusOrder[helpers.normalizeTaskStatus(left.status)] ?? 1)
        - (statusOrder[helpers.normalizeTaskStatus(right.status)] ?? 1);
      if (status) return status;
      return String(left.date || '').localeCompare(String(right.date || ''));
    });
  const target = document.getElementById('intBlockers');
  if (!target) return;
  const fragment = document.createDocumentFragment();
  visible.slice(0, 80).forEach((task) => {
    const status = helpers.normalizeTaskStatus(task.status);
    const assignee = task.assignee || task.who || '미지정';
    const style = memberStyle(assignee);
    const row = createElement('button', `int3-pri-item${task.priority === '높음' ? ' hi' : ''}`);
    row.type = 'button';
    row.dataset.taskId = String(task.id);
    const member = createElement('span', 'int3-mb', assignee);
    member.style.background = style.background;
    member.style.color = style.color;
    row.append(
      member,
      createElement('span', 'int3-pt', task.task || '업무 내용 없음'),
      createElement('span', `int3-st int3-st-${status === '진행' ? 'progress' : status === '완료' ? 'done' : 'todo'}`, status),
      createElement('span', 'int3-dt', String(task.date || '').slice(0, 10)),
    );
    fragment.appendChild(row);
  });
  if (!visible.length) fragment.appendChild(createElement('div', 'int3-empty', integratedShowArchive ? '이번 달 업무가 없습니다.' : '이번 달 미완료 업무가 없습니다.'));
  target.replaceChildren(fragment);
}

function renderIntegratedCalendar(tasks) {
  const target = document.getElementById('intCalGrid');
  if (!target) return;
  const helpers = collaborationHelpers();
  const dates = helpers.monthCalendarDates(integratedCalendarMonth);
  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const fragment = document.createDocumentFragment();
  ['일', '월', '화', '수', '목', '금', '토'].forEach((day, index) => {
    const header = createElement('div', `cal-col-header${index === 0 ? ' sun' : index === 6 ? ' sat' : ''}`);
    header.appendChild(createElement('div', 'cal-day-name', day));
    fragment.appendChild(header);
  });
  dates.forEach((dateKey) => {
    const date = new Date(`${dateKey}T00:00:00`);
    const inMonth = date.getMonth() === integratedCalendarMonth.getMonth();
    const dayTasks = tasks.filter((task) => String(task.date || '').slice(0, 10) === dateKey);
    const cell = createElement('div', `cal-month-cell int3-cal-cell${dateKey === todayKey ? ' today' : ''}${inMonth ? '' : ' other-month'}${date.getDay() === 0 ? ' sun' : date.getDay() === 6 ? ' sat' : ''}`);
    cell.dataset.date = dateKey;
    const expanded = expandedCalendarDays.has(dateKey);
    cell.classList.toggle('day-expanded', expanded);
    const dayNumber = createElement(dayTasks.length ? 'button' : 'div', 'cal-month-day-num', date.getDate());
    const listId = `day-tasks-${dateKey}`;
    if (dayTasks.length) {
      dayNumber.type = 'button';
      dayNumber.dataset.toggleDay = dateKey;
      dayNumber.setAttribute('aria-expanded', String(expanded));
      dayNumber.setAttribute('aria-controls', listId);
      dayNumber.setAttribute('aria-label', `${dateKey} 업무 ${dayTasks.length}개 ${expanded ? '접기' : '펼치기'}`);
    }
    cell.appendChild(dayNumber);
    const list = createElement('div', 'cal-day-tasks');
    list.id = listId;
    dayTasks.forEach((task, index) => {
      const assignee = task.assignee || task.who || '미지정';
      const style = memberStyle(assignee);
      const status = helpers.normalizeTaskStatus(task.status);
      const item = createElement('button', `cal-month-task${status === '완료' ? ' done' : ''}`);
      item.append(createElement('span', 'cal-task-assignee', assignee), createElement('span', 'cal-task-title', task.task || '업무 내용 없음'));
      item.type = 'button';
      item.dataset.taskId = String(task.id);
      if (index >= DAILY_VISIBLE) item.dataset.dayOverflow = 'true';
      item.hidden = index >= DAILY_VISIBLE && !expanded;
      item.title = `${assignee}: ${task.task || ''} (${helpers.normalizeTaskStatus(task.status)})`;
      item.setAttribute('aria-label', item.title);
      item.style.background = style.background;
      item.style.borderLeftColor = style.color;
      if (canMoveTask(task)) item.draggable = true; // 날짜 칸으로 끌어서 이동 (구글 캘린더식)
      list.appendChild(item);
    });
    cell.appendChild(list);
    if (dayTasks.length > DAILY_VISIBLE) {
      const more = createElement('button', 'cal-month-more', expanded ? '접기' : `+${dayTasks.length - DAILY_VISIBLE}개 더 보기`);
      more.type = 'button';
      more.dataset.toggleDay = dateKey;
      more.dataset.hiddenCount = String(dayTasks.length - DAILY_VISIBLE);
      more.setAttribute('aria-expanded', String(expanded));
      more.setAttribute('aria-controls', listId);
      cell.appendChild(more);
    }
    if (currentUser()) { // 팀원도 본인 업무를 올릴 수 있다 (서버가 담당자를 본인으로 고정)
      const add = createElement('button', 'cal-month-add', '+');
      add.type = 'button';
      add.dataset.addTaskDate = dateKey;
      add.setAttribute('aria-label', `${dateKey} 업무 추가`);
      cell.appendChild(add);
    }
    fragment.appendChild(cell);
  });
  target.replaceChildren(fragment);
  target.style.gridTemplateColumns = 'repeat(7, minmax(0, 1fr))';
  setText('intCalLabel', `${integratedCalendarMonth.getFullYear()}년 ${integratedCalendarMonth.getMonth() + 1}월`);
}

function toggleCalendarDay(control) {
  const dateKey = control.dataset.toggleDay;
  const cell = control.closest('.int3-cal-cell');
  if (!cell) return;
  const expanded = !expandedCalendarDays.has(dateKey);
  if (expanded) expandedCalendarDays.add(dateKey);
  else expandedCalendarDays.delete(dateKey);
  cell.classList.toggle('day-expanded', expanded);
  cell.querySelectorAll('[data-day-overflow]').forEach((item) => { item.hidden = !expanded; });
  cell.querySelectorAll('[data-toggle-day]').forEach((button) => {
    button.setAttribute('aria-expanded', String(expanded));
    if (button.classList.contains('cal-month-more')) {
      button.textContent = expanded ? '접기' : `+${button.dataset.hiddenCount}개 더 보기`;
    } else {
      button.setAttribute('aria-label', `${dateKey} 업무 ${cell.querySelectorAll('[data-task-id]').length}개 ${expanded ? '접기' : '펼치기'}`);
    }
  });
}

function renderCollaborationAlerts(tasks) {
  const target = document.getElementById('intAlerts');
  if (!target) return;
  const today = new Date().toISOString().slice(0, 10);
  const helpers = collaborationHelpers();
  const delayed = tasks
    .filter((task) => task.date && String(task.date).slice(0, 10) < today && helpers.normalizeTaskStatus(task.status) !== '완료')
    .sort((left, right) => String(left.date).localeCompare(String(right.date)))
    .slice(0, 8);
  const fragment = document.createDocumentFragment();
  delayed.forEach((task) => {
    const assignee = task.assignee || task.who || '미지정';
    const style = memberStyle(assignee);
    const row = createElement('button', 'int3-pri-item int3-delay');
    row.type = 'button';
    row.dataset.taskId = String(task.id);
    const member = createElement('span', 'int3-mb', assignee);
    member.style.background = style.background;
    member.style.color = style.color;
    row.append(member, createElement('span', 'int3-pt', task.task || '업무 내용 없음'), createElement('span', 'int3-dt', `${String(task.date).slice(0, 10)} 지연`));
    fragment.appendChild(row);
  });
  if (!delayed.length) fragment.appendChild(createElement('div', 'int3-empty', '지연 항목이 없습니다.'));
  target.replaceChildren(fragment);
}

function renderIntegratedLegend(tasks) {
  const target = document.getElementById('intCalLegend');
  if (!target) return;
  const names = [...new Set(tasks.map((task) => task.assignee || task.who).filter(Boolean))];
  const fragment = document.createDocumentFragment();
  names.forEach((name) => {
    const style = memberStyle(name);
    const item = createElement('span', 'int3-legend-item');
    const dot = createElement('span', 'int3-legend-dot');
    dot.style.background = style.color;
    item.append(dot, document.createTextNode(name));
    fragment.appendChild(item);
  });
  target.replaceChildren(fragment);
}

function taskField(id) {
  return document.getElementById(id);
}

function closeTaskModal() {
  const modal = taskField('taskModal');
  if (modal) modal.style.display = 'none';
  editingTaskId = null;
  setText('taskMutationStatus', '');
}

function openTaskModal(task = null) {
  const user = currentUser();
  const manager = isWorkspaceManager(user);
  if (!user) return;
  // 다른 팀원의 일은 읽기만 한다.
  const readOnly = Boolean(task) && !manager && !isOwnTask(task, user);
  // 팀원의 새 업무는 담당자가 본인으로 고정된다 (서버도 같은 규칙)
  const selfEntry = !task && !manager;
  // 팀원이 직접 올린 일은 내용·날짜·우선순위도 본인이 고친다. 받은 일은 상태와 메모만 고친다.
  const selfMade = Boolean(task) && !manager && isSelfMadeTask(task, user);
  populateTaskAssigneeOptions();
  if (task) ensureAssigneeOption(task.assignee || task.who || '');
  if (selfEntry) ensureAssigneeOption(user.displayName || '');
  editingTaskId = task?.id == null ? null : String(task.id);
  const values = {
    taskDate: task?.date ? String(task.date).slice(0, 10) : new Date().toISOString().slice(0, 10),
    taskAssignee: selfEntry ? (user.displayName || '') : (task?.assignee || task?.who || ''),
    taskAssignedUserId: selfEntry ? String(user.id || '') : (task?.assigned_user_id || task?.assignedUserId || ''),
    taskContent: task?.task || '',
    taskStatus: task?.status || '예정',
    taskPriority: task?.priority || '보통',
    taskMemo: task?.memo || '',
  };
  for (const [id, value] of Object.entries(values)) {
    const field = taskField(id);
    if (field) field.value = value;
  }
  const editableByMember = new Set(['taskDate', 'taskContent', 'taskPriority']);
  for (const id of ['taskDate', 'taskAssignee', 'taskAssignedUserId', 'taskContent', 'taskPriority']) {
    const field = taskField(id);
    if (field) field.disabled = !manager && !((selfEntry || selfMade) && editableByMember.has(id));
  }
  const movable = !readOnly && Boolean(task) && canMoveTask(task, user);
  if (movable && taskField('taskDate')) taskField('taskDate').disabled = false;
  for (const id of ['taskStatus', 'taskMemo']) {
    const field = taskField(id);
    if (field) field.disabled = readOnly;
  }
  // 팀원은 손댄 칸만 보낸다. 열었을 때의 값을 적어 둔다.
  taskModalOpened = Object.fromEntries(['taskDate', 'taskContent', 'taskStatus', 'taskPriority', 'taskMemo']
    .map((id) => [id, taskField(id)?.value ?? '']));
  const remove = taskField('deleteTask');
  if (remove) remove.hidden = !task || !canRestructureTask(task, user);
  const save = taskField('saveTask');
  if (save) save.hidden = readOnly;
  setText('taskModalTitle', readOnly ? '업무 보기' : task ? '업무 수정' : '업무 추가');
  setText('taskMutationStatus', readOnly ? '다른 팀원의 일은 볼 수만 있습니다.'
    : task && !manager && !selfMade
      ? (movable ? '받은 일은 날짜, 상태, 메모만 고칠 수 있습니다.' : '받은 일은 상태와 메모만 고칠 수 있습니다. 기한이 정해진 일의 날짜는 맡긴 사람이 바꿉니다.')
      : '');
  const modal = taskField('taskModal');
  if (modal) modal.style.display = 'flex';
  taskField(readOnly ? 'cancelTask' : manager || selfEntry || selfMade ? 'taskDate' : 'taskStatus')?.focus?.();
}

function ensureAssigneeOption(name) {
  const field = taskField('taskAssignee');
  if (!field || field.tagName !== 'SELECT' || !name) return;
  if (![...field.options].some((option) => option.value === name)) {
    const option = createElement('option', '', name);
    option.value = name;
    field.appendChild(option);
  }
}

function taskFormPayload() {
  const user = currentUser();
  const selfEntry = !editingTaskId && !isWorkspaceManager(user);
  return {
    date: taskField('taskDate')?.value || '',
    who: selfEntry ? (user?.displayName || '') : (taskField('taskAssignee')?.value?.trim() || ''),
    assignedUserId: selfEntry ? (user?.id || null) : (taskField('taskAssignedUserId')?.value?.trim() || null),
    task: taskField('taskContent')?.value?.trim() || '',
    status: taskField('taskStatus')?.value || '예정',
    priority: taskField('taskPriority')?.value || '보통',
    memo: taskField('taskMemo')?.value?.trim() || '',
  };
}

async function saveTaskFromModal() {
  const payload = taskFormPayload();
  const manager = isWorkspaceManager();
  // 저장을 기다리는 사이 다른 일을 열어도 섞이지 않게, 저장을 시작한 일의 번호를 붙들어 둔다.
  const savingId = editingTaskId;
  const editing = savingId ? teamTasks.find((task) => String(task.id) === savingId) : null;
  const selfMade = !manager && isSelfMadeTask(editing);
  if ((manager || !savingId) && (!payload.date || !payload.who || !payload.task)) {
    setText('taskMutationStatus', '날짜, 담당자, 업무 내용을 입력해 주세요.');
    return;
  }
  if (selfMade && (!payload.date || !payload.task)) {
    setText('taskMutationStatus', '날짜와 업무 내용을 입력해 주세요.');
    return;
  }
  try {
    let saved;
    if (savingId) {
      const touched = (id) => (taskField(id)?.value ?? '') !== (taskModalOpened[id] ?? '');
      const patch = manager ? {
        date: payload.date,
        assignee: payload.who,
        assigned_user_id: payload.assignedUserId,
        task: payload.task,
        status: payload.status,
        priority: payload.priority,
        memo: payload.memo,
      } : Object.fromEntries([
        ['date', 'taskDate', payload.date], ['task', 'taskContent', payload.task], ['priority', 'taskPriority', payload.priority],
        ['status', 'taskStatus', payload.status], ['memo', 'taskMemo', payload.memo],
      ].filter(([, id]) => touched(id) && !taskField(id)?.disabled).map(([field, , value]) => [field, value]));
      if (!manager && !Object.keys(patch).length) { closeTaskModal(); return; }
      saved = await updateTask(savingId, patch);
      // 서버가 돌려준 일에 화면용 이름을 다시 붙인다. 팀원의 옛 일(계정 번호 빈 일)은 본인 번호를 지킨다.
      const linked = saved.assigned_user_id || (manager ? null : editing?.assigned_user_id) || null;
      saved = { ...saved, who: saved.assignee, assignedUserId: linked, assigned_user_id: linked };
      teamTasks = teamTasks.map((task) => String(task.id) === savingId ? saved : task);
    } else {
      saved = await createTask(payload);
      teamTasks = [...teamTasks, { ...saved, who: saved.assignee, assignedUserId: saved.assigned_user_id || null }];
      // 다른 팀원 탭에서 올린 내 일이 안 보이는 일이 없게, 팀원은 자기 탭으로 옮겨 보여 준다.
      if (!manager && selectedTeamAssignee !== '통합' && selectedTeamAssignee !== saved.assignee) {
        selectedTeamAssignee = saved.assignee;
        void renderWeeklyPanel();
      }
    }
    renderTaskList(teamTasks);
    if (editingTaskId === savingId) closeTaskModal();
  } catch (error) {
    if (editingTaskId !== savingId) return;
    setText('taskMutationStatus', /^FLOW_/.test(error?.code || '')
      ? `${error.userMessage} 「오늘」 화면의 자세히에서 적을 수 있습니다.`
      : '업무를 저장하지 못했습니다. 권한과 입력값을 확인해 주세요.');
  }
}

async function deleteTaskFromModal() {
  const removingId = editingTaskId;
  if (!removingId) return;
  try {
    await deleteTask(removingId);
    renderTaskList(teamTasks);
    if (editingTaskId === removingId) closeTaskModal();
  } catch {
    if (editingTaskId !== removingId) return;
    setText('taskMutationStatus', '업무를 삭제하지 못했습니다. 잠시 후 다시 시도해 주세요.');
  }
}

// ── 캘린더 일정 드래그&드롭 (2026-09-08 #OB-WK-RESTORE-001, 원안 #OB-CAL-DND-001) ──
function dragPayload(event) {
  return String(event.dataTransfer?.getData?.('text/plain') || '');
}

function clearDropHighlight(root) {
  root?.querySelectorAll?.('.cal-drop-over').forEach((element) => element.classList.remove('cal-drop-over'));
}

function bindDragAndDrop(root, { itemSelector, targetSelector, onDrop }) {
  if (!root) return;
  root.addEventListener('dragstart', (event) => {
    const item = event.target.closest?.(itemSelector);
    if (!item || !item.draggable) return;
    event.dataTransfer?.setData?.('text/plain', item.dataset.taskId || item.dataset.weeklyId || '');
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
    item.classList.add('cal-dragging');
  });
  root.addEventListener('dragend', (event) => {
    event.target.closest?.(itemSelector)?.classList.remove('cal-dragging');
    clearDropHighlight(root);
  });
  root.addEventListener('dragover', (event) => {
    const target = event.target.closest?.(targetSelector);
    if (!target) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    if (!target.classList.contains('cal-drop-over')) {
      clearDropHighlight(root);
      target.classList.add('cal-drop-over');
    }
  });
  root.addEventListener('dragleave', (event) => {
    const target = event.target.closest?.(targetSelector);
    if (target && !target.contains(event.relatedTarget)) target.classList.remove('cal-drop-over');
  });
  root.addEventListener('drop', (event) => {
    const target = event.target.closest?.(targetSelector);
    if (!target) return;
    event.preventDefault();
    clearDropHighlight(root);
    void onDrop(dragPayload(event), target);
  });
}

async function moveTaskToDate(taskId, dateKey) {
  const task = teamTasks.find((candidate) => String(candidate.id) === String(taskId));
  if (!task || !dateKey || String(task.date || '').slice(0, 10) === dateKey) return;
  try {
    await updateTask(task.id, { date: dateKey });
    task.date = dateKey;
    renderIntegratedTeamView();
  } catch (error) {
    if (isSessionExpired(error)) throw error;
    setText('dataStatusBadge', '일정 이동 실패');
  }
}

// ── 주간업무 (1주차~5주차 + 상시) — 서버 /team/weekly 단일 출처 ──
const WEEK_SLOTS = ['1주차', '2주차', '3주차', '4주차', '5주차', '상시'];
const WEEKLY_VISIBLE = 3;
let weeklyViewYM = ymKey(new Date());
let weeklyRows = [];
let weeklyRenderGeneration = 0;

function ymKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function shiftYM(ym, delta) {
  const [year, month] = ym.split('-').map(Number);
  return ymKey(new Date(year, month - 1 + delta, 1));
}

function weeklyJson(method, path, body) {
  return apiFetch(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function fetchWeekly(ym) {
  // 서버가 권한에 따라 전체 팀 또는 본인 항목만 한 번에 반환한다.
  try {
    return (await apiFetch(`/team/weekly?ym=${encodeURIComponent(ym)}`))?.rows || [];
  } catch (error) {
    if (isSessionExpired(error)) throw error;
    return [];
  }
}

async function renderWeeklyPanel(prefetchedRows) {
  const grid = document.getElementById('weeklyGrid');
  if (!grid) return;
  setText('weeklyMonthLabel', weeklyViewYM);
  const generation = ++weeklyRenderGeneration;
  grid.replaceChildren(createElement('div', 'weekly-empty', '주간업무를 불러오는 중입니다'));
  let rows = prefetchedRows || await fetchWeekly(weeklyViewYM);
  if (generation !== weeklyRenderGeneration) return;
  if (selectedTeamAssignee !== '통합') rows = rows.filter((row) => row.member_id === selectedTeamAssignee);
  if (teamMemberRecords.length) rows = rows.filter(row => visibleTeamNames().includes(row.member_id));
  weeklyRows = rows;
  renderWeeklySummary();
  // 명단을 못 읽었어도 받아 온 줄의 주인은 보여 준다(누구 줄을 보낼지는 서버가 이미 골랐다).
  const members = selectedTeamAssignee !== '통합'
    ? [selectedTeamAssignee]
    : [...new Set([...visibleTeamNames(), ...rows.map((row) => row.member_id)])];
  const fragment = document.createDocumentFragment();
  if (!members.length) fragment.appendChild(createElement('div', 'weekly-empty', '표시할 주간업무가 없습니다.'));
  members.forEach((member) => fragment.appendChild(renderWeeklyMember(member, rows.filter((row) => row.member_id === member))));
  grid.replaceChildren(fragment);
}

function renderWeeklySummary() {
  setText('weeklySummaryLabel', `${weeklyViewYM.replace('-', '년 ')}월 · ${weeklyRows.length}개 업무 · 미완료 ${weeklyRows.filter((row) => !row.done).length}개`);
}

function renderWeeklyMember(member, rows) {
  const manager = isWorkspaceManager();
  const wrap = createElement('div', 'weekly-member');
  wrap.dataset.member = member;
  const head = createElement('div', 'weekly-member-head');
  const dot = createElement('span', 'weekly-member-dot');
  dot.style.background = memberStyle(member).color;
  head.append(dot, createElement('span', '', member));
  wrap.appendChild(head);
  const grid = createElement('div', 'weekly-grid');
  WEEK_SLOTS.forEach((slot) => {
    const col = createElement('div', 'weekly-col');
    col.dataset.member = member;
    col.dataset.slot = slot;
    const slotKey = JSON.stringify([weeklyViewYM, member, slot]);
    const expanded = expandedWeeklySlots.has(slotKey);
    col.appendChild(createElement('div', 'weekly-col-head', slot));
    const body = createElement('div', 'weekly-col-body');
    const items = rows.filter((row) => row.slot === slot).sort((left, right) => (left.sort_order || 0) - (right.sort_order || 0));
    items.forEach((row, index) => {
      const item = createElement('div', `weekly-item${row.done ? ' done' : ''}${index >= WEEKLY_VISIBLE ? ' weekly-hidden' : ''}${expanded ? ' weekly-show' : ''}`);
      item.hidden = index >= WEEKLY_VISIBLE && !expanded;
      item.dataset.weeklyId = String(row.id);
      // 팀원은 자기 줄(서버가 mine으로 알려 준다)만 고친다. 다른 팀원 줄은 읽기만 한다.
      const editable = manager || row.mine === true;
      if (editable) item.draggable = true;
      const check = createElement('input');
      check.type = 'checkbox';
      check.checked = Boolean(row.done);
      check.disabled = !editable;
      check.dataset.weeklyAction = 'done';
      check.setAttribute('aria-label', '완료');
      const text = createElement('span', 'weekly-item-text', row.text || '');
      if (editable) {
        text.contentEditable = 'true';
        text.dataset.weeklyAction = 'text';
      }
      item.append(check, text);
      if (editable) {
        const del = createElement('button', 'weekly-item-del', '✕');
        del.type = 'button';
        del.title = '삭제';
        del.dataset.weeklyAction = 'delete';
        item.appendChild(del);
      }
      body.appendChild(item);
    });
    if (items.length > WEEKLY_VISIBLE) {
      const more = createElement('button', 'weekly-more', expanded ? '▴ 접기' : `▾ 더보기 (${items.length - WEEKLY_VISIBLE}개)`);
      more.type = 'button';
      more.dataset.weeklyAction = 'more';
      more.dataset.slotKey = slotKey;
      more.dataset.expanded = expanded ? '1' : '0';
      more.setAttribute('aria-expanded', String(expanded));
      more.setAttribute('aria-label', `${member} ${slot} 추가 업무`);
      more.dataset.hiddenCount = String(items.length - WEEKLY_VISIBLE);
      body.appendChild(more);
    }
    col.appendChild(body);
    if (manager ? taskAssignees().includes(member) : member === teamSelfSeat) {
      const add = createElement('button', 'weekly-add', '+ 항목');
      add.type = 'button';
      add.dataset.weeklyAction = 'add';
      col.appendChild(add);
    }
    grid.appendChild(col);
  });
  wrap.appendChild(grid);
  return wrap;
}

async function runWeeklyMutation(work) {
  try {
    await work();
  } catch (error) {
    if (isSessionExpired(error)) throw error;
    setText('dataStatusBadge', '주간업무 저장 실패');
    // 저장하지 못한 체크나 글이 화면에 남지 않게 서버 값으로 다시 그린다.
    await renderWeeklyPanel().catch(() => {});
  }
}

async function moveWeeklyToSlot(weeklyId, col) {
  const row = weeklyRows.find((candidate) => String(candidate.id) === String(weeklyId));
  const slot = col?.dataset?.slot;
  if (!row || !slot || row.member_id !== col.dataset.member || row.slot === slot) return;
  await runWeeklyMutation(async () => {
    const sortOrder = weeklyRows.filter((candidate) => candidate.member_id === row.member_id && candidate.slot === slot).length;
    await weeklyJson('PATCH', `/team/weekly/${encodeURIComponent(row.id)}`, { slot, sort_order: sortOrder });
    row.slot = slot;
    row.sort_order = sortOrder;
    await renderWeeklyPanel();
  });
}

function bindWeeklyEvents() {
  const grid = document.getElementById('weeklyGrid');
  if (!grid) return;
  bindDragAndDrop(grid, { itemSelector: '[data-weekly-id]', targetSelector: '.weekly-col', onDrop: moveWeeklyToSlot });
  grid.addEventListener('click', (event) => {
    const control = event.target.closest?.('[data-weekly-action]');
    if (!control) return;
    const action = control.dataset.weeklyAction;
    const col = control.closest('.weekly-col');
    const item = control.closest('[data-weekly-id]');
    if (action === 'add' && col) {
      void runWeeklyMutation(async () => {
        const sortOrder = weeklyRows.filter((row) => row.member_id === col.dataset.member && row.slot === col.dataset.slot).length;
        const created = await weeklyJson('POST', '/team/weekly', {
          member_id: col.dataset.member, ym: weeklyViewYM, slot: col.dataset.slot, text: '새 항목', sort_order: sortOrder,
        });
        // 네 번째 줄부터는 접혀 들어간다. 방금 넣은 줄이 바로 보이게 그 주차를 펼치고 글을 고를 수 있게 한다.
        expandedWeeklySlots.add(JSON.stringify([weeklyViewYM, created?.row?.member_id || col.dataset.member, col.dataset.slot]));
        await renderWeeklyPanel();
        const fresh = created?.row?.id == null ? null
          : [...grid.querySelectorAll('[data-weekly-id]')].find((node) => node.dataset.weeklyId === String(created.row.id));
        const text = fresh?.querySelector('[data-weekly-action="text"]');
        if (text) {
          text.focus();
          window.getSelection?.()?.selectAllChildren?.(text);
        }
      });
    } else if (action === 'delete' && item) {
      if (!window.confirm('이 주간업무 항목을 삭제할까요?')) return;
      void runWeeklyMutation(async () => {
        await apiFetch(`/team/weekly/${encodeURIComponent(item.dataset.weeklyId)}`, { method: 'DELETE' });
        await renderWeeklyPanel();
      });
    } else if (action === 'more') {
      const expanded = control.dataset.expanded === '1';
      control.dataset.expanded = expanded ? '0' : '1';
      control.setAttribute('aria-expanded', String(!expanded));
      if (expanded) expandedWeeklySlots.delete(control.dataset.slotKey);
      else expandedWeeklySlots.add(control.dataset.slotKey);
      control.parentElement.querySelectorAll('.weekly-hidden').forEach((hidden) => {
        hidden.classList.toggle('weekly-show', !expanded);
        hidden.hidden = expanded;
      });
      control.textContent = expanded ? `▾ 더보기 (${control.dataset.hiddenCount}개)` : '▴ 접기';
    }
  });
  grid.addEventListener('change', (event) => {
    const check = event.target.closest?.('[data-weekly-action="done"]');
    const item = check?.closest('[data-weekly-id]');
    if (!check || !item) return;
    void runWeeklyMutation(async () => {
      await weeklyJson('PATCH', `/team/weekly/${encodeURIComponent(item.dataset.weeklyId)}`, { done: check.checked });
      item.classList.toggle('done', check.checked);
      const row = weeklyRows.find((candidate) => String(candidate.id) === item.dataset.weeklyId);
      if (row) row.done = check.checked;
      renderWeeklySummary();
    });
  });
  grid.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.target.closest?.('[data-weekly-action="text"]')) {
      event.preventDefault();
      event.target.blur();
    }
  });
  grid.addEventListener('focusout', (event) => {
    const text = event.target.closest?.('[data-weekly-action="text"]');
    const item = text?.closest('[data-weekly-id]');
    if (!text || !item) return;
    const row = weeklyRows.find((candidate) => String(candidate.id) === item.dataset.weeklyId);
    const value = text.textContent.trim();
    if (!row || value === (row.text || '')) return;
    void runWeeklyMutation(async () => {
      await weeklyJson('PATCH', `/team/weekly/${encodeURIComponent(row.id)}`, { text: value });
      row.text = value;
    });
  });
  document.getElementById('weeklyPrev')?.addEventListener('click', () => {
    weeklyViewYM = shiftYM(weeklyViewYM, -1);
    void renderWeeklyPanel();
  });
  document.getElementById('weeklyNext')?.addEventListener('click', () => {
    weeklyViewYM = shiftYM(weeklyViewYM, 1);
    void renderWeeklyPanel();
  });
  document.getElementById('weeklyImportSheetBtn')?.addEventListener('click', (event) => {
    if (!isWorkspaceManager()) return;
    if (!window.confirm('구 구글시트 weekly_tasks를 서버로 가져올까요? 이미 있는 항목은 건너뜁니다.')) return;
    const button = event.currentTarget;
    button.disabled = true;
    void runWeeklyMutation(async () => {
      const result = await apiFetch('/team/weekly/import-sheet', { method: 'POST' });
      setText('dataStatusBadge', `시트 가져오기 완료: ${result?.imported ?? 0}건 추가 · ${result?.skipped ?? 0}건 건너뜀`);
      await renderWeeklyPanel();
    }).finally(() => { button.disabled = false; });
  });
}

async function renderTeamSection() {
  setText('dataStatusBadge', '업무를 불러오는 중입니다');
  const month = weeklyViewYM;
  const [tasks, minutes, roster, weekly] = await Promise.all([
    fetchTeamTasks(),
    fetchMinutes(),
    fetchTeamRoster(),
    fetchWeekly(month),
  ]);
  teamRoster = roster;
  teamTasks = tasks;
  meetingMinutes = minutes;
  renderTaskList(teamTasks);
  setText('dataStatusBadge', teamTasks.length ? '인증된 API' : '빈 상태');
  const add = document.getElementById('addTaskBtn');
  if (add) add.hidden = !currentUser(); // 팀원도 자기 일을 올린다 (서버가 담당자를 본인으로 고정)
  const importButton = document.getElementById('weeklyImportSheetBtn');
  if (importButton) importButton.hidden = !isWorkspaceManager();
  await renderWeeklyPanel(month === weeklyViewYM ? weekly : undefined);
}

async function fetchMinutes() {
  try {
    const data = await apiFetch('/team/minutes');
    return data.minutes || [];
  } catch (error) {
    if (isSessionExpired(error)) throw error;
    return [];
  }
}

async function createMinutes(payload) {
  const data = await apiFetch('/team/minutes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return data.minutes;
}

async function updateMinutes(id, patch) {
  const data = await apiFetch(`/team/minutes/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  return data.minutes;
}

// 지우기는 관리자와 그 회의록을 쓴 사람만 한다. 서버도 같은 규칙으로 막는다.
function canDeleteMinutes(minute, user = currentUser()) {
  if (!minute || !user) return false;
  return isWorkspaceManager(user) || (user.id != null && minute.created_by != null && String(minute.created_by) === String(user.id));
}

async function deleteMinutes(id) {
  await apiFetch(`/team/minutes/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

function renderMinutesList() {
  const target = document.getElementById('minutesList');
  if (!target) return;
  const query = document.getElementById('minutesSearch')?.value || '';
  const filtered = collaborationHelpers().filterMinutes(meetingMinutes, query);
  if (!filtered.some((minute) => String(minute.id) === String(selectedMinutesId))) {
    selectedMinutesId = filtered[0]?.id == null ? null : String(filtered[0].id);
  }
  const fragment = document.createDocumentFragment();
  for (const minute of filtered) {
    const button = createElement('button', `minutes-list-item${String(minute.id) === String(selectedMinutesId) ? ' active' : ''}`);
    button.type = 'button';
    button.dataset.minutesId = String(minute.id);
    button.append(
      createElement('span', 'minutes-item-date', collaborationHelpers().formatBoardDate(minute.date)),
      createElement('strong', 'minutes-item-title', minute.title || '제목 없는 회의록'),
      createElement('span', 'minutes-item-preview', minute.summary || minute.directives || minute.content || '상세 내용을 확인하세요.'),
    );
    fragment.appendChild(button);
  }
  if (!filtered.length) fragment.appendChild(createElement('div', 'empty-state', query ? '검색 결과가 없습니다.' : '회의록이 없습니다.'));
  target.replaceChildren(fragment);
  const selected = meetingMinutes.find((minute) => String(minute.id) === String(selectedMinutesId));
  renderMinutesDocument(selected || null);
}

function renderMinutesDocument(minute) {
  const viewer = document.getElementById('minutesViewer');
  if (!viewer) return;
  if (!minute) {
    const placeholder = createElement('div', 'minutes-placeholder');
    placeholder.append(createElement('div', 'minutes-placeholder-icon', '📋'), createElement('div', '', '표시할 회의록을 선택하세요.'));
    viewer.replaceChildren(placeholder);
    return;
  }

  const helpers = collaborationHelpers();
  const header = createElement('header', 'minutes-doc-header');
  const heading = createElement('div', 'minutes-doc-heading');
  heading.append(
    createElement('div', 'minutes-doc-date', helpers.formatBoardDate(minute.date)),
    createElement('h2', 'minutes-doc-title', minute.title || '제목 없는 회의록'),
  );
  const actions = createElement('div', 'minutes-doc-actions');
  const edit = createElement('button', 'btn-secondary', '수정');
  edit.type = 'button';
  edit.dataset.minutesAction = 'edit';
  edit.dataset.minutesId = String(minute.id);
  const remove = createElement('button', 'btn-danger', '삭제');
  remove.type = 'button';
  remove.dataset.minutesAction = 'delete';
  remove.dataset.minutesId = String(minute.id);
  // 고치기는 모두, 지우기는 관리자와 쓴 사람만. 못 지우는 사람에게는 단추를 붙이지 않는다.
  actions.append(edit);
  if (canDeleteMinutes(minute)) actions.append(remove);
  header.append(heading, actions);

  const meta = createElement('div', 'minutes-doc-meta');
  meta.append(
    createElement('span', 'source-chip', helpers.collaborationSourceLabel(minute)),
    createElement('span', '', minute.attendees ? `참석자 ${minute.attendees}` : '참석자 기록 없음'),
  );

  const body = createElement('div', 'minutes-doc-body');
  if (minute.summary) {
    const block = createElement('section', 'minutes-summary-block');
    block.append(createElement('h3', 'minutes-summary-title', '핵심 요약'), createElement('p', 'minutes-summary-text', minute.summary));
    body.appendChild(block);
  }

  const directives = helpers.splitTextLines(minute.directives);
  const directiveBlock = createElement('section', 'minutes-directive-block');
  directiveBlock.appendChild(createElement('h3', 'minutes-directive-title', `지시사항 ${directives.length ? directives.length : ''}`.trim()));
  if (directives.length) {
    const list = createElement('ul', 'minutes-directive-list');
    directives.forEach((line) => list.appendChild(createElement('li', '', line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, ''))));
    directiveBlock.appendChild(list);
  } else {
    directiveBlock.appendChild(createElement('p', 'minutes-empty-copy', '등록된 지시사항이 없습니다.'));
  }
  body.appendChild(directiveBlock);

  const contentBlock = createElement('section', 'minutes-content-block');
  contentBlock.appendChild(createElement('h3', '', '주요 논의 내용'));
  const contentLines = helpers.splitTextLines(minute.content);
  if (contentLines.length) contentLines.forEach((line) => contentBlock.appendChild(createElement('p', '', line)));
  else contentBlock.appendChild(createElement('p', 'minutes-empty-copy', '등록된 논의 내용이 없습니다.'));
  body.appendChild(contentBlock);
  viewer.replaceChildren(header, meta, body);
}

function minutesField(id) {
  return document.getElementById(id);
}

function closeMinutesModal() {
  const modal = minutesField('minutesModal');
  if (modal) modal.style.display = 'none';
  editingMinutesId = null;
  setText('minutesMutationStatus', '');
}

function openMinutesModal(minute = null) {
  editingMinutesId = minute?.id == null ? null : String(minute.id);
  const values = {
    minutesDate: minute?.date ? String(minute.date).slice(0, 10) : new Date().toISOString().slice(0, 10),
    minutesTitle: minute?.title || '',
    minutesAttendees: minute?.attendees || '',
    minutesSummary: minute?.summary || '',
    minutesDirectives: minute?.directives || '',
    minutesContent: minute?.content || '',
  };
  Object.entries(values).forEach(([id, value]) => { const field = minutesField(id); if (field) field.value = value; });
  setText('minutesModalTitle', minute ? '회의록 수정' : '새 회의록');
  setText('minutesMutationStatus', '');
  const remove = minutesField('deleteMinutes');
  if (remove) remove.hidden = !canDeleteMinutes(minute);
  const modal = minutesField('minutesModal');
  if (modal) modal.style.display = 'flex';
  minutesField('minutesTitle')?.focus?.();
}

function minutesFormPayload() {
  return {
    date: minutesField('minutesDate')?.value || '',
    title: minutesField('minutesTitle')?.value?.trim() || '',
    attendees: minutesField('minutesAttendees')?.value?.trim() || '',
    summary: minutesField('minutesSummary')?.value?.trim() || '',
    directives: minutesField('minutesDirectives')?.value?.trim() || '',
    content: minutesField('minutesContent')?.value?.trim() || '',
  };
}

async function saveMinutesFromModal() {
  const payload = minutesFormPayload();
  if (!payload.date || !payload.title) {
    setText('minutesMutationStatus', '회의 날짜와 제목을 입력해 주세요.');
    return;
  }
  const button = minutesField('saveMinutes');
  if (button) button.disabled = true;
  try {
    const saved = editingMinutesId
      ? await updateMinutes(editingMinutesId, payload)
      : await createMinutes(payload);
    if (editingMinutesId) {
      meetingMinutes = meetingMinutes.map((minute) => String(minute.id) === editingMinutesId ? saved : minute);
    } else {
      meetingMinutes = [saved, ...meetingMinutes];
    }
    selectedMinutesId = String(saved.id);
    closeMinutesModal();
    renderMinutesList();
  } catch {
    setText('minutesMutationStatus', '회의록을 저장하지 못했습니다. 입력값을 확인하고 다시 시도해 주세요.');
  } finally {
    if (button) button.disabled = false;
  }
}

async function deleteMinutesFromModal(id = editingMinutesId) {
  const target = meetingMinutes.find((minute) => String(minute.id) === String(id));
  if (!id || !canDeleteMinutes(target)) return;
  if (!window.confirm('이 회의록을 삭제할까요?')) return;
  try {
    await deleteMinutes(id);
    meetingMinutes = meetingMinutes.filter((minute) => String(minute.id) !== String(id));
    selectedMinutesId = null;
    closeMinutesModal();
    renderMinutesList();
  } catch {
    setText('minutesMutationStatus', '회의록을 삭제하지 못했습니다. 잠시 후 다시 시도해 주세요.');
  }
}

async function renderMinutesSection() {
  const target = document.getElementById('minutesList');
  if (!target) return;
  target.replaceChildren(createElement('div', 'empty-state', '회의록을 불러오는 중입니다.'));
  meetingMinutes = await fetchMinutes();
  renderMinutesList();
}

async function fetchNotifications() {
  try {
    const data = await apiFetch('/notifications');
    return data.notifications || [];
  } catch (error) {
    if (isSessionExpired(error)) throw error;
    return [];
  }
}

function renderNotifications(notifications) {
  const badge = document.getElementById('notifBadge');
  const list = document.getElementById('notifList');
  if (!badge || !list) return;
  const unread = notifications.filter((notification) => !(notification.read ?? notification.is_read)).length;
  badge.style.display = unread ? 'flex' : 'none';
  badge.textContent = unread > 9 ? '9+' : String(unread);
  const fragment = document.createDocumentFragment();
  for (const notification of notifications) {
    const read = notification.read ?? notification.is_read;
    const item = createElement('div', `notif-item${read ? '' : ' unread'}`);
    item.append(
      createElement('div', 'notif-item-title', notification.title || ''),
      createElement('div', 'notif-item-body', notification.body || ''),
    );
    fragment.appendChild(item);
  }
  if (!notifications.length) fragment.appendChild(createElement('div', 'notif-empty', '알림 없음'));
  list.replaceChildren(fragment);
}

function startNotificationPolling() {
  if (notificationPollTimer !== null) return;
  const generation = ++notificationPollGeneration;
  let inFlight = false;
  const poll = async () => {
    // Background tabs must not keep the metered database awake all day.
    if (document.hidden || inFlight) return;
    inFlight = true;
    try {
      const notifications = await fetchNotifications();
      if (notificationPollTimer !== null && generation === notificationPollGeneration) {
        renderNotifications(notifications);
      }
    } catch {} finally { inFlight = false; }
  };
  notificationVisibilityHandler = () => {
    if (!document.hidden) void poll();
  };
  document.addEventListener('visibilitychange', notificationVisibilityHandler);
  notificationPollTimer = setInterval(poll, 5 * 60 * 1000);
  void poll();
}

function stopNotificationPolling() {
  notificationPollGeneration += 1;
  if (notificationPollTimer !== null) clearInterval(notificationPollTimer);
  notificationPollTimer = null;
  if (notificationVisibilityHandler) {
    document.removeEventListener('visibilitychange', notificationVisibilityHandler);
    notificationVisibilityHandler = null;
  }
}

function bindEvents() {
  bindMemberSettings();
  document.getElementById('salesDateForm')?.addEventListener('submit', event => {
    event.preventDefault();
    void applySalesRange(document.getElementById('salesDateFrom').value, document.getElementById('salesDateTo').value);
  });
  document.querySelectorAll('[data-sales-preset]').forEach(button => {
    button.addEventListener('click', () => {
      const range = workspaceHelpers().salesDatePreset(button.dataset.salesPreset, seoulToday());
      void applySalesRange(range.from, range.to);
    });
  });
  document.querySelectorAll('[data-manual-entry]').forEach(button => {
    button.addEventListener('click', () => openManualEntry(button.dataset.manualEntry));
  });
  document.querySelectorAll('.section-btn').forEach((button) => {
    button.addEventListener('click', () => {
      if (button.hidden) return;
      document.querySelectorAll('.section-content').forEach((section) => { section.style.display = 'none'; });
      const target = document.getElementById(`section-${button.dataset.section}`);
      if (target) target.style.display = '';
      document.querySelector('.main')?.classList.toggle('team-workspace', button.dataset.section === 'team');
      document.querySelectorAll('.section-btn').forEach((item) => item.classList.toggle('active', item === button));
      if (button.dataset.section === 'sales') void init();
      if (button.dataset.section === 'team') void renderTeamSection();
      if (button.dataset.section === 'minutes') void renderMinutesSection();
      if (button.dataset.section === 'kpi') void renderKpiSection();
      if (button.dataset.section === 'manual') void renderManualSection();
      if (button.dataset.section === 'settings') void loadMemberSettings();
      if (button.dataset.section === 'settings') void renderSettingsSection();
    });
  });
  document.getElementById('notifBell')?.addEventListener('click', async () => {
    const dropdown = document.getElementById('notifDropdown');
    if (!dropdown) return;
    dropdown.style.display = dropdown.style.display === 'none' ? 'block' : 'none';
    if (dropdown.style.display === 'block') renderNotifications(await fetchNotifications());
  });
  document.getElementById('notifReadAll')?.addEventListener('click', async () => {
    try {
      await apiFetch('/notifications/read', { method: 'POST' });
      renderNotifications(await fetchNotifications());
    } catch {}
  });
  document.getElementById('dayDetailModal')?.addEventListener('click', (event) => {
    if (event.target.id === 'dayDetailModal') closeDayDetailModal();
  });
  document.getElementById('refreshTeamBtn')?.addEventListener('click', () => {
    clearTeamReadCache();
    void renderTeamSection();
  });
  document.getElementById('refreshKpiBtn')?.addEventListener('click', () => {
    void renderKpiSection();
  });
  document.getElementById('refreshManualBtn')?.addEventListener('click', () => {
    selectedManualFile = null;
    void renderManualSection();
  });
  document.getElementById('manualSearch')?.addEventListener('input', (event) => {
    renderManualNavigation(event.target.value);
  });
  document.getElementById('manualNav')?.addEventListener('click', (event) => {
    const button = event.target.closest?.('[data-manual-file]');
    if (button) void openManualDocument(button.dataset.manualFile);
  });
  document.getElementById('refreshSettingsBtn')?.addEventListener('click', () => {
    void renderSettingsSection();
  });
  document.getElementById('runAllSyncBtn')?.addEventListener('click', () => {
    void requestFullSync();
  });
  document.getElementById('backfillSyncBtn')?.addEventListener('click', () => requestFullSync(30));
  document.getElementById('platformSettingsGrid')?.addEventListener('submit', (event) => {
    const form = event.target.closest?.('[data-platform-form]');
    if (!form) return;
    event.preventDefault();
    void savePlatformSettings(form);
  });
  document.getElementById('platformSettingsGrid')?.addEventListener('click', (event) => {
    if (event.target.closest?.('[data-cafe24-oauth]')) void startCafe24OAuth();
  });
  document.getElementById('intShowArchive')?.addEventListener('change', (event) => {
    integratedShowArchive = event.target.checked;
    renderIntegratedTeamView();
  });
  document.getElementById('intCalPrev')?.addEventListener('click', () => {
    integratedCalendarMonth = new Date(integratedCalendarMonth.getFullYear(), integratedCalendarMonth.getMonth() - 1, 1);
    renderIntegratedTeamView();
  });
  document.getElementById('intCalNext')?.addEventListener('click', () => {
    integratedCalendarMonth = new Date(integratedCalendarMonth.getFullYear(), integratedCalendarMonth.getMonth() + 1, 1);
    renderIntegratedTeamView();
  });
  document.getElementById('intCalToday')?.addEventListener('click', () => {
    const today = new Date();
    integratedCalendarMonth = new Date(today.getFullYear(), today.getMonth(), 1);
    renderIntegratedTeamView();
  });
  document.getElementById('addTaskBtn')?.addEventListener('click', () => {
    openTaskModal();
    if (isWorkspaceManager() && selectedTeamAssignee !== '통합') {
      const field = taskField('taskAssignee');
      if (field) field.value = selectedTeamAssignee;
    }
  });
  document.getElementById('intBlockers')?.addEventListener('click', (event) => {
    const row = event.target.closest?.('[data-task-id]');
    if (!row) return;
    const task = teamTasks.find((candidate) => String(candidate.id) === String(row.dataset.taskId));
    if (task) openTaskModal(task);
  });
  document.getElementById('intAlerts')?.addEventListener('click', (event) => {
    const row = event.target.closest?.('[data-task-id]');
    if (!row) return;
    const task = teamTasks.find((candidate) => String(candidate.id) === String(row.dataset.taskId));
    if (task) openTaskModal(task);
  });
  document.getElementById('intCalGrid')?.addEventListener('click', (event) => {
    const toggle = event.target.closest?.('[data-toggle-day]');
    if (toggle) {
      toggleCalendarDay(toggle);
      return;
    }
    const taskItem = event.target.closest?.('[data-task-id]');
    if (taskItem) {
      const task = teamTasks.find((candidate) => String(candidate.id) === String(taskItem.dataset.taskId));
      if (task) openTaskModal(task);
      return;
    }
    // 열람과 생성은 분리한다. 날짜/더보기는 펼침, + 버튼만 업무 추가.
    const add = event.target.closest?.('[data-add-task-date]');
    const dateKey = add?.dataset.addTaskDate;
    if (!dateKey || !currentUser()) return;
    openTaskModal();
    const dateField = taskField('taskDate');
    const assigneeField = taskField('taskAssignee');
    if (dateField) dateField.value = dateKey;
    if (assigneeField && isWorkspaceManager() && selectedTeamAssignee !== '통합') assigneeField.value = selectedTeamAssignee;
  });
  bindDragAndDrop(document.getElementById('intCalGrid'), {
    itemSelector: '[data-task-id]',
    targetSelector: '[data-date]',
    onDrop: (taskId, cell) => moveTaskToDate(taskId, cell.dataset.date),
  });
  bindWeeklyEvents();
  document.getElementById('closeTaskModal')?.addEventListener('click', closeTaskModal);
  document.getElementById('cancelTask')?.addEventListener('click', closeTaskModal);
  document.getElementById('saveTask')?.addEventListener('click', () => { void saveTaskFromModal(); });
  document.getElementById('deleteTask')?.addEventListener('click', () => { void deleteTaskFromModal(); });
  document.getElementById('taskModal')?.addEventListener('click', (event) => {
    if (event.target.id === 'taskModal') closeTaskModal();
  });
  document.getElementById('addMinutesBtn')?.addEventListener('click', () => openMinutesModal());
  document.getElementById('minutesSearch')?.addEventListener('input', renderMinutesList);
  document.getElementById('minutesList')?.addEventListener('click', (event) => {
    const item = event.target.closest?.('[data-minutes-id]');
    if (!item) return;
    selectedMinutesId = item.dataset.minutesId;
    renderMinutesList();
  });
  document.getElementById('minutesViewer')?.addEventListener('click', (event) => {
    const action = event.target.closest?.('[data-minutes-action]');
    if (!action) return;
    const minute = meetingMinutes.find((item) => String(item.id) === String(action.dataset.minutesId));
    if (!minute) return;
    if (action.dataset.minutesAction === 'edit') openMinutesModal(minute);
    if (action.dataset.minutesAction === 'delete') void deleteMinutesFromModal(minute.id);
  });
  document.getElementById('closeMinutesModal')?.addEventListener('click', closeMinutesModal);
  document.getElementById('cancelMinutes')?.addEventListener('click', closeMinutesModal);
  document.getElementById('saveMinutes')?.addEventListener('click', () => { void saveMinutesFromModal(); });
  document.getElementById('deleteMinutes')?.addEventListener('click', () => { void deleteMinutesFromModal(); });
  document.getElementById('minutesModal')?.addEventListener('click', (event) => {
    if (event.target.id === 'minutesModal') closeMinutesModal();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (document.getElementById('minutesModal')?.style.display !== 'none') closeMinutesModal();
    if (document.getElementById('taskModal')?.style.display !== 'none') closeTaskModal();
  });
}

let handlersBound = false;
function bindHandlersOnce() {
  if (handlersBound) return;
  handlersBound = true;
  bindEvents();
}

async function init() {
  const signal = legacyLifecycleController?.signal;
  const generation = ++salesRequestGeneration;
  const stale = () => signal?.aborted || generation !== salesRequestGeneration;
  const range = salesRange();
  showSalesRange(range);
  setText('salesDateStatus', '선택한 기간을 조회하고 있습니다.');
  document.getElementById('section-sales')?.setAttribute('aria-busy', 'true');
  try {
    const [dailyRows, matrixRows] = await Promise.all([fetchAPIDailyData(range), fetchChannelMatrix(range)]);
    if (stale()) return;
    allData = dailyRows.sort((a, b) => b.date.localeCompare(a.date));
    if (allData.length) {
      const totals = allData.reduce((sum, row) => ({
        total_sales: sum.total_sales + row.totalSales,
        conversion_sales: sum.conversion_sales + row.convSales,
        total_traffic: sum.total_traffic + row.totalTraffic,
        ad_spend: sum.ad_spend + row.totalAdSpend,
      }), { total_sales: 0, conversion_sales: 0, total_traffic: 0, ad_spend: 0 });
      totals.roas = totals.ad_spend > 0 ? totals.conversion_sales / totals.ad_spend * 100 : 0;
      renderSummary(totals);
      renderDailyTable(allData);
    } else {
      const summary = await fetchPermittedSummary(range);
      if (stale()) return;
      renderSummary(summary || {}, { partial: true });
      renderDailyTable([]);
    }
    renderChannelMatrix(matrixRows, range);
    setText('salesDateStatus', '조회 완료 · 합계는 입력·수집된 금액 기준입니다. 오늘 데이터는 수집 시점까지 반영됩니다.');
    await renderSalesPlatformStatus();
  } catch (error) {
    if (isSessionExpired(error) || stale()) return;
    allData = [];
    renderSummary({}, { partial: true });
    renderDailyTable([]);
    renderChannelMatrix([]);
    ['val-sales', 'val-traffic', 'val-adspend', 'val-roas'].forEach(id => setText(id, '—'));
    setText('matrixSource', '조회 실패');
    setText('salesDateStatus', '데이터를 불러오지 못했습니다. 잠시 후 조회를 다시 눌러주세요.');
  } finally {
    if (!stale()) document.getElementById('section-sales')?.setAttribute('aria-busy', 'false');
  }
}

async function startAuthenticatedLifecycle() {
  if (legacyLifecycleActive) return;
  legacyLifecycleActive = true;
  legacyLifecycleController = new AbortController();
  bindHandlersOnce();
  startNotificationPolling();
  await init();
}

function stopAuthenticatedLifecycle() {
  teamSessionRevision += 1;
  clearTeamReadCache();
  teamTasks = [];
  teamRoster = [];
  teamMemberRecords = [];
  showRetiredMembers = false;
  teamSelfSeat = null;
  teamPrivateSeats = [];
  taskModalOpened = {};
  selectedTeamAssignee = '통합';
  editingMemberId = null;
  meetingMinutes = [];
  weeklyRows = [];
  expandedCalendarDays.clear();
  expandedWeeklySlots.clear();
  legacyLifecycleActive = false;
  legacyLifecycleController?.abort();
  legacyLifecycleController = null;
  stopNotificationPolling();
}

async function waitForAuthenticatedSession() {
  if (!window.ONEBOARD_SESSION_READY) {
    await new Promise((resolve) => window.addEventListener('oneboard:session-ready', resolve, { once: true }));
  }
  return window.ONEBOARD_SESSION_READY;
}

window.addEventListener('oneboard:team-changed', () => clearTeamReadCache());

window.addEventListener('oneboard:auth-changed', ({ detail } = {}) => {
  if (detail?.user && detail.user.role !== 'system' && legacyDomReady) void startAuthenticatedLifecycle();
  else stopAuthenticatedLifecycle();
});

document.addEventListener('DOMContentLoaded', async () => {
  legacyDomReady = true;
  await waitForAuthenticatedSession();
  await startAuthenticatedLifecycle();
});
