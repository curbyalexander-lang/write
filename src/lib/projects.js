// Sorting documents into projects. A document with no project, or whose
// project has been deleted, is listed on its own.

export const nameOf = (item) => item.title || 'Untitled';

const place = (item) => item.position ?? item.createdAt ?? 0;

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
