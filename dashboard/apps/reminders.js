export function setupRemindersApp({ api }) {
  const titleInput = document.getElementById('reminderTitle');
  const dueInput = document.getElementById('reminderDue');
  const addBtn = document.getElementById('addReminderBtn');
  const openList = document.getElementById('reminderList');
  const completedList = document.getElementById('reminderCompletedList');
  const errorEl = document.getElementById('reminderError');

  if (!titleInput || !dueInput || !addBtn || !openList || !completedList || !errorEl) return null;

  let reminders = [];
  let disposed = false;

  const pad = (n) => String(n).padStart(2, '0');

  const toLocalInputValue = (ms) => {
    const d = new Date(ms);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  const formatDue = (ms) => {
    const d = new Date(ms);
    return d.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  };

  const formatCountdown = (diff) => {
    const overdue = diff < 0;
    let s = Math.floor(Math.abs(diff) / 1000);
    const days = Math.floor(s / 86400); s -= days * 86400;
    const hours = Math.floor(s / 3600); s -= hours * 3600;
    const mins = Math.floor(s / 60); s -= mins * 60;
    let text;
    if (days > 0) text = `${days}d ${hours}h`;
    else if (hours > 0) text = `${hours}h ${mins}m`;
    else if (mins > 0) text = `${mins}m ${s}s`;
    else text = `${s}s`;
    return overdue ? `${text} overdue` : `in ${text}`;
  };

  // Default the picker to the next round hour.
  const nextHour = new Date();
  nextHour.setMinutes(0, 0, 0);
  nextHour.setHours(nextHour.getHours() + 1);
  dueInput.value = toLocalInputValue(nextHour.getTime());

  const buildRow = (reminder) => {
    const isDone = reminder.completed_at !== null;
    const isOverdue = !isDone && reminder.due_at < Date.now();

    const row = document.createElement('div');
    row.className = 'reminder-row';
    if (isOverdue) row.classList.add('reminder-row--overdue');
    if (isDone) row.classList.add('reminder-row--done');
    if (!isDone) row.dataset.due = String(reminder.due_at);

    const titleSpan = document.createElement('span');
    titleSpan.className = 'reminder-title';
    titleSpan.textContent = reminder.title;

    const countdown = document.createElement('span');
    countdown.className = 'reminder-countdown';
    if (isDone) {
      countdown.classList.add('reminder-countdown--done');
      countdown.textContent = 'Completed';
    } else {
      const diff = reminder.due_at - Date.now();
      countdown.textContent = formatCountdown(diff);
      if (diff < 0) countdown.classList.add('reminder-countdown--overdue');
    }

    const dueEl = document.createElement('input');
    dueEl.type = 'datetime-local';
    dueEl.className = 'reminder-due';
    dueEl.value = toLocalInputValue(reminder.due_at);
    dueEl.title = formatDue(reminder.due_at);
    dueEl.addEventListener('change', async () => {
      const ms = new Date(dueEl.value).getTime();
      if (!Number.isFinite(ms)) return;
      await api(`/api/reminders/${reminder.id}`, { method: 'PUT', body: JSON.stringify({ due_at: ms }) });
      await load();
    });

    const actions = document.createElement('div');
    actions.className = 'task-row-actions';

    if (!isDone) {
      const completeBtn = document.createElement('button');
      completeBtn.className = 'task-copy';
      completeBtn.type = 'button';
      completeBtn.textContent = 'Done';
      completeBtn.addEventListener('click', async () => {
        await api(`/api/reminders/${reminder.id}`, { method: 'PUT', body: JSON.stringify({ completed: true }) });
        await load();
      });

      const snoozeBtn = document.createElement('button');
      snoozeBtn.className = 'task-copy';
      snoozeBtn.type = 'button';
      snoozeBtn.textContent = 'Snooze 10m';
      snoozeBtn.addEventListener('click', async () => {
        await api(`/api/reminders/${reminder.id}/snooze`, { method: 'POST', body: JSON.stringify({ minutes: 10 }) });
        await load();
      });

      actions.appendChild(completeBtn);
      actions.appendChild(snoozeBtn);
    } else {
      const reopenBtn = document.createElement('button');
      reopenBtn.className = 'task-copy';
      reopenBtn.type = 'button';
      reopenBtn.textContent = 'Reopen';
      reopenBtn.addEventListener('click', async () => {
        await api(`/api/reminders/${reminder.id}`, { method: 'PUT', body: JSON.stringify({ completed: false }) });
        await load();
      });
      actions.appendChild(reopenBtn);
    }

    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'task-remove';
    deleteBtn.type = 'button';
    deleteBtn.textContent = 'Delete';
    deleteBtn.addEventListener('click', async () => {
      await api(`/api/reminders/${reminder.id}`, { method: 'DELETE' });
      await load();
    });
    actions.appendChild(deleteBtn);

    row.appendChild(titleSpan);
    row.appendChild(countdown);
    row.appendChild(dueEl);
    row.appendChild(actions);
    return row;
  };

  const render = () => {
    openList.innerHTML = '';
    completedList.innerHTML = '';

    const open = reminders.filter((r) => r.completed_at === null);
    const completed = reminders.filter((r) => r.completed_at !== null);

    if (!open.length) {
      const empty = document.createElement('div');
      empty.className = 'task-empty';
      empty.textContent = 'No reminders. Add one above.';
      openList.appendChild(empty);
    } else {
      open.forEach((r) => openList.appendChild(buildRow(r)));
    }

    if (!completed.length) {
      const empty = document.createElement('div');
      empty.className = 'task-empty';
      empty.textContent = 'Nothing completed yet.';
      completedList.appendChild(empty);
    } else {
      completed.forEach((r) => completedList.appendChild(buildRow(r)));
    }
  };

  let isLoading = false;
  const load = async () => {
    if (isLoading) return;
    isLoading = true;
    try {
      reminders = await api('/api/reminders');
    } finally {
      isLoading = false;
    }
    if (!disposed) render();
  };

  // Pull fresh data from the server so changes made elsewhere (e.g. a "Done" or
  // "Snooze" tapped on a desktop notification) show up here. Skip while the user
  // is editing an inline field, so a re-render never yanks focus mid-edit.
  const syncIfIdle = () => {
    if (disposed || isLoading) return;
    const active = document.activeElement;
    if (active && (openList.contains(active) || completedList.contains(active))) return;
    load();
  };

  const addReminder = async () => {
    const title = titleInput.value.trim();
    const due_at = new Date(dueInput.value).getTime();
    if (!title) {
      errorEl.textContent = 'Please enter a reminder title.';
      titleInput.focus();
      return;
    }
    if (!Number.isFinite(due_at)) {
      errorEl.textContent = 'Please pick a due date and time.';
      dueInput.focus();
      return;
    }
    errorEl.textContent = '';
    await api('/api/reminders', { method: 'POST', body: JSON.stringify({ title, due_at }) });
    titleInput.value = '';
    await load();
    titleInput.focus();
  };

  addBtn.addEventListener('click', addReminder);
  titleInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') addReminder();
  });

  // Update countdowns every second and flip the overdue state live, without a
  // full re-render (which would disturb the inline date pickers).
  const tick = () => {
    if (disposed) return;
    const now = Date.now();
    openList.querySelectorAll('.reminder-row[data-due]').forEach((row) => {
      const due = Number(row.dataset.due);
      const overdue = due < now;
      row.classList.toggle('reminder-row--overdue', overdue);
      const cd = row.querySelector('.reminder-countdown');
      if (cd) {
        cd.textContent = formatCountdown(due - now);
        cd.classList.toggle('reminder-countdown--overdue', overdue);
      }
    });
  };
  const timer = setInterval(tick, 1000);
  const syncTimer = setInterval(syncIfIdle, 12000);
  const onVisible = () => {
    if (document.visibilityState === 'visible') syncIfIdle();
  };
  document.addEventListener('visibilitychange', onVisible);

  load();

  return () => {
    disposed = true;
    clearInterval(timer);
    clearInterval(syncTimer);
    document.removeEventListener('visibilitychange', onVisible);
  };
}
