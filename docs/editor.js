import { days, dayLabel, encodeFile, prepareLetter, validateRawFiles, verifyWrite } from './advent.js';

export function createEditor({ getApi, canEdit, showLetter, onPublished }) {
  const menu = document.getElementById('editor-days');
  const form = document.getElementById('editor-form');
  const fields = document.getElementById('editor-fields');
  const list = document.getElementById('editor-attachments');
  const picker = document.getElementById('attachments');
  const status = document.getElementById('editor-status');
  const publication = document.getElementById('draft-publication');
  const confirmDialog = document.getElementById('schedule-dialog');
  const dayButtons = new Map();

  let day;
  let revision = 0;
  let busy = false;
  let dirty = false;
  let attachments = [];
  let publishPending;

  for (const value of days) {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = value;
    button.setAttribute('aria-label', dayLabel(value));
    button.addEventListener('click', () => {
      if (value !== day && canLeave()) select(value);
    });
    item.append(button);
    menu.append(item);
    dayButtons.set(value, button);
  }

  function canLeave() {
    return !busy && (!dirty || window.confirm('¿Salir de este borrador sin guardar los cambios?'));
  }

  function reset() {
    revision++;
    day = undefined;
    busy = dirty = false;
    attachments = [];
    publishPending = undefined;
    if (confirmDialog.open) confirmDialog.close();
    form.reset();
    fields.disabled = true;
    list.replaceChildren();
    publication.textContent = status.textContent = '';
    for (const button of dayButtons.values()) button.removeAttribute('aria-current');
  }

  function setBusy(value) {
    busy = value;
    fields.disabled = value;
    for (const button of dayButtons.values()) button.disabled = value;
  }

  function renderAttachments() {
    list.replaceChildren();
    for (const file of attachments) {
      const row = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = file.name;
      const remove = document.createElement('button');
      remove.className = 'text-button';
      remove.type = 'button';
      remove.textContent = 'Quitar';
      remove.setAttribute('aria-label', `Quitar ${file.name}`);
      remove.addEventListener('click', () => {
        attachments = attachments.filter(({ id }) => id !== file.id);
        dirty = true;
        renderAttachments();
      });
      row.append(name, remove);
      list.append(row);
    }
  }

  function renderPublication(approved) {
    publication.textContent = approved ? 'Publicación confirmada' : 'Pendiente de programar';
  }

  async function select(value) {
    if (!canEdit()) return;
    const run = ++revision;
    day = value;
    attachments = [];
    dirty = false;
    form.reset();
    renderAttachments();
    setBusy(true);
    for (const [id, button] of dayButtons) {
      if (id === day) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    }
    document.getElementById('draft-title').textContent = dayLabel(day);
    status.textContent = 'Cargando borrador…';
    publication.textContent = '';
    try {
      const api = getApi();
      const [draft, approved] = await Promise.all([api.read(`drafts/${value}/details`), api.read(`workflow/${value}`)]);
      if (run !== revision) return;
      for (const name of ['title', 'body', 'voucher']) form.elements[name].value = draft?.[name] || '';
      attachments = Object.entries(draft?.attachments || {}).map(([id, file]) => ({ id, ...file }));
      renderAttachments();
      renderPublication(approved);
      status.textContent = '';
      setBusy(false);
    } catch {
      if (run !== revision) return;
      status.replaceChildren('No se pudo cargar el borrador. ');
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'text-button';
      retry.textContent = 'Reintentar';
      retry.addEventListener('click', () => select(value), { once: true });
      status.append(retry);
      setBusy(false);
      fields.disabled = true;
    }
  }

  form.addEventListener('input', (event) => {
    if (event.target !== picker) dirty = true;
  });

  picker.addEventListener('change', async () => {
    if (!day || !canEdit() || busy) return;
    const files = Array.from(picker.files);
    picker.value = '';
    if (!files.length) return;
    const run = revision;
    try {
      validateRawFiles([...attachments, ...files]);
      setBusy(true);
      status.textContent = 'Comprobando adjuntos…';
      const encoded = [];
      for (const file of files) encoded.push(await encodeFile(file));
      if (run !== revision) return;
      attachments.push(...encoded);
      dirty = true;
      renderAttachments();
      status.textContent = '';
    } catch (error) {
      if (run === revision) status.textContent = error.message;
    } finally {
      if (run === revision) setBusy(false);
    }
  });

  function currentFields() {
    return Object.fromEntries(['title', 'body', 'voucher'].map((name) => [name, form.elements[name].value.trim()]));
  }

  function loadAttachment(api, value, file) {
    return file.base64 ?? api.read(`drafts/${value}/media/${file.id}`);
  }

  async function persist(publish) {
    if (!day || !canEdit() || busy || fields.disabled) return;
    const api = getApi();
    const run = revision;
    const value = day;
    const text = currentFields();
    const files = [...attachments];
    const needsDraftSave = !publish || dirty;
    setBusy(true);
    status.textContent = publish ? 'Confirmando publicación…' : 'Guardando borrador…';
    let savedDraft = false;
    try {
      const complete = [];
      for (const file of files) complete.push({ ...file, base64: await loadAttachment(api, value, file) });
      if (run !== revision) return;
      const letter = prepareLetter(text, complete);
      const draftPath = `drafts/${value}`;
      const approved = publish ? crypto.randomUUID() : null;
      const updates = publish ? {
        [`publications/${value}`]: { revision: approved, ...letter },
        [`workflow/${value}`]: approved,
      } : null;
      if (needsDraftSave) verifyWrite({ [draftPath]: letter });
      if (updates) verifyWrite(updates);
      if (needsDraftSave) {
        await api.write(draftPath, letter);
        if (run !== revision) return;
        savedDraft = true;
        dirty = false;
      }
      if (updates) {
        await api.publish(updates);
        if (run !== revision) return;
        renderPublication(approved);
        onPublished();
      }
      status.textContent = publish ? 'Publicación confirmada.' : 'Borrador guardado.';
    } catch (error) {
      if (run === revision) {
        status.textContent = error.code
          ? (savedDraft ? 'Borrador guardado. No se pudo confirmar la publicación. Inténtalo otra vez.' : 'No se pudo guardar. Revisa la conexión y vuelve a intentarlo.')
          : error.message;
      }
    } finally {
      if (run === revision) setBusy(false);
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    persist(false);
  });

  document.getElementById('preview').addEventListener('click', () => {
    if (!day || !canEdit() || busy) return;
    const value = day;
    const files = new Map(attachments.map((file) => [file.id, file]));
    const manifest = Object.fromEntries(attachments.map(({ id, name, size, type }) => [id, { name, size, type }]));
    showLetter(day, { ...currentFields(), attachments: manifest }, (id) => loadAttachment(getApi(), value, files.get(id)), true);
  });

  document.getElementById('schedule').addEventListener('click', () => {
    if (!day || !canEdit() || busy) return;
    const { body, voucher } = currentFields();
    if (!body && !voucher && !attachments.length) {
      status.textContent = 'Añade una carta, un vale o un archivo antes de programar.';
      return;
    }
    publishPending = { day, revision };
    confirmDialog.returnValue = 'cancel';
    document.getElementById('schedule-summary').textContent = `Esta versión se abrirá el ${dayLabel(day)} a las 00:00 (hora de Madrid). Si esa fecha ya pasó, se abrirá en cuanto confirmes.`;
    confirmDialog.showModal();
  });

  confirmDialog.addEventListener('close', () => {
    const confirmed = confirmDialog.returnValue === 'confirm' && publishPending?.day === day && publishPending?.revision === revision;
    publishPending = undefined;
    if (confirmed) persist(true);
  });

  return { open: () => select(days[0]), reset, canLeave };
}
