import {
  iterationLeaf,
  sprintLeafFor,
  findSprintPath,
  mandatoryInfo,
  formatHours,
  formatShortDate,
  sumTaskHours,
  timeAgo,
  daysSince
} from '../azure-utils.js';

const RECENT_MS = 24 * 60 * 60 * 1000; // "recently changed" window
const STALE_DAYS = 7; // Active/Ready items untouched this long are flagged
const SOON_DAYS = 14; // mandatory dates within this window need attention
const PREVIEW = 6; // rows shown per section before "Show all"
const REFRESH_AFTER_MS = 5 * 60 * 1000; // refetch when the tab regains focus after this long

export function setupBriefingApp({ api, todayKey, fmtDateKey, timeZone }) {
  const body = document.getElementById('briefingBody');
  const statusEl = document.getElementById('briefingStatus');
  const subtitle = document.getElementById('briefingSubtitle');
  const greeting = document.getElementById('briefingGreeting');
  const refreshBtn = document.getElementById('briefingRefreshBtn');
  if (!body || !statusEl || !subtitle || !greeting || !refreshBtn) return null;

  let disposed = false;
  let loadedAt = 0;
  let data = { azure: null, reminders: null, tasks: null };
  const expanded = new Set(); // section keys the user has expanded past PREVIEW

  // --- Tiny DOM helpers -----------------------------------------------------

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  const pill = (text, className, title) => {
    const p = el('span', `azure-pill ${className}`, text);
    if (title) p.title = title;
    return p;
  };

  const openApp = (appId) => {
    const icon = document.querySelector(`.app-icon[data-app="${appId}"]`);
    if (icon) icon.click();
  };

  // --- Derived data ---------------------------------------------------------

  const derive = () => {
    const azureOk = Boolean(data.azure && data.azure.ok);
    const items = azureOk ? data.azure.items : [];
    const today = todayKey();
    const now = Date.now();
    const byChangedDesc = (a, b) => String(b.changed_date).localeCompare(String(a.changed_date));

    // The work items are all assigned to the signed-in user, so their name is
    // whoever they're assigned to. That lets us tell "you" from teammates.
    const me = items.length ? items[0].assigned_to : null;

    const recent = items.filter((i) => now - Date.parse(i.changed_date) <= RECENT_MS).sort(byChangedDesc);

    const withMandatory = items
      .map((item) => ({ item, m: mandatoryInfo(item, today, fmtDateKey) }))
      .filter((x) => x.m);
    const attention = withMandatory.filter((x) => x.m.days <= SOON_DAYS).sort((a, b) => a.m.days - b.m.days);
    const overdueCount = withMandatory.filter((x) => x.m.level === 'overdue').length;
    const dueThisWeek = withMandatory.filter((x) => x.m.days >= 0 && x.m.days <= 7).length;

    const blocked = items
      .filter((i) => i.state === 'Blocked')
      .sort((a, b) => String(a.state_changed_date || a.changed_date).localeCompare(String(b.state_changed_date || b.changed_date)));
    const stale = items
      .filter((i) => (i.state === 'Active' || i.state === 'Ready') && daysSince(i.changed_date) >= STALE_DAYS)
      .sort((a, b) => String(a.changed_date).localeCompare(String(b.changed_date)));

    // Recently closed work (the server only sends a recent window of it).
    const closed = azureOk ? data.azure.closed_items || [] : [];
    const closedWindowDays = azureOk ? data.azure.closed_window_days || 30 : 30;
    const closedLast7 = closed.filter((i) => now - Date.parse(i.closed_date || i.changed_date) <= 7 * 24 * 60 * 60 * 1000).length;

    // Sprint hours include work already closed in the sprint, so "completed"
    // reflects the whole sprint rather than only what is still open.
    const paths = [...new Set(items.map((i) => i.iteration_path || ''))];
    const currentPath = findSprintPath(paths, sprintLeafFor(today, 0));
    const closedInScope = currentPath ? closed.filter((i) => i.iteration_path === currentPath) : [];
    const hoursScope = currentPath ? [...items.filter((i) => i.iteration_path === currentPath), ...closedInScope] : items;
    const hours = {
      label: currentPath ? iterationLeaf(currentPath) : 'all open work',
      totals: sumTaskHours(hoursScope),
      closedTasks: closedInScope.filter((i) => i.type === 'Task').length,
      noRemaining: hoursScope.filter((i) => i.type === 'Task' && i.state === 'Active' && i.remaining_hours === null).length
    };

    const reminders = Array.isArray(data.reminders)
      ? data.reminders
          .filter((r) => r.completed_at === null && fmtDateKey(new Date(r.due_at)) <= today)
          .sort((a, b) => a.due_at - b.due_at)
      : null;

    return {
      azureOk, items, me, recent, attention, overdueCount, dueThisWeek,
      blocked, stale, hours, closed, closedLast7, closedWindowDays,
      reminders, tasks: Array.isArray(data.tasks) ? data.tasks : null
    };
  };

  const onTodayList = (item) =>
    Array.isArray(data.tasks) && data.tasks.some((t) => String(t.name || '').startsWith(`#${item.id} `));

  // --- Rows -----------------------------------------------------------------

  const mandatoryPill = (item) => {
    const m = mandatoryInfo(item, todayKey(), fmtDateKey);
    if (!m) return null;
    const reason = item.mandatory_reason ? `Reason: ${item.mandatory_reason}` : 'Mandatory date';
    return pill(`Mandatory ${m.label}`, `azure-pill--${m.level}`, reason);
  };

  // Same card look as the Azure DevOps panel, plus an "Add to today" shortcut.
  const itemRow = (item, extraPills = [], { showAdd = true } = {}) => {
    const row = el('div', 'azure-row');

    const badges = el('div', 'azure-badges');
    badges.appendChild(el('span', 'azure-badge', item.type || 'Item'));
    badges.appendChild(el('span', 'azure-badge azure-badge--state', item.state || ''));

    const main = el('div', 'azure-main');
    const title = el('a', 'azure-title', `#${item.id} ${item.title}`);
    title.href = item.url;
    title.target = '_blank';
    title.rel = 'noopener noreferrer';
    main.appendChild(title);

    const meta = el('div', 'azure-meta');
    extraPills.filter(Boolean).forEach((p) => meta.appendChild(p));
    if (meta.childNodes.length) main.appendChild(meta);

    const addBtn = el('button', 'brief-add');
    addBtn.type = 'button';
    if (onTodayList(item)) {
      addBtn.textContent = 'On today';
      addBtn.disabled = true;
    } else {
      addBtn.textContent = '+ Today';
      addBtn.addEventListener('click', async () => {
        addBtn.disabled = true;
        try {
          const created = await api('/api/tasks', {
            method: 'POST',
            body: JSON.stringify({ name: `#${item.id} ${item.title}`, hours: 0, date_key: todayKey() })
          });
          if (Array.isArray(data.tasks)) data.tasks.push(created);
          render();
        } catch {
          addBtn.disabled = false;
          addBtn.textContent = 'Retry';
        }
      });
    }

    row.appendChild(badges);
    row.appendChild(main);
    if (showAdd) row.appendChild(addBtn);
    return row;
  };

  // Renders up to PREVIEW rows with a Show all / Show less toggle.
  const limited = (key, entries, buildRow) => {
    const wrap = el('div', 'briefing-list');
    const open = expanded.has(key);
    const shown = open ? entries : entries.slice(0, PREVIEW);
    shown.forEach((entry) => wrap.appendChild(buildRow(entry)));
    if (entries.length > PREVIEW) {
      const more = el('button', 'briefing-more', open ? 'Show less' : `Show all ${entries.length}`);
      more.type = 'button';
      more.addEventListener('click', () => {
        if (expanded.has(key)) expanded.delete(key);
        else expanded.add(key);
        render();
      });
      wrap.appendChild(more);
    }
    return wrap;
  };

  const section = (id, title, count, note) => {
    const box = el('section', 'briefing-section');
    box.id = `briefing-${id}`;
    const head = el('div', 'briefing-section-head');
    head.appendChild(el('h3', 'briefing-section-title', title));
    if (count !== null && count !== undefined) head.appendChild(el('span', 'briefing-count', String(count)));
    box.appendChild(head);
    if (note) box.appendChild(el('div', 'briefing-section-note', note));
    return box;
  };

  const empty = (text) => el('div', 'briefing-empty', text);

  // --- Sections -------------------------------------------------------------

  const buildTiles = (d) => {
    const tiles = el('div', 'briefing-tiles');
    const add = (label, value, level, targetId) => {
      const tile = el('button', `briefing-tile${level ? ` briefing-tile--${level}` : ''}`);
      tile.type = 'button';
      tile.appendChild(el('span', 'briefing-tile-num', value));
      tile.appendChild(el('span', 'briefing-tile-label', label));
      tile.addEventListener('click', () => {
        const target = document.getElementById(`briefing-${targetId}`);
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      tiles.appendChild(tile);
    };

    const flag = (n, level) => (n > 0 ? level : 'ok');
    if (d.azureOk) {
      add('Changed 24h', String(d.recent.length), d.recent.length ? 'info' : 'ok', 'recent');
      add('Overdue', String(d.overdueCount), flag(d.overdueCount, 'alert'), 'mandatory');
      add('Due in 7d', String(d.dueThisWeek), flag(d.dueThisWeek, 'warn'), 'mandatory');
      add('Blocked', String(d.blocked.length), flag(d.blocked.length, 'warn'), 'blocked');
      add('Stale', String(d.stale.length), flag(d.stale.length, 'warn'), 'blocked');
      add('Hours left', `${formatHours(d.hours.totals.remaining)}h`, 'info', 'hours');
      add('Closed 7d', String(d.closedLast7), d.closedLast7 ? 'ok' : 'info', 'closed');
    }
    if (d.reminders) add('Reminders', String(d.reminders.length), flag(d.reminders.length, 'alert'), 'today');
    return tiles;
  };

  const buildRecent = (d) => {
    const box = section('recent', 'Recently changed', d.recent.length, 'Updated in the last 24 hours. Teammate changes are highlighted.');
    if (!d.recent.length) {
      box.appendChild(empty('Nothing has changed in the last 24 hours.'));
      return box;
    }
    box.appendChild(
      limited('recent', d.recent, (item) => {
        const mine = !d.me || item.changed_by === d.me;
        const by = pill(
          mine ? 'by you' : `by ${item.changed_by || 'someone'}`,
          mine ? 'azure-pill--hours' : 'azure-pill--other',
          item.changed_by || ''
        );
        return itemRow(item, [pill(`Changed ${timeAgo(item.changed_date)}`, 'azure-pill--later'), by]);
      })
    );
    return box;
  };

  const buildMandatory = (d) => {
    const box = section('mandatory', 'Mandatory dates', d.attention.length, `Overdue or due within ${SOON_DAYS} days, soonest first.`);
    if (!d.attention.length) {
      box.appendChild(empty(`No mandatory dates within the next ${SOON_DAYS} days.`));
      return box;
    }
    box.appendChild(limited('mandatory', d.attention, ({ item }) => itemRow(item, [mandatoryPill(item)])));
    return box;
  };

  const buildBlockedStale = (d) => {
    const total = d.blocked.length + d.stale.length;
    const box = section('blocked', 'Blocked & stale', total, `Blocked items, plus Active/Ready items untouched for ${STALE_DAYS}+ days.`);
    if (!total) {
      box.appendChild(empty('Nothing is blocked or going stale.'));
      return box;
    }
    if (d.blocked.length) {
      box.appendChild(el('h4', 'briefing-subhead', `Blocked (${d.blocked.length})`));
      box.appendChild(
        limited('blocked', d.blocked, (item) => {
          const days = daysSince(item.state_changed_date || item.changed_date);
          return itemRow(item, [pill(`Blocked ${days}d`, 'azure-pill--soon'), mandatoryPill(item)]);
        })
      );
    }
    if (d.stale.length) {
      box.appendChild(el('h4', 'briefing-subhead', `Stale (${d.stale.length})`));
      box.appendChild(
        limited('stale', d.stale, (item) =>
          itemRow(item, [pill(`Untouched ${daysSince(item.changed_date)}d`, 'azure-pill--later'), mandatoryPill(item)])
        )
      );
    }
    return box;
  };

  const buildHours = (d) => {
    const { totals, label, noRemaining } = d.hours;
    const box = section('hours', `Hours · ${label}`, null, 'Tracked on Tasks only (stories would double count).');
    if (!totals.tasks) {
      box.appendChild(empty('No tasks with hours in this scope.'));
      return box;
    }
    const worked = totals.completed + totals.remaining;
    const pct = worked > 0 ? Math.round((totals.completed / worked) * 100) : 0;

    const stats = el('div', 'azure-summary-stats');
    [['Remaining', totals.remaining], ['Completed', totals.completed], ['Original est.', totals.original]].forEach(([lbl, value]) => {
      const stat = el('div', 'azure-stat');
      stat.appendChild(el('strong', null, `${formatHours(value)}h`));
      stat.appendChild(el('span', null, lbl));
      stats.appendChild(stat);
    });
    box.appendChild(stats);

    const bar = el('div', 'azure-progress');
    bar.title = `${pct}% of tracked hours completed`;
    const fill = el('div', 'azure-progress-fill');
    fill.style.width = `${pct}%`;
    bar.appendChild(fill);
    box.appendChild(bar);

    let note = `${pct}% complete across ${totals.tasks} task(s)`;
    if (d.hours.closedTasks) note += `, including ${d.hours.closedTasks} already closed`;
    note += '.';
    if (noRemaining) note += ` ${noRemaining} Active task(s) have no remaining hours set.`;
    box.appendChild(el('div', 'azure-summary-note', note));
    return box;
  };

  const buildClosed = (d) => {
    const box = section('closed', 'Recently closed', d.closed.length, `Closed in the last ${d.closedWindowDays} days, newest first.`);
    if (!d.closed.length) {
      box.appendChild(empty(`Nothing closed in the last ${d.closedWindowDays} days.`));
      return box;
    }
    box.appendChild(
      limited('closed', d.closed, (item) => {
        const when = item.closed_date || item.changed_date;
        const dateText = formatShortDate(fmtDateKey(new Date(when)));
        const pills = [pill(`Closed ${dateText} · ${timeAgo(when)}`, 'azure-pill--closed', 'Date closed')];
        if (item.type === 'Task' && item.completed_hours !== null) {
          pills.push(pill(`Done ${formatHours(item.completed_hours)}h · Est ${formatHours(item.original_hours)}h`, 'azure-pill--hours', 'Completed · Original estimate'));
        }
        return itemRow(item, pills, { showAdd: false });
      })
    );
    return box;
  };

  const buildToday = (d) => {
    const box = section('today', 'Today', null, null);
    const cols = el('div', 'briefing-two-col');

    // Reminders due today or overdue
    const remCol = el('div', 'briefing-col');
    const remHead = el('div', 'briefing-col-head');
    remHead.appendChild(el('h4', 'briefing-subhead', `Reminders${d.reminders ? ` (${d.reminders.length})` : ''}`));
    const remOpen = el('button', 'briefing-link', 'Open ›');
    remOpen.type = 'button';
    remOpen.addEventListener('click', () => openApp('reminders'));
    remHead.appendChild(remOpen);
    remCol.appendChild(remHead);
    if (d.reminders === null) {
      remCol.appendChild(empty('Could not load reminders.'));
    } else if (!d.reminders.length) {
      remCol.appendChild(empty('No reminders due today.'));
    } else {
      d.reminders.forEach((r) => {
        const overdue = r.due_at < Date.now();
        const row = el('div', `briefing-simple-row${overdue ? ' briefing-simple-row--alert' : ''}`);
        row.appendChild(el('span', 'briefing-simple-title', r.title));
        const when = overdue
          ? `overdue · ${timeAgo(new Date(r.due_at).toISOString())}`
          : new Date(r.due_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
        row.appendChild(el('span', 'briefing-simple-meta', when));
        remCol.appendChild(row);
      });
    }

    // Today's task list
    const taskCol = el('div', 'briefing-col');
    const total = d.tasks ? d.tasks.reduce((sum, t) => sum + (Number(t.hours) || 0), 0) : 0;
    const taskHead = el('div', 'briefing-col-head');
    taskHead.appendChild(el('h4', 'briefing-subhead', `Today's tasks${d.tasks ? ` (${d.tasks.length} · ${formatHours(total)}h)` : ''}`));
    const taskOpen = el('button', 'briefing-link', 'Open ›');
    taskOpen.type = 'button';
    taskOpen.addEventListener('click', () => openApp('tasks'));
    taskHead.appendChild(taskOpen);
    taskCol.appendChild(taskHead);
    if (d.tasks === null) {
      taskCol.appendChild(empty('Could not load tasks.'));
    } else if (!d.tasks.length) {
      taskCol.appendChild(empty('Nothing planned yet. Use "+ Today" on an item above.'));
    } else {
      d.tasks.forEach((t) => {
        const row = el('div', 'briefing-simple-row');
        row.appendChild(el('span', 'briefing-simple-title', t.name));
        row.appendChild(el('span', 'briefing-simple-meta', `${formatHours(Number(t.hours) || 0)}h`));
        taskCol.appendChild(row);
      });
    }

    cols.appendChild(remCol);
    cols.appendChild(taskCol);
    box.appendChild(cols);
    return box;
  };

  const buildAzureNotice = () => {
    const err = data.azure && data.azure.error;
    const notice = el('section', 'briefing-section briefing-notice');
    notice.appendChild(el('h3', 'briefing-section-title', 'Azure DevOps'));
    let text = 'Could not load work items.';
    if (err === 'not_configured') text = 'Azure DevOps is not connected. Add your org, project and PAT in Settings to see work items here.';
    else if (err === 'azure_auth') text = 'Your PAT was rejected or has expired. Update it in Settings.';
    else if (err === 'azure_unreachable') text = 'Could not reach Azure DevOps. Check your network connection.';
    notice.appendChild(el('div', 'briefing-empty', text));
    const link = el('button', 'briefing-link', 'Open Settings ›');
    link.type = 'button';
    link.addEventListener('click', () => openApp('settings'));
    notice.appendChild(link);
    return notice;
  };

  // --- Render + load --------------------------------------------------------

  const updateHeader = () => {
    const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', hour12: false }).format(new Date())) % 24;
    const part = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
    greeting.textContent = `☀️ ${part}`;
    const dateText = new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', timeZone });
    subtitle.textContent = `${dateText} · Sprint ${sprintLeafFor(todayKey(), 0)}`;
  };

  const render = () => {
    if (disposed) return;
    updateHeader();
    const d = derive();
    body.innerHTML = '';
    body.appendChild(buildTiles(d));
    if (d.azureOk) {
      body.appendChild(buildRecent(d));
      body.appendChild(buildMandatory(d));
      body.appendChild(buildBlockedStale(d));
      body.appendChild(buildHours(d));
      body.appendChild(buildClosed(d));
    } else if (data.azure) {
      body.appendChild(buildAzureNotice());
    }
    body.appendChild(buildToday(d));
  };

  const load = async ({ force = false } = {}) => {
    statusEl.textContent = 'Loading your briefing…';
    refreshBtn.disabled = true;
    try {
      const [azure, reminders, tasks] = await Promise.allSettled([
        api(`/api/azure/workitems${force ? '?refresh=1' : ''}`),
        api('/api/reminders?status=open'),
        api(`/api/tasks?date=${todayKey()}`)
      ]);
      if (disposed) return;
      data = {
        azure: azure.status === 'fulfilled' ? azure.value : { ok: false, error: 'azure_unreachable' },
        reminders: reminders.status === 'fulfilled' ? reminders.value : null,
        tasks: tasks.status === 'fulfilled' ? tasks.value : null
      };
      loadedAt = Date.now();
      statusEl.textContent = `Updated ${new Date(loadedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
      render();
    } finally {
      if (!disposed) refreshBtn.disabled = false;
    }
  };

  refreshBtn.addEventListener('click', () => load({ force: true }));

  // A new tab can sit open all day; refresh when you come back to it.
  const onVisible = () => {
    if (document.visibilityState === 'visible' && Date.now() - loadedAt > REFRESH_AFTER_MS) load();
  };
  document.addEventListener('visibilitychange', onVisible);

  updateHeader();
  load();

  return () => {
    disposed = true;
    document.removeEventListener('visibilitychange', onVisible);
  };
}
