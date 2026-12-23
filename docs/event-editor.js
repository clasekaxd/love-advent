import { encodeFile, prepareLetter, validateRawFiles, verifyWrite } from './advent.js';

export function createEventEditor({ getApi, showLetter, onPublished }) {
  const section = document.getElementById('event-editor');
  const menu = document.getElementById('event-editor-days');
  const form = document.createElement('form');
  const status = document.createElement('p');
  const create = document.createElement('button');
  let schedule = {};
  let selected;
  let attachments = [];
  let dirty = false;
  let busy = false;

  form.className = 'editor-form';
  form.innerHTML = `<h2 id="event-form-title">Borrador</h2>
    <label>Apertura · hora de Madrid<input name="releaseAt" type="datetime-local" required></label>
    <label>Experiencia<select name="presentation"><option value="letter">Carta sorpresa</option><option value="night">Celebración nocturna</option><option value="cover">Espacio permanente</option></select></label>
    <label>Cuenta atrás hasta<input name="countdownTo" type="datetime-local"></label>
    <label>Inicio del contador de relación<input name="relationshipStart" type="datetime-local"></label>
    <label>Título<input name="title" maxlength="160"></label>
    <label>Carta o recuerdo<textarea name="body" rows="7" maxlength="24000"></textarea></label>
    <label>Vale <span class="optional">(opcional)</span><textarea name="voucher" rows="2" maxlength="4000"></textarea></label>
    <label>Adjuntos<input name="files" type="file" multiple accept="image/jpeg,image/png,image/webp,image/gif,audio/mpeg,audio/mp4,audio/aac,audio/ogg,audio/wav,video/mp4,video/webm"></label>
    <ul class="file-list"></ul><div class="editor-actions"><button class="button" type="submit">Guardar borrador</button><button class="button secondary" type="button" data-action="preview">Previsualizar</button><button class="button secondary" type="button" data-action="publish">Publicar versión</button></div>`;
  status.className = 'message';
  status.setAttribute('role', 'status');
  form.append(status);
  section.append(form);
  create.type = 'button';
  create.className = 'button secondary';
  create.textContent = 'Crear evento';
  section.insertBefore(create, form);
  const filesInput = form.elements.files;
  const list = form.querySelector('ul');

  const fields = () => Object.fromEntries(['title', 'body', 'voucher'].map((name) => [name, form.elements[name].value.trim()]));
  const madridParts = (value) => Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(value)).filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
  const toLocalInput = (value) => { if (!value) return ''; const p = madridParts(value); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`; };
  const fromLocalInput = (value) => {
    if (!value) return null;
    const [date, time] = value.split('T');
    const candidate = Date.parse(`${date}T${time}:00Z`);
    const p = madridParts(candidate);
    const represented = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
    return candidate - (represented - candidate);
  };
  const label = (id) => schedule[id]?.label || 'Evento';
  const date = (id, releaseAt = schedule[id].draftReleaseAt ?? schedule[id].releaseAt) => new Date(releaseAt).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', dateStyle: 'long', timeStyle: 'short' });
  const enable = (value) => {
    busy = !value;
    form.querySelectorAll('input,textarea,button').forEach((item) => { item.disabled = !value; });
    menu.querySelectorAll('button').forEach((item) => { item.disabled = !value; });
  };
  const renderFiles = () => {
    list.replaceChildren();
    for (const file of attachments) {
      const row = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = file.name;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'text-button';
      remove.textContent = 'Quitar';
      remove.addEventListener('click', () => {
        attachments = attachments.filter((item) => item.id !== file.id);
        dirty = true;
        renderFiles();
      });
      row.append(name, remove);
      list.append(row);
    }
  };

  async function select(id) {
    if (busy || (dirty && !confirm('¿Salir de este borrador sin guardar?'))) return;
    selected = id;
    dirty = false;
    attachments = [];
    form.reset();
    renderFiles();
    enable(false);
    status.textContent = 'Cargando borrador…';
    try {
      const details = await getApi().read(`eventDrafts/${id}/details`);
      for (const name of ['title', 'body', 'voucher']) form.elements[name].value = details?.[name] || '';
      form.elements.releaseAt.value = toLocalInput(schedule[id].draftReleaseAt ?? schedule[id].releaseAt);
      form.elements.countdownTo.value = toLocalInput(details?.countdownTo);
      form.elements.relationshipStart.value = toLocalInput(details?.relationshipStart);
      form.elements.presentation.value = details?.presentation || schedule[id].presentation || 'letter';
      attachments = Object.entries(details?.attachments || {}).map(([fileId, info]) => ({ id: fileId, ...info }));
      renderFiles();
      form.querySelector('h2').textContent = label(id);
      menu.querySelectorAll('button').forEach((button) => button.setAttribute('aria-current', String(button.dataset.id === id)));
      status.textContent = `Apertura programada para ${date(id)}.`;
    } catch {
      status.textContent = 'No se pudo cargar el borrador.';
    } finally {
      enable(true);
    }
  }

  async function open() {
    enable(false);
    status.textContent = 'Cargando eventos…';
    try {
      schedule = await getApi().read('eventSchedule') || {};
      const used = new Set(Object.values(schedule).map((item) => item.slot).filter(Boolean));
      for (const [id, info] of Object.entries(schedule).sort((a, b) => a[1].releaseAt - b[1].releaseAt)) {
        if (info.slot) continue;
        const slot = ['01', '02', '03'].find((candidate) => !used.has(candidate));
        if (!slot) break;
        info.slot = slot;
        info.state ||= 'draft';
        await getApi().write(`eventSchedule/${id}`, info);
        used.add(slot);
      }
      menu.replaceChildren();
      for (const [id, info] of Object.entries(schedule).sort((a, b) => a[1].releaseAt - b[1].releaseAt)) {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.id = id;
        button.textContent = info.label || 'Evento';
        button.addEventListener('click', () => select(id));
        menu.append(button);
        if (info.state === 'published') {
          const retire = document.createElement('button');
          retire.type = 'button';
          retire.textContent = 'Retirar';
          retire.addEventListener('click', async () => {
            if (!confirm('¿Retirar este evento?')) return;
            try {
              await getApi().publish({ [`eventSchedule/${id}/state`]: 'retired', [`eventDiscoveries/${info.slot}`]: null });
              info.state = 'retired';
              status.textContent = 'Evento retirado.';
              onPublished();
              open();
            } catch { status.textContent = 'No se pudo retirar el evento.'; }
          });
          menu.append(retire);
        }
      }
      section.hidden = !menu.childElementCount;
      status.textContent = section.hidden ? '' : 'Selecciona un evento.';
      enable(true);
    } catch {
      section.hidden = true;
    }
  }

  create.addEventListener('click', async () => {
    const releaseAt = Date.parse(prompt('Fecha y hora de apertura (ISO 8601 con zona horaria):') || '');
    if (!Number.isFinite(releaseAt)) { status.textContent = 'Fecha no válida.'; return; }
    const used = new Set(Object.values(schedule).map((item) => item.slot).filter(Boolean));
    const slot = ['01', '02', '03'].find((candidate) => !used.has(candidate));
    if (!slot) { status.textContent = 'No quedan posiciones disponibles.'; return; }
    const id = crypto.randomUUID();
    const info = { slot, releaseAt, draftReleaseAt: releaseAt, state: 'draft', kind: 'event', label: 'Evento', presentation: 'letter' };
    try {
      await getApi().write(`eventSchedule/${id}`, info);
      await getApi().write(`eventDrafts/${id}`, { details: { title: '', body: '', voucher: '' }, media: {} });
      schedule[id] = info;
      await open();
      await select(id);
    } catch { status.textContent = 'No se pudo crear el evento.'; }
  });

  filesInput.addEventListener('change', async () => {
    const files = [...filesInput.files];
    filesInput.value = '';
    if (!selected || !files.length) return;
    try {
      validateRawFiles([...attachments, ...files]);
      enable(false);
      status.textContent = 'Comprobando adjuntos…';
      const encoded = [];
      for (const file of files) encoded.push(await encodeFile(file));
      attachments.push(...encoded);
      dirty = true;
      renderFiles();
      status.textContent = '';
    } catch (error) {
      status.textContent = error.message;
    } finally {
      enable(true);
    }
  });
  form.addEventListener('input', (event) => {
    if (event.target !== filesInput) dirty = true;
  });

  async function save(publish) {
    if (!selected || busy) return;
    const id = selected;
    const api = getApi();
    enable(false);
    status.textContent = publish ? 'Confirmando publicación…' : 'Guardando borrador…';
    try {
      const releaseAt = fromLocalInput(form.elements.releaseAt.value);
      const countdownTo = fromLocalInput(form.elements.countdownTo.value);
      const relationshipStart = fromLocalInput(form.elements.relationshipStart.value);
      const presentation = form.elements.presentation.value;
      if (!Number.isFinite(releaseAt) || !schedule[id].slot || !['letter','night','cover'].includes(presentation) || (countdownTo && (!Number.isFinite(countdownTo) || countdownTo <= releaseAt)) || (relationshipStart && !Number.isFinite(relationshipStart))) throw new Error('Revisa la fecha, la posición y la experiencia.');
      const revision = crypto.randomUUID();
      const complete = [];
      for (const file of attachments) complete.push({
        ...file,
        base64: file.base64 ?? await api.read(`eventDrafts/${id}/media/${file.id}`),
      });
      const { details, media } = prepareLetter({ ...fields(), presentation, ...(countdownTo ? { countdownTo } : {}), ...(relationshipStart ? { relationshipStart } : {}) }, complete);
      const draft = { details, media };
      if (!publish || dirty) {
        verifyWrite({ [`eventDrafts/${id}`]: draft });
        await api.publish({ [`eventDrafts/${id}`]: draft, [`eventSchedule/${id}/draftReleaseAt`]: releaseAt, [`eventSchedule/${id}/draftPresentation`]: presentation, [`eventSchedule/${id}/pendingRevision`]: revision });
        schedule[id] = { ...schedule[id], draftReleaseAt: releaseAt, draftPresentation: presentation };
        dirty = false;
      } else if (publish) {
        // Backfill the private draft date for older events without changing their public schedule.
        await api.publish({ [`eventSchedule/${id}/draftReleaseAt`]: releaseAt, [`eventSchedule/${id}/draftPresentation`]: presentation, [`eventSchedule/${id}/pendingRevision`]: revision });
        schedule[id] = { ...schedule[id], draftReleaseAt: releaseAt, draftPresentation: presentation };
      }
      if (publish) {
        const publication = { revision, releaseAt, details, media };
        verifyWrite({ [`eventPublications/${id}`]: publication });
        await api.publish({
          [`eventPublications/${id}`]: publication,
          [`eventSchedule/${id}/releaseAt`]: releaseAt,
          [`eventSchedule/${id}/presentation`]: presentation,
          [`eventSchedule/${id}/state`]: 'published',
          [`eventSchedule/${id}/publishedRevision`]: revision,
          [`eventDiscoveries/${schedule[id].slot}`]: { eventId: id, revision, releaseAt },
        });
        schedule[id] = { ...schedule[id], releaseAt, draftReleaseAt: releaseAt, presentation, draftPresentation: presentation, state: 'published' };
        onPublished();
      }
      status.textContent = publish ? 'Publicación confirmada.' : 'Borrador guardado.';
    } catch (error) {
      status.textContent = error.code ? 'No se pudo completar. Comprueba la conexión e inténtalo otra vez.' : error.message;
    } finally {
      enable(true);
    }
  }

  form.addEventListener('submit', (event) => { event.preventDefault(); save(false); });
  form.querySelector('[data-action="preview"]').addEventListener('click', () => {
    if (!selected || busy) return;
    const id = selected;
    const manifest = Object.fromEntries(attachments.map(({ id: fileId, name, size, type }) => [fileId, { name, size, type }]));
    const previewData = { ...fields(), presentation: form.elements.presentation.value, countdownTo: fromLocalInput(form.elements.countdownTo.value), relationshipStart: fromLocalInput(form.elements.relationshipStart.value), attachments: manifest };
    showLetter(label(id), previewData, (fileId) => {
      const file = attachments.find((item) => item.id === fileId);
      return file.base64 ?? getApi().read(`eventDrafts/${id}/media/${fileId}`);
    }, true);
  });
  form.querySelector('[data-action="publish"]').addEventListener('click', () => {
    if (!selected || busy) return;
    if (!fields().body && !fields().voucher && !attachments.length) {
      status.textContent = 'Añade contenido antes de publicar.';
      return;
    }
    const releaseAt = fromLocalInput(form.elements.releaseAt.value);
    if (!Number.isFinite(releaseAt)) { status.textContent = 'Fecha no válida.'; return; }
    if (confirm(`Publicar esta versión con apertura el ${date(selected, releaseAt)}?`)) save(true);
  });

  return { open, reset: () => { section.hidden = true; schedule = {}; selected = undefined; attachments = []; dirty = false; form.reset(); } };
}
