// Helpers shared by the Azure DevOps panel and the Morning Briefing.

const DAY_MS = 86400000;

// "Melaleuca\Web Marketing\2026\2026.07" -> "2026.07"
export const iterationLeaf = (path) => {
  const parts = String(path || '').split(/[\\/]/).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : '(none)';
};

// Month sprints are named YYYY.MM. offsetMonths 0 = current month, 1 = next.
export const sprintLeafFor = (todayKey, offsetMonths = 0) => {
  const [y, m] = todayKey.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + offsetMonths, 1));
  return `${d.getUTCFullYear()}.${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

export const findSprintPath = (paths, leaf) => paths.find((p) => iterationLeaf(p) === leaf) || null;

export const isClosedItem = (item) => item.state === 'Closed' || item.state === 'Done';

// Whole days from one YYYY-MM-DD key to another (negative = in the past).
export const daysBetween = (fromKey, toKey) =>
  Math.round((Date.parse(`${toKey}T00:00:00Z`) - Date.parse(`${fromKey}T00:00:00Z`)) / DAY_MS);

export const formatShortDate = (key) =>
  new Date(`${key}T12:00:00Z`).toLocaleDateString([], { month: 'short', day: 'numeric', timeZone: 'UTC' });

export const formatHours = (n) => {
  if (n === null || n === undefined || !Number.isFinite(n)) return '–';
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
};

export const timeAgo = (iso) => {
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const mins = Math.floor(ms / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
};

export const daysSince = (iso) => {
  const ms = Date.now() - Date.parse(iso);
  return Number.isFinite(ms) ? Math.floor(ms / DAY_MS) : 0;
};

// Mandatory Date relative to today. ADO stores date-only values as local
// midnight in UTC, so convert with the dashboard's timezone before comparing.
// level: overdue | today | soon (within 7 days) | later
export const mandatoryInfo = (item, todayKey, fmtDateKey) => {
  if (!item.mandatory_date) return null;
  const key = fmtDateKey(new Date(item.mandatory_date));
  const days = daysBetween(todayKey, key);
  let level = 'later';
  if (days < 0) level = 'overdue';
  else if (days === 0) level = 'today';
  else if (days <= 7) level = 'soon';
  let when;
  if (days < 0) when = `${-days}d overdue`;
  else if (days === 0) when = 'today';
  else if (days === 1) when = 'tomorrow';
  else when = `in ${days}d`;
  return { key, days, level, label: `${formatShortDate(key)} · ${when}` };
};

// Hours are tracked on Tasks only; summing stories too would double count.
export const sumTaskHours = (items) => {
  const totals = { remaining: 0, completed: 0, original: 0, tasks: 0 };
  items.forEach((item) => {
    if (item.type !== 'Task') return;
    totals.tasks += 1;
    totals.remaining += item.remaining_hours || 0;
    totals.completed += item.completed_hours || 0;
    totals.original += item.original_hours || 0;
  });
  return totals;
};
