'use strict';

import { connectWorkoutStore } from './workout-store.js';

const exercises = {
  chest: ['Chest press', 'Chest · front shoulders · triceps', 40, [35, 40, 40]],
  row: ['Seated row', 'Upper back · lats · biceps', 35, [35, 35, 35]],
  shoulder: ['Shoulder press', 'Shoulders · triceps', 20, [15, 20, 20]],
  pec: ['Pec deck', 'Chest'],
  hamstring: ['Hamstring curl', 'Hamstrings', 20],
  cable: ['Cable biceps curl', 'Biceps · forearms', 15],
  pushdown: ['Triceps pushdown', 'Triceps', 15],
  hip: ['Hip abductor', 'Outer glutes · hip abductors'],
  lat: ['Lat pulldown', 'Lats · upper back · biceps', 40, [35, 40, 40]],
  reverse: ['Reverse pec deck', 'Rear shoulders · upper back'],
  lateral: ['Lateral raise', 'Side shoulders'],
  biceps: ['Biceps machine', 'Biceps', 10, [10, 10, 10]],
  rope: ['Triceps rope pushdown', 'Triceps', 15, [12.5, 15, 15]],
  calf: ['Standing calf raise', 'Calves', 20]
};
const workouts = {
  A: ['chest', 'row', 'shoulder', 'pec', 'hamstring', 'cable', 'pushdown', 'hip', 'calf'],
  B: ['lat', 'chest', 'reverse', 'lateral', 'hip', 'biceps', 'rope', 'calf'],
  C: ['chest', 'row', 'shoulder', 'hamstring', 'lat', 'hip', 'biceps', 'rope', 'calf']
};
const byId = id => document.getElementById(id);
const defaultReps = id => id === 'calf' ? 10 : 7;
const weightStep = 2.5;
const sessionDate = byId('session-date');
const dateText = new Intl.DateTimeFormat(undefined, {month:'short', day:'numeric', timeZone:'UTC'});
const weekday = new Intl.DateTimeFormat(undefined, {weekday:'short', timeZone:'UTC'});
const fullDate = new Intl.DateTimeFormat(undefined, {year:'numeric', month:'short', day:'numeric', timeZone:'UTC'});
const toDate = value => new Date(value + 'T00:00:00Z');
const dateKey = date => date.toISOString().slice(0, 10);
function localToday() {
  const now = new Date();
  return dateKey(new Date(now.getTime() - now.getTimezoneOffset() * 60000));
}

let today = localToday();
const addDays = (value, days) => dateKey(new Date(toDate(value).getTime() + days * 86400000));
const monday = value => addDays(value, -((toDate(value).getUTCDay() + 6) % 7));

let data = {sessions: {}};
let selected = 'A';
let week = monday(today);
let selectedDay = '';
let noticeTimer;
const drafts = new Map();
let draftStorageKey;
let saveError = '';

function storeDrafts() {
  try {
    localStorage.setItem(draftStorageKey, JSON.stringify(
      [...drafts].map(([key, fields]) => [key, [...fields]])
    ));
  } catch {
    // The current page still retains drafts if browser storage is unavailable.
  }
}
function notify(message, isError = false) {
  const status = byId('status');
  status.textContent = message;
  status.className = isError ? 'notice error-message' : 'notice';
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => {
    status.textContent = '';
    status.className = '';
  }, 4200);
}
function setSyncStatus(message, isError = false) {
  const status = byId('sync-status');
  status.textContent = message;
  status.classList.toggle('error-message', isError);
}

let store;
let savingWorkout = false;

async function persist(key, session) {
  if (savingWorkout) return false;
  savingWorkout = true;
  byId('journal-controls').inert = true;
  saveError = '';
  setSyncStatus('Saving workout…');
  try {
    const saved = await store.save(key, session);
    if (!saved) {
      notify('This workout changed on another device. Review it and try again.', true);
      refreshVisibleJournal(new Set([key]));
    }
    return saved;
  } catch (error) {
    const messages = {
      'permission-denied': 'Firestore declined the save. Check that you’re signed in to the journal’s Google account.',
      'unauthenticated': 'Your sign-in expired. Sign in again and retry the save.',
      'unavailable': 'Firestore is temporarily unreachable. Reconnect and retry the save.',
      'deadline-exceeded': 'The save timed out. Check your connection and try again.'
    };
    saveError = messages[error?.code] ?? 'Could not save the workout. Try again.';
    setSyncStatus(saveError, true);
    return false;
  } finally {
    savingWorkout = false;
    byId('journal-controls').inert = false;
    if (byId('sync-status').textContent === 'Saving workout…') setSyncStatus('');
  }
}

function refreshVisibleJournal(changed) {
  if (!byId('home').hidden) renderHome();
  if (!byId('weekly').hidden) renderWeek();
  if (!byId('workout').hidden && changed.has(activeKey)) {
    if (isInProgress(data.sessions[activeKey])) renderWorkout();
    else show('home');
  }
}

export async function startJournal(app, uid) {
  draftStorageKey = `rep-journal-drafts-v1:${uid}`;
  try {
    const savedDrafts = JSON.parse(localStorage.getItem(draftStorageKey)) ?? [];
    for (const [key, fields] of savedDrafts) {
      if (!Array.isArray(fields)) continue;
      const weights = fields.filter(([name, value]) => typeof name === 'string'
        && typeof value === 'string' && (value === '' || /^\d+(?:\.\d+)?$/.test(value)));
      if (weights.length) drafts.set(key, new Map(weights));
    }
  } catch {
    // A missing or unreadable backup does not prevent opening the journal.
  }
  store = await connectWorkoutStore(app, uid, (sessions, changed) => {
    data = {sessions};
    if (!savingWorkout) refreshVisibleJournal(changed);
  }, message => {
    if (message || !savingWorkout) setSyncStatus(saveError || message, Boolean(saveError || message));
  });
  show('home');
  return store.stop;
}

const isInProgress = session => Boolean(session?.startedAt && !session.finishedAt);
let workoutDate = today;
let activeKey = selected + workoutDate;
let renderedWorkoutKey;

function renderWorkout() {
  const ids = workouts[selected];
  const openExercises = new Set(renderedWorkoutKey === activeKey
    ? Array.from(byId('exercises').querySelectorAll('details[open]'), exercise => exercise.dataset.exercise)
    : []);
  renderedWorkoutKey = activeKey;
  byId('workout-name').textContent = 'Workout ' + selected;
  sessionDate.dateTime = workoutDate;
  sessionDate.textContent = fullDate.format(toDate(workoutDate));
  const existing = data.sessions[activeKey];
  const draft = drafts.get(activeKey);
  const sessionsByRecency = Object.values(data.sessions).reverse()
    .sort((a, b) => b.date.localeCompare(a.date) || (b.savedAt ?? 0) - (a.savedAt ?? 0));
  byId('exercises').innerHTML = ids.map(id => {
    const [name, muscles, reference, latest] = exercises[id];
    const latestSession = sessionsByRecency.find(session => session.sets[id]?.some(Boolean));
    const latestSets = latestSession?.sets[id];
    const latestWeights = latestSets?.filter(Boolean).map(set => set.kg);
    const maximum = latestWeights ? Math.max(...latestWeights) : reference;
    const maximumNote = maximum === undefined ? '' : latestWeights
      ? `Latest session max · ${maximum} kg`
      : `Max ${maximum} kg`;
    const previous = sessionsByRecency.find(session =>
      session.date < workoutDate && session.sets[id]?.some(Boolean)
    );
    const previousSets = previous?.sets[id];
    const fallback = selected !== 'C' && latest ? latest : [reference, reference, reference];
    const suggestion = previousSets ? previousSets.map(set => set?.kg) : fallback;
    const setFields = suggestion.map((weight, index) => {
      const savedWeight = existing?.sets[id]?.[index]?.kg;
      const lastSessionForSet = sessionsByRecency.find(session => session.sets[id]?.[index]);
      const lastWeight = lastSessionForSet?.sets[id][index].kg ?? latest?.[index];
      const fieldName = `${id}-${index}-kg`;
      const currentWeight = draft?.get(fieldName) ?? savedWeight ?? '';
      return `<div class="set weight-picker" role="group" aria-label="${name}, set ${index + 1}">
        <span>Set ${index + 1}</span>
        <small class="last-weight">Last ${lastWeight === undefined ? '—' : lastWeight + ' kg'}</small>
        <input type="hidden" name="${fieldName}" value="${currentWeight}" data-suggested="${weight ?? ''}" data-saved="${savedWeight !== undefined}">
        <button type="button" data-weight="increase" aria-label="Increase ${name} set ${index + 1} weight by ${weightStep} kg">+</button>
        <button type="button" class="weight-value" data-weight="toggle" aria-pressed="false"></button>
        <button type="button" data-weight="decrease" aria-label="Decrease ${name} set ${index + 1} weight by ${weightStep} kg">−</button>
      </div>`;
    }).join('');
    const savedSets = existing?.sets[id]?.filter(Boolean) ?? [];
    const reps = [...new Set(savedSets.map(set => set.reps))];
    const repsLabel = (reps.length ? reps.join(' / ') : defaultReps(id)) + ' reps';
    return `<details class="exercise${savedSets.length ? ' exercise-saved' : ''}" data-exercise="${id}"${openExercises.has(id) ? ' open' : ''}>
      <summary><span><strong>${name}</strong><span class="exercise-muscles">${muscles}${maximumNote ? ` <span class="exercise-max">· ${maximumNote}</span>` : ''} <span class="exercise-reps">· ${repsLabel}</span></span></span><span class="exercise-icon" aria-hidden="true"></span></summary>
      <div class="exercise-body">
        <div class="sets">${setFields}</div>
        <div class="exercise-actions"><button type="button" class="exercise-save" data-save-exercise="${id}" aria-label="Save ${name}">Save</button></div>
      </div>
    </details>`;
  }).join('');
  byId('exercises').querySelectorAll('.weight-picker').forEach(renderWeight);
  byId('workout-entry').hidden = !isInProgress(existing);
}
function renderWeight(picker) {
  const field = picker.querySelector('input');
  const toggle = picker.querySelector('.weight-value');
  const logged = field.value !== '';
  const shown = field.value || field.dataset.suggested;
  toggle.disabled = field.dataset.saved === 'true';
  toggle.setAttribute('aria-pressed', String(logged));
  toggle.setAttribute('aria-label', toggle.disabled ? `Saved weight ${shown} kilograms` : shown === '' ? 'Log zero kilograms' :
    `${logged ? 'Clear' : 'Log'} ${shown} kilograms`);
  toggle.innerHTML = `<strong>${shown === '' ? '—' : shown + ' kg'}</strong><small>${logged ? 'Logged' : shown === '' ? 'Log 0 kg' : 'Tap to log'}</small>`;
  picker.querySelector('[data-weight="decrease"]').disabled = Number(shown) === 0;
}
byId('exercises').addEventListener('click', event => {
  const saveButton = event.target.closest('[data-save-exercise]');
  if (saveButton) {
    saveExercise(saveButton.dataset.saveExercise);
    return;
  }
  if (!isInProgress(data.sessions[activeKey])) return;
  const button = event.target.closest('[data-weight]');
  if (!button) return;
  const picker = button.closest('.weight-picker');
  const field = picker.querySelector('input');
  const shown = Number(field.value || field.dataset.suggested);
  const action = button.dataset.weight;
  if (action === 'toggle') {
    field.value = field.value === '' ? String(shown) : '';
  } else {
    const adjustment = action === 'increase' ? weightStep : -weightStep;
    field.value = String(Math.max(0, Math.round((shown + adjustment) * 1e9) / 1e9));
  }
  renderWeight(picker);
  if (!drafts.has(activeKey)) drafts.set(activeKey, new Map());
  drafts.get(activeKey).set(field.name, field.value);
  storeDrafts();
});
function openWorkout(letter, date) {
  selected = letter;
  workoutDate = date;
  activeKey = selected + date;
  renderWorkout();
}
function renderHome() {
  const currentDate = localToday();
  const ongoing = Object.values(data.sessions).filter(isInProgress)
    .sort((a, b) => b.startedAt - a.startedAt);
  byId('choices').innerHTML = Object.keys(workouts).sort().map(letter => {
    const resume = ongoing.find(session => session.letter === letter);
    const date = resume?.date ?? currentDate;
    const description = letter === 'C' ? 'Full body' : 'Regular session';
    const action = resume ? 'Continue' : data.sessions[letter + date] ? 'Completed' : 'Start';
    return `<button type="button" data-workout="${letter}" data-date="${date}"><strong>Workout ${letter}</strong><small>${description}</small><span>${action}</span></button>`;
  }).join('');
}
byId('choices').addEventListener('click', async event => {
  const button = event.target.closest('[data-workout]');
  if (!button) return;
  const {workout, date} = button.dataset;
  const workoutDay = isInProgress(data.sessions[workout + date]) ? date : localToday();
  const key = workout + workoutDay;
  if (data.sessions[key] && !isInProgress(data.sessions[key])) {
    week = monday(workoutDay);
    selectedDay = '';
    show('weekly', key);
    byId('history').querySelector('details[open] summary')?.focus();
    return;
  }
  if (!data.sessions[key]) {
    const session = {letter: workout, date: workoutDay, sets: {}, startedAt: Date.now()};
    if (!await persist(key, session)) return;
    notify('Workout ' + workout + ' started.');
  }
  openWorkout(workout, workoutDay);
  show('workout');
  byId('workout-name').focus();
});

function readExercise(id, session) {
  return Array.from({length: 3}, (_, index) => {
    const weight = byId('log').elements.namedItem(`${id}-${index}-kg`).value;
    if (weight === '') return null;
    const kg = Number(weight);
    const stored = session.sets[id]?.[index];
    return {kg, reps: stored?.kg === kg ? stored.reps : defaultReps(id)};
  });
}
async function saveExercise(id) {
  const session = data.sessions[activeKey];
  if (!isInProgress(session)) return;
  const entries = readExercise(id, session);
  const sets = {...session.sets};
  if (entries.some(Boolean)) sets[id] = entries;
  else if (sets[id]) delete sets[id];
  else {
    notify('Pick a weight for at least one set.', true);
    return;
  }
  if (await persist(activeKey, {...session, sets, savedAt: Date.now()})) {
    const draft = drafts.get(activeKey);
    for (let index = 0; index < 3; index++) draft?.delete(`${id}-${index}-kg`);
    if (draft?.size === 0) drafts.delete(activeKey);
    storeDrafts();
    renderWorkout();
    byId('exercises').querySelector(`[data-save-exercise="${id}"]`).focus();
    notify(exercises[id][0] + ' saved.');
  }
}

byId('log').addEventListener('submit', async event => {
  event.preventDefault();
  const session = data.sessions[activeKey];
  if (!isInProgress(session)) return;
  const sets = {};
  for (const id of workouts[selected]) {
    const entries = readExercise(id, session);
    if (entries.some(Boolean)) sets[id] = entries;
  }
  let finished = null;
  if (Object.keys(sets).length) {
    const now = Date.now();
    finished = {...session, sets, savedAt: now, finishedAt: now};
  } else if (Object.keys(session.sets).length) {
    notify('Pick a weight for at least one set, or delete the workout from weekly history.', true);
    return;
  }
  if (await persist(activeKey, finished)) {
    drafts.delete(activeKey);
    storeDrafts();
    week = monday(session.date);
    selectedDay = '';
    renderWorkout();
    show('weekly');
    byId('week-label').focus();
    notify(`Workout ${selected} finished.`);
  }
});

function renderWeek(openKey) {
  const end = addDays(week, 6);
  byId('week-label').textContent = dateText.format(toDate(week)) + ' – ' + fullDate.format(toDate(end));
  const sessions = Object.entries(data.sessions)
    .filter(([,session]) => session.date >= week && session.date <= end && (!isInProgress(session) || Object.keys(session.sets).length))
    .sort(([, a], [, b]) => a.date.localeCompare(b.date) || a.letter.localeCompare(b.letter));
  byId('week-calendar').innerHTML = Array.from({length: 7}, (_, offset) => {
    const day = addDays(week, offset);
    const letters = sessions.filter(([, session]) => session.date === day && Object.keys(session.sets).length).map(([, session]) => session.letter);
    const label = letters.length ? letters.map(letter => 'Workout ' + letter).join(', ') : 'Rest day or no log';
    return `<button type="button" data-day="${day}" aria-pressed="${day === selectedDay}" class="calendar-day${letters.length ? ' trained' : ''}" aria-label="${fullDate.format(toDate(day))}, ${label}"${day === today ? ' aria-current="date"' : ''}>
      <span>${weekday.format(toDate(day))}</span><strong>${toDate(day).getUTCDate()}</strong>
      <span class="day-workouts">${letters.join(' · ') || '—'}</span></button>`;
  }).join('');
  const count = session => Object.values(session.sets).flat().filter(Boolean).length;
  byId('session-count').textContent = sessions.length;
  byId('set-count').textContent = sessions.reduce((total, [,session]) => total + count(session), 0);
  const visibleSessions = selectedDay ? sessions.filter(([,session]) => session.date === selectedDay) : sessions;
  byId('history-title').textContent = selectedDay ? 'Sessions on ' + dateText.format(toDate(selectedDay)) : 'Session history';
  byId('all-week').hidden = !selectedDay;
  byId('history').innerHTML = visibleSessions.length ? visibleSessions.map(([key, session]) =>
    `<details class="history-card"${key === openKey ? ' open' : ''}><summary>Workout ${session.letter} · ${dateText.format(toDate(session.date))} · ${count(session)} sets${isInProgress(session) ? ' · In progress' : ''}</summary>
    ${Object.entries(session.sets).map(([id, sets]) =>
      `<p><strong>${exercises[id][0]}</strong><br>${sets.map((set, index) => set ? `Set ${index + 1}: ${set.kg} kg × ${set.reps}` : '').filter(Boolean).join(' · ')}</p>`
    ).join('')}${isInProgress(session) ? `<button type="button" data-resume="${key}">Resume workout</button> ` : ''}<button type="button" class="delete-action" data-delete="${key}">Delete workout</button></details>`
  ).join('') : `<p class="empty">No workouts logged ${selectedDay ? 'on this day' : 'this week'}.</p>`;
}
function show(view, openKey) {
  for (const button of document.querySelectorAll('[data-view]')) {
    button.setAttribute('aria-pressed', String(button.dataset.view === view));
  }
  byId('home').hidden = view !== 'home';
  byId('workout').hidden = view !== 'workout';
  byId('weekly').hidden = view !== 'weekly';
  if (view === 'weekly') renderWeek(openKey);
  if (view === 'home') renderHome();
}
byId('brand-home').addEventListener('click', event => {
  event.preventDefault();
  if (savingWorkout) return;
  show('home');
  byId('home-title').focus();
});
for (const button of document.querySelectorAll('[data-view]')) {
  button.addEventListener('click', () => show(button.dataset.view));
}
function changeWeek(offset) {
  week = addDays(week, offset);
  selectedDay = '';
  renderWeek();
}
byId('prev').addEventListener('click', () => changeWeek(-7));
byId('next').addEventListener('click', () => changeWeek(7));
byId('week-calendar').addEventListener('click', event => {
  const button = event.target.closest('[data-day]');
  if (!button) return;
  const {day} = button.dataset;
  selectedDay = day;
  renderWeek();
  byId('week-calendar').querySelector(`[data-day="${day}"]`).focus();
});
byId('all-week').addEventListener('click', () => {
  const day = selectedDay;
  selectedDay = '';
  renderWeek();
  byId('week-calendar').querySelector(`[data-day="${day}"]`)?.focus();
});
const deleteDialog = byId('delete-dialog');
let pendingDelete;
let deleteTrigger;
function askToDelete(title, message, action) {
  pendingDelete = action;
  deleteTrigger = document.activeElement;
  byId('delete-title').textContent = title;
  byId('delete-message').textContent = message;
  if (typeof deleteDialog.showModal === 'function') deleteDialog.showModal();
  else deleteDialog.open = true;
  byId('cancel-delete').focus();
}
function closeDeleteDialog() {
  pendingDelete = undefined;
  if (typeof deleteDialog.close === 'function') deleteDialog.close();
  else deleteDialog.open = false;
  deleteTrigger?.focus();
  deleteTrigger = undefined;
}
byId('cancel-delete').addEventListener('click', closeDeleteDialog);
deleteDialog.addEventListener('cancel', event => {
  event.preventDefault();
  closeDeleteDialog();
});
byId('confirm-delete').addEventListener('click', () => {
  const action = pendingDelete;
  closeDeleteDialog();
  action?.();
});

async function deleteWorkout(key) {
  if (!data.sessions[key]) return false;
  if (!await persist(key, null)) return false;
  drafts.delete(key);
  storeDrafts();
  renderWorkout();
  notify('Workout deleted.');
  return true;
}
byId('delete-workout').addEventListener('click', () => {
  const key = activeKey;
  askToDelete('Delete workout?', 'This removes the workout and all its saved sets.', async () => {
    if (await deleteWorkout(key)) {
      show('home');
      byId('home-title').focus();
    }
  });
});

byId('history').addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  const {resume, delete: remove} = button.dataset;
  if (resume) {
    const session = data.sessions[resume];
    openWorkout(session.letter, session.date);
    show('workout');
    byId('workout-name').focus();
  } else if (remove) {
    askToDelete('Delete workout?', 'This removes the workout and all its saved sets.', async () => {
      if (await deleteWorkout(remove)) {
        renderWeek();
        byId('week-label').focus();
      }
    });

  }
});
function refreshToday() {
  const currentDate = localToday();
  if (currentDate === today) return;
  const wasCurrentWeek = week === monday(today);
  today = currentDate;
  if (wasCurrentWeek && !selectedDay) week = monday(today);
  if (!byId('weekly').hidden) renderWeek();
  if (!byId('home').hidden) renderHome();
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refreshToday();
});
window.addEventListener('focus', refreshToday);
setInterval(refreshToday, 30000);
