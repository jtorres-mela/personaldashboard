export function setupNotesApp({ api, apiBase }) {
  const editor = document.getElementById('noteEditor');
  const noteTitle = document.getElementById('noteTitle');
  const noteList = document.getElementById('noteList');
  const newNoteBtn = document.getElementById('newNoteBtn');
  const deleteNoteBtn = document.getElementById('deleteNoteBtn');
  const status = document.getElementById('notesSavedStatus');
  if (!editor || !noteTitle || !noteList || !newNoteBtn || !deleteNoteBtn || !status) {
    return null;
  }

  let notes = [];
  let activeId = null;
  let statusTimeout;
  let saveTimer;
  let dirty = false;

  const setStatus = (message) => {
    clearTimeout(statusTimeout);
    status.textContent = message;
    if (message) {
      statusTimeout = setTimeout(() => { status.textContent = ''; }, 1400);
    }
  };

  const makeImg = (id) => {
    const img = document.createElement('img');
    img.src = `${apiBase}/api/assets/${encodeURIComponent(id)}`;
    img.alt = 'image';
    img.loading = 'lazy';
    img.dataset.assetId = id;
    img.contentEditable = 'false';
    return img;
  };

  // Render the stored body (text with `![img](asset:ID)` tokens and newlines)
  // into the editor as text nodes, inline <img> elements, and <br> line breaks.
  const renderBody = (body) => {
    editor.innerHTML = '';
    const tokenRe = /!\[img\]\(asset:([^)]+)\)/g;
    const lines = (body || '').split('\n');
    lines.forEach((line, idx) => {
      let cursor = 0;
      let match;
      tokenRe.lastIndex = 0;
      while ((match = tokenRe.exec(line))) {
        const text = line.slice(cursor, match.index);
        if (text) editor.appendChild(document.createTextNode(text));
        const id = (match[1] || '').trim();
        if (/^[a-f0-9-]+$/i.test(id)) {
          editor.appendChild(makeImg(id));
        } else {
          editor.appendChild(document.createTextNode(match[0]));
        }
        cursor = match.index + match[0].length;
      }
      const rest = line.slice(cursor);
      if (rest) editor.appendChild(document.createTextNode(rest));
      if (idx < lines.length - 1) editor.appendChild(document.createElement('br'));
    });
  };

  // Serialize the editor DOM back to the stored token/newline format.
  const serialize = () => {
    let out = '';
    const walk = (node) => {
      node.childNodes.forEach((child) => {
        if (child.nodeType === Node.TEXT_NODE) {
          out += child.nodeValue;
        } else if (child.nodeType === Node.ELEMENT_NODE) {
          const tag = child.tagName;
          if (tag === 'IMG' && child.dataset.assetId) {
            out += `![img](asset:${child.dataset.assetId})`;
          } else if (tag === 'BR') {
            out += '\n';
          } else if (tag === 'DIV' || tag === 'P') {
            if (out && !out.endsWith('\n')) out += '\n';
            walk(child);
            if (!out.endsWith('\n')) out += '\n';
          } else {
            walk(child);
          }
        }
      });
    };
    walk(editor);
    return out.replace(/\n+$/, '');
  };

  const insertNodeAtCursor = (node) => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount && editor.contains(sel.anchorNode)) {
      const range = sel.getRangeAt(0);
      range.deleteContents();
      range.insertNode(node);
      range.setStartAfter(node);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
    } else {
      editor.appendChild(node);
    }
  };

  const renderList = () => {
    noteList.innerHTML = '';
    notes.forEach((note) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `note-tab${note.id === activeId ? ' active' : ''}`;
      btn.textContent = note.title || 'Untitled';
      btn.addEventListener('click', () => selectNote(note.id));
      noteList.appendChild(btn);
    });
  };

  const saveActive = async () => {
    const note = notes.find((n) => n.id === activeId);
    if (!note) return;
    clearTimeout(saveTimer);
    dirty = false;
    note.title = noteTitle.value.trim() || 'Untitled';
    note.body = serialize();
    await api(`/api/notes/${note.id}`, { method: 'PUT', body: JSON.stringify({ title: note.title, body: note.body }) });
    setStatus('Saved');
    renderList(); // reflect title changes in the sidebar without touching the editor
  };

  const scheduleSave = () => {
    dirty = true;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveActive, 600);
  };

  const flushSave = async () => {
    if (dirty) await saveActive();
  };

  const selectNote = async (id) => {
    if (id === activeId) return;
    await flushSave(); // persist the current note before leaving it
    const note = notes.find((n) => n.id === id);
    if (!note) return;
    activeId = id;
    noteTitle.value = note.title;
    renderBody(note.body);
    renderList();
  };

  const loadNotes = async () => {
    notes = await api('/api/notes');
    if (notes.length === 0) {
      const created = await api('/api/notes', { method: 'POST', body: JSON.stringify({ title: 'New note', body: '' }) });
      notes = [created];
    }
    activeId = notes[0].id;
    noteTitle.value = notes[0].title;
    renderBody(notes[0].body);
    renderList();
  };

  const uploadAsset = async (file) => {
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch(`${apiBase}/api/notes/${activeId}/assets`, { method: 'POST', body: fd });
    if (!res.ok) throw new Error('upload failed');
    const data = await res.json();
    return data.assetId;
  };

  editor.addEventListener('paste', async (e) => {
    const file = Array.from(e.clipboardData?.files || []).find((f) => f.type.startsWith('image/'));
    if (!file) return; // let normal text paste through
    e.preventDefault();
    try {
      setStatus('Uploading image...');
      const assetId = await uploadAsset(file);
      insertNodeAtCursor(makeImg(assetId));
      await saveActive();
      setStatus('Image added');
    } catch (err) {
      console.error(err);
      setStatus('Image upload failed');
    }
  });

  const addNote = async () => {
    await flushSave();
    const created = await api('/api/notes', { method: 'POST', body: JSON.stringify({ title: 'New note', body: '' }) });
    notes.unshift(created);
    activeId = created.id;
    noteTitle.value = created.title;
    renderBody(created.body);
    renderList();
    setStatus('New note added');
    noteTitle.focus();
    noteTitle.select();
  };

  const deleteNote = async () => {
    if (!activeId) return;
    clearTimeout(saveTimer);
    dirty = false;
    await api(`/api/notes/${activeId}`, { method: 'DELETE' });
    await loadNotes();
    setStatus('Note deleted');
  };

  newNoteBtn.addEventListener('click', addNote);
  deleteNoteBtn.addEventListener('click', deleteNote);
  noteTitle.addEventListener('input', scheduleSave);
  editor.addEventListener('input', scheduleSave);

  loadNotes();

  return () => {
    clearTimeout(saveTimer);
    clearTimeout(statusTimeout);
    if (dirty) saveActive();
  };
}
