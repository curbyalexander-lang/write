// Keeps everything in this browser. Used until Firebase is set up.
import { emptyDay } from '../lib/days.js';

const KEY = 'focused-writing';

export function createLocalStore() {
  const listeners = new Set();

  const read = () => {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return { days: {}, documents: {}, projects: {}, texts: {}, settings: {}, ...saved };
  };
  const change = async (update) => {
    const data = read();
    update(data);
    localStorage.setItem(KEY, JSON.stringify(data));
    listeners.forEach((listener) => listener(data));
  };
  const watch = (listener) => {
    listeners.add(listener);
    listener(read());
    return () => listeners.delete(listener);
  };
  window.addEventListener('storage', (event) => {
    if (event.key === KEY) listeners.forEach((listener) => listener(read()));
  });

  return {
    watchDays: (callback) => watch((data) => callback(data.days)),
    watchSettings: (callback) => watch((data) => callback(data.settings)),
    watchDocuments: (callback) =>
      watch((data) => callback(Object.entries(data.documents).map(([id, item]) => ({ id, ...item })))),
    watchProjects: (callback) =>
      watch((data) => callback(Object.entries(data.projects).map(([id, item]) => ({ id, ...item })))),
    readText: async (id) => read().texts[id] ?? null,
    watchText: (id, callback) => watch((data) => callback(data.texts[id] ?? null)),

    addProgress: (key, { seconds, words, longestStretch, goals, documentId, projectId }) =>
      change((data) => {
        const day = { ...emptyDay, ...data.days[key] };
        day.seconds += seconds;
        day.words += words;
        day.longestStretch = Math.max(day.longestStretch, longestStretch);
        const part = { seconds: 0, words: 0, ...day.documents?.[documentId] };
        day.documents = {
          ...day.documents,
          [documentId]: { seconds: part.seconds + seconds, words: part.words + words, projectId },
        };
        data.days[key] = { ...day, ...goals };
      }),
    addToProject: (key, projectId, { seconds, words }) =>
      change((data) => {
        const day = data.days[key];
        const part = { seconds: 0, words: 0, ...day.projects?.[projectId] };
        day.projects = { ...day.projects, [projectId]: { seconds: part.seconds + seconds, words: part.words + words } };
      }),
    saveGoals: (key, goals) =>
      change((data) => {
        data.days[key] = { ...emptyDay, ...data.days[key], ...goals };
        Object.assign(data.settings, goals);
      }),
    saveSettings: (settings) => change((data) => Object.assign(data.settings, settings)),
    saveDocument: (id, { title, body, words, rev, fields }) =>
      change((data) => {
        const now = Date.now();
        data.documents[id] = { trashed: false, createdAt: now, ...fields, ...data.documents[id], title, words, updatedAt: now };
        data.texts[id] = { body, rev };
      }),
    // changes: { [document id]: fields }
    updateDocuments: (changes) =>
      change((data) => {
        for (const [id, fields] of Object.entries(changes)) Object.assign(data.documents[id], fields);
      }),
    saveProject: (id, project) => change((data) => { data.projects[id] = { ...data.projects[id], ...project }; }),
    deleteProject: (id) => change((data) => { delete data.projects[id]; }),
    deleteDocument: (id) =>
      change((data) => {
        delete data.documents[id];
        delete data.texts[id];
      }),
  };
}
