import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import { currentStreak, dailySeries, dayKey, formatDuration, goalsMet, monthlySeries, shiftDay } from '../../src/lib/days.js';
import { FocusClock } from '../../src/lib/focus-clock.js';
import { fileName, toWord } from '../../src/lib/export.js';
import { daysOfProject, groupDocuments, reorder, sortDaysIntoProjects, totalsByProject, untrackedDays } from '../../src/lib/projects.js';
import { Session } from '../../src/lib/session.js';
import { TypedWordCounter, countWords } from '../../src/lib/words.js';

// Types a string one key at a time; '<' is backspace.
function type(counter, text, keys) {
  let total = 0;
  for (const key of keys) {
    const next = key === '<' ? text.slice(0, -1) : text + key;
    const kind = key === '<' ? 'deleteContentBackward' : key === '\n' ? 'insertLineBreak' : 'insertText';
    total += counter.edit(text, next, kind);
    text = next;
  }
  return { total, text };
}

test('counts words the way a writer would', () => {
  assert.equal(countWords(''), 0);
  assert.equal(countWords('  one  two\nthree '), 3);
  assert.equal(countWords("don't well-known 3.14"), 3);
  assert.equal(countWords('wait—what – no'), 3);
  assert.equal(countWords('* * *'), 0);
  assert.equal(countWords('été naïve 東京'), 3);
});

test('counts each word once as it is typed', () => {
  assert.equal(type(new TypedWordCounter(), '', 'The cat sat.\nIt purred.').total, 5);
  assert.equal(type(new TypedWordCounter(), 'already here', ' and more').total, 2);
});

test('retyping a mistyped word does not count twice', () => {
  assert.equal(type(new TypedWordCounter(), '', 'a teh<<<the cat').total, 3);
  assert.equal(type(new TypedWordCounter(), '', 'x<x<x<word').total, 1);
});

test('erasing a paragraph keeps the count, and rewriting it counts', () => {
  const counter = new TypedWordCounter();
  const first = type(counter, '', 'one two three');
  assert.equal(counter.edit(first.text, '', 'deleteContentBackward'), 0);
  assert.equal(first.total + type(counter, '', 'four five six').total, 5);
});

test('typing over a selection counts the new word', () => {
  assert.equal(new TypedWordCounter().edit('one two three', 'x', 'insertText'), 1);
});

test('paste, cut and undo are not typing', () => {
  const counter = new TypedWordCounter();
  assert.equal(counter.edit('', 'pasted text here', 'insertFromPaste'), 0);
  assert.equal(counter.edit('pasted text here', '', 'deleteByCut'), 0);
  assert.equal(counter.edit('', 'pasted text here', 'historyUndo'), 0);
});

test('phone keyboards and autocorrect count words once', () => {
  const counter = new TypedWordCounter();
  assert.equal(counter.edit('', 'h', 'insertCompositionText'), 1);
  assert.equal(counter.edit('h', 'hello', 'insertCompositionText'), 0);
  assert.equal(counter.edit('teh cat', 'the cat', 'insertReplacementText'), 0);
});

const MINUTE = 60_000;
function run(clock, from, to, onPage = true) {
  let earned = 0;
  for (let now = from; now <= to; now += 1000) earned += clock.tick(now, onPage);
  return earned;
}

test('the clock waits for the first keystroke', () => {
  const clock = new FocusClock({ idleLimit: MINUTE });
  assert.equal(run(clock, 0, 30_000), 0);
  assert.equal(clock.state, 'ready');
});

test('the clock pauses after the idle limit and resumes the same stretch', () => {
  const clock = new FocusClock({ idleLimit: MINUTE });
  clock.keystroke(0);
  assert.equal(run(clock, 0, 5 * MINUTE), MINUTE);
  assert.equal(clock.state, 'paused');
  clock.keystroke(5 * MINUTE);
  assert.equal(run(clock, 5 * MINUTE, 5 * MINUTE + 10_000), 10_000);
  assert.equal(clock.stretch, MINUTE + 10_000);
});

test('leaving the page stops the clock and ends the stretch', () => {
  const clock = new FocusClock({ idleLimit: MINUTE });
  clock.keystroke(0);
  assert.equal(run(clock, 0, 10_000), 10_000);
  assert.equal(clock.tick(10_500, false), 500);
  assert.equal(run(clock, 11_000, 40_000, false), 0);
  assert.equal(run(clock, 41_000, 50_000, true), 0);
  assert.equal(clock.state, 'away');
  clock.keystroke(50_000);
  assert.equal(clock.stretch, 0);
});

test('a sleeping computer earns nothing, and the limit can be off', () => {
  const clock = new FocusClock({ idleLimit: 0 });
  clock.keystroke(0);
  assert.equal(run(clock, 0, 20 * MINUTE), 20 * MINUTE);
  assert.equal(clock.tick(80 * MINUTE, true), 0);
  assert.equal(clock.state, 'away');
});

const met = { seconds: 1800, words: 500, goalMinutes: 30, goalWords: 500 };

test('goals', () => {
  assert.equal(goalsMet(met), true);
  assert.equal(goalsMet({ ...met, words: 499 }), false);
  assert.equal(goalsMet({ ...met, seconds: 0, goalMinutes: 0 }), true);
  assert.equal(goalsMet({ ...met, goalMinutes: 0, goalWords: 0 }), false);
  assert.equal(goalsMet(undefined), false);
});

test('streaks survive until today is over', () => {
  const days = { '2026-02-28': met, '2026-03-01': met, '2026-03-02': met };
  assert.equal(currentStreak(days, '2026-03-02'), 3);
  assert.equal(currentStreak(days, '2026-03-03'), 3);
  assert.equal(currentStreak(days, '2026-03-04'), 0);
});

test('days, series and durations', () => {
  assert.equal(dayKey(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
  assert.equal(shiftDay('2026-01-01', -1), '2025-12-31');
  assert.deepEqual(dailySeries({ '2026-01-01': met }, '2026-01-02', 3).map((day) => day.words), [0, 500, 0]);
  const months = monthlySeries({ '2026-01-01': met, '2026-01-31': met, '2024-01-01': met }, '2026-01-31');
  assert.equal(months.length, 12);
  assert.equal(months[0].key, '2025-02');
  assert.equal(months[11].words, 1000);
  assert.equal(months[11].daysMet, 2);
  assert.equal(formatDuration(59), '0 min');
  assert.equal(formatDuration(3600), '1 hr');
  assert.equal(formatDuration(5400), '1 hr 30 min');
});

test('documents are grouped by project, in order', () => {
  const documents = [
    { id: 'c', projectId: 'p', createdAt: 5, position: 2, updatedAt: 9 },
    { id: 'a', projectId: 'p', createdAt: 1, position: 1, updatedAt: 1 },
    { id: 'old', createdAt: 1, updatedAt: 1 },
    { id: 'orphan', projectId: 'deleted', createdAt: 1, updatedAt: 2 },
    { id: 'gone', projectId: 'p', trashed: true, updatedAt: 1 },
  ];
  const groups = groupDocuments(documents, [{ id: 'p', name: 'Thesis' }, { id: 'e', name: 'Essays' }]);
  assert.deepEqual(groups.projects.map((project) => project.name), ['Essays', 'Thesis']);
  assert.deepEqual(groups.projects[1].documents.map((item) => item.id), ['a', 'c']);
  assert.deepEqual(groups.loose.map((item) => item.id), ['orphan', 'old']);
  assert.deepEqual(groups.trashed.map((item) => item.id), ['gone']);
  assert.deepEqual(reorder(groups.projects[1].documents, 'c', -1), { c: 1, a: 2 });
  assert.equal(reorder(groups.projects[1].documents, 'a', -1), null);
});

test('Word export keeps every document and paragraph in order', async () => {
  const file = await toWord('Book', [{ title: 'One', body: 'a & <b>\n\nc\u0001\n' }, { title: 'Two', body: 'd' }]);
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const xml = await zip.file('word/document.xml').async('string');
  const paragraphs = [...xml.matchAll(/<w:p>.*?<\/w:p>|<w:p\/>/gs)].map(([text]) => text.replace(/<[^>]+>/g, ''));
  assert.deepEqual(paragraphs, ['Book', 'One', 'a &amp; &lt;b&gt;', '', 'c', 'Two', 'd']);
  assert.equal(xml.match(/<w:pageBreakBefore\/>/g).length, 1);
  assert.equal(fileName('Draft: 1/2'), 'Draft- 1-2.docx');
});

test('time and words are split by project', () => {
  const days = {
    '2026-01-01': { seconds: 900, words: 90, projects: { a: { seconds: 900, words: 90 } } },
    '2026-01-02': { seconds: 600, words: 100, projects: { a: { seconds: 100, words: 10 }, b: { seconds: 200, words: 20 }, x: { seconds: 60, words: 5 } } },
    '2026-01-03': { seconds: 60, words: 7 },
  };
  const projects = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }];
  assert.deepEqual(totalsByProject(days, projects, '2026-01-02', '2026-01-03'), [
    { name: 'B', seconds: 200, words: 20 },
    { name: 'A', seconds: 100, words: 10 },
    { name: 'Deleted projects', seconds: 60, words: 5 },
    { name: 'Not in a project', seconds: 300, words: 72 },
  ]);
  assert.equal(daysOfProject(days, 'a')['2026-01-01'].words, 90);
  assert.equal(daysOfProject(days, 'a')['2026-01-03'].seconds, 0);
});

test('moving a document moves its time and words', () => {
  const days = {
    '2026-01-01': { seconds: 2097, words: 1142 },
    '2026-01-02': {
      seconds: 1000,
      words: 100,
      projects: { a: { seconds: 100, words: 10 } },
      documents: {
        one: { seconds: 300, words: 30, projectId: null },
        gone: { seconds: 200, words: 20, projectId: 'a' },
        loose: { seconds: 400, words: 40, projectId: null },
      },
    },
  };
  const sorted = sortDaysIntoProjects(days, [{ id: 'one', projectId: 'a' }, { id: 'loose' }]);
  assert.deepEqual(sorted['2026-01-02'].projects, { a: { seconds: 600, words: 60 } });
  assert.deepEqual(untrackedDays(days), [{ key: '2026-01-01', seconds: 2097, words: 1142 }]);
});

test('a session survives a reload, and ends when finished or after a long break', () => {
  const data = {};
  const storage = { getItem: (key) => data[key] ?? null, setItem: (key, value) => { data[key] = value; } };
  const session = new Session(storage, 's');
  assert.equal(session.started, false);
  session.keystroke(1000, 3);
  session.ms += 65_500;
  session.save();
  const reloaded = new Session(storage, 's');
  reloaded.keystroke(3_600_000, 2);
  assert.deepEqual(reloaded.finish(), { seconds: 65, words: 5 });
  assert.equal(new Session(storage, 's').started, false);
  reloaded.keystroke(0, 9);
  reloaded.keystroke(5 * 3_600_000, 1);
  assert.equal(reloaded.words, 1);
});

test('a finished clock waits for the next keystroke', () => {
  const clock = new FocusClock({ idleLimit: MINUTE });
  clock.keystroke(0);
  run(clock, 0, 10_000);
  clock.finish();
  assert.equal(run(clock, 11_000, 30_000), 0);
  clock.keystroke(31_000);
  assert.equal(run(clock, 31_000, 33_000), 2000);
});
