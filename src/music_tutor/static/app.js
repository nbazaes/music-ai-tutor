(() => {
  "use strict";

  const ALL_KEYS = [
    "C major", "G major", "D major", "A major", "E major", "B major",
    "F# major", "Db major", "Ab major", "Eb major", "Bb major", "F major",
    "A minor", "E minor", "B minor", "F# minor", "C# minor", "G# minor",
    "Eb minor", "Bb minor", "F minor", "C minor", "G minor", "D minor",
  ];

  const state = {
    songId: null,
    analysis: null,
    startBar: null,
    endBar: null,
    loopActive: false,
    editingBar: null,
    history: [],
    pollTimer: null,
  };

  const els = {
    songSelect: document.getElementById("songSelect"),
    audioFileInput: document.getElementById("audioFileInput"),
    geminiBadge: document.getElementById("geminiBadge"),
    statusBanner: document.getElementById("statusBanner"),
    statusText: document.getElementById("statusText"),
    emptyState: document.getElementById("emptyState"),
    songContent: document.getElementById("songContent"),
    songTitle: document.getElementById("songTitle"),
    bpmChip: document.getElementById("bpmChip"),
    barsChip: document.getElementById("barsChip"),
    uncertainChip: document.getElementById("uncertainChip"),
    keySelect: document.getElementById("keySelect"),
    switchRelativeBtn: document.getElementById("switchRelativeBtn"),
    audioPlayer: document.getElementById("audioPlayer"),
    selectionLabel: document.getElementById("selectionLabel"),
    loopToggleBtn: document.getElementById("loopToggleBtn"),
    clearSelectionBtn: document.getElementById("clearSelectionBtn"),
    sectionPills: document.getElementById("sectionPills"),
    barGrid: document.getElementById("barGrid"),
    chatContextLabel: document.getElementById("chatContextLabel"),
    chatMessages: document.getElementById("chatMessages"),
    chatForm: document.getElementById("chatForm"),
    chatInput: document.getElementById("chatInput"),
    chatSendBtn: document.getElementById("chatSendBtn"),
    resetChatBtn: document.getElementById("resetChatBtn"),
  };

  function populateKeyOptions(currentKey) {
    els.keySelect.innerHTML = "";
    const keys = ALL_KEYS.includes(currentKey) ? ALL_KEYS : [currentKey, ...ALL_KEYS];
    for (const k of keys) {
      const opt = document.createElement("option");
      opt.value = k;
      opt.textContent = k;
      if (k === currentKey) opt.selected = true;
      els.keySelect.appendChild(opt);
    }
  }

  function showStatus(msg) {
    els.statusText.textContent = msg;
    els.statusBanner.classList.remove("hidden");
  }

  function hideStatus() {
    els.statusBanner.classList.add("hidden");
  }

  async function fetchHealth() {
    try {
      const res = await fetch("/api/health");
      const data = await res.json();
      if (data.gemini_configured) {
        els.geminiBadge.textContent = `Gemini: ${data.model}`;
        els.geminiBadge.className = "badge badge-ok";
      } else {
        els.geminiBadge.textContent = "Falta GEMINI_API_KEY";
        els.geminiBadge.className = "badge badge-warn";
      }
    } catch {
      els.geminiBadge.textContent = "Backend desconectado";
      els.geminiBadge.className = "badge badge-warn";
    }
  }

  async function refreshSongList(selectId = null) {
    const res = await fetch("/api/songs");
    const songs = await res.json();
    els.songSelect.innerHTML = '<option value="">Seleccionar canción guardada…</option>';
    for (const s of songs) {
      const opt = document.createElement("option");
      opt.value = s.song_id;
      const meta = s.status === "ready" && s.key ? ` (${s.key}, ${Math.round(s.bpm)} BPM)` : ` [${s.status}]`;
      opt.textContent = `${s.filename}${meta}`;
      if (selectId && s.song_id === selectId) opt.selected = true;
      els.songSelect.appendChild(opt);
    }
  }

  async function loadSong(songId) {
    stopLoop();
    state.songId = songId;
    state.startBar = null;
    state.endBar = null;
    state.editingBar = null;
    state.history = [];
    renderChatHistory();

    const res = await fetch(`/api/songs/${encodeURIComponent(songId)}`);
    if (!res.ok) {
      showStatus("Esta canción todavía se está analizando o tuvo un error.");
      pollSongStatus(songId);
      return;
    }

    hideStatus();
    state.analysis = await res.json();
    els.audioPlayer.src = `/api/songs/${encodeURIComponent(songId)}/audio`;
    els.emptyState.classList.add("hidden");
    els.songContent.classList.remove("hidden");
    els.chatInput.disabled = false;
    els.chatSendBtn.disabled = false;

    renderSong();
  }

  function pollSongStatus(songId) {
    if (state.pollTimer) clearInterval(state.pollTimer);
    state.pollTimer = setInterval(async () => {
      try {
        const res = await fetch(`/api/songs/${encodeURIComponent(songId)}/status`);
        if (!res.ok) return;
        const st = await res.json();
        if (st.status === "ready") {
          clearInterval(state.pollTimer);
          state.pollTimer = null;
          hideStatus();
          await refreshSongList(songId);
          await loadSong(songId);
        } else if (st.status === "error") {
          clearInterval(state.pollTimer);
          state.pollTimer = null;
          showStatus(`Error: ${st.error || st.progress}`);
        } else {
          showStatus(`${st.filename}: ${st.progress || st.status}`);
        }
      } catch {
        // retry on next tick
      }
    }, 1500);
  }

  function renderSong() {
    const a = state.analysis;
    if (!a) return;

    els.songTitle.textContent = a.filename;
    const range = a.metadata && a.metadata.bpm_range;
    if (Array.isArray(range) && range.length === 2 && range[1] - range[0] > 15) {
      els.bpmChip.textContent = `${a.bpm} BPM (rango ${Math.round(range[0])}–${Math.round(range[1])})`;
    } else {
      els.bpmChip.textContent = `${a.bpm} BPM`;
    }
    els.barsChip.textContent = `${a.bars.length} compases`;

    const uncCount = a.bars.filter((b) => b.uncertain && !b.user_chord).length;
    if (uncCount > 0) {
      els.uncertainChip.textContent = `${uncCount} dudosos`;
      els.uncertainChip.classList.remove("hidden");
    } else {
      els.uncertainChip.classList.add("hidden");
    }

    populateKeyOptions(a.key.key);
    if (a.key.ambiguous_relative && !a.key.user_override && a.key.relative_key) {
      els.switchRelativeBtn.textContent = `Probar relativa: ${a.key.relative_key}`;
      els.switchRelativeBtn.dataset.relative = a.key.relative_key;
      els.switchRelativeBtn.classList.remove("hidden");
    } else {
      els.switchRelativeBtn.classList.add("hidden");
    }

    renderSectionPills();
    renderBarGrid();
    updateSelectionUI();
  }

  function renderSectionPills() {
    const a = state.analysis;
    els.sectionPills.innerHTML = "";
    if (!a || !a.bars.length) return;

    // Group contiguous bars by section
    const groups = [];
    for (const bar of a.bars) {
      const last = groups[groups.length - 1];
      if (last && last.label === bar.section) {
        last.endBar = bar.bar;
      } else {
        groups.push({ label: bar.section, startBar: bar.bar, endBar: bar.bar });
      }
    }

    for (const g of groups) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "section-pill";
      btn.textContent = `${g.label} (${g.startBar}–${g.endBar})`;
      btn.addEventListener("click", () => {
        state.startBar = g.startBar;
        state.endBar = g.endBar;
        updateSelectionUI();
        renderBarGrid();
        jumpToSelectionStart();
      });
      els.sectionPills.appendChild(btn);
    }
  }

  function renderBarGrid() {
    const a = state.analysis;
    els.barGrid.innerHTML = "";
    if (!a) return;

    let lastSection = null;
    for (const bar of a.bars) {
      if (bar.section !== lastSection) {
        const heading = document.createElement("div");
        heading.className = "section-heading";
        heading.textContent = bar.section;
        els.barGrid.appendChild(heading);
        lastSection = bar.section;
      }

      const card = document.createElement("div");
      card.className = "bar-card";
      card.dataset.bar = String(bar.bar);

      const isSelected =
        state.startBar !== null &&
        state.endBar !== null &&
        bar.bar >= state.startBar &&
        bar.bar <= state.endBar;
      if (isSelected) card.classList.add("selected");
      if (bar.user_chord) {
        card.classList.add("edited");
      } else if (bar.uncertain) {
        card.classList.add("uncertain");
      }

      const top = document.createElement("div");
      top.className = "bar-top";
      const metaSpan = document.createElement("span");
      metaSpan.textContent = `#${bar.bar} · ${bar.start.toFixed(1)}s · ${Math.round(bar.local_bpm || a.bpm)} BPM`;
      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "bar-edit-btn";
      editBtn.title = "Corregir acorde";
      editBtn.textContent = "✎";
      editBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        state.editingBar = bar.bar;
        renderBarGrid();
      });
      top.append(metaSpan, editBtn);
      card.appendChild(top);

      if (state.editingBar === bar.bar) {
        const form = document.createElement("form");
        form.className = "bar-edit-form";
        const input = document.createElement("input");
        input.type = "text";
        input.className = "bar-edit-input";
        input.value = bar.user_chord || bar.selected_chord;
        input.placeholder = "Ej: Am6(add9)";
        input.addEventListener("click", (ev) => ev.stopPropagation());
        input.addEventListener("keydown", (ev) => {
          if (ev.key === "Escape") {
            state.editingBar = null;
            renderBarGrid();
          }
        });
        const saveBtn = document.createElement("button");
        saveBtn.type = "submit";
        saveBtn.className = "btn btn-primary btn-sm";
        saveBtn.textContent = "OK";
        saveBtn.addEventListener("click", (ev) => ev.stopPropagation());
        form.append(input, saveBtn);
        form.addEventListener("submit", async (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          await saveBarChord(bar.bar, input.value.trim() || null);
        });
        card.appendChild(form);
        setTimeout(() => input.focus(), 0);
      } else {
        const chordRow = document.createElement("div");
        chordRow.className = "bar-chord-row";
        const chordEl = document.createElement("span");
        chordEl.className = "bar-chord";
        chordEl.textContent = bar.user_chord || bar.selected_chord;
        chordRow.appendChild(chordEl);

        if (bar.user_chord) {
          const badge = document.createElement("span");
          badge.className = "tag-edited";
          badge.textContent = "editado";
          chordRow.appendChild(badge);
        } else if (bar.uncertain) {
          const badge = document.createElement("span");
          badge.className = "tag-uncertain";
          badge.textContent = "?";
          badge.title = `Confianza baja (${Math.round(bar.confidence * 100)}%)`;
          chordRow.appendChild(badge);
        }
        card.appendChild(chordRow);
      }

      const notesEl = document.createElement("div");
      notesEl.className = "bar-notes";
      const bassTxt = bar.bass_notes.length ? bar.bass_notes.slice(0, 3).join(", ") : "—";
      const detTxt = bar.detected_notes.length ? bar.detected_notes.slice(0, 6).join(", ") : "—";
      const bassStrong = document.createElement("strong");
      bassStrong.textContent = "Bajo: ";
      notesEl.append(bassStrong, document.createTextNode(`${bassTxt} · Notas: ${detTxt}`));
      card.appendChild(notesEl);

      const confTrack = document.createElement("div");
      confTrack.className = "conf-track";
      const confFill = document.createElement("div");
      confFill.className = `conf-fill${bar.confidence < 0.58 ? " low" : ""}`;
      confFill.style.width = `${Math.round(bar.confidence * 100)}%`;
      confTrack.appendChild(confFill);
      card.appendChild(confTrack);

      card.addEventListener("click", (ev) => {
        if (state.editingBar !== null) return;
        handleBarClick(bar.bar, ev.shiftKey);
      });

      els.barGrid.appendChild(card);
    }
  }

  function handleBarClick(barNum, isShift) {
    if (isShift && state.startBar !== null) {
      state.startBar = Math.min(state.startBar, barNum);
      state.endBar = Math.max(state.endBar ?? state.startBar, barNum);
    } else if (state.startBar === barNum && state.endBar === barNum) {
      state.startBar = null;
      state.endBar = null;
      stopLoop();
    } else {
      state.startBar = barNum;
      state.endBar = barNum;
    }
    updateSelectionUI();
    renderBarGrid();
    if (state.startBar !== null) {
      jumpToSelectionStart();
    }
  }

  function getSelectionBounds() {
    if (!state.analysis || state.startBar === null || state.endBar === null) return null;
    const startObj = state.analysis.bars.find((b) => b.bar === state.startBar);
    const endObj = state.analysis.bars.find((b) => b.bar === state.endBar);
    if (!startObj || !endObj) return null;
    return { start: startObj.start, end: endObj.end };
  }

  function jumpToSelectionStart() {
    const bounds = getSelectionBounds();
    if (bounds && els.audioPlayer.readyState >= 1) {
      els.audioPlayer.currentTime = bounds.start;
    }
  }

  function stopLoop() {
    state.loopActive = false;
    els.loopToggleBtn.classList.remove("btn-loop-active");
    els.loopToggleBtn.textContent = "▶ Bucle fragmento";
  }

  function updateSelectionUI() {
    const a = state.analysis;
    if (!a) return;

    const bounds = getSelectionBounds();
    if (bounds) {
      els.selectionLabel.textContent =
        `Fragmento: compases ${state.startBar}–${state.endBar} (${bounds.start.toFixed(1)}s – ${bounds.end.toFixed(1)}s)`;
      els.loopToggleBtn.disabled = false;
      els.clearSelectionBtn.disabled = false;
      els.chatContextLabel.textContent = `${a.key.key} · Compases ${state.startBar}–${state.endBar}`;
    } else {
      els.selectionLabel.textContent =
        "Clic en un compás (y Shift+clic en otro) para seleccionar un fragmento";
      els.loopToggleBtn.disabled = true;
      els.clearSelectionBtn.disabled = true;
      els.chatContextLabel.textContent = `${a.key.key} · Canción completa (${a.bars.length} compases)`;
    }
  }

  async function saveBarChord(barNum, userChord) {
    if (!state.songId) return;
    const res = await fetch(`/api/songs/${encodeURIComponent(state.songId)}/bars/${barNum}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ user_chord: userChord }),
    });
    if (res.ok) {
      state.analysis = await res.json();
      state.editingBar = null;
      renderSong();
    }
  }

  async function updateSongKey(newKey) {
    if (!state.songId || !newKey) return;
    const res = await fetch(`/api/songs/${encodeURIComponent(state.songId)}/key`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: newKey }),
    });
    if (res.ok) {
      state.analysis = await res.json();
      renderSong();
      refreshSongList(state.songId);
    }
  }

  function renderChatHistory() {
    els.chatMessages.innerHTML = "";
    if (!state.history.length) {
      const div = document.createElement("div");
      div.className = "msg msg-system";
      div.textContent = "Selecciona un rango de compases y pregúntale al tutor sobre la armonía.";
      els.chatMessages.appendChild(div);
      return;
    }
    for (const msg of state.history) {
      const div = document.createElement("div");
      const cls =
        msg.role === "user"
          ? "msg-user"
          : msg.role === "error"
            ? "msg-error"
            : "msg-model";
      div.className = `msg ${cls}`;
      div.textContent = msg.content;
      els.chatMessages.appendChild(div);
    }
    els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
  }

  async function sendQuestion(question) {
    if (!state.songId || !question.trim()) return;
    const priorHistory = state.history.filter((m) => m.role === "user" || m.role === "model");
    state.history.push({ role: "user", content: question.trim() });
    renderChatHistory();

    const loadingDiv = document.createElement("div");
    loadingDiv.className = "msg msg-system";
    loadingDiv.textContent = "Consultando al tutor…";
    els.chatMessages.appendChild(loadingDiv);
    els.chatMessages.scrollTop = els.chatMessages.scrollHeight;

    els.chatInput.disabled = true;
    els.chatSendBtn.disabled = true;

    try {
      const res = await fetch(`/api/songs/${encodeURIComponent(state.songId)}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: question.trim(),
          start_bar: state.startBar,
          end_bar: state.endBar,
          history: priorHistory,
        }),
      });
      const rawText = await res.text();
      let data = {};
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch {
        data = {};
      }

      if (!res.ok) {
        const msg =
          data.detail ||
          `El servidor devolvió un error (${res.status}). Inténtalo de nuevo en unos segundos.`;
        state.history.push({ role: "error", content: msg });
      } else {
        state.history.push({ role: "model", content: data.answer });
      }
    } catch {
      state.history.push({
        role: "error",
        content: "No se pudo conectar con el servidor local. Comprueba que `music-tutor serve` siga activo.",
      });
    } finally {
      els.chatInput.disabled = false;
      els.chatSendBtn.disabled = false;
      renderChatHistory();
      els.chatInput.focus();
    }
  }

  // Real-time loop + active bar highlight
  els.audioPlayer.addEventListener("timeupdate", () => {
    const t = els.audioPlayer.currentTime;
    const bounds = getSelectionBounds();
    if (state.loopActive && bounds && t >= bounds.end - 0.04) {
      els.audioPlayer.currentTime = bounds.start;
      if (els.audioPlayer.paused) els.audioPlayer.play().catch(() => {});
    }

    if (!state.analysis) return;
    const active = state.analysis.bars.find((b) => t >= b.start && t < b.end);
    const activeBarNum = active ? String(active.bar) : null;
    for (const card of els.barGrid.querySelectorAll(".bar-card")) {
      card.classList.toggle("playing", card.dataset.bar === activeBarNum);
    }
  });

  // Event bindings
  els.audioFileInput.addEventListener("change", async (ev) => {
    const file = ev.target.files && ev.target.files[0];
    if (!file) return;
    showStatus(`Subiendo ${file.name}…`);
    const formData = new FormData();
    formData.append("file", file);
    try {
      const res = await fetch("/api/songs", { method: "POST", body: formData });
      const data = await res.json();
      if (!res.ok) {
        showStatus(`Error al subir: ${data.detail || res.statusText}`);
        return;
      }
      await refreshSongList(data.song_id);
      if (data.status === "ready") {
        await loadSong(data.song_id);
      } else {
        showStatus(`${data.filename}: ${data.progress}`);
        pollSongStatus(data.song_id);
      }
    } catch (err) {
      showStatus(`Error de conexión: ${err.message}`);
    } finally {
      ev.target.value = "";
    }
  });

  els.songSelect.addEventListener("change", () => {
    if (els.songSelect.value) loadSong(els.songSelect.value);
  });

  els.keySelect.addEventListener("change", () => {
    updateSongKey(els.keySelect.value);
  });

  els.switchRelativeBtn.addEventListener("click", () => {
    const rel = els.switchRelativeBtn.dataset.relative;
    if (rel) updateSongKey(rel);
  });

  els.loopToggleBtn.addEventListener("click", () => {
    const bounds = getSelectionBounds();
    if (!bounds) return;
    if (state.loopActive) {
      stopLoop();
      els.audioPlayer.pause();
    } else {
      state.loopActive = true;
      els.loopToggleBtn.classList.add("btn-loop-active");
      els.loopToggleBtn.textContent = "⏹ Detener bucle";
      els.audioPlayer.currentTime = bounds.start;
      els.audioPlayer.play().catch(() => {});
    }
  });

  els.clearSelectionBtn.addEventListener("click", () => {
    stopLoop();
    state.startBar = null;
    state.endBar = null;
    updateSelectionUI();
    renderBarGrid();
  });

  els.chatForm.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const q = els.chatInput.value.trim();
    if (!q) return;
    els.chatInput.value = "";
    sendQuestion(q);
  });

  els.chatInput.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" && !ev.shiftKey) {
      ev.preventDefault();
      els.chatForm.requestSubmit();
    }
  });

  els.resetChatBtn.addEventListener("click", () => {
    state.history = [];
    renderChatHistory();
  });

  for (const chip of document.querySelectorAll(".prompt-chip")) {
    chip.addEventListener("click", () => {
      if (!state.songId || els.chatInput.disabled) return;
      sendQuestion(chip.dataset.prompt || "");
    });
  }

  // Init
  fetchHealth();
  refreshSongList();
})();
