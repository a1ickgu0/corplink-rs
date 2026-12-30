const $ = id => document.getElementById(id);
const renderLogs = setupLogs();
let selected = 'default';
let connection = { status: 'loading', profiles: [] };
let pending = false;
let refreshSequence = 0;
let pollTimer, toastTimer;
const openEditor = setupEditor();

async function api(path, body) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(path, {
      method: body ? 'POST' : 'GET',
      headers: { 'Authorization': 'Bearer ' + window.CORPLINK_TOKEN, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal
    });
    const data = await response.json();
    if (!response.ok) throw Object.assign(new Error(data.error || '请求失败'), { status: response.status });
    return data;
  } catch (e) {
    if (e.status === 401) throw new Error('管理页面已失效，请重新打开管理窗口。');
    if (!e.status) throw new Error('本机管理服务无响应，请稍后重试。');
    throw e;
  } finally { clearTimeout(timer); }
}

function toast(message) {
  clearTimeout(toastTimer);
  $('toast').textContent = message;
  toastTimer = setTimeout(() => { $('toast').textContent = ''; }, 2600);
}
function feedback(message = '') {
  $($('qrDialog').open ? 'qrError' : 'feedback').textContent = message;
}

async function copyText(text, done) {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
  } catch {
    const field = document.createElement('textarea');
    field.value = text;
    field.readOnly = true;
    field.style.cssText = 'position:fixed;left:-9999px;top:0';
    const active = document.activeElement;
    document.body.append(field);
    try {
      field.focus();
      field.select();
      if (!document.execCommand('copy')) throw new Error();
      toast(done);
    } catch { toast('复制失败，请手动选中内容复制。'); }
    finally { field.remove(); active?.focus(); }
  }
}

function renderBuild(build) {
  if (!build || build.built_at === connection.build?.built_at && build.version === connection.build?.version) return;
  const date = new Date(build.built_at * 1000);
  const pad = n => String(n).padStart(2, '0');
  const day = [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(pad).join('-');
  const clock = [date.getHours(), date.getMinutes(), date.getSeconds()].map(pad).join(':');
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  $('version').textContent = 'v' + build.version;
  $('builtAt').dateTime = date.toISOString();
  $('builtAt').textContent = day + ' ' + clock;
  $('builtAt').title = '本地时间 · ' + zone;
  $('copyBuild').disabled = false;
  $('copyBuild').onclick = () => copyText('CorpLink v' + build.version + ' · 编译时间 ' + day + ' ' + clock + ' ' + zone, '已复制版本和编译时间');
}

function syncProfiles(data) {
  const names = data.profiles;
  const select = $('profile');
  if (data.running && data.profile) selected = data.profile;
  if (!names.includes(selected)) selected = 'default';
  const label = name => name === 'default' ? '默认配置 · ' + data.default_config_name : name;
  if (names.length !== select.length || names.some((name, i) => select[i].value !== name || select[i].text !== label(name))) {
    select.replaceChildren(...names.map(name => new Option(label(name), name)));
  }
  if (select.value !== selected) select.value = selected;
}

const states = {
  disconnected: ['未连接', '连接 VPN 后即可访问企业内网。', '连接 VPN'],
  connecting: ['正在连接', '正在登录并建立 VPN 隧道…', '取消连接'],
  verifying: ['正在验证连接', '正在等待 VPN 握手，确认企业网络可达。', '取消连接'],
  connected: ['VPN 已连接', '企业网络已接通。', '断开 VPN'],
  intranet: ['企业内网模式', '当前可直接访问企业内网，无需 VPN 隧道。', '断开连接'],
  stopping: ['正在断开', '正在关闭客户端并恢复网络设置…', '正在断开'],
  unavailable: ['管理服务不可用', '正在自动重试。若持续失败，请重新打开 CorpLink。', '重新检测']
};

function missingConfig() {
  return connection.status === 'disconnected' && connection.default_config_missing && selected === 'default';
}

function renderControls() {
  const { status, running, last_exit, input_kind, qr_image } = connection;
  const online = status !== 'unavailable';
  let [title, hint, action] = states[status];
  if (missingConfig()) [title, hint, action] = ['设置默认配置', '填写企业代码和用户名后即可连接。', '开始设置'];
  else if (status === 'disconnected' && last_exit) hint = last_exit;
  if (qr_image) [title, hint] = ['等待扫码', '请扫描二维码，并在手机上确认登录。'];
  if (input_kind) [title, hint] = ['等待验证', input_kind === 'email' ? '请输入发送至邮箱的验证码。' : '请输入身份验证器中的动态验证码。'];
  $('connection').dataset.state = status;
  $('stage').textContent = online ? '企业网络' : '本机服务';
  if ($('stateText').textContent !== title) $('stateText').textContent = title;
  $('sub').textContent = hint;
  $('actionText').textContent = pending && online ? '处理中…' : action;
  $('action').disabled = pending || status === 'stopping';
  $('action').setAttribute('aria-busy', String(pending));
  $('profile').disabled = $('editConfig').disabled = $('newProfile').disabled = !online || running || pending;
  $('editConfig').title = running ? '断开连接后可编辑配置' : '编辑当前配置';
  $('service').textContent = online ? '管理服务仅限本机访问' : '无法读取本机服务状态';
  const prompt = input_kind === 'email' ? '邮件验证码' : '双重验证码';
  if ($('authLabel').textContent !== prompt || !input_kind) $('authInput').value = '';
  $('authLabel').textContent = prompt;
  const focusCode = $('authPanel').hidden && input_kind;
  $('authPanel').hidden = !input_kind;
  $('sendInput').disabled = pending;
  if (focusCode && !$('editor').open) $('authInput').focus();
  $('qrCancel').disabled = pending || status === 'stopping';
  $('qrCancel').textContent = pending && qr_image ? '正在取消…' : '取消连接';
}

function showQr() {
  if ($('qrDialog').open || !connection.qr_image) return;
  $('qrDialog').showModal();
  $('qrTitle').focus();
}
function renderQr(image, previous) {
  const dialog = $('qrDialog');
  $('showQr').hidden = !image;
  if (image === previous) return;
  $('qrError').textContent = '';
  if (image) {
    $('qrImage').src = 'data:image/png;base64,' + image;
    showQr();
  } else {
    if (dialog.open) dialog.close();
    $('qrImage').removeAttribute('src');
    if (!$('editor').open && !connection.input_kind) $('action').focus({preventScroll: true});
  }
}

async function refresh() {
  clearTimeout(pollTimer);
  const seq = ++refreshSequence;
  let data;
  try {
    data = await api('/api/state');
    if (!Object.hasOwn(states, data.status) || !Array.isArray(data.profiles) || !Array.isArray(data.logs)) throw new Error('无效状态');
  } catch {
    data = { status: 'unavailable', build: connection.build };
  }
  if (seq !== refreshSequence) return;
  const previous = connection;
  if (data.status !== 'unavailable') {
    syncProfiles(data);
    renderBuild(data.build);
    $('update').hidden = !data.update_pending;
    renderLogs(data.logs);
  } else if (!data.build) {
    $('builtAt').textContent = '暂时不可用';
  }
  if (previous.status !== data.status) feedback();
  connection = data;
  renderControls();
  renderQr(data.qr_image, previous.qr_image);
  pollTimer = setTimeout(refresh, data.status === 'connecting' ? 900 : 1800);
}

async function perform(action, body = {}) {
  if (pending) return;
  pending = true;
  $('toast').textContent = '';
  ++refreshSequence;
  clearTimeout(pollTimer);
  feedback();
  renderControls();
  let failure;
  try {
    await api('/api/' + action, body);
    if (action === 'input') $('authInput').value = '';
  } catch (e) { failure = e; }
  finally {
    await refresh();
    pending = false;
    renderControls();
  }
  if (failure) feedback(failure.message);
}

$('action').onclick = async () => {
  if (connection.status === 'unavailable') return refresh();
  if (missingConfig()) return openEditor();
  if (connection.running) return perform('stop');
  await perform('start', {name: selected});
};
$('profile').onchange = () => {
  selected = $('profile').value;
  feedback();
  renderControls();
};
$('authPanel').onsubmit = e => {
  e.preventDefault();
  const value = $('authInput').value.trim();
  if (!value) return feedback('请输入验证码。');
  perform('input', {value});
};
$('showQr').onclick = showQr;
$('qrCancel').onclick = () => perform('stop');
$('qrHide').onclick = () => $('qrDialog').close();
$('qrDialog').onclose = () => { if (connection.qr_image) $('showQr').focus(); };
$('qrImage').onerror = () => {
  if (connection.qr_image) $('qrError').textContent = '二维码无法显示，请取消连接后重试。';
};
document.addEventListener('visibilitychange', () => { if (!document.hidden && !pending) refresh(); });

// Static stroke paths keep the network motif crisp across window sizes.
for (let i = 0; i < 34; i++) {
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M 0 ' + (115 + i * 3) + ' C 320 ' + (75 + i * 7) + ', 425 ' + (235 - i * 6) +
    ', 615 ' + (116 + i * 1.65) + ' S 850 ' + (-60 + i * 7) + ', 1040 ' + (52 + i * 2));
  $('waves').append(path);
}
refresh();
