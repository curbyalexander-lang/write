// The Documents drawer: projects, the documents in them, and the trash.
import { groupDocuments, nameOf } from './lib/projects.js';

const $ = (id) => document.getElementById(id);
const whenEdited = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

const wordCount = (count) => `${count.toLocaleString()} ${count === 1 ? 'word' : 'words'}`;

function element(name, { text, className, label, key } = {}) {
  const node = document.createElement(name);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  if (label) node.setAttribute('aria-label', label);
  if (key) node.dataset.key = key;
  return node;
}

export function button(text, onClick, options = {}) {
  const node = element('button', { text, ...options });
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

export function createDrawer(actions) {
  let state = { documents: [], projects: [], currentId: null };
  // What is open in the list has to survive redrawing it after every save.
  const closedProjects = new Set();
  let openOptions = null;
  let confirming = null;

  // Asks for a second press before something that cannot be undone.
  function careful(key, text, question, action, label) {
    const sure = confirming === key;
    return button(sure ? question : text, () => {
      confirming = sure ? null : key;
      if (sure) action();
      draw();
    }, { key, label: sure ? undefined : label });
  }

  function documentRow(item, siblings) {
    const row = element('li');
    const line = element('div', { className: 'row' });
    const open = button('', () => actions.open(item.id), { className: 'open', key: `open-${item.id}` });
    open.append(
      element('span', { text: nameOf(item) }),
      element('small', { text: `${whenEdited.format(item.updatedAt)}, ${wordCount(item.words ?? 0)}` }),
    );
    if (item.id === state.currentId) open.setAttribute('aria-current', 'true');
    const expanded = openOptions === item.id;
    const options = button('Options', () => {
      openOptions = expanded ? null : item.id;
      draw();
    }, { label: `Options for ${nameOf(item)}`, key: `options-${item.id}` });
    options.setAttribute('aria-expanded', String(expanded));
    line.append(open, options);
    row.append(line);
    if (!expanded) return row;

    const panel = element('div', { className: 'options' });
    const move = element('label', { text: 'Project ' });
    const select = element('select', { key: `move-${item.id}`, label: `Project for ${nameOf(item)}` });
    select.append(new Option('No project', ''));
    for (const project of state.projects) select.append(new Option(project.name, project.id));
    select.value = state.projects.some((project) => project.id === item.projectId) ? item.projectId : '';
    select.addEventListener('change', () => actions.move(item, select.value || null));
    move.append(select);
    panel.append(move);
    if (siblings) {
      const index = siblings.indexOf(item);
      const up = button('Move up', () => actions.reorder(siblings, item.id, -1), { key: `up-${item.id}` });
      const down = button('Move down', () => actions.reorder(siblings, item.id, 1), { key: `down-${item.id}` });
      up.disabled = index === 0;
      down.disabled = index === siblings.length - 1;
      panel.append(up, down);
    }
    panel.append(button('Delete', () => actions.trash(item), { key: `trash-${item.id}` }));
    row.append(panel);
    return row;
  }

  function projectSection(project) {
    const section = element('details', { className: 'project' });
    section.open = !closedProjects.has(project.id);
    section.addEventListener('toggle', () => {
      if (section.open) closedProjects.delete(project.id);
      else closedProjects.add(project.id);
    });
    const summary = element('summary', { key: `project-${project.id}` });
    const count = project.documents.length;
    const words = project.documents.reduce((total, item) => total + (item.words ?? 0), 0);
    summary.append(
      element('span', { text: project.name }),
      element('small', { text: `${count} ${count === 1 ? 'document' : 'documents'}, ${wordCount(words)}` }),
    );

    const tools = element('div', { className: 'options' });
    const exportAll = button('Export to Word', () => actions.exportProject(project), { label: `Export ${project.name} to Word`, key: `export-${project.id}` });
    exportAll.disabled = count === 0;
    tools.append(
      button('Add document', () => actions.create(project.id), { label: `Add document to ${project.name}`, key: `add-${project.id}` }),
      exportAll,
      button('Rename', () => actions.renameProject(project), { label: `Rename ${project.name}`, key: `rename-${project.id}` }),
      careful(
        `delete-${project.id}`,
        'Delete',
        count ? 'Delete project, keep documents?' : 'Really delete?',
        () => actions.deleteProject(project),
        `Delete project ${project.name}`,
      ),
    );
    const list = element('ul');
    list.append(...project.documents.map((item) => documentRow(item, project.documents)));
    section.append(summary, tools, list);
    return section;
  }

  function trashRow(item) {
    const row = element('li');
    const line = element('div', { className: 'row' });
    const name = element('div', { className: 'open' });
    name.append(element('span', { text: nameOf(item) }));
    line.append(
      name,
      button('Restore', () => actions.restore(item), { label: `Restore ${nameOf(item)}`, key: `restore-${item.id}` }),
      careful(`forever-${item.id}`, 'Delete forever', 'Really delete?', () => actions.deleteForever(item), `Delete ${nameOf(item)} forever`),
    );
    row.append(line);
    return row;
  }

  function draw() {
    const focused = $('documents').contains(document.activeElement) ? document.activeElement.dataset.key : null;
    const groups = groupDocuments(state.documents, state.projects);
    $('project-list').replaceChildren(...groups.projects.map(projectSection));
    $('loose-heading').hidden = groups.projects.length === 0 || groups.loose.length === 0;
    $('document-list').replaceChildren(...groups.loose.map((item) => documentRow(item, null)));
    $('trash').hidden = groups.trashed.length === 0;
    $('trash-list').replaceChildren(...groups.trashed.map(trashRow));
    if (focused) $('documents').querySelector(`[data-key="${CSS.escape(focused)}"]`)?.focus();
  }

  return {
    show(next) {
      state = next;
      draw();
    },
    reset() {
      openOptions = null;
      confirming = null;
      draw();
    },
  };
}
