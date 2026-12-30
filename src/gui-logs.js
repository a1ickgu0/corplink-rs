// Only update the log viewport when the data or filters change. Polling must
// preserve a user's text selection and reading position.
function setupLogs() {
  const box = $('logs');
  const follow = $('follow');
  let lines = [];
  let shown = [];
  const parse = line => line.match(/^(?:(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d(?:\.\d+)?) )?\[(INFO|DEBUG|TRACE|WARN|ERROR|GUI)\]\s?(.*)$/);

  function row(line) {
    const [, date, time, level, message] = parse(line) || [null, '', '', '', line];
    const node = document.createElement('div');
    node.className = 'log-row ' + level.toLowerCase();
    const clock = document.createElement('time');
    clock.textContent = time || '';
    if (time) clock.title = date + ' ' + time;
    const label = document.createElement('b');
    label.textContent = level;
    const text = document.createElement('span');
    text.textContent = message;
    node.append(clock, label, text);
    return node;
  }

  function atEnd() {
    return box.scrollHeight - box.clientHeight - box.scrollTop < 12;
  }
  function scrollToEnd() {
    box.scrollTop = box.scrollHeight;
    $('latest').hidden = true;
  }
  function render(reset = false) {
    const query = $('search').value.trim().toLowerCase();
    const level = $('level').value;
    const visible = lines.filter(line => {
      if (query && !line.toLowerCase().includes(query)) return false;
      if (level === 'all') return true;
      const kind = parse(line)?.[3];
      return kind === 'ERROR' || (level === 'issues' && kind === 'WARN');
    });
    const count = visible.length;
    $('logCount').textContent = (count === lines.length ? count : count + '/' + lines.length) + ' 条';
    $('copyLogs').disabled = !count;
    $('copyLogs').title = query || level !== 'all' ? '复制筛选结果' : '复制全部日志';
    box.hidden = !count;
    $('empty').hidden = !!count;
    $('resetFilter').hidden = !lines.length;
    $('emptyTitle').textContent = lines.length ? '没有匹配的日志' : '暂无运行日志';
    $('emptyHint').textContent = lines.length ? '试试其他关键词或日志级别。' : '连接时，登录和网络状态会显示在这里。';
    // The server keeps a sliding window of 500 lines. Retain overlapping nodes.
    let dropped = reset || !count ? -1 : shown.indexOf(visible[0]);
    while (dropped >= 0 && !shown.slice(dropped).every((line, i) => line === visible[i])) {
      dropped = shown.indexOf(visible[0], dropped + 1);
    }
    let retained = 0;
    if (dropped < 0) {
      box.replaceChildren();
    } else {
      const top = box.scrollTop;
      let height = 0;
      for (let i = 0; i < dropped; i++) {
        height += box.firstChild.offsetHeight;
        box.firstChild.remove();
      }
      if (dropped) box.scrollTop = Math.max(0, top - height);
      retained = shown.length - dropped;
    }
    box.append(...visible.slice(retained).map(row));
    shown = visible;
    if (follow.checked) scrollToEnd();
    else $('latest').hidden = atEnd();
  }

  $('search').oninput = $('level').onchange = () => render(true);
  $('resetFilter').onclick = () => {
    $('search').value = '';
    $('level').value = 'all';
    render(true);
    $('search').focus();
  };
  $('copyLogs').onclick = () => copyText(shown.join('\n'), '已复制 ' + shown.length + ' 条日志');
  box.onscroll = () => {
    if (!atEnd()) follow.checked = false;
    $('latest').hidden = atEnd();
  };
  follow.onchange = () => { if (follow.checked) scrollToEnd(); };
  $('latest').onclick = () => { follow.checked = true; scrollToEnd(); box.focus(); };
  return next => {
    if (next.length === lines.length && lines.every((line, i) => line === next[i])) return;
    lines = next;
    render();
  };
}
