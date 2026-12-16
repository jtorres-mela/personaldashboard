const DEFAULT_BASE = "http://127.0.0.1:3000";
const STORAGE_KEY = "dashboardApiBase";
const PERIODIC_ALARM = "reminderPoll"; // safety net for reminders created while dormant
const NEXT_ALARM = "reminderNext";     // precise one-shot at the next reminder's due time

chrome.runtime.onInstalled.addListener(schedule);
chrome.runtime.onStartup.addListener(schedule);

function schedule() {
  // Chrome clamps the period (30s for unpacked, 1 min for packed); this is only
  // a backstop — the one-shot NEXT_ALARM is what fires reminders on time.
  chrome.alarms.create(PERIODIC_ALARM, { periodInMinutes: 0.5 });
  runCycle();
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === PERIODIC_ALARM || alarm.name === NEXT_ALARM) runCycle();
});

function storageGet(key) {
  return new Promise((resolve) => {
    chrome.storage.local.get([key], (result) => resolve(result[key]));
  });
}

function normalizeBase(input) {
  const raw = (input || "").trim();
  if (!raw) return DEFAULT_BASE;
  try {
    return new URL(raw).origin;
  } catch {
    return DEFAULT_BASE;
  }
}

async function getBase() {
  return normalizeBase(await storageGet(STORAGE_KEY));
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 3000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

// Fire any due reminders, then arm a precise alarm for the next upcoming one.
async function runCycle() {
  await pollDueReminders();
  await rescheduleNext();
}

async function pollDueReminders() {
  const base = await getBase();
  let due;
  try {
    const res = await fetchWithTimeout(`${base}/api/reminders/due`, { method: "POST" });
    if (!res.ok) return; // server down or not ours - skip silently
    const body = await res.json();
    due = body.reminders || [];
  } catch {
    return; // unreachable - reminder stays unclaimed and fires on a later poll
  }

  for (const reminder of due) {
    chrome.notifications.create(`reminder:${reminder.id}`, {
      type: "basic",
      iconUrl: "icon128.png",
      title: "Reminder",
      message: reminder.title,
      requireInteraction: true,
      buttons: [{ title: "Done" }, { title: "Snooze 10 min" }]
    });
  }
}

// Arm a one-shot alarm at the soonest future due time so the reminder fires on
// time instead of waiting for the next periodic poll.
async function rescheduleNext() {
  const base = await getBase();
  let open;
  try {
    const res = await fetchWithTimeout(`${base}/api/reminders?status=open`);
    if (!res.ok) return;
    open = await res.json();
  } catch {
    return;
  }
  const now = Date.now();
  const upcoming = open
    .filter((r) => r.completed_at === null && r.notified_at === null && r.due_at > now)
    .map((r) => r.due_at)
    .sort((a, b) => a - b);
  if (upcoming.length) {
    chrome.alarms.create(NEXT_ALARM, { when: upcoming[0] });
  } else {
    chrome.alarms.clear(NEXT_ALARM);
  }
}

chrome.notifications.onButtonClicked.addListener((notificationId, buttonIndex) => {
  if (!notificationId.startsWith("reminder:")) return;
  // Clear first for instant feedback; the server update is best-effort.
  chrome.notifications.clear(notificationId);
  handleNotificationAction(notificationId.slice("reminder:".length), buttonIndex);
});

// Clicking the notification body just dismisses it.
chrome.notifications.onClicked.addListener((notificationId) => {
  if (notificationId.startsWith("reminder:")) chrome.notifications.clear(notificationId);
});

async function handleNotificationAction(id, buttonIndex) {
  const base = await getBase();
  try {
    if (buttonIndex === 0) {
      await fetchWithTimeout(`${base}/api/reminders/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ completed: true })
      });
    } else {
      await fetchWithTimeout(`${base}/api/reminders/${id}/snooze`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ minutes: 10 })
      });
    }
  } catch {
    // Reminder may be deleted or the server may be down - nothing to do.
  }
  // A snooze changes the schedule; re-arm the precise alarm.
  await rescheduleNext();
}
