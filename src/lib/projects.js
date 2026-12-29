// Sorting documents into projects. A document with no project, or whose
// project has been deleted, is listed on its own.

export const nameOf = (item) => item.title || 'Untitled';

const place = (item) => item.position ?? item.createdAt ?? 0;

const none = { seconds: 0, words: 0 };
const add = (a, b) => ({ seconds: a.seconds + (b.seconds ?? 0), words: a.words + (b.words ?? 0) });

// Each day stores its time and words by document. This adds them up by the
// project each document is in now, so moving a document moves its history.
// day.projects also holds amounts put straight into a project.
export function sortDaysIntoProjects(days, documents) {
  const projectOf = new Map(documents.map((item) => [item.id, item.projectId ?? null]));
  return Object.fromEntries(
    Object.entries(days).map(([key, day]) => {
      const projects = { ...day.projects };
      for (const [id, part] of Object.entries(day.documents ?? {})) {
        // A document deleted forever stays with the project it was last written in.
        const projectId = projectOf.has(id) ? projectOf.get(id) : part.projectId;
        if (projectId) projects[projectId] = add({ ...none, ...projects[projectId] }, part);
      }
      return [key, { ...day, projects }];
    }),
  );
}

// Time and words stored before documents were tracked, by day, newest first.
// Nothing records which document they came from, so the writer has to say.
export function untrackedDays(days) {
  return Object.entries(days)
    .map(([key, day]) => {
      const known = [...Object.values(day.documents ?? {}), ...Object.values(day.projects ?? {})].reduce(add, none);
      return { key, seconds: Math.max(0, (day.seconds ?? 0) - known.seconds), words: Math.max(0, (day.words ?? 0) - known.words) };
    })
    .filter(({ seconds, words }) => seconds >= 60 || words > 0)
    .sort((a, b) => b.key.localeCompare(a.key));
}

// The part of each day's time and words that belongs to one project.
export function daysOfProject(days, projectId) {
  return Object.fromEntries(
    Object.entries(days).map(([key, day]) => {
      const { seconds = 0, words = 0 } = day.projects?.[projectId] ?? {};
      return [key, { seconds, words, longestStretch: 0 }];
    }),
  );
}

// Time and words for each project from one day to another, most time first.
// Writing outside any project, and in projects deleted since, gets its own row.
export function totalsByProject(days, projects, from, to) {
  const rows = new Map(projects.map(({ id, name }) => [id, { name, seconds: 0, words: 0 }]));
  const deleted = { name: 'Deleted projects', seconds: 0, words: 0 };
  const loose = { name: 'Not in a project', seconds: 0, words: 0 };
  for (const [key, day] of Object.entries(days)) {
    if (key < from || key > to) continue;
    let { seconds = 0, words = 0 } = day;
    for (const [id, part] of Object.entries(day.projects ?? {})) {
      const row = rows.get(id) ?? deleted;
      row.seconds += part.seconds ?? 0;
      row.words += part.words ?? 0;
      seconds -= part.seconds ?? 0;
      words -= part.words ?? 0;
    }
    loose.seconds += Math.max(0, seconds);
    loose.words += Math.max(0, words);
  }
  const sorted = [...rows.values()].sort((a, b) => b.seconds - a.seconds || b.words - a.words || a.name.localeCompare(b.name));
  return [...sorted, ...[deleted, loose].filter((row) => row.seconds > 0 || row.words > 0)];
}

export function groupDocuments(documents, projects) {
  const live = documents.filter((item) => !item.trashed);
  const known = new Set(projects.map((project) => project.id));
  return {
    projects: [...projects]
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))
      .map((project) => ({
        ...project,
        documents: live.filter((item) => item.projectId === project.id).sort((a, b) => place(a) - place(b)),
      })),
    loose: live.filter((item) => !known.has(item.projectId)).sort((a, b) => b.updatedAt - a.updatedAt),
    trashed: documents.filter((item) => item.trashed).sort((a, b) => b.updatedAt - a.updatedAt),
  };
}

// Positions for a project's documents after moving one of them up (-1) or down (1).
// Every document gets one, so older documents without a position keep their place.
export function reorder(documents, id, by) {
  const ids = documents.map((item) => item.id);
  const from = ids.indexOf(id);
  const to = from + by;
  if (from < 0 || to < 0 || to >= ids.length) return null;
  [ids[from], ids[to]] = [ids[to], ids[from]];
  return Object.fromEntries(ids.map((key, index) => [key, index + 1]));
}
