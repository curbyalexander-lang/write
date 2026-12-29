import '@fontsource-variable/instrument-sans';
import '@fontsource-variable/literata';
import './style.css';
import { button, createDrawer } from './drawer.js';
import { firebaseConfig } from './firebase-config.js';
import { dayKey, emptyDay, formatDuration, goalsMet } from './lib/days.js';
import { FocusClock } from './lib/focus-clock.js';
import { fileName, toWord } from './lib/export.js';
import { daysOfProject, nameOf, reorder, sortDaysIntoProjects } from './lib/projects.js';
import { Session } from './lib/session.js';
import { TypedWordCounter, countWords } from './lib/words.js';
import { renderProgress } from './progress.js';
import { createLocalStore } from './store/local.js';

const $ = (id) => document.getElementById(id);
const body = $('body');
const title = $('title');

const DEFAULTS = { goalMinutes: 30, goalWords: 500, idleMinutes: 2 };
const SAVE_AFTER_PAUSE = 1500;
const SAVE_AT_LEAST_EVERY = 10_000;
const FLUSH_PROGRESS_EVERY = 15_000;
// Firestore refuses documents over 1 MiB.
const LARGEST_BODY = 1_000_000;

let store;
let view = 'write';
let today = dayKey();
let days = {};
let daysLoaded = false;
let settings = {};
let documents = [];
let projects = [];

const clock = new FocusClock({ idleLimit: DEFAULTS.idleMinutes * 60_000 });
const typed = new TypedWordCounter();
const session = new Session(sessionStorage, 'focused-writing-session');
// Progress earned but not yet handed to the store.
let unsaved = { ms: 0, words: 0, longest: 0 };

// The open document.
const LAST_OPEN = 'focused-writing-last-open';
let current = null; // { id, isNew, projectId }; projectId places a document that is not saved yet
let previousText = '';
let dirty = false;
let knownRevisions = new Set();
let stopWatchingText = () => {};
let saveTimer = null;
let dirtySince = 0;

/* ---------- Saving ---------- */

let writesInFlight = 0;
let saveError = '';
let savedLabel = 'Saved';

function track(promise) {
  writesInFlight += 1;
  showSaveState();
  return promise
    .then(() => { saveError = ''; })
    .catch((error) => {
      console.error(error);
      saveError = 'Not saved. Copy your work and reload the page.';
      throw error;
    })
    .finally(() => {
      writesInFlight -= 1;
      showSaveState();
    });
}

function showSaveState() {
  const state = $('save-state');
  state.classList.toggle('failed', Boolean(saveError));
  if (saveError) state.textContent = saveError;
  else if (writesInFlight > 0 && !navigator.onLine) state.textContent = 'Offline. Saved on this device.';
  else if (dirty || writesInFlight > 0) state.textContent = 'Saving…';
  else state.textContent = current && !current.isNew ? savedLabel : '';
}

function saveDocument() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (!dirty || !current) return;
  if (new Blob([body.value]).size > LARGEST_BODY) {
    saveError = 'Too long to save. Move some of this into a new document.';
    showSaveState();
    return;
  }
  const { id, isNew } = current;
  const rev = crypto.randomUUID();
  knownRevisions.add(rev);
  dirty = false;
  current.isNew = false;
  localStorage.setItem(LAST_OPEN, id);
  track(
    store.saveDocument(id, {
      title: title.value.trim(),
      body: body.value,
      words: countWords(body.value),
      rev,
      isNew,
      fields: { projectId: current.projectId, position: Date.now() },
    }),
  ).catch(() => {
    if (current?.id === id) {
      dirty = true;
      current.isNew ||= isNew;
    }
  });
}

function markDirty() {
  const now = Date.now();
  if (!dirty) dirtySince = now;
  dirty = true;
  clearTimeout(saveTimer);
  const wait = Math.min(SAVE_AFTER_PAUSE, Math.max(0, dirtySince + SAVE_AT_LEAST_EVERY - now));
  saveTimer = setTimeout(saveDocument, wait);
  showSaveState();
}

function flushProgress() {
  const seconds = Math.floor(unsaved.ms / 1000);
  const { words, longest } = unsaved;
  if (!current || (seconds === 0 && words === 0)) return;
  unsaved = { ms: unsaved.ms - seconds * 1000, words: 0, longest: 0 };
  const saved = days[today] ?? {};
  const hasGoals = saved.goalMinutes !== undefined;
  track(
    store.addProgress(today, {
      seconds,
      words,
      longestStretch: Math.floor(longest / 1000),
      previousLongest: saved.longestStretch ?? 0,
      documentId: current.id,
      projectId: currentProject()?.id ?? null,
      // Writing without setting a goal first keeps the last one.
      goals: hasGoals || !daysLoaded ? {} : currentGoals(),
    }),
  ).catch(() => {
    unsaved.ms += seconds * 1000;
    unsaved.words += words;
    unsaved.longest = Math.max(unsaved.longest, longest);
  });
}

function saveEverything() {
  session.save();
  saveDocument();
  flushProgress();
}

/* ---------- Today ---------- */

function currentGoals() {
  const day = days[today] ?? {};
  return {
    goalMinutes: day.goalMinutes ?? settings.goalMinutes ?? DEFAULTS.goalMinutes,
    goalWords: day.goalWords ?? settings.goalWords ?? DEFAULTS.goalWords,
  };
}

function todayWithUnsaved() {
  const day = { ...emptyDay, ...days[today], ...currentGoals() };
  day.seconds += Math.floor(unsaved.ms / 1000);
  day.words += unsaved.words;
  day.longestStretch = Math.max(day.longestStretch, Math.floor(unsaved.longest / 1000));
  return day;
}

// Progress not yet stored always belongs to the open document, because it is
// stored before another one opens.
function daysWithUnsaved() {
  const day = todayWithUnsaved();
  if (current) {
    const part = day.documents?.[current.id] ?? {};
    day.documents = {
      ...day.documents,
      [current.id]: {
        seconds: (part.seconds ?? 0) + Math.floor(unsaved.ms / 1000),
        words: (part.words ?? 0) + unsaved.words,
        projectId: currentProject()?.id ?? null,
      },
    };
  }
  return { ...days, [today]: day };
}

function showProject() {
  const project = currentProject();
  if (!project) {
    setText($('project-name'), '');
    return;
  }
  const { seconds, words } = daysOfProject(sortDaysIntoProjects({ [today]: daysWithUnsaved()[today] }, documents), project.id)[today];
  setText($('project-name'), `${project.name}: ${formatDuration(seconds)}, ${words.toLocaleString()} ${words === 1 ? 'word' : 'words'} today`);
}

function setText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

function showGauge(gauge, amount, goal, text, goalText) {
  const done = goal > 0 ? Math.min(1, amount / goal) : 0;
  const track = gauge.querySelector('.track');
  track.style.setProperty('--done', done);
  track.setAttribute('aria-valuenow', Math.round(done * 100));
  setText(gauge.querySelector('strong'), text);
  setText(gauge.querySelector('p span'), goal === 0 ? 'no goal today' : amount >= goal ? `${goalText}, goal met` : goalText);
}

function clockTime(seconds) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = String(Math.floor(seconds % 60)).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}

const CLOCK_WORDS = {
  ready: () => 'Clock starts when you type',
  writing: () => `Unbroken for ${clockTime(clock.stretch / 1000)}`,
  paused: () => 'Clock paused. Keep typing to go on.',
  away: () => 'You left the page. Type to start a new stretch.',
};

function showToday() {
  showProject();
  const day = todayWithUnsaved();
  showGauge($('time-gauge'), day.seconds, day.goalMinutes * 60, clockTime(day.seconds), `of ${day.goalMinutes} min`);
  showGauge($('word-gauge'), day.words, day.goalWords, day.words.toLocaleString(), `of ${day.goalWords.toLocaleString()} words`);
  const state = CLOCK_WORDS[clock.state]();
  $('finish-session').disabled = !session.started;
  setText($('clock-state'), goalsMet(day) ? `Today’s goal met. ${state}` : state);
}

function askForGoal() {
  const goals = currentGoals();
  $('goal-minutes').value = goals.goalMinutes;
  $('goal-words').value = goals.goalWords;
  $('goal-form').hidden = false;
}

function setGoalFromForm() {
  const goals = { goalMinutes: $('goal-minutes').valueAsNumber, goalWords: $('goal-words').valueAsNumber };
  $('goal-form').hidden = true;
  days = { ...days, [today]: { ...emptyDay, ...days[today], ...goals } };
  track(store.saveGoals(today, goals)).catch(() => {});
  showToday();
}
$('goal-form').addEventListener('submit', (event) => {
  event.preventDefault();
  setGoalFromForm();
  body.focus();
});
$('change-goal').addEventListener('click', () => {
  if ($('goal-form').hidden) {
    askForGoal();
    $('goal-minutes').focus();
  } else {
    $('goal-form').hidden = true;
  }
});

function earn(ms) {
  if (ms === 0) return;
  unsaved.ms += ms;
  session.ms += ms;
  unsaved.longest = Math.max(unsaved.longest, clock.stretch);
}

const onPage = () => view === 'write' && document.visibilityState === 'visible' && document.hasFocus();

function tick() {
  earn(clock.tick(Date.now(), onPage()));
  if (dayKey() !== today) {
    flushProgress();
    today = dayKey();
    unsaved = { ms: 0, words: 0, longest: 0 };
    clock.startNewDay();
    askForGoal();
  }
  showToday();
}

/* ---------- Finishing a session ---------- */

$('finish-session').addEventListener('click', () => {
  tick();
  clock.finish();
  const { seconds, words } = session.finish();
  saveEverything();
  showToday();

  const day = todayWithUnsaved();
  $('session-time').textContent = clockTime(seconds);
  $('session-words').textContent = words.toLocaleString();
  const total = `Today so far: ${formatDuration(day.seconds)} and ${day.words.toLocaleString()} ${day.words === 1 ? 'word' : 'words'}.`;
  $('session-today').textContent = goalsMet(day) ? `${total} You met today’s goal.` : total;
  $('app').classList.remove('typing');
  $('session-dialog').showModal();
});
$('session-progress').addEventListener('click', () => {
  $('session-dialog').close();
  showView('progress');
});

/* ---------- The editor ---------- */

let countTimer = null;
function showDocumentWords() {
  clearTimeout(countTimer);
  countTimer = setTimeout(() => {
    const count = countWords(body.value);
    setText($('document-words'), `${count.toLocaleString()} ${count === 1 ? 'word' : 'words'} in this document`);
  }, 200);
}

body.addEventListener('input', (event) => {
  tick();
  const words = typed.edit(previousText, body.value, event.inputType ?? '');
  unsaved.words += words;
  session.keystroke(Date.now(), words);
  previousText = body.value;
  earn(clock.keystroke(Date.now()));
  $('app').classList.add('typing');
  // Starting to write accepts the goal on offer.
  if (daysLoaded && !$('goal-form').hidden && $('goal-form').checkValidity()) setGoalFromForm();
  markDirty();
  showDocumentWords();
  showToday();
});
title.addEventListener('input', markDirty);
title.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    body.focus();
  }
});
for (const type of ['pointermove', 'pointerdown']) {
  window.addEventListener(type, () => $('app').classList.remove('typing'), { passive: true });
}

function fillEditor(text) {
  body.value = text;
  previousText = text;
  typed.reset();
  showDocumentWords();
}

function openDocument(id, projectId = null) {
  tick();
  flushProgress();
  saveDocument();
  stopWatchingText();
  const meta = documents.find((item) => item.id === id);
  const isNew = !meta;
  current = { id, isNew, projectId };
  dirty = false;
  saveError = '';
  knownRevisions = new Set();
  title.value = meta?.title ?? '';
  fillEditor('');
  body.disabled = !isNew;
  showSaveState();
  showDocuments();
  if (isNew) {
    stopWatchingText = () => {};
    return;
  }
  localStorage.setItem(LAST_OPEN, id);
  let loaded = false;
  stopWatchingText = store.watchText(id, (text) => {
    if (current.id !== id || !text || (loaded && knownRevisions.has(text.rev))) return;
    if (dirty && loaded) keepOtherVersion(text);
    else {
      const caret = body.selectionStart;
      fillEditor(text.body);
      if (loaded) body.setSelectionRange(caret, caret);
      else {
        body.disabled = false;
        body.scrollTop = 0;
      }
    }
    knownRevisions.add(text.rev);
    loaded = true;
  });
}

// The same document changed elsewhere while there are edits here: keep both.
function keepOtherVersion(text) {
  const name = `${title.value.trim() || 'Untitled'} (from another device)`;
  track(
    store.saveDocument(crypto.randomUUID(), {
      title: name,
      body: text.body,
      words: countWords(text.body),
      rev: crypto.randomUUID(),
      isNew: true,
      fields: { projectId: currentProject()?.id ?? null, position: Date.now() },
    }),
  ).catch(() => {});
  notify(`This document was also edited somewhere else. That version is kept as “${name}”.`);
}

function newDocument(projectId = null) {
  openDocument(crypto.randomUUID(), projectId);
  closeDocuments();
  showView('write');
  title.focus();
}

/* ---------- Documents ---------- */

const change = (promise) => track(promise).catch(() => {});

function currentProject() {
  const item = documents.find((other) => other.id === current?.id);
  const id = item ? item.projectId : current?.projectId;
  return projects.find((project) => project.id === id);
}

const drawer = createDrawer({
  open(id) {
    if (id !== current?.id) openDocument(id);
    closeDocuments();
    showView('write');
    body.focus();
  },
  create: newDocument,
  move: (item, projectId) => change(store.updateDocuments({ [item.id]: { projectId, position: Date.now() } })),
  reorder(siblings, id, by) {
    const positions = reorder(siblings, id, by);
    if (!positions) return;
    change(store.updateDocuments(Object.fromEntries(Object.entries(positions).map(([key, position]) => [key, { position }]))));
  },
  trash: moveToTrash,
  restore: (item) => change(store.updateDocuments({ [item.id]: { trashed: false } })),
  deleteForever: (item) => change(store.deleteDocument(item.id)),
  renameProject: (project) => askForProject('Rename project', project),
  deleteProject: (project) => change(store.deleteProject(project.id)),
  exportProject: (project) => exportToWord(project.name, project.documents, project.name),
});

function showDocuments() {
  drawer.show({ documents, projects, currentId: current?.id });
  showProject();
}

function moveToTrash(item) {
  if (item.id === current?.id) {
    saveDocument();
    const next = documents
      .filter((other) => !other.trashed && other.id !== item.id)
      .sort((a, b) => b.updatedAt - a.updatedAt)[0];
    openDocument(next?.id ?? crypto.randomUUID());
  }
  change(store.updateDocuments({ [item.id]: { trashed: true } }));
  notify(`“${nameOf(item)}” moved to Trash.`, 'Undo', () => change(store.updateDocuments({ [item.id]: { trashed: false } })));
}

$('project-dialog').querySelector('.cancel').addEventListener('click', () => $('project-dialog').close());

let editedProject = null;
function askForProject(heading, project) {
  editedProject = project;
  $('project-dialog-title').textContent = heading;
  $('project-dialog-name').value = project?.name ?? '';
  $('project-dialog').showModal();
  $('project-dialog-name').select();
}
$('project-dialog').querySelector('form').addEventListener('submit', (event) => {
  const name = $('project-dialog-name').value.trim();
  if (!name) {
    event.preventDefault();
    return;
  }
  change(store.saveProject(editedProject?.id ?? crypto.randomUUID(), { name, ...(editedProject ? {} : { createdAt: Date.now() }) }));
});
$('new-project').addEventListener('click', () => askForProject('New project', null));

function openDocuments() {
  drawer.reset();
  $('documents').hidden = false;
  $('open-documents').setAttribute('aria-expanded', 'true');
  $('new-document').focus();
}
function closeDocuments() {
  if ($('documents').hidden) return;
  $('documents').hidden = true;
  $('open-documents').setAttribute('aria-expanded', 'false');
}
$('open-documents').addEventListener('click', openDocuments);
$('close-documents').addEventListener('click', () => {
  closeDocuments();
  $('open-documents').focus();
});
$('new-document').addEventListener('click', () => newDocument());
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !document.querySelector('dialog[open]') && !$('documents').hidden) {
    closeDocuments();
    $('open-documents').focus();
  }
});
document.addEventListener('pointerdown', (event) => {
  if (!event.target.closest('#documents, #open-documents, #notice, dialog')) closeDocuments();
});

/* ---------- Exporting ---------- */

// The open document comes from the editor, so the file has the latest words.
async function partOf(item) {
  if (item.id === current?.id && !body.disabled) return { title: title.value.trim() || 'Untitled', body: body.value };
  const text = await store.readText(item.id);
  if (!text) throw new Error(`No text for document ${item.id}`);
  return { title: nameOf(item), body: text.body };
}

// heading: a title for the whole file, or null when it holds a single document.
async function exportToWord(name, items, heading) {
  try {
    const parts = await Promise.all(items.map(partOf));
    const letterPaper = /-(US|CA|MX|PH)\b/i.test(navigator.language);
    const link = document.createElement('a');
    link.href = URL.createObjectURL(await toWord(heading, parts, { letterPaper }));
    link.download = fileName(name);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  } catch (error) {
    console.error(error);
    notify('Nothing was exported, because some of the writing could not be loaded. Check your connection and try again.');
  }
}
$('export-document').addEventListener('click', () => {
  exportToWord(title.value.trim() || 'Untitled', [{ id: current.id }], null);
});

$('idle-limit').addEventListener('change', (event) => {
  track(store.saveSettings({ idleMinutes: Number(event.target.value) })).catch(() => {});
});

/* ---------- Views ---------- */

function addToProject({ key, seconds, words }, project) {
  change(store.addToProject(key, project.id, { seconds, words }));
  notify(`Added to “${project.name}”.`, 'Undo', () => {
    change(store.addToProject(key, project.id, { seconds: -seconds, words: -words }));
  });
}

function showProjectFilter() {
  const filter = $('project-filter');
  const chosen = filter.value;
  const sorted = [...projects].sort((a, b) => a.name.localeCompare(b.name));
  filter.replaceChildren(new Option('All writing', ''), ...sorted.map(({ id, name }) => new Option(name, id)));
  filter.value = projects.some(({ id }) => id === chosen) ? chosen : '';
  filter.parentElement.hidden = projects.length === 0;
}

function drawProgress() {
  if (view !== 'progress') return;
  renderProgress({ days: daysWithUnsaved(), documents, projects, today, range: $('range').value, projectId: $('project-filter').value, addToProject });
}

function showView(next) {
  if (view === next) return;
  tick();
  view = next;
  tick();
  $('write').hidden = view !== 'write';
  $('progress').hidden = view !== 'progress';
  for (const name of ['write', 'progress']) {
    if (name === view) $(`show-${name}`).setAttribute('aria-current', 'page');
    else $(`show-${name}`).removeAttribute('aria-current');
  }
  $('app').classList.remove('typing');
  saveEverything();
  drawProgress();
}
$('show-write').addEventListener('click', () => {
  showView('write');
  body.focus();
});
$('show-progress').addEventListener('click', () => showView('progress'));
$('range').addEventListener('change', drawProgress);
$('project-filter').addEventListener('change', drawProgress);
new ResizeObserver(drawProgress).observe($('time-chart'));

$('full-screen').hidden = !document.fullscreenEnabled;
$('full-screen').addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen();
  body.focus();
});
document.addEventListener('fullscreenchange', () => {
  $('full-screen').textContent = document.fullscreenElement ? 'Exit full screen' : 'Full screen';
});

let noticeTimer = null;
function notify(text, action, onAction) {
  const notice = $('notice');
  clearTimeout(noticeTimer);
  notice.textContent = text;
  if (action) {
    notice.append(button(action, () => {
      notice.hidden = true;
      onAction();
    }));
  }
  notice.append(button('Dismiss', () => { notice.hidden = true; }));
  notice.hidden = false;
  if (action) noticeTimer = setTimeout(() => { notice.hidden = true; }, 10_000);
}

/* ---------- Starting up ---------- */

function start(nextStore) {
  store = nextStore;
  $('welcome').hidden = true;
  $('app').hidden = false;

  store.watchSettings((next) => {
    settings = next;
    const idleMinutes = settings.idleMinutes ?? DEFAULTS.idleMinutes;
    clock.idleLimit = idleMinutes * 60_000;
    $('idle-limit').value = idleMinutes;
    // Fills in the last goal, unless one is already being typed.
    if (!$('goal-form').hidden && !$('goal-form').contains(document.activeElement)) askForGoal();
    showToday();
  });
  store.watchDays((next) => {
    days = next;
    if (!daysLoaded) {
      daysLoaded = true;
      if (days[today]?.goalMinutes === undefined) askForGoal();
    } else if (days[today]?.goalMinutes !== undefined && !$('goal-form').contains(document.activeElement)) {
      $('goal-form').hidden = true;
    }
    showToday();
    drawProgress();
  });
  store.watchProjects((next) => {
    projects = next;
    showProjectFilter();
    showDocuments();
    drawProgress();
  });
  store.watchDocuments((next) => {
    documents = next;
    const untouched = !current || (current.isNew && !dirty && !body.value && !title.value);
    if (untouched && document.activeElement !== title) {
      const live = documents.filter((item) => !item.trashed).sort((a, b) => b.updatedAt - a.updatedAt);
      const last = live.find((item) => item.id === localStorage.getItem(LAST_OPEN));
      const id = (last ?? live[0])?.id;
      if (id) openDocument(id);
      else if (!current) openDocument(crypto.randomUUID());
    } else if (current && !dirty && document.activeElement !== title) {
      const meta = documents.find((item) => item.id === current.id);
      if (meta) title.value = meta.title;
    }
    showDocuments();
    showSaveState();
    drawProgress();
  });

  setInterval(tick, 1000);
  setInterval(flushProgress, FLUSH_PROGRESS_EVERY);
  const leaving = () => {
    tick();
    saveEverything();
  };
  window.addEventListener('blur', leaving);
  window.addEventListener('focus', tick);
  window.addEventListener('pagehide', leaving);
  document.addEventListener('visibilitychange', leaving);
  window.addEventListener('online', showSaveState);
  window.addEventListener('offline', showSaveState);
  window.addEventListener('beforeunload', (event) => {
    saveEverything();
    if (saveError) event.preventDefault();
  });
}

const SIGN_IN_ERRORS = {
  'auth/popup-blocked': 'Your browser blocked the Google window. Allow pop-ups for this page and try again.',
  'auth/unauthorized-domain': 'This address is not on the list of authorized domains in Firebase. Add it under Authentication, Settings.',
  'auth/operation-not-allowed': 'Google sign-in is not turned on in Firebase yet. Turn it on under Authentication, Sign-in method.',
  'auth/network-request-failed': 'Google could not be reached. Check your connection and try again.',
};

async function begin() {
  const emulators = import.meta.env.VITE_USE_EMULATORS === 'true';
  const config = emulators ? { apiKey: 'demo', projectId: 'demo-write', authDomain: 'localhost' } : firebaseConfig;
  if (!config.apiKey || import.meta.env.VITE_LOCAL_ONLY === 'true') {
    savedLabel = 'Saved in this browser only';
    start(createLocalStore());
    return;
  }

  const { connectFirebase } = await import('./store/firebase.js');
  const firebase = connectFirebase(config, { emulators });
  let started = false;
  firebase.onUser((user) => {
    if (user && !started) {
      started = true;
      $('sign-out').hidden = false;
      start(
        firebase.storeFor(user.uid, (error) => {
          console.error(error);
          if (error.code === 'permission-denied' && !signingOut) {
            notify('Firebase refused access to your writing. Check that firestore.rules has been published.');
          }
        }),
      );
    } else if (!user && started && !signingOut) {
      // Signed out in another tab.
      window.location.reload();
    } else if (!user) {
      $('welcome').hidden = started;
    }
  });
  $('sign-in').addEventListener('click', () => {
    $('sign-in-error').textContent = '';
    firebase.signIn().catch((error) => {
      if (['auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes(error.code)) return;
      console.error(error);
      $('sign-in-error').textContent = SIGN_IN_ERRORS[error.code] ?? `Sign-in failed (${error.code}). Try again.`;
    });
  });
  let signingOut = false;
  $('sign-out').addEventListener('click', async () => {
    saveEverything();
    signingOut = true;
    if (await firebase.signOut()) window.location.reload();
    else {
      signingOut = false;
      notify('Some writing has not reached the server yet, so you are still signed in. Try again when you are back online.');
    }
  });
}

begin();
