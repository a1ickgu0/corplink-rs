// Fetch secrets only on explicit edit. Keep the complete document as the
// source of truth so that switching modes preserves advanced and unknown keys.
function setupEditor() {
  const dialog = $('editor');
  const form = $('editorForm');
  const profile = $('profile');
  const fields = { company_name: 'company', username: 'username', platform: 'platform', password: 'password' };
  let name, create, draft, advanced, dirty, confirming, busy = false;

  function error(message = '', field) {
    $('editorError').textContent = message;
    form.querySelectorAll('[aria-invalid]').forEach(el => el.removeAttribute('aria-invalid'));
    if (field) {
      field.setAttribute('aria-invalid', 'true');
      field.focus();
    }
  }

  function setDirty(changed) {
    dirty = changed;
    confirming = false;
    $('discard').textContent = '取消';
    $('save').textContent = '保存配置';
    $('dirty').textContent = dirty ? '未保存' : '';
    error();
  }

  function readDraft() {
    if (advanced) {
      let data;
      try { data = JSON.parse($('config').value); }
      catch { error('JSON 格式有误，请检查引号、逗号和括号。', $('config')); return false; }
      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        error('配置必须是一个 JSON 对象。', $('config'));
        return false;
      }
      draft = data;
    } else {
      for (const [key, id] of Object.entries(fields)) {
        const value = id === 'password' ? $(id).value : $(id).value.trim();
        if ((draft[key] ?? '') !== value) draft[key] = value;
      }
    }
    return true;
  }

  function mode(json) {
    advanced = json;
    $('basicMode').setAttribute('aria-pressed', String(!json));
    $('jsonMode').setAttribute('aria-pressed', String(json));
    $('basic').hidden = json;
    $('config').hidden = !json;
    if (json) {
      $('config').value = JSON.stringify(draft, null, 2);
    } else {
      $('platform').querySelector('[data-custom]')?.remove();
      if (draft.platform && !Array.from($('platform').options).some(o => o.value === draft.platform)) {
        const custom = new Option(draft.platform, draft.platform);
        custom.dataset.custom = 'true';
        $('platform').add(custom);
      }
      for (const [key, id] of Object.entries(fields)) $(id).value = draft[key] ?? '';
      $('platform').onchange();
    }
    error();
  }

  async function openEditor(isNew) {
    if (busy || dialog.open) return;
    busy = true;
    name = isNew ? '' : profile.value;
    create = isNew;
    let content;
    try {
      if (!isNew) {
        try { content = (await api('/api/config?name=' + encodeURIComponent(name))).content; }
        catch (e) {
          if (e.status !== 404 || name !== 'default') throw e;
          create = true;
        }
      }
      if (connection.running || (!isNew && profile.value !== name)) return;
      $('nameField').hidden = !isNew;
      $('editorTitle').textContent = isNew ? '新建配置' : (create ? '设置默认配置' : '编辑配置 · ' + profile.selectedOptions[0].textContent);
      setDirty(false);
      let invalid = false;
      draft = { company_name: '', username: '', platform: 'ldap' };
      if (!create) {
        try {
          draft = JSON.parse(content);
          invalid = !draft || typeof draft !== 'object' || Array.isArray(draft);
        } catch { invalid = true; }
      }
      mode(invalid);
      dialog.showModal();
      if (invalid) {
        $('config').value = content;
        error('原配置格式有误，已保留文件原文。请修正后再保存。', $('config'));
      } else {
        $(isNew ? 'name' : 'company').focus();
      }
    } catch (e) { feedback(e.message); }
    finally { busy = false; }
  }

  function close() {
    if (busy) return;
    if (dirty && !confirming) {
      confirming = true;
      $('dirty').textContent = '放弃未保存的修改？';
      $('discard').textContent = '放弃修改';
      $('save').textContent = '继续编辑';
      $('save').focus();
      return;
    }
    // Esc cannot accidentally discard edits after a confirmation is shown.
    dialog.close();
  }

  form.onsubmit = async event => {
    event.preventDefault();
    if (busy) return;
    if (confirming) { setDirty(true); return; }
    const target = name || $('name').value.trim();
    if (!name && (!/^[A-Za-z0-9_-]{1,48}$/.test(target) || target === 'default')) {
      return error('请输入 1 至 48 位英文、数字、连字符或下划线，名称不能为 default。', $('name'));
    }
    if (!name && Array.from(profile.options).some(o => o.value === target)) {
      return error('该配置已存在，请换一个名称。', $('name'));
    }
    if (!readDraft()) return;
    for (const [key, label] of [['company_name', '企业代码'], ['username', '用户名']]) {
      if (typeof draft[key] !== 'string' || !draft[key].trim()) {
        return error('请填写' + label + (advanced ? '（' + key + '）。' : '。'), $(advanced ? 'config' : fields[key]));
      }
    }
    if (connection.running) return error('客户端正在运行，请断开后再保存配置。');
    busy = true;
    $('save').disabled = true;
    $('save').textContent = '正在保存…';
    form.inert = true;
    try {
      await api('/api/config', {name: target, content: JSON.stringify(draft), create});
      selected = target;
      dialog.close();
      toast('已保存配置');
      await refresh();
    } catch (e) { error(e.message); }
    finally {
      busy = false;
      form.inert = false;
      $('save').disabled = false;
      $('save').textContent = '保存配置';
    }
  };
  form.oninput = () => setDirty(true);
  $('platform').onchange = () => { $('passwordField').hidden = ['lark', 'OIDC'].includes($('platform').value); };
  $('basicMode').onclick = () => { if (advanced && readDraft()) mode(false); };
  $('jsonMode').onclick = () => { if (!advanced && readDraft()) mode(true); };
  $('editConfig').onclick = () => openEditor(false);
  $('newProfile').onclick = () => openEditor(true);
  $('closeEditor').onclick = () => { if (confirming) setDirty(true); else close(); };
  $('discard').onclick = close;
  dialog.oncancel = event => { event.preventDefault(); if (confirming) setDirty(true); else close(); };
  dialog.onclose = () => { form.reset(); draft = null; setDirty(false); };
  dialog.onkeydown = event => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      form.requestSubmit();
    }
  };
  return () => openEditor(false);
}
