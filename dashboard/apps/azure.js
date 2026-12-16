import {
  iterationLeaf,
  sprintLeafFor,
  findSprintPath,
  mandatoryInfo,
  formatHours,
  formatShortDate,
  isClosedItem,
  sumTaskHours
} from '../azure-utils.js';

export function setupAzureApp({ api, todayKey, fmtDateKey }) {
  const list = document.getElementById('azureList');
  const filtersBar = document.getElementById('azureFilters');
  const refreshBtn = document.getElementById('azureRefreshBtn');
  const status = document.getElementById('azureStatus');
  const unconfigured = document.getElementById('azureUnconfigured');

  if (!list || !filtersBar || !refreshBtn || !status || !unconfigured) return null;

  let disposed = false;
  let allItems = []; // open items plus recently closed ones
  let closedWindowDays = 30;
  let fetchedAt = null;

  const ERROR_MESSAGES = {
    azure_auth: 'Your PAT was rejected or has expired — update it in Settings.',
    azure_unreachable: 'Could not reach Azure DevOps. Check your network connection.',
    not_configured: ''
  };

  // Actionable work first, parked work last; unknown states sort after these.
  const STATE_ORDER = ['Active', 'Ready', 'New', 'Blocked', 'Resolved', 'Closed', 'Done'];

  // Persisted view preferences. Storage can be unavailable; prefs just won't stick.
  const loadPref = (key, fallback) => {
    try {
      return localStorage.getItem(key) ?? fallback;
    } catch {
      return fallback;
    }
  };
  const savePref = (key, value) => {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* ignore */
    }
  };
  const loadSet = (key) => {
    try {
      return new Set(JSON.parse(localStorage.getItem(key) || '[]'));
    } catch {
      return new Set();
    }
  };
  const saveSet = (key, set) => savePref(key, JSON.stringify([...set]));

  const hiddenStates = loadSet('azureHiddenStates');
  const hiddenTypes = loadSet('azureHiddenTypes');
  const collapsedStates = loadSet('azureCollapsedStates');
  // Closed work is folded away until you ask for it, so it never pushes open work down.
  let closedExpanded = loadPref('azureClosedExpanded', '0') === '1';
  const isCollapsed = (state) => (isClosedItem({ state }) ? !closedExpanded : collapsedStates.has(state));
  let iterationPref = loadPref('azureIteration', null); // 'current' | 'next' | 'all' | 'path:<full path>'
  let sortMode = loadPref('azureSort', 'recent'); // 'recent' | 'mandatory'

  const stateRank = (state) => {
    const idx = STATE_ORDER.indexOf(state);
    return idx === -1 ? STATE_ORDER.length : idx;
  };

  const orderedStates = (states) =>
    [...states].sort((a, b) => stateRank(a) - stateRank(b) || a.localeCompare(b));

  // --- Sprint selection -----------------------------------------------------

  const sprintContext = () => {
    const paths = [...new Set(allItems.map((i) => i.iteration_path || ''))].sort((a, b) => b.localeCompare(a));
    const currentPath = findSprintPath(paths, sprintLeafFor(todayKey(), 0));
    const nextPath = findSprintPath(paths, sprintLeafFor(todayKey(), 1));
    // First visit: focus the current sprint if it has items, else show everything.
    const sel = iterationPref || (currentPath ? 'current' : 'all');
    return { paths, currentPath, nextPath, sel };
  };

  const matchesIteration = (item, ctx) => {
    const p = item.iteration_path || '';
    if (ctx.sel === 'all') return true;
    if (ctx.sel === 'current') return ctx.currentPath !== null && p === ctx.currentPath;
    if (ctx.sel === 'next') return ctx.nextPath !== null && p === ctx.nextPath;
    if (ctx.sel.startsWith('path:')) return p === ctx.sel.slice(5);
    return true;
  };

  const countForPath = (path) => (path === null ? 0 : allItems.filter((i) => (i.iteration_path || '') === path).length);

  // --- Row ------------------------------------------------------------------

  const makePill = (text, className, title) => {
    const pill = document.createElement('span');
    pill.className = `azure-pill ${className}`;
    pill.textContent = text;
    if (title) pill.title = title;
    return pill;
  };

  const buildRow = (item) => {
    const row = document.createElement('div');
    row.className = 'azure-row';

    const badges = document.createElement('div');
    badges.className = 'azure-badges';

    const typeBadge = document.createElement('span');
    typeBadge.className = 'azure-badge';
    typeBadge.textContent = item.type || 'Item';

    const closed = isClosedItem(item);
    const stateBadge = document.createElement('span');
    stateBadge.className = 'azure-badge azure-badge--state' + (closed ? ' azure-badge--closed' : '');
    stateBadge.textContent = item.state || '';

    badges.appendChild(typeBadge);
    badges.appendChild(stateBadge);

    const main = document.createElement('div');
    main.className = 'azure-main';

    const title = document.createElement('a');
    title.className = 'azure-title';
    title.textContent = `#${item.id} ${item.title}`;
    title.href = item.url;
    title.target = '_blank';
    title.rel = 'noopener noreferrer';
    main.appendChild(title);

    const meta = document.createElement('div');
    meta.className = 'azure-meta';

    const mandatory = mandatoryInfo(item, todayKey(), fmtDateKey);
    const reason = item.mandatory_reason ? `Reason: ${item.mandatory_reason}` : 'Mandatory date';
    if (closed) {
      if (item.closed_date) {
        const closedKey = fmtDateKey(new Date(item.closed_date));
        meta.appendChild(makePill(`Closed ${formatShortDate(closedKey)}`, 'azure-pill--closed', 'Date closed'));
      }
      // Done work isn't "overdue"; show the date without urgency styling.
      if (mandatory) meta.appendChild(makePill(`Mandatory ${formatShortDate(mandatory.key)}`, 'azure-pill--later', reason));
    } else if (mandatory) {
      meta.appendChild(makePill(`Mandatory ${mandatory.label}`, `azure-pill--${mandatory.level}`, reason));
    }
    if (item.type === 'Task' && (item.remaining_hours !== null || item.completed_hours !== null || item.original_hours !== null)) {
      meta.appendChild(
        makePill(
          // Closed work has no remaining hours, so don't show a meaningless "Rem –h".
          (closed ? '' : `Rem ${formatHours(item.remaining_hours)}h · `) +
            `Done ${formatHours(item.completed_hours)}h · Est ${formatHours(item.original_hours)}h`,
          'azure-pill--hours',
          'Remaining · Completed · Original estimate'
        )
      );
    }
    if (item.priority !== null && item.priority <= 2) {
      meta.appendChild(makePill(`P${item.priority}`, 'azure-pill--priority', 'Priority'));
    }
    if (meta.childNodes.length) main.appendChild(meta);

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.textContent = 'Add to today';
    addBtn.addEventListener('click', async () => {
      addBtn.disabled = true;
      try {
        await api('/api/tasks', {
          method: 'POST',
          body: JSON.stringify({ name: `#${item.id} ${item.title}`, hours: 0, date_key: todayKey() })
        });
        addBtn.textContent = 'Added';
      } catch {
        addBtn.disabled = false;
        addBtn.textContent = 'Retry add';
      }
    });

    row.appendChild(badges);
    row.appendChild(main);
    if (!closed) row.appendChild(addBtn);
    else row.classList.add('azure-row--closed');
    return row;
  };

  // --- Controls -------------------------------------------------------------

  const makeChip = (label, count, isActive, onToggle, title) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'azure-chip' + (isActive ? '' : ' azure-chip--off');
    chip.setAttribute('aria-pressed', String(isActive));
    chip.textContent = `${label} ${count}`;
    if (title) chip.title = title;
    chip.addEventListener('click', onToggle);
    return chip;
  };

  const makeSegBtn = (label, isActive, onClick, title) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'azure-seg-btn' + (isActive ? ' azure-seg-btn--active' : '');
    btn.setAttribute('aria-pressed', String(isActive));
    btn.textContent = label;
    if (title) btn.title = title;
    btn.addEventListener('click', onClick);
    return btn;
  };

  const makeGroup = (labelText) => {
    const group = document.createElement('div');
    group.className = 'azure-chip-group';
    const label = document.createElement('span');
    label.className = 'azure-chip-label';
    label.textContent = labelText;
    group.appendChild(label);
    return group;
  };

  const renderSummary = (visible) => {
    const totals = sumTaskHours(visible);
    if (!totals.tasks) return null;
    const worked = totals.completed + totals.remaining;
    const pct = worked > 0 ? Math.round((totals.completed / worked) * 100) : 0;

    const box = document.createElement('div');
    box.className = 'azure-summary';

    const stats = document.createElement('div');
    stats.className = 'azure-summary-stats';
    [
      ['Remaining', totals.remaining],
      ['Completed', totals.completed],
      ['Original est.', totals.original]
    ].forEach(([label, value]) => {
      const stat = document.createElement('div');
      stat.className = 'azure-stat';
      const num = document.createElement('strong');
      num.textContent = `${formatHours(value)}h`;
      const lbl = document.createElement('span');
      lbl.textContent = label;
      stat.appendChild(num);
      stat.appendChild(lbl);
      stats.appendChild(stat);
    });

    const bar = document.createElement('div');
    bar.className = 'azure-progress';
    bar.title = `${pct}% of tracked hours completed`;
    const fill = document.createElement('div');
    fill.className = 'azure-progress-fill';
    fill.style.width = `${pct}%`;
    bar.appendChild(fill);

    const note = document.createElement('div');
    note.className = 'azure-summary-note';
    const closedTasks = visible.filter((i) => i.type === 'Task' && isClosedItem(i)).length;
    note.textContent =
      `${pct}% complete · ${totals.tasks} task(s) in view` +
      (closedTasks ? ` (incl. ${closedTasks} closed)` : '') +
      ' · hours are tracked on Tasks only';

    box.appendChild(stats);
    box.appendChild(bar);
    box.appendChild(note);
    return box;
  };

  const renderFilters = (visible, ctx) => {
    filtersBar.innerHTML = '';
    if (!allItems.length) return;

    const summary = renderSummary(visible);
    if (summary) filtersBar.appendChild(summary);

    // Controls sit on their own card so they stay readable on any background.
    const controls = document.createElement('div');
    controls.className = 'azure-controls';

    // Sprint: single-select segmented control + dropdown for any other sprint.
    const sprintGroup = makeGroup('Sprint:');
    const seg = document.createElement('div');
    seg.className = 'azure-seg';
    seg.setAttribute('role', 'group');
    const pick = (value) => () => {
      iterationPref = value;
      savePref('azureIteration', value);
      render();
    };
    const currentLeaf = sprintLeafFor(todayKey(), 0);
    const nextLeaf = sprintLeafFor(todayKey(), 1);
    seg.appendChild(
      makeSegBtn(`Current ${currentLeaf} (${countForPath(ctx.currentPath)})`, ctx.sel === 'current', pick('current'), ctx.currentPath || 'No items in this sprint')
    );
    seg.appendChild(
      makeSegBtn(`Next ${nextLeaf} (${countForPath(ctx.nextPath)})`, ctx.sel === 'next', pick('next'), ctx.nextPath || 'No items in this sprint')
    );
    seg.appendChild(makeSegBtn(`All (${allItems.length})`, ctx.sel === 'all', pick('all')));
    sprintGroup.appendChild(seg);

    const select = document.createElement('select');
    select.className = 'azure-select';
    select.setAttribute('aria-label', 'Choose another sprint');
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Other sprint…';
    select.appendChild(placeholder);
    ctx.paths.forEach((path) => {
      const opt = document.createElement('option');
      opt.value = path;
      opt.textContent = `${iterationLeaf(path)} (${countForPath(path)})`;
      opt.title = path;
      select.appendChild(opt);
    });
    select.value = ctx.sel.startsWith('path:') ? ctx.sel.slice(5) : '';
    if (ctx.sel.startsWith('path:')) select.classList.add('azure-select--active');
    select.addEventListener('change', () => {
      if (select.value) pick(`path:${select.value}`)();
    });
    sprintGroup.appendChild(select);
    controls.appendChild(sprintGroup);

    // State + Type: toggle chips (hide what you don't want to see).
    const stateCounts = new Map();
    const typeCounts = new Map();
    allItems.forEach((item) => {
      const s = item.state || '';
      const t = item.type || 'Item';
      stateCounts.set(s, (stateCounts.get(s) || 0) + 1);
      typeCounts.set(t, (typeCounts.get(t) || 0) + 1);
    });

    const stateGroup = makeGroup('State:');
    orderedStates(stateCounts.keys()).forEach((state) => {
      stateGroup.appendChild(
        makeChip(state || '(none)', stateCounts.get(state), !hiddenStates.has(state), () => {
          if (hiddenStates.has(state)) hiddenStates.delete(state);
          else hiddenStates.add(state);
          saveSet('azureHiddenStates', hiddenStates);
          render();
        })
      );
    });

    const typeGroup = makeGroup('Type:');
    [...typeCounts.keys()].sort().forEach((type) => {
      typeGroup.appendChild(
        makeChip(type, typeCounts.get(type), !hiddenTypes.has(type), () => {
          if (hiddenTypes.has(type)) hiddenTypes.delete(type);
          else hiddenTypes.add(type);
          saveSet('azureHiddenTypes', hiddenTypes);
          render();
        })
      );
    });

    const sortGroup = makeGroup('Sort:');
    const sortSeg = document.createElement('div');
    sortSeg.className = 'azure-seg';
    [
      ['recent', 'Recently changed'],
      ['mandatory', 'Mandatory date']
    ].forEach(([value, label]) => {
      sortSeg.appendChild(
        makeSegBtn(label, sortMode === value, () => {
          sortMode = value;
          savePref('azureSort', value);
          render();
        })
      );
    });
    sortGroup.appendChild(sortSeg);

    controls.appendChild(stateGroup);
    controls.appendChild(typeGroup);
    controls.appendChild(sortGroup);
    filtersBar.appendChild(controls);
  };

  // --- List -----------------------------------------------------------------

  const sortItems = (items) => {
    const byChanged = (a, b) => String(b.changed_date).localeCompare(String(a.changed_date));
    if (sortMode === 'mandatory') {
      // Soonest mandatory date first; items without one go last.
      return [...items].sort((a, b) => {
        if (a.mandatory_date && b.mandatory_date) {
          return String(a.mandatory_date).localeCompare(String(b.mandatory_date)) || byChanged(a, b);
        }
        if (a.mandatory_date) return -1;
        if (b.mandatory_date) return 1;
        return byChanged(a, b);
      });
    }
    return [...items].sort(byChanged);
  };

  const getVisible = (ctx) =>
    allItems.filter(
      (item) =>
        !hiddenStates.has(item.state || '') &&
        !hiddenTypes.has(item.type || 'Item') &&
        matchesIteration(item, ctx)
    );

  const renderList = (visible) => {
    list.innerHTML = '';

    if (!allItems.length) {
      const empty = document.createElement('div');
      empty.className = 'task-empty';
      empty.textContent = 'No open work items assigned to you. Nice!';
      list.appendChild(empty);
      return;
    }

    if (!visible.length) {
      const empty = document.createElement('div');
      empty.className = 'task-empty';
      empty.textContent = 'No items match the current filters.';
      list.appendChild(empty);
      return;
    }

    const groups = new Map();
    sortItems(visible).forEach((item) => {
      const s = item.state || '';
      if (!groups.has(s)) groups.set(s, []);
      groups.get(s).push(item);
    });

    orderedStates(groups.keys()).forEach((state) => {
      const items = groups.get(state);
      const collapsed = isCollapsed(state);
      const closedGroup = isClosedItem({ state });

      const header = document.createElement('button');
      header.type = 'button';
      header.className =
        'azure-group-header' +
        (collapsed ? ' azure-group-header--collapsed' : '') +
        (closedGroup ? ' azure-group-header--closed' : '');
      header.setAttribute('aria-expanded', String(!collapsed));

      const caret = document.createElement('span');
      caret.className = 'azure-group-caret';
      caret.textContent = collapsed ? '▸' : '▾';

      const label = document.createElement('span');
      label.className = 'azure-group-title';
      label.textContent = closedGroup
        ? `${state} · last ${closedWindowDays} days (${items.length})`
        : `${state || '(no state)'} (${items.length})`;

      header.appendChild(caret);
      header.appendChild(label);
      header.addEventListener('click', () => {
        if (closedGroup) {
          closedExpanded = !closedExpanded;
          savePref('azureClosedExpanded', closedExpanded ? '1' : '0');
        } else {
          if (collapsedStates.has(state)) collapsedStates.delete(state);
          else collapsedStates.add(state);
          saveSet('azureCollapsedStates', collapsedStates);
        }
        render();
      });
      list.appendChild(header);

      if (!collapsed) {
        const groupBody = document.createElement('div');
        groupBody.className = 'azure-group-body';
        items.forEach((item) => groupBody.appendChild(buildRow(item)));
        list.appendChild(groupBody);
      }
    });
  };

  const render = () => {
    const ctx = sprintContext();
    const visible = getVisible(ctx);
    renderFilters(visible, ctx);
    renderList(visible);
  };

  const updatedLabel = () => {
    if (!fetchedAt) return '';
    return ` · updated ${new Date(fetchedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  };

  const load = async ({ force = false } = {}) => {
    status.textContent = 'Loading work items…';
    unconfigured.hidden = true;
    filtersBar.innerHTML = '';
    list.innerHTML = '';
    refreshBtn.disabled = true;
    try {
      const result = await api(`/api/azure/workitems${force ? '?refresh=1' : ''}`);
      if (disposed) return;
      if (!result.ok) {
        if (result.error === 'not_configured') {
          unconfigured.hidden = false;
          status.textContent = '';
        } else {
          status.textContent = ERROR_MESSAGES[result.error] || result.message || 'Failed to load work items.';
        }
        return;
      }
      const closedItems = result.closed_items || [];
      closedWindowDays = result.closed_window_days || closedWindowDays;
      allItems = [...result.items, ...closedItems];
      fetchedAt = result.fetched_at || Date.now();
      status.textContent =
        `${result.items.length} open work item(s) assigned to you` +
        (closedItems.length ? `, plus ${closedItems.length} closed in the last ${closedWindowDays} days` : '') +
        `${updatedLabel()}.`;
      render();
    } catch {
      if (!disposed) status.textContent = 'Failed to load work items — is the server running?';
    } finally {
      if (!disposed) refreshBtn.disabled = false;
    }
  };

  refreshBtn.addEventListener('click', () => load({ force: true }));
  load();

  return () => {
    disposed = true;
  };
}
