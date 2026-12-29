// The progress view: totals, charts and the table behind them.
import { drawColumns } from './charts.js';
import { currentStreak, dailySeries, dateOf, formatDuration, goalsMet, monthlySeries } from './lib/days.js';
import { daysOfProject, sortDaysIntoProjects, totalsByProject, untrackedDays } from './lib/projects.js';

const $ = (id) => document.getElementById(id);
const shortDay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const longDay = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const shortMonth = new Intl.DateTimeFormat(undefined, { month: 'short' });
const longMonth = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });
const plural = (count, noun) => `${count.toLocaleString()} ${noun}${count === 1 ? '' : 's'}`;

function tile(name, value, note) {
  const wrap = document.createElement('div');
  const term = document.createElement('dt');
  const detail = document.createElement('dd');
  term.textContent = name;
  detail.textContent = value;
  if (note) {
    const small = document.createElement('small');
    small.textContent = note;
    detail.append(small);
  }
  wrap.append(term, detail);
  return wrap;
}

// Each project's row carries a bar, so the projects can be compared at a glance.
function fillProjectTable(rows) {
  const most = { seconds: Math.max(1, ...rows.map((row) => row.seconds)), words: Math.max(1, ...rows.map((row) => row.words)) };
  fillTable('project-table', ['Project', 'Time', 'Words'], rows.map((row) => [row.name, formatDuration(row.seconds), row.words.toLocaleString()]));
  [...$('project-table').tBodies[0].rows].forEach((line, index) => {
    for (const [cell, field, color] of [[1, 'seconds', 'var(--time)'], [2, 'words', 'var(--words)']]) {
      const bar = document.createElement('span');
      bar.className = 'share';
      bar.style.width = `${(rows[index][field] / most[field]) * 100}%`;
      bar.style.background = color;
      line.cells[cell].append(bar);
    }
  });
}

function showUntracked(untracked, projects, addToProject) {
  $('untracked').hidden = untracked.length === 0;
  const focused = document.activeElement?.dataset.day;
  $('untracked-list').replaceChildren(
    ...untracked.map((day) => {
      const row = document.createElement('li');
      const text = `${longDay.format(dateOf(day.key))}: ${formatDuration(day.seconds)}, ${plural(day.words, 'word')}`;
      const select = document.createElement('select');
      select.dataset.day = day.key;
      select.setAttribute('aria-label', `Project for ${text}`);
      select.append(new Option('Add to project…', ''), ...projects.map(({ id, name }) => new Option(name, id)));
      select.addEventListener('change', () => addToProject(day, projects.find(({ id }) => id === select.value)));
      const label = document.createElement('span');
      label.textContent = text;
      row.append(label, select);
      return row;
    }),
  );
  if (focused) $('untracked-list').querySelector(`[data-day="${focused}"]`)?.focus();
}

function fillTable(id, headings, rows) {
  const head = document.createElement('thead');
  const body = document.createElement('tbody');
  const headRow = head.insertRow();
  for (const heading of headings) {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.textContent = heading;
    headRow.append(cell);
  }
  for (const row of rows) {
    const line = body.insertRow();
    for (const value of row) line.insertCell().textContent = value;
  }
  $(id).replaceChildren(head, body);
}

// projectId: '' for all writing. Goals, streaks and stretches are about the
// whole day, so they are left out when one project is chosen.
export function renderProgress({ days: storedDays, documents, projects, today, range, projectId, addToProject }) {
  const allDays = sortDaysIntoProjects(storedDays, documents);
  const days = projectId ? daysOfProject(allDays, projectId) : allDays;
  const yearly = range === 'year';
  const series = yearly ? monthlySeries(days, today) : dailySeries(days, today, Number(range));
  const sum = (field) => series.reduce((total, item) => total + item[field], 0);
  const from = yearly ? `${series[0].key}-01` : series[0].key;
  const time = tile('Time writing', formatDuration(sum('seconds')));
  const words = tile('Words typed', sum('words').toLocaleString());

  if (projectId) {
    const written = Object.entries(days).filter(([key, day]) => key >= from && key <= today && (day.words > 0 || day.seconds >= 60));
    $('tiles').replaceChildren(time, words, tile('Days worked on', plural(written.length, 'day')));
  } else {
    const metDays = yearly ? sum('daysMet') : series.filter(goalsMet).length;
    const best = Math.max(...series.map((item) => item.longestStretch));
    $('tiles').replaceChildren(
      tile('Current streak', plural(currentStreak(days, today), 'day'), 'goals met in a row'),
      tile('Goals met', plural(metDays, 'day'), yearly ? 'in 12 months' : `of the last ${range}`),
      time,
      words,
      tile('Longest stretch', formatDuration(best), 'without leaving the page'),
    );
  }

  $('by-project').hidden = Boolean(projectId) || projects.length === 0;
  if (!projectId) {
    fillProjectTable(totalsByProject(days, projects, from, today));
    showUntracked(untrackedDays(storedDays), projects, addToProject);
  }

  const nameOf = (item) => (yearly ? longMonth.format(dateOf(`${item.key}-01`)) : longDay.format(dateOf(item.key)));
  const labelOf = (item) => (yearly ? shortMonth.format(dateOf(`${item.key}-01`)) : shortDay.format(dateOf(item.key)));
  const hasGoals = !yearly && series.some((item) => item.goalMinutes || item.goalWords);
  const suffix = `${yearly ? 'per month' : 'per day'}${hasGoals ? ' (dashed line: your goal)' : ''}`;
  $('time-chart-title').textContent = `Minutes written ${suffix}`;
  $('word-chart-title').textContent = `Words typed ${suffix}`;

  drawColumns(
    $('time-chart'),
    series.map((item) => ({
      label: labelOf(item),
      value: item.seconds / 60,
      goal: item.goalMinutes,
      detail: `${nameOf(item)}\n${formatDuration(item.seconds)}${item.goalMinutes ? ` of ${item.goalMinutes} min` : ''}`,
    })),
    { color: 'var(--time)', label: `Minutes written ${suffix}. The numbers are in the table below.` },
  );
  drawColumns(
    $('word-chart'),
    series.map((item) => ({
      label: labelOf(item),
      value: item.words,
      goal: item.goalWords,
      detail: `${nameOf(item)}\n${item.words.toLocaleString()}${item.goalWords ? ` of ${item.goalWords.toLocaleString()}` : ''} words`,
    })),
    { color: 'var(--words)', label: `Words typed ${suffix}. The numbers are in the table below.` },
  );

  const newestFirst = [...series].reverse();
  if (projectId) {
    fillTable(
      'table',
      [yearly ? 'Month' : 'Day', 'Time', 'Words'],
      newestFirst.map((item) => [nameOf(item), formatDuration(item.seconds), item.words.toLocaleString()]),
    );
  } else if (yearly) {
    fillTable(
      'table',
      ['Month', 'Time', 'Words', 'Longest stretch', 'Days goals met'],
      newestFirst.map((item) => [nameOf(item), formatDuration(item.seconds), item.words.toLocaleString(), formatDuration(item.longestStretch), item.daysMet]),
    );
  } else {
    fillTable(
      'table',
      ['Day', 'Time', 'Time goal', 'Words', 'Word goal', 'Longest stretch', 'Goals met'],
      newestFirst.map((item) => [
        nameOf(item),
        formatDuration(item.seconds),
        item.goalMinutes ? `${item.goalMinutes} min` : 'None',
        item.words.toLocaleString(),
        item.goalWords ? item.goalWords.toLocaleString() : 'None',
        formatDuration(item.longestStretch),
        goalsMet(item) ? 'Yes' : 'No',
      ]),
    );
  }
}
