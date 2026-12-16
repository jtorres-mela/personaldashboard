import { createApi } from './dashboard/api.js';
import { createDateHelpers, startClock } from './dashboard/time.js';
import { setupNotesApp } from './dashboard/apps/notes.js';
import { setupCalcApp } from './dashboard/apps/calc.js';
import { setupTasksApp } from './dashboard/apps/tasks.js';
import { setupJokesApp } from './dashboard/apps/jokes.js';
import { setupCalendarApp } from './dashboard/apps/calendar.js';
import { setupAzureApp } from './dashboard/apps/azure.js';
import { setupRemindersApp } from './dashboard/apps/reminders.js';
import { setupSettingsApp } from './dashboard/apps/settings.js';
import { setupBriefingApp } from './dashboard/apps/briefing.js';

export function initDashboard({ apiBase = window.location.origin, timeZone = 'America/Denver' } = {}) {
  let activeApp = null;
  let activeTeardown = null;

  const api = createApi(apiBase);
  const { fmtDateKey, todayKey, todayDate } = createDateHelpers(timeZone);
  startClock(timeZone);

  const appLaunchers = {
    notes: () => setupNotesApp({ api, apiBase }),
    calc: () => setupCalcApp(),
    tasks: () => setupTasksApp({ api, todayKey }),
    jokes: () => setupJokesApp(),
    calendar: () => setupCalendarApp({ api, todayDate, fmtDateKey, timeZone }),
    azure: () => setupAzureApp({ api, todayKey, fmtDateKey }),
    reminders: () => setupRemindersApp({ api }),
    settings: () => setupSettingsApp({ api }),
    briefing: () => setupBriefingApp({ api, todayKey, fmtDateKey, timeZone })
  };

  const appContent = document.getElementById('appContent');
  const icons = Array.from(document.querySelectorAll('.app-icon'));
  if (!appContent || !icons.length) return;

  const shortcutMap = new Map(
    icons
      .slice(0, 9)
      .map((icon, index) => [String(index + 1), icon.dataset.app])
      .filter(([, appId]) => Boolean(appId))
  );

  const teardownActive = () => {
    if (typeof activeTeardown === 'function') {
      activeTeardown();
      activeTeardown = null;
    }
  };

  const selectApp = (appId, { toggle = false } = {}) => {
    if (activeApp === appId) {
      if (toggle) {
        teardownActive();
        appContent.innerHTML = '';
        activeApp = null;
      }
      return;
    }

    teardownActive();

    const template = document.getElementById(`app-${appId}`);
    if (!template) {
      appContent.innerHTML = '<p style="text-align:center;opacity:0.6;">App not available yet</p>';
      return;
    }

    appContent.innerHTML = '';
    appContent.appendChild(template.content.cloneNode(true));
    activeApp = appId;

    const launch = appLaunchers[appId];
    activeTeardown = typeof launch === 'function' ? launch() : null;
  };

  const isEditableTarget = (target) => {
    if (!(target instanceof Element)) return false;
    return Boolean(target.closest('input, textarea, select, [contenteditable="true"]'));
  };

  const handlePageShortcut = (event) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
    if (isEditableTarget(event.target)) return;
    // The calculator uses the number keys itself; let it have them.
    if (activeApp === 'calc') return;

    const appId = shortcutMap.get(event.key);
    if (!appId) return;

    event.preventDefault();
    event.stopPropagation();
    selectApp(appId);
  };

  document.addEventListener('keydown', handlePageShortcut);

  icons.forEach((icon) => {
    const appId = icon.dataset.app;
    icon.addEventListener('click', () => {
      selectApp(appId, { toggle: true });
    });
  });

  // The Morning Briefing is the landing view on every new tab.
  selectApp('briefing');
}
