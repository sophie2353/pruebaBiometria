(() => {
  const API_URL = 'https://apisimulacion-3re4.onrender.com';
  const ROLE = document.body.dataset.role || 'ADMIN'; // 'ADMIN' | 'SUPERVISOR'
  const ES_ADMIN = ROLE === 'ADMIN';

  // 1. VALIDACIÓN BIOMÉTRICA
  const bio = typeof SodieBiometria !== 'undefined' ? SodieBiometria : window.SodieBiometria;
  const sesion = bio?.obtenerSesion?.();
  const isAdminParam = new URLSearchParams(window.location.search).get('admin') === 'true';
  if (
    !sesion ||
    (ES_ADMIN && sesion.role !== 'ADMIN') ||
    (!ES_ADMIN && !['SUPERVISOR', 'ADMIN'].includes(sesion.role))
  ) {
    window.location.href = '/index.html';
    return;
  }

  if (!ES_ADMIN && (isAdminParam || sesion.role === 'ADMIN')) {
    const backBtn = document.getElementById('btn-back-admin');
    if (backBtn) {
      backBtn.classList.remove('hidden');
      backBtn.addEventListener('click', () => { window.location.href = '/admin.html'; });
    }
  }

  // 2. UTILIDADES SEGURAS
  const COPY_MAP = new Map();
  const PENDING_KEY = `seryx_audit_pending_${ROLE}`;
  const QUEUED_LOCAL_KEY = `seryx_audit_queued_local_${ROLE}`;
  let pendingRows = [];
  let queuedRows = [];

  function esc(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function mostrarToast(msg) {
    const t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(window._tTimer);
    window._tTimer = setTimeout(() => t.classList.add('hidden'), 3200);
  }

  function setCopy(key, text) {
    COPY_MAP.set(key, String(text || ''));
    return key;
  }

  async function copiarConFallback(txt, btn) {
    if (!txt) return mostrarToast('Sin dato para copiar');
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(txt);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      const ta = document.createElement('textarea');
      ta.value = txt;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      document.body.removeChild(ta);
    }
    if (!ok) return mostrarToast('No se pudo copiar automáticamente');
    if (btn) {
      const prev = btn.textContent;
      btn.textContent = '✓ Copiado';
      setTimeout(() => { btn.textContent = prev; }, 1300);
    } else {
      mostrarToast('✓ Copiado');
    }
  }

  // 3. SANITIZACIÓN DE CLAVE STAFF (EVITA ERROR ISO-8859-1 EN FETCH)
  function limpiarClaveStaff(raw) {
    return String(raw || '').replace(/[\u200B-\u200D\uFEFF\r\n\t]/g, '').trim();
  }

  function tieneNoLatin1(str) {
    return /[^\x00-\xFF]/.test(str);
  }

  function pedirClaveStaff() {
    const raw = prompt('Clave de Acceso Staff (sin emojis ni símbolos raros):') || '';
    const cleaned = limpiarClaveStaff(raw);
    if (!cleaned) return '';
    if (tieneNoLatin1(cleaned)) {
      mostrarToast('❌ La clave tiene un carácter no válido (emoji o símbolo especial).');
      return '';
    }
    localStorage.setItem('seryx_staff_key', cleaned);
    return cleaned;
  }

  async function staffFetch(url, options = {}) {
    let key = limpiarClaveStaff(localStorage.getItem('seryx_staff_key') || '');

    if (key && tieneNoLatin1(key)) {
      localStorage.removeItem('seryx_staff_key');
      mostrarToast('⚠️ La clave guardada tenía un carácter inválido. Ingrésala de nuevo.');
      key = '';
    }

    if (!key) {
      key = pedirClaveStaff();
      if (!key) throw new Error('Clave Staff vacía o con caracteres inválidos.');
    }

    const cleanHeaders = {};
    Object.entries(options.headers || {}).forEach(([k, v]) => {
      cleanHeaders[k] = String(v ?? '').replace(/[^\x00-\xFF]/g, '');
    });
    cleanHeaders['x-staff-key'] = key;

    const res = await fetch(url, { ...options, headers: cleanHeaders });

    if (res.status === 401) {
      localStorage.removeItem('seryx_staff_key');
      mostrarToast('❌ Clave Staff incorrecta. Reingrésala en Accesos.');
    } else if (res.status === 503) {
      mostrarToast('⚠️ Falta configurar STAFF_API_SECRET en Render.');
    }
    return res;
  }

  // 4. NAVEGACIÓN DE PESTAÑAS
  document.querySelectorAll('.nav-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.nav-tab').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.view-panel').forEach((p) => p.classList.remove('active'));
      tab.classList.add('active');
      document.getElementById(tab.dataset.target)?.classList.add('active');
    });
  });

  // 5. CONSTRUCCIÓN DE ENLACE LEAD + MENSAJES EN FRÍO
  function buildLeadLink(l) {
    if (l.leadUrl) return l.leadUrl;
    const base = window.location.origin || '';
    return `${base}/calculadora.html?leadId=${encodeURIComponent(l.leadId || '')}`;
  }

  function buildAuditText(l) {
    if (l.auditSummary) return l.auditSummary;
    if (l.errorSummary) return l.errorSummary;
    const parts = [];
    if (l.auditDetails?.brokenButtons?.length) {
      parts.push(`${l.auditDetails.brokenButtons.length} botón(es)/enlace(s) sin destino`);
    }
    if (l.auditDetails?.formIssues?.length) {
      parts.push(`${l.auditDetails.formIssues.length} fallo(s) en formulario`);
    }
    if (l.auditDetails?.slowLoad) {
      parts.push('carga lenta en móvil');
    }
    return parts.length
      ? parts.join(', ')
      : 'fricción técnica en botones, formularios y carga móvil que corta el recorrido de compra';
  }

  function buildColdMessages(l, canal) {
    const web = l.website || l.company || 'tu web';
    const emp = l.company || web;
    const fallo = buildAuditText(l);
    const link = buildLeadLink(l);

    if (canal === 'gmail') {
      const subject = `Error detectado en ${web}`;
      const body = l.coldMessage || `Hola,\n\nAl revisar ${web} hoy detectamos un problema activo en el recorrido de compra: ${fallo}.\n\nNormalmente Analytics no avisa esto a tiempo y se escapan ventas en los últimos clics. Armé un diagnóstico con el impacto mensual estimado para ${emp} y cómo frenarlo en 24h:\n\n${link}\n\nUn saludo,\nSERYX`;
      return { subject, gmail: body };
    }

    const igMsg = l.coldMessageIg || l.coldMessage || `Hola, estuve revisando ${web} y noté un fallo técnico que les está haciendo perder clientes antes de cerrar (${fallo}).\n\nArmé un diagnóstico con el cálculo mensual estimado de esa fuga para ${emp}: ${link}`;
    const liMsg = l.coldMessageLinkedin || `Hola, revisé el embudo web de ${emp} (${web}) y detectamos un fallo técnico silencioso: ${fallo}.\n\nCuando eso pasa, entre un 10% y un 20% del tráfico listo para cerrar se va sin avisar. Te dejo el diagnóstico con los números estimados y cómo detectarlo en vivo en 24h: ${link}`;

    return { ig: igMsg, linkedin: liMsg };
  }

  // Compatibilidad con botones antiguos
  window.copiarTexto = (txt, btn) => copiarConFallback(txt, btn);
  window.copiarMensaje = (tipo, empresa, btn) => {
    const emp = empresa || 'tu web';
    const msg = tipo === 'CONTACTO'
      ? `Hola, revisé la web de ${emp} y detectamos fallos técnicos donde suelen perderse leads en botones y formularios. Te dejo el diagnóstico en vivo en 24h sin llamadas.`
      : `Hola, vi que revisaste el diagnóstico de ${emp}. ¿Te queda alguna duda para activar la auditoría de 24h ($450 acreditables al 100%) y detectar las fugas reales de tu web?`;
    copiarConFallback(msg, btn);
  };

  // 6. ALMACENAMIENTO LOCAL DE LA TABLA DE FALLOS (PENDIENTES + EN COLA CRON)
  function leerArrayLocal(storageKey) {
    try {
      const parsed = JSON.parse(localStorage.getItem(storageKey) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function guardarPendingLocal() {
    localStorage.setItem(PENDING_KEY, JSON.stringify(pendingRows));
  }

  function guardarQueuedLocal() {
    localStorage.setItem(QUEUED_LOCAL_KEY, JSON.stringify(queuedRows));
  }

  function normalizarFilaPendiente(r, idx) {
    return {
      leadId: r.leadId || r.id || `TMP-${Date.now().toString(36).slice(-4).toUpperCase()}${idx}`,
      website: r.website || '',
      instagram: r.instagram || '',
      email: r.email || '',
      niche: r.niche || '',
      country: r.country || '',
      city: r.city || '',
      auditSummary: r.auditSummary || r.errorSummary || '',
      auditDetails: r.auditDetails || null,
      progressPct: r.progressPct ?? null,
      exitPct: r.exitPct ?? null,
      selected: r.selected !== false
    };
  }

  function mergePendientes(serverRows = []) {
    const localRows = leerArrayLocal(PENDING_KEY);
    const map = new Map();

    serverRows.forEach((r, i) => {
      const row = normalizarFilaPendiente(r, i);
      map.set(row.leadId, row);
    });

    localRows.forEach((r, i) => {
      const row = normalizarFilaPendiente(r, i);
      if (map.has(row.leadId)) {
        const srv = map.get(row.leadId);
        map.set(row.leadId, {
          ...srv,
          website: row.website || srv.website,
          instagram: row.instagram || srv.instagram,
          email: row.email || srv.email,
          niche: row.niche || srv.niche,
          country: row.country || srv.country,
          city: row.city || srv.city,
          selected: row.selected
        });
      } else {
        map.set(row.leadId, row);
      }
    });

    pendingRows = Array.from(map.values());
    guardarPendingLocal();
  }

  function renderAuditTable() {
    const tbody = document.getElementById('audit-table-body');
    const emptyMsg = document.getElementById('audit-empty-msg');
    const wrap = document.getElementById('audit-table-wrap');
    const badge = document.getElementById('count-pending-audit');
    if (badge) badge.textContent = `${pendingRows.length} pend.`;
    if (!tbody) return;

    if (!pendingRows.length) {
      tbody.innerHTML = '';
      wrap?.classList.add('hidden');
      emptyMsg?.classList.remove('hidden');
      return;
    }

    wrap?.classList.remove('hidden');
    emptyMsg?.classList.add('hidden');

    const contactField = ES_ADMIN ? 'email' : 'instagram';
    const contactPlaceholder = ES_ADMIN ? 'contacto@empresa.com' : '@usuario_ig';
    const contactType = ES_ADMIN ? 'email' : 'text';

    tbody.innerHTML = pendingRows.map((row, idx) => {
      const metaFallo = [
        row.progressPct !== null ? `Avance ${row.progressPct}%` : '',
        row.exitPct !== null ? `Salida ${row.exitPct}%` : ''
      ].filter(Boolean).join(' • ');

      return `
        <tr data-row-idx="${idx}">
          <td class="col-check">
            <input type="checkbox" data-field="selected" ${row.selected ? 'checked' : ''} aria-label="Incluir fila" />
          </td>
          <td class="col-id">
            <strong>${esc(row.leadId)}</strong>
            ${metaFallo ? `<small>${esc(metaFallo)}</small>` : ''}
          </td>
          <td>
            <input type="url" class="tbl-input wide" data-field="website" value="${esc(row.website)}" placeholder="https://web.com" />
            ${row.auditSummary ? `<small class="tbl-err">${esc(row.auditSummary)}</small>` : ''}
          </td>
          <td>
            <input type="${contactType}" class="tbl-input" data-field="${contactField}" value="${esc(row[contactField])}" placeholder="${contactPlaceholder}" />
          </td>
          <td>
            <input type="text" class="tbl-input sm" data-field="niche" value="${esc(row.niche)}" placeholder="Ej. Dental" />
          </td>
          <td>
            <input type="text" class="tbl-input sm" data-field="country" value="${esc(row.country)}" placeholder="${ES_ADMIN ? 'Ej. México' : 'Ej. España'}" />
          </td>
          <td>
            <input type="text" class="tbl-input sm" data-field="city" value="${esc(row.city)}" placeholder="${ES_ADMIN ? 'Ej. CDMX' : 'Ej. Madrid'}" />
          </td>
          <td class="col-del">
            <button type="button" class="mini-btn" data-action="remove-row" data-row-idx="${idx}" title="Quitar fila">✕</button>
          </td>
        </tr>
      `;
    }).join('');
  }

  function renderQueuedList() {
    const listEl = document.getElementById('list-queued');
    const countEl = document.getElementById('count-queued');
    if (countEl) countEl.textContent = `${queuedRows.length}`;
    if (!listEl) return;

    if (!queuedRows.length) {
      listEl.innerHTML = '<div class="empty-box">Nada esperando el próximo corte de las 8:00 AM.</div>';
      return;
    }

    listEl.innerHTML = queuedRows.map((l) => {
      const canal = ES_ADMIN
        ? 'GMAIL'
        : (l.channel === 'instagram_linkedin' ? 'IG + LINKEDIN' : 'SOLO IG');
      const contacto = ES_ADMIN ? (l.email || 'Sin correo') : (l.instagram || 'Sin IG');
      const ubicacion = [l.niche, l.city, l.country].filter(Boolean).join(' • ') || 'Sin clasificar';
      const localTag = l._localOnly ? ' (borrador local)' : '';
      return `
        <div class="feed-item">
          <div style="min-width:0;">
            <strong>${esc(l.leadId)} • ${esc(l.website || l.company || 'Web')}${esc(localTag)}</strong>
            <small style="display:block;">${esc(contacto)} • ${esc(ubicacion)}</small>
          </div>
          <span class="badge badge-accent">${canal}</span>
        </div>
      `;
    }).join('');
  }

  // Listeners de la tabla editable (no re-renderiza al escribir para no perder el foco en móvil)
  const auditBody = document.getElementById('audit-table-body');
  auditBody?.addEventListener('input', (e) => {
    const tr = e.target.closest('tr[data-row-idx]');
    const field = e.target.dataset.field;
    if (!tr || !field || field === 'selected') return;
    const idx = Number(tr.dataset.rowIdx);
    if (!pendingRows[idx]) return;
    pendingRows[idx][field] = e.target.value;
    guardarPendingLocal();
  });

  auditBody?.addEventListener('change', (e) => {
    const tr = e.target.closest('tr[data-row-idx]');
    if (!tr || e.target.dataset.field !== 'selected') return;
    const idx = Number(tr.dataset.rowIdx);
    if (!pendingRows[idx]) return;
    pendingRows[idx].selected = e.target.checked;
    guardarPendingLocal();
  });

  auditBody?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action="remove-row"]');
    if (!btn) return;
    const idx = Number(btn.dataset.rowIdx);
    pendingRows.splice(idx, 1);
    guardarPendingLocal();
    renderAuditTable();
  });

  document.getElementById('btn-add-audit-row')?.addEventListener('click', () => {
    pendingRows.push(normalizarFilaPendiente({ website: '', selected: true }, pendingRows.length));
    guardarPendingLocal();
    renderAuditTable();
  });

  // Enviar tabla final al backend / CRON (8am -> 8am)
  document.getElementById('btn-submit-audit-batch')?.addEventListener('click', async () => {
    const st = document.getElementById('audit-batch-status');
    const channelSelect = document.getElementById('audit-channel-select');
    const canal = ES_ADMIN ? 'gmail' : (channelSelect?.value || 'instagram');

    const contactField = ES_ADMIN ? 'email' : 'instagram';
    const selectedRows = pendingRows.filter((r) => r.selected);

    if (!selectedRows.length) {
      return mostrarToast('Marca al menos una fila para enviar.');
    }

    const ready = selectedRows.filter((r) => r.website.trim() && (r[contactField] || '').trim());
    if (!ready.length) {
      return mostrarToast(
        ES_ADMIN
          ? 'Llena Web y Correo (Gmail) en al menos una fila.'
          : 'Llena Web e Instagram en al menos una fila.'
      );
    }

    const items = ready.map((r) => ({
      leadId: r.leadId,
      website: r.website.trim(),
      email: ES_ADMIN ? r.email.trim() : '',
      instagram: ES_ADMIN ? '' : r.instagram.trim(),
      niche: r.niche.trim(),
      country: r.country.trim(),
      city: r.city.trim(),
      channel: canal,
      outreachChannel: canal,
      auditSummary: r.auditSummary || '',
      auditDetails: r.auditDetails || null,
      progressPct: r.progressPct,
      exitPct: r.exitPct
    }));

    if (st) st.textContent = '⏳ Subiendo lote a base de datos para el CRON (8:00 AM)...';

    const idsEnviados = new Set(ready.map((r) => r.leadId));
    try {
      const res = await staffFetch(`${API_URL}/api/outreach/audit-batch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ owner: ROLE, channel: canal, items })
      });

      if (res.status === 404) {
        // Backend aún no actualizado en Render -> borrador local honesto
        queuedRows = [...items.map((it) => ({ ...it, _localOnly: true })), ...queuedRows];
        guardarQueuedLocal();
        pendingRows = pendingRows.filter((r) => !idsEnviados.has(r.leadId));
        guardarPendingLocal();
        renderAuditTable();
        renderQueuedList();
        if (st) st.textContent = '⚠️ Backend /api/outreach/audit-batch pendiente en Render. Guardado como borrador local.';
        return;
      }

      const data = await res.json();
      if (!data.ok) {
        if (st) st.textContent = `❌ ${data.error || 'No se pudo subir el lote.'}`;
        return;
      }

      pendingRows = pendingRows.filter((r) => !idsEnviados.has(r.leadId));
      guardarPendingLocal();
      queuedRows = [...items, ...queuedRows.filter((q) => !idsEnviados.has(q.leadId))];
      guardarQueuedLocal();
      if (st) st.textContent = `✅ ${items.length} lead(s) en cola. Regresan con link + mensaje en el próximo corte de las 8:00 AM.`;
      mostrarToast(`✅ ${items.length} enviados al CRON 8am`);
      renderAuditTable();
      renderQueuedList();
      cargarLeads();
    } catch (err) {
      if (st) st.textContent = `❌ ${err.message || 'Error conectando con Render.'}`;
    }
  });

  // 7. DELEGACIÓN GLOBAL DE BOTONES (COPIAR / ACCIONES DE LEADS)
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;

    if (action === 'copy-key') {
      const txt = COPY_MAP.get(btn.dataset.copyKey) || '';
      copiarConFallback(txt, btn);
    } else if (action === 'mark-sent') {
      window.marcarEnviadoLocal(btn.dataset.leadId, btn);
    } else if (action === 'positive') {
      window.marcarPositivo(btn.dataset.leadId);
    } else if (action === 'discard') {
      window.descartarLead(btn.dataset.leadId);
    } else if (action === 'seg-done') {
      window.marcarSeguimientoListo(btn.dataset.leadId);
    }
  });

  // 8. ACCIONES SOBRE LEADS
  window.marcarEnviadoLocal = (leadId, btn) => {
    const done = leerArrayLocal(`seryx_sent_${ROLE}`);
    if (!done.includes(leadId)) done.push(leadId);
    localStorage.setItem(`seryx_sent_${ROLE}`, JSON.stringify(done));
    if (btn) {
      btn.textContent = '✓ Enviado';
      btn.disabled = true;
    }
    mostrarToast(`${leadId} marcado como contactado`);
  };

  window.marcarPositivo = async (leadId) => {
    try {
      const res = await staffFetch(`${API_URL}/api/outreach/positive`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leadId })
      });
      const data = await res.json();
      if (data.ok) {
        mostrarToast(`✅ Link enviado a ${leadId} y seguimiento activo`);
        cargarLeads();
      } else {
        mostrarToast(`❌ ${data.error || 'No se pudo actualizar el lead'}`);
      }
    } catch {
      mostrarToast('❌ Error conectando con Render');
    }
  };

  window.descartarLead = async (leadId) => {
    try {
      const res = await staffFetch(`${API_URL}/api/outreach/discard`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leadId })
      });
      const data = await res.json();
      if (data.ok) {
        mostrarToast(`${leadId} movido a Rechazos`);
        cargarLeads();
      }
    } catch {
      mostrarToast('❌ Error descartando lead');
    }
  };

  window.marcarSeguimientoListo = (leadId) => {
    const done = leerArrayLocal(`seryx_seg_done_${ROLE}`);
    if (!done.includes(leadId)) done.push(leadId);
    localStorage.setItem(`seryx_seg_done_${ROLE}`, JSON.stringify(done));
    mostrarToast(`✓ Seguimiento de ${leadId} completado`);
    cargarLeads();
  };

  // 9. CARGAR LEADS DESDE RENDER (AISLADO POR ROLE)
  async function cargarLeads() {
    // Render inmediato de borradores locales mientras Render responde
    mergePendientes([]);
    queuedRows = leerArrayLocal(QUEUED_LOCAL_KEY);
    renderAuditTable();
    renderQueuedList();

    try {
      const res = await staffFetch(`${API_URL}/api/outreach/leads?owner=${ROLE}`);
      const data = await res.json();
      if (!data.ok) return;

      // Actualiza tabla de clasificación y cola CRON si el backend ya los envía
      if (Array.isArray(data.auditPending)) {
        mergePendientes(data.auditPending);
        renderAuditTable();
      }
      if (Array.isArray(data.auditQueued)) {
        const localOnly = leerArrayLocal(QUEUED_LOCAL_KEY).filter((q) => q._localOnly);
        queuedRows = [...data.auditQueued, ...localOnly];
        renderQueuedList();
      }

      const sentLocal = leerArrayLocal(`seryx_sent_${ROLE}`);
      const segDoneLocal = leerArrayLocal(`seryx_seg_done_${ROLE}`);

      // Mezcla leads devueltos por CRON (auditReady) + dailyManual existentes sin duplicar
      const mergedMap = new Map();
      [...(data.auditReady || []), ...(data.dailyManual || [])].forEach((l) => {
        if (l?.leadId && !mergedMap.has(l.leadId)) mergedMap.set(l.leadId, l);
      });
      const daily = Array.from(mergedMap.values());

      const segs = [...(data.followUp72h || []), ...(data.followUp7d || [])];
      const active = data.activeLeads || [];

      const segPendientes = segs.filter((l) => !segDoneLocal.includes(l.leadId));
      const segListos = segs.filter((l) => segDoneLocal.includes(l.leadId));

      // KPIs Inicio
      const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
      setTxt('kpi-week', daily.length + active.length);
      setTxt('kpi-replies', active.length);
      setTxt('kpi-followups', segPendientes.length);
      setTxt('count-hoy', `${daily.length} hoy`);

      // A) Contactos liberados por CRON (Link generado al final + sección de mensaje en frío abajo)
      const listHoy = document.getElementById('list-hoy');
      if (listHoy) {
        listHoy.innerHTML = daily.length ? daily.map((l) => {
          const ya = sentLocal.includes(l.leadId);
          const canal = ES_ADMIN
            ? 'gmail'
            : (l.outreachChannel || l.channel || (l.linkedin ? 'instagram_linkedin' : 'instagram'));
          const canalLabel = ES_ADMIN
            ? 'GMAIL'
            : (canal === 'instagram_linkedin' ? 'IG + LINKEDIN' : 'SOLO IG');

          const link = buildLeadLink(l);
          const msgs = buildColdMessages(l, canal);
          const ubicacion = [l.niche, l.city, l.country].filter(Boolean).join(' • ');
          const falloTxt = l.auditSummary || l.errorSummary || '';

          const kLink = setCopy(`link:${l.leadId}`, link);
          const kEmail = setCopy(`email:${l.leadId}`, l.email || '');
          const kIg = setCopy(`ig:${l.leadId}`, l.instagram || '');
          const kLi = setCopy(`li:${l.leadId}`, l.linkedin || '');

          let msgHtml = '';
          if (ES_ADMIN) {
            const kSubj = setCopy(`subj:${l.leadId}`, msgs.subject);
            const kGm = setCopy(`gm:${l.leadId}`, msgs.gmail);
            msgHtml = `
              <div class="msg-box">
                <div class="msg-head">
                  <span>Mensaje en frío (Gmail)</span>
                  <div class="copy-row">
                    <button type="button" class="mini-btn" data-action="copy-key" data-copy-key="${kSubj}">Copiar Asunto</button>
                    <button type="button" class="mini-btn white" data-action="copy-key" data-copy-key="${kGm}">Copiar Mensaje</button>
                  </div>
                </div>
                <small class="msg-subject"><strong>Asunto:</strong> ${esc(msgs.subject)}</small>
                <div class="msg-body">${esc(msgs.gmail)}</div>
              </div>
            `;
          } else {
            const kMsgIg = setCopy(`mig:${l.leadId}`, msgs.ig);
            msgHtml = `
              <div class="msg-box">
                <div class="msg-head">
                  <span>Mensaje en frío (Instagram)</span>
                  <button type="button" class="mini-btn white" data-action="copy-key" data-copy-key="${kMsgIg}">Copiar IG</button>
                </div>
                <div class="msg-body">${esc(msgs.ig)}</div>
              </div>
            `;
            if (canal === 'instagram_linkedin') {
              const kMsgLi = setCopy(`mli:${l.leadId}`, msgs.linkedin);
              msgHtml += `
                <div class="msg-box">
                  <div class="msg-head">
                    <span>Mensaje en frío (LinkedIn)</span>
                    <button type="button" class="mini-btn white" data-action="copy-key" data-copy-key="${kMsgLi}">Copiar LinkedIn</button>
                  </div>
                  <div class="msg-body">${esc(msgs.linkedin)}</div>
                </div>
              `;
            }
          }

          const contactButtons = ES_ADMIN
            ? `<button type="button" class="mini-btn" data-action="copy-key" data-copy-key="${kEmail}">Correo</button>`
            : `<button type="button" class="mini-btn" data-action="copy-key" data-copy-key="${kIg}">IG</button>${canal === 'instagram_linkedin' && l.linkedin ? `<button type="button" class="mini-btn" data-action="copy-key" data-copy-key="${kLi}">LinkedIn</button>` : ''}`;

          return `
            <div class="lead-card">
              <div class="lead-head">
                <strong>${esc(l.leadId)} • ${esc(l.company || l.website || l.name || 'Sin nombre')}</strong>
                <span class="badge badge-accent">${canalLabel}</span>
              </div>
              <small>${esc(l.website || '')}${ubicacion ? ' • ' + esc(ubicacion) : ''}</small>
              <small>${ES_ADMIN ? esc(l.email || 'Sin correo') : esc(l.instagram || 'Sin IG')}${falloTxt ? ' • Fallo: ' + esc(falloTxt) : ''}</small>

              <div class="lead-link-row">
                <span class="lead-link-txt">${esc(link)}</span>
                <button type="button" class="mini-btn" data-action="copy-key" data-copy-key="${kLink}">Copiar Link</button>
              </div>

              ${msgHtml}

              <div class="copy-row">
                ${contactButtons}
                <button type="button" class="mini-btn white" ${ya ? 'disabled' : ''} data-action="mark-sent" data-lead-id="${esc(l.leadId)}">${ya ? '✓ Enviado' : 'Marcar Enviado'}</button>
                <button type="button" class="mini-btn" data-action="positive" data-lead-id="${esc(l.leadId)}">✓ Respondió</button>
                <button type="button" class="mini-btn" data-action="discard" data-lead-id="${esc(l.leadId)}">✕</button>
              </div>
            </div>`;
        }).join('') : '<div class="empty-box">No hay contactos liberados por el CRON hoy todavía.</div>';
      }

      // B) Seguimientos Activos + Listos
      const listSeg = document.getElementById('list-seguimiento');
      if (listSeg) {
        listSeg.innerHTML = segPendientes.length ? segPendientes.map((l) => {
          const emp = l.company || l.website || 'tu web';
          const link = buildLeadLink(l);
          const segMsg = `Hola, vi que revisaste el diagnóstico de ${emp}. ¿Te queda alguna duda técnica para activar la auditoría de 24h ($450 acreditables al 100%)? Tu enlace sigue activo aquí: ${link}`;
          const kSeg = setCopy(`seg:${l.leadId}`, segMsg);
          return `
            <div class="lead-card">
              <div class="lead-head">
                <strong>${esc(l.leadId)} • ${esc(l.company || l.name)}</strong>
                <span class="badge">${esc(l.progress)}% • ${l.progress > 80 ? 'DÍA 7' : '72H'}</span>
              </div>
              <div class="copy-row">
                <button type="button" class="mini-btn" data-action="copy-key" data-copy-key="${kSeg}">Copiar Seguimiento</button>
                <button type="button" class="mini-btn white" data-action="seg-done" data-lead-id="${esc(l.leadId)}">✓ Marcar Listo</button>
                <button type="button" class="mini-btn" data-action="discard" data-lead-id="${esc(l.leadId)}">Descartar</button>
              </div>
            </div>
          `;
        }).join('') : '<div class="empty-box">Sin alertas de seguimiento pendientes.</div>';
      }

      const listSegDone = document.getElementById('list-seguimiento-done');
      if (listSegDone) {
        listSegDone.innerHTML = segListos.length ? segListos.map((l) => `
          <div class="feed-item">
            <div><strong>${esc(l.leadId)} • ${esc(l.company || l.name)}</strong><small>Avance: ${esc(l.progress)}%</small></div>
            <span class="badge">LISTO</span>
          </div>
        `).join('') : '<div class="empty-box">Aún no hay seguimientos completados.</div>';
      }

      // C) Respuestas Positivas
      const listResp = document.getElementById('list-respuestas');
      if (listResp) {
        listResp.innerHTML = active.length ? active.map((l) => `
          <div class="feed-item">
            <div>
              <strong>${esc(l.leadId)} • ${esc(l.company || l.name)}</strong>
              <small>Video visto: ${l.loomViewed ? 'SÍ (' + esc(l.viewsCount) + 'x)' : 'NO'} • Avance: ${esc(l.progress)}%</small>
            </div>
            <span class="badge">${esc(l.status)}</span>
          </div>
        `).join('') : '<div class="empty-box">Esperando respuestas positivas...</div>';
      }
    } catch (err) {
      if (err?.message) mostrarToast(err.message);
    }
  }

  // 10. PUSH VAPID (ADMIN O SUPERVISOR)
  function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = window.atob(base64);
    return Uint8Array.from([...rawData].map((c) => c.charCodeAt(0)));
  }

  document.getElementById('btn-enable-push')?.addEventListener('click', async () => {
    const st = document.getElementById('push-status');
    try {
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
        st.textContent = '❌ Navegador sin soporte Push (en iOS instálala en Inicio).';
        return;
      }
      st.textContent = '⏳ Solicitando permiso...';
      if ((await Notification.requestPermission()) !== 'granted') {
        st.textContent = '❌ Permiso denegado.';
        return;
      }
      const reg = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      const old = await reg.pushManager.getSubscription();
      if (old) await old.unsubscribe();

      const { publicKey } = await (await fetch(`${API_URL}/api/push/public-key`)).json();
      const subscription = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey)
      });

      const res = await staffFetch(`${API_URL}/api/push/subscribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: ROLE, subscription })
      });
      const data = await res.json();
      st.textContent = data.ok ? `✅ Push activo para ${ROLE}.` : `❌ ${data.error || 'Error guardando suscripción.'}`;
    } catch (err) {
      st.textContent = `❌ Error: ${err.message}`;
    }
  });

  // 11. BOTÓN DE TEST COMPLETO (10s)
  document.getElementById('btn-run-test')?.addEventListener('click', async () => {
    const st = document.getElementById('push-status');
    st.textContent = '⏳ Disparando test: Push a Admin ahora y a Supervisor en 10s...';
    try {
      const res = await staffFetch(`${API_URL}/api/test/full-flow`, { method: 'POST' });
      const data = await res.json();
      st.textContent = data.ok ? '✅ Test disparado. Bloquea las pantallas y revisa.' : `❌ ${data.error || 'Error en test.'}`;
    } catch (err) {
      st.textContent = `❌ ${err.message || 'Error conectando con Render.'}`;
    }
  });

  // Reset rápido de Clave Staff (evita volver a sufrir ISO-8859-1 en móvil)
  document.getElementById('btn-reset-staff-key')?.addEventListener('click', () => {
    localStorage.removeItem('seryx_staff_key');
    const nueva = pedirClaveStaff();
    if (nueva) {
      mostrarToast('✅ Clave Staff actualizada. Ya puedes probar Push o Test.');
      cargarLeads();
    }
  });

  // 12. SOLO ADMIN: CARGA MASIVA CSV/EXCEL (DIVIDE 50/50)
  document.getElementById('btn-upload-leads')?.addEventListener('click', async () => {
    const fileInput = document.getElementById('csv-upload');
    const st = document.getElementById('upload-status');
    const file = fileInput?.files?.[0];
    if (!file) return mostrarToast('Selecciona un archivo Excel o CSV primero');

    st.textContent = '⏳ Leyendo archivo y dividiendo 50/50...';
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const wb = XLSX.read(new Uint8Array(e.target.result), { type: 'array' });
        const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);
        const contacts = rows.map((r) => ({
          name: r.name || r.Nombre || r.nombre || '',
          company: r.company || r.Empresa || r.empresa || '',
          email: r.email || r.Email || r.Correo || '',
          linkedin: r.linkedin || r.LinkedIn || '',
          instagram: r.instagram || r.Instagram || '',
          website: r.website || r.Web || '',
          type: (r.type || r.Tipo || 'CONSULTORIA').toUpperCase()
        }));

        const res = await staffFetch(`${API_URL}/api/outreach/upload`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ contacts })
        });
        const data = await res.json();
        st.textContent = data.ok
          ? `✅ Subidos ${data.total} contactos (${data.adminCount} Admin / ${data.supervisorCount} Supervisor).`
          : `❌ Error: ${data.error}`;
        cargarLeads();
      } catch (err) {
        st.textContent = `❌ Error leyendo archivo: ${err.message}`;
      }
    };
    reader.readAsArrayBuffer(file);
  });

  // 13. SOLO ADMIN: GENERAR NUEVA API KEY PARA CLIENTE
  document.getElementById('btn-gen-apikey')?.addEventListener('click', async () => {
    const name = document.getElementById('new-client-name')?.value.trim() || 'Nuevo Cliente';
    const plan = document.getElementById('new-client-plan')?.value || 'SERYX_1500';
    const out = document.getElementById('new-apikey-result');
    try {
      const res = await staffFetch(`${API_URL}/api/admin/create-client`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, plan })
      });
      const data = await res.json();
      if (data.ok && out) {
        out.classList.remove('hidden');
        out.innerHTML = `<strong>${esc(data.clientId)} (${esc(data.plan)})</strong><small style="word-break:break-all;">${esc(data.apiKey)}</small>`;
        mostrarToast(`✅ API Key generada: ${data.clientId}`);
      } else {
        mostrarToast(`❌ ${data.error || 'Error generando API Key'}`);
      }
    } catch {
      mostrarToast('❌ Error generando API Key');
    }
  });

  // 14. CERRAR SESIÓN
  document.getElementById('btn-logout')?.addEventListener('click', () => {
    bio?.cerrarSesion?.();
    window.location.href = '/index.html';
  });

  cargarLeads();
})();
