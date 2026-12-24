(() => {
  const API_URL = 'https://apisimulacion-3re4.onrender.com';
  const FRONTEND_URL = window.location.origin.replace(/\/+$/, '');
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
  const SENT_LOCAL_KEY = `seryx_sent_${ROLE}`;
  const SEG_DONE_LOCAL_KEY = `seryx_seg_done_${ROLE}`;
  const CRON_CACHE_KEY = 'seryx_cron_status_cache';
  const BTN_JS_NOTE = 'Puede ser por falta de análisis en JS. Verificar manualmente.';

  let pendingRows = [];
  let queuedRows = [];
  let cronState = null;
  let justSubmittedBatch = false;
  let leadsReqSeq = 0;

  const STEP_LABELS = {
    LINK_OPENED: 'Abrió link',
    CALC_STARTED: 'Inició calc.',
    CALC_RESULTS: 'Vio diagnóstico',
    UNLOCK_450_CLICK: 'Clic en $450',
    AUDIT_UNLOCKED: 'Desbloqueó $450',
    AGENT_OPENED: 'Abrió Agente',
    AGENT_Q1: '1ra preg. Agente',
    AGENT_ENGAGED: '2+ preg. Agente',
    CHECKOUT_RESTANTE_CLICK: 'Clic $1,050',
    AGENT_CHECKOUT_CLICK: 'Clic Checkout',
    PAID: 'Pagó'
  };

  function etiquetaPaso(step) {
    return STEP_LABELS[String(step || '').trim()] || '';
  }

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
    window._tTimer = setTimeout(() => t.classList.add('hidden'), 3400);
  }

  function setCopy(key, text) {
    COPY_MAP.set(key, String(text || ''));
    return key;
  }

  function normalizarWeb(raw) {
    const s = String(raw || '').trim().toLowerCase();
    if (!s) return '';
    try {
      const u = new URL(/^https?:\/\//.test(s) ? s : `https://${s}`);
      const host = u.hostname.replace(/^www\./, '');
      const path = u.pathname.replace(/\/+$/, '');
      return `${host}${path}`;
    } catch {
      return s.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
    }
  }

  function timestampMs(val) {
    if (!val) return 0;
    const t = Date.parse(val);
    return Number.isFinite(t) ? t : 0;
  }

  function construirIndiceCola(queuedList = []) {
    const ids = new Set();
    const webs = new Map();
    queuedList.forEach((q) => {
      if (q?.leadId) ids.add(String(q.leadId).trim());
      const w = normalizarWeb(q?.website || '');
      if (w) {
        const qt = timestampMs(q.queuedAt || q.updatedAt || q.createdAt);
        const prev = webs.get(w) ?? -1;
        if (qt > prev) webs.set(w, qt);
      }
    });
    return { ids, webs };
  }

  function yaEstaEnCola(row, queueIdx) {
    if (!row || !queueIdx) return false;
    const id = String(row.leadId || '').trim();
    if (id && queueIdx.ids.has(id)) return true;
    const w = normalizarWeb(row.website || '');
    if (w && queueIdx.webs.has(w)) {
      const qMs = queueIdx.webs.get(w);
      const pMs = timestampMs(row.updatedAt || row.createdAt);
      if (!pMs || !qMs || pMs <= qMs + 10000) return true;
    }
    return false;
  }

  function dedupeCola(list = []) {
    const seenIds = new Set();
    const seenWebs = new Set();
    const out = [];
    list.forEach((item) => {
      if (!item) return;
      const id = String(item.leadId || '').trim();
      const w = normalizarWeb(item.website || '');
      if ((id && seenIds.has(id)) || (!id && w && seenWebs.has(w))) return;
      if (id) seenIds.add(id);
      if (w) seenWebs.add(w);
      out.push(item);
    });
    return out;
  }

  function limpiarNotaInterna(txt) {
    return String(txt || '')
      .replace(/\(?\s*puede ser por falta de an[aá]lisis en js\.?\s*verificar manualmente\.?\s*\)?/gi, '')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/[ \t]+(\n|$)/g, '$1')
      .replace(/[.,;:]+$/, '')
      .trim();
  }

  function textoDeItem(item) {
    if (typeof item === 'string') return item.trim();
    return String(item?.label || item?.text || item?.name || item?.selector || '').trim();
  }

  function tieneErrorBotones(item) {
    if (!item) return false;
    if (item.auditDetails?.brokenButtons?.length) return true;
    return /bot[oó]n|botones|enlace/i.test(String(item.auditSummary || item.errorSummary || ''));
  }

  function resumenMovil(auditDetails) {
    const list = Array.isArray(auditDetails?.mobileIssues) ? auditDetails.mobileIssues : [];
    if (!list.length) return '';
    return list.map(textoDeItem).filter(Boolean).join(', ');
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
    } else if (res.status === 429) {
      mostrarToast('⚠️ Demasiadas peticiones seguidas. Espera unos segundos.');
    } else if (res.status === 503) {
      mostrarToast('⚠️ Falta configurar STAFF_API_SECRET en Render.');
    }
    return res;
  }

  // 4. CONTROL CRON ALINEADO CON GET /api/cron/status Y POST /api/cron/control
  function leerCronCache() {
    try {
      const parsed = JSON.parse(localStorage.getItem(CRON_CACHE_KEY) || 'null');
      if (parsed && typeof parsed === 'object') return parsed;
    } catch {}
    return {
      holidayMode: true,
      supervisorPaused: false,
      supervisorPauseReason: '',
      supervisorResumeFrom: null,
      supervisorResumeLabel: '',
      nextActiveRun: null,
      queuedAdmin: 0,
      queuedSupervisor: 0,
      unworkedSupervisor: 0,
      todayEval: { allowed: true, label: '' },
      _localCache: true
    };
  }

  function guardarCronCache(state) {
    localStorage.setItem(CRON_CACHE_KEY, JSON.stringify(state));
  }

  function textoMotivoPausa(state) {
    if (state.supervisorPauseReason === 'NO_SENT_ACTIVITY') {
      const n = Number(state.unworkedSupervisor) || 0;
      return `pausado por falta de envíos${n > 0 ? ` (${n} sin marcar enviado)` : ''}`;
    }
    if (state.supervisorPauseReason === 'SCHEDULED_RESUME') {
      return `programado para ${state.supervisorResumeLabel || state.supervisorResumeFrom || 'próximo día hábil'}`;
    }
    return 'pausado manualmente';
  }

  function renderCronControl(state) {
    const badge = document.getElementById('cron-status-badge');
    const desc = document.getElementById('cron-status-desc');
    const btnResume = document.getElementById('btn-cron-resume');
    const btnHoliday = document.getElementById('btn-cron-holiday');
    const btnPause = document.getElementById('btn-cron-pause');
    if (!state) return;

    const holidayMode = Boolean(state.holidayMode);
    const supPaused = Boolean(state.supervisorPaused);
    const isScheduled = supPaused && state.supervisorPauseReason === 'SCHEDULED_RESUME' && Boolean(state.supervisorResumeFrom);
    const todayAllowed = state.todayEval ? state.todayEval.allowed !== false : true;
    const localTag = state._localCache ? ' (caché)' : '';

    if (badge) {
      let label = 'CRON ACTIVO';
      if (isScheduled) label = `PROG. ${state.supervisorResumeLabel || state.supervisorResumeFrom}`;
      else if (supPaused) label = 'SUP PAUSADO';
      else if (!todayAllowed) label = 'PAUSA HOY';
      if (holidayMode) label += ' • DIC';
      badge.textContent = `${label}${localTag}`;
    }

    if (desc) {
      const supTxt = supPaused
        ? `Supervisor: ${textoMotivoPausa(state)}.`
        : 'Supervisor: activo (Lun–Vie 8:00 AM VET).';
      const dicTxt = holidayMode
        ? 'Opción Diciembre ACTIVA (23–27 dic pausa, 28–30 envía, 31–3 ene pausa, 4 ene regresa).'
        : 'Opción Diciembre DESACTIVADA (corre Lun–Vie normal).';
      const nextTxt = state.nextActiveRun?.label ? `Próximo disparo: ${state.nextActiveRun.label}.` : '';
      const queueTxt = !state._localCache
        ? `Cola: ${state.queuedAdmin ?? 0} Adm / ${state.queuedSupervisor ?? 0} Sup.`
        : '';
      const hoyTxt = !todayAllowed && state.todayEval?.label ? `Hoy: ${state.todayEval.label}.` : '';
      desc.textContent = [supTxt, dicTxt, hoyTxt, nextTxt, queueTxt].filter(Boolean).join(' ');
    }

    if (btnResume) {
      if (isScheduled) {
        btnResume.textContent = `✓ Prog. ${state.supervisorResumeLabel || state.supervisorResumeFrom}`;
        btnResume.classList.add('white');
      } else if (supPaused) {
        btnResume.textContent = 'Empezar CRON mañana';
        btnResume.classList.add('white');
      } else {
        btnResume.textContent = 'Empezar CRON mañana';
        btnResume.classList.remove('white');
      }
    }

    if (btnHoliday) {
      btnHoliday.textContent = holidayMode ? 'Opción Diciembre: ON' : 'Opción Diciembre: OFF';
      btnHoliday.classList.toggle('white', holidayMode);
    }

    if (btnPause) {
      btnPause.classList.toggle('hidden', supPaused && state.supervisorPauseReason === 'MANUAL');
    }

    cronState = { ...state };
  }

  function setCronButtonsDisabled(disabled) {
    ['btn-cron-resume', 'btn-cron-holiday', 'btn-cron-pause'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.disabled = disabled;
    });
  }

  async function cargarEstadoCron() {
    renderCronControl(leerCronCache());
    try {
      const res = await staffFetch(`${API_URL}/api/cron/status`);
      if (!res.ok) return;
      const data = await res.json();
      if (data.ok) {
        const nextState = { ...data, _localCache: false };
        guardarCronCache(nextState);
        renderCronControl(nextState);
      }
    } catch {}
  }

  async function enviarControlCron(payload) {
    setCronButtonsDisabled(true);
    try {
      const res = await staffFetch(`${API_URL}/api/cron/control`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (res.status === 404) {
        mostrarToast('⚠️ Falta desplegar /api/cron/control en Render.');
        return;
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        mostrarToast(`❌ ${data.error || 'No se pudo actualizar el CRON'}`);
        return;
      }

      const nextState = { ...data, _localCache: false };
      guardarCronCache(nextState);
      renderCronControl(nextState);

      if (payload.action === 'resume_tomorrow') {
        mostrarToast(`✅ Supervisor programado: ${nextState.supervisorResumeLabel || nextState.supervisorResumeFrom} (8:00 AM VET)`);
      } else if (payload.action === 'pause_now') {
        mostrarToast('⏸️ CRON del Supervisor pausado manualmente.');
      } else if (typeof payload.holidayMode === 'boolean') {
        mostrarToast(
          nextState.holidayMode
            ? '✅ Opción Diciembre activada (23–27 dic y 31–3 ene en pausa).'
            : '✅ Opción Diciembre desactivada (Lun–Vie normal).'
        );
      }
    } catch {
      mostrarToast('⚠️ Sin conexión a Render para actualizar el CRON.');
    } finally {
      setCronButtonsDisabled(false);
    }
  }

  document.getElementById('btn-cron-resume')?.addEventListener('click', () => {
    enviarControlCron({ action: 'resume_tomorrow' });
  });

  document.getElementById('btn-cron-holiday')?.addEventListener('click', () => {
    const currentHoliday = cronState ? Boolean(cronState.holidayMode) : Boolean(leerCronCache().holidayMode);
    enviarControlCron({ holidayMode: !currentHoliday });
  });

  document.getElementById('btn-cron-pause')?.addEventListener('click', () => {
    enviarControlCron({ action: 'pause_now' });
  });

  // 5. NAVEGACIÓN DE PESTAÑAS
  document.querySelectorAll('.nav-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.nav-tab').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.view-panel').forEach((p) => p.classList.remove('active'));
      tab.classList.add('active');
      document.getElementById(tab.dataset.target)?.classList.add('active');
    });
  });

  // 6. CONSTRUCCIÓN DE ENLACE LEAD DIRECTO A FRONTEND_URL + MENSAJES EN FRÍO
  function buildLeadLink(l) {
    const rawUrl = String(l?.leadUrl || '').trim();
    const rawId = String(l?.leadId || '').trim();
    const apiBase = API_URL.replace(/\/+$/, '');

    // Si el backend ya entrega un leadUrl de FRONTEND_URL (no API_URL ni /v/ relativo), usarlo directo
    if (rawUrl && !rawUrl.startsWith(apiBase) && !/^\/v\//i.test(rawUrl)) {
      return rawUrl;
    }

    // Fallback o conversión si aún venía con API_URL/v/:leadId -> directo a FRONTEND_URL/flujo.html?leadId=...
    let leadId = rawId;
    if (!leadId && rawUrl) {
      const m = rawUrl.match(/\/v\/([^/?#]+)/i);
      if (m) leadId = decodeURIComponent(m[1]);
    }
    return leadId
      ? `${FRONTEND_URL}/flujo.html?leadId=${encodeURIComponent(leadId)}`
      : `${FRONTEND_URL}/flujo.html`;
  }

  function buildAuditText(l) {
    const rawSummary = limpiarNotaInterna(l.auditSummary || l.errorSummary || '');
    if (rawSummary) return rawSummary;

    const parts = [];
    if (l.auditDetails?.brokenButtons?.length) {
      parts.push(`${l.auditDetails.brokenButtons.length} botón(es)/enlace(s) sin destino`);
    }
    if (l.auditDetails?.formIssues?.length) {
      parts.push(`${l.auditDetails.formIssues.length} fallo(s) en formulario`);
    }
    if (l.auditDetails?.mobileIssues?.length) {
      const mobTxt = l.auditDetails.mobileIssues
        .slice(0, 2)
        .map(textoDeItem)
        .filter(Boolean)
        .join(', ');
      parts.push(mobTxt ? `fallos en móvil (${mobTxt})` : `${l.auditDetails.mobileIssues.length} alerta(s) en móvil`);
    }
    if (l.auditDetails?.slowLoad) {
      parts.push('carga lenta en móvil');
    }

    return parts.length
      ? limpiarNotaInterna(parts.join(', '))
      : 'fricción técnica en botones, formularios y carga móvil que corta el recorrido de compra';
  }

  function buildColdMessages(l, canal) {
    const web = l.website || l.company || 'tu web';
    const emp = l.company || web;
    const fallo = buildAuditText(l);
    const link = buildLeadLink(l);
    const esAuditoria = Boolean(l?.auditSummary || l?.outreachChannel);
    const destino = esAuditoria ? 'calculadora.html' : 'flujo.html';
    return leadId
      ? `${FRONTEND_URL}/${destino}?leadId=${encodeURIComponent(leadId)}`
      : `${FRONTEND_URL}/${destino}`;

    if (canal === 'gmail') {
      const subject = `Error detectado en ${web}`;
      const body = limpiarNotaInterna(l.coldMessage) || `Hola,\n\nAl revisar ${web} hoy detectamos un problema activo en el recorrido de compra: ${fallo}.\n\nNormalmente Analytics no avisa esto a tiempo y se escapan ventas en los últimos clics. Armé un diagnóstico con el impacto mensual estimado para ${emp} y cómo frenarlo en 24h:\n\n${link}\n\nUn saludo,\nSERYX`;
      return { subject, gmail: body };
    }

    const igMsg = limpiarNotaInterna(l.coldMessageIg || l.coldMessage) || `Hola, estuve revisando ${web} y noté un fallo técnico que les está haciendo perder clientes antes de cerrar (${fallo}).\n\nArmé un diagnóstico con el cálculo mensual estimado de esa fuga para ${emp}: ${link}`;
    const liMsg = limpiarNotaInterna(l.coldMessageLinkedin) || `Hola, revisé el embudo web de ${emp} (${web}) y detectamos un fallo técnico silencioso: ${fallo}.\n\nCuando esto pasa, una parte importante del tráfico listo para cerrar se va sin avisar. Te dejo el diagnóstico con los números estimados y cómo detectarlo en vivo en 24h: ${link}`;

    return { ig: igMsg, linkedin: liMsg };
  }

  window.copiarTexto = (txt, btn) => copiarConFallback(txt, btn);
  window.copiarMensaje = (tipo, empresa, btn) => {
    const emp = empresa || 'tu web';
    const msg = tipo === 'CONTACTO'
      ? `Hola, revisé la web de ${emp} y detectamos fallos técnicos donde suelen perderse leads en botones y formularios. Te dejo el diagnóstico en vivo en 24h sin llamadas.`
      : `Hola, vi que revisaste el diagnóstico de ${emp}. ¿Te queda alguna duda para activar la auditoría de 24h ($450 acreditables al 100%) y detectar las fugas reales de tu web?`;
    copiarConFallback(msg, btn);
  };

  // 7. ALMACENAMIENTO LOCAL DE BORRADORES Y FALLBACKS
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

  function quitarDeLocal(storageKey, valuesToRemove = []) {
    const current = leerArrayLocal(storageKey);
    const filtered = current.filter((v) => !valuesToRemove.includes(v));
    localStorage.setItem(storageKey, JSON.stringify(filtered));
  }

  function agregarALocal(storageKey, val) {
    const current = leerArrayLocal(storageKey);
    if (!current.includes(val)) current.push(val);
    localStorage.setItem(storageKey, JSON.stringify(current));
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
      updatedAt: r.updatedAt || null,
      createdAt: r.createdAt || null,
      selected: r.selected !== false
    };
  }

  function mergePendientes(serverRows = [], currentQueued = queuedRows) {
    const queueIdx = construirIndiceCola(currentQueued);
    const localRows = leerArrayLocal(PENDING_KEY);
    const map = new Map();

    serverRows.forEach((r, i) => {
      const row = normalizarFilaPendiente(r, i);
      if (yaEstaEnCola(row, queueIdx)) return;
      map.set(row.leadId, row);
    });

    localRows.forEach((r, i) => {
      const row = normalizarFilaPendiente(r, i);
      if (yaEstaEnCola(row, queueIdx)) return;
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
          auditSummary: row.auditSummary || srv.auditSummary,
          auditDetails: row.auditDetails || srv.auditDetails,
          updatedAt: row.updatedAt || srv.updatedAt,
          createdAt: row.createdAt || srv.createdAt,
          selected: row.selected
        });
      } else {
        map.set(row.leadId, row);
      }
    });

    pendingRows = Array.from(map.values());
    if (pendingRows.length > 0) justSubmittedBatch = false;
    guardarPendingLocal();
  }

  function estaSeguimientoCompletadoEnBD(l) {
    if (!l) return false;
    const p = Number(l.progress) || 0;
    if (p > 80) return Boolean(l.followUp7dDone);
    if (p >= 70) return Boolean(l.followUp72hDone);
    return Boolean(l.followUp72hDone || l.followUp7dDone);
  }

  function esVencidoCron(l, tier) {
    if (typeof l.cronDue === 'boolean') return l.cronDue;
    return tier === '7d' ? Boolean(l.followUp7dNotified) : Boolean(l.followUp72hNotified);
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
      if (emptyMsg) {
        emptyMsg.innerHTML = justSubmittedBatch
          ? '<strong>Nueva lista</strong> — Lote enviado al CRON (8:00 AM). Ve a la Calculadora o toca "+ Fila" para empezar otra.'
          : '<strong>Nueva lista</strong> — Sin webs pendientes por clasificar. Ve a la Calculadora o toca "+ Fila" para agregar una.';
        emptyMsg.classList.remove('hidden');
      }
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

      const mobDetalle = resumenMovil(row.auditDetails);
      const showBtnNote = tieneErrorBotones(row);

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
            ${mobDetalle ? `<small class="tbl-err"><strong>Móvil:</strong> ${esc(mobDetalle)}</small>` : ''}
            ${showBtnNote ? `<small class="tbl-err"><strong>Botones:</strong> ${esc(BTN_JS_NOTE)}</small>` : ''}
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
      const canalRaw = l.outreachChannel || l.channel || '';
      const canal = ES_ADMIN
        ? 'GMAIL'
        : (canalRaw === 'instagram_linkedin' ? 'IG + LINKEDIN' : 'SOLO IG');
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

  // Listeners de la tabla editable (no re-renderiza al escribir para no perder foco en móvil)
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
    justSubmittedBatch = false;
    pendingRows.push(normalizarFilaPendiente({ website: '', createdAt: new Date().toISOString(), selected: true }, pendingRows.length));
    guardarPendingLocal();
    renderAuditTable();
  });

  // Enviar tabla final al backend / CRON (8am -> 8am)
  const btnSubmitBatch = document.getElementById('btn-submit-audit-batch');
  btnSubmitBatch?.addEventListener('click', async () => {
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

    const nowIso = new Date().toISOString();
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
      exitPct: r.exitPct,
      queuedAt: nowIso
    }));

    if (st) st.textContent = '⏳ Subiendo lote a base de datos para el CRON (8:00 AM)...';
    btnSubmitBatch.disabled = true;

    const idsEnviados = new Set(ready.map((r) => String(r.leadId || '').trim()).filter(Boolean));
    const websEnviadas = new Set(ready.map((r) => normalizarWeb(r.website)).filter(Boolean));

    const limpiarEnviadosDePendientes = () => {
      pendingRows = pendingRows.filter((r) => {
        const id = String(r.leadId || '').trim();
        const w = normalizarWeb(r.website);
        return !(id && idsEnviados.has(id)) && !(w && websEnviadas.has(w));
      });
      guardarPendingLocal();
      justSubmittedBatch = pendingRows.length === 0;
    };

    try {
      const res = await staffFetch(`${API_URL}/api/outreach/audit-batch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ owner: ROLE, channel: canal, items })
      });

      if (res.status === 404) {
        queuedRows = dedupeCola([...items.map((it) => ({ ...it, _localOnly: true })), ...queuedRows]);
        guardarQueuedLocal();
        limpiarEnviadosDePendientes();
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

      if (Array.isArray(data.queuedIds)) {
        data.queuedIds.forEach((id) => { if (id) idsEnviados.add(String(id).trim()); });
      }
      if (Array.isArray(data.items)) {
        data.items.forEach((it) => {
          if (it?.leadId) idsEnviados.add(String(it.leadId).trim());
          const w = normalizarWeb(it?.website || '');
          if (w) websEnviadas.add(w);
        });
      }

      queuedRows = dedupeCola([...items, ...queuedRows]);
      guardarQueuedLocal();
      limpiarEnviadosDePendientes();
      if (st) st.textContent = `✅ ${items.length} lead(s) en cola. Regresan con link + mensaje en el próximo corte de las 8:00 AM.`;
      mostrarToast(`✅ ${items.length} enviados al CRON 8am`);
      renderAuditTable();
      renderQueuedList();
      leadsReqSeq++;
      cargarLeads();
    } catch (err) {
      if (st) st.textContent = `❌ ${err.message || 'Error conectando con Render.'}`;
    } finally {
      btnSubmitBatch.disabled = false;
    }
  });

  // 8. DELEGACIÓN GLOBAL DE BOTONES
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;

    if (action === 'copy-key') {
      const txt = COPY_MAP.get(btn.dataset.copyKey) || '';
      copiarConFallback(txt, btn);
    } else if (action === 'mark-sent') {
      window.marcarEnviadoLocal(btn.dataset.leadId, btn, btn.dataset.channel || '');
    } else if (action === 'positive') {
      window.marcarPositivo(btn.dataset.leadId);
    } else if (action === 'discard') {
      window.descartarLead(btn.dataset.leadId);
    } else if (action === 'seg-done') {
      window.marcarSeguimientoListo(btn.dataset.leadId, btn.dataset.tier || '72h', btn);
    }
  });

  // 9. ACCIONES SOBRE LEADS
  window.marcarEnviadoLocal = async (leadId, btn, channel = '') => {
    const prevText = btn?.textContent || 'Marcar Enviado';
    if (btn) {
      btn.disabled = true;
      btn.textContent = '⏳...';
    }

    try {
      const res = await staffFetch(`${API_URL}/api/outreach/mark-sent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leadId,
          sent: true,
          channel: ES_ADMIN ? 'gmail' : channel
        })
      });

      if (res.status === 404) {
        agregarALocal(SENT_LOCAL_KEY, leadId);
        if (btn) btn.textContent = '✓ Enviado';
        mostrarToast(`${leadId} guardado local (falta desplegar mark-sent)`);
        return;
      }

      const data = await res.json();
      if (data.ok) {
        quitarDeLocal(SENT_LOCAL_KEY, [leadId]);
        if (btn) btn.textContent = '✓ Enviado';
        mostrarToast(`✅ ${leadId} marcado como enviado en BD`);
        cargarEstadoCron();
      } else {
        if (btn) {
          btn.disabled = false;
          btn.textContent = prevText;
        }
        mostrarToast(`❌ ${data.error || 'No se pudo guardar enviado'}`);
      }
    } catch {
      agregarALocal(SENT_LOCAL_KEY, leadId);
      if (btn) btn.textContent = '✓ Enviado';
      mostrarToast(`${leadId} marcado local (sin conexión a Render)`);
    }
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
        const pct = Number(data.progress) || 0;
        mostrarToast(`✅ ${leadId} aceptó el link (avance actual: ${pct}%). Entra a seguimiento al pasar +70%.`);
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

  window.marcarSeguimientoListo = async (leadId, tier = '72h', btn = null) => {
    const safeTier = tier === '7d' ? '7d' : '72h';
    if (btn) {
      btn.disabled = true;
      btn.textContent = '⏳...';
    }

    try {
      const res = await staffFetch(`${API_URL}/api/outreach/followup-done`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leadId, tier: safeTier, done: true })
      });

      if (res.status === 404) {
        agregarALocal(SEG_DONE_LOCAL_KEY, `${leadId}:${safeTier}`);
        mostrarToast(`✓ ${leadId} listo local (falta desplegar followup-done)`);
        cargarLeads();
        return;
      }

      const data = await res.json();
      if (data.ok) {
        quitarDeLocal(SEG_DONE_LOCAL_KEY, [leadId, `${leadId}:${safeTier}`]);
        mostrarToast(`✓ Seguimiento ${safeTier.toUpperCase()} de ${leadId} guardado en BD`);
        cargarLeads();
      } else {
        if (btn) {
          btn.disabled = false;
          btn.textContent = '✓ Marcar Listo';
        }
        mostrarToast(`❌ ${data.error || 'No se pudo guardar el seguimiento'}`);
      }
    } catch {
      agregarALocal(SEG_DONE_LOCAL_KEY, `${leadId}:${safeTier}`);
      mostrarToast(`✓ ${leadId} guardado local (sin conexión a Render)`);
      cargarLeads();
    }
  };

  // 10. CARGAR LEADS DESDE RENDER (INCLUYE ESTADO DEL CRON SIN DOBLE PROMPT)
  async function cargarLeads() {
    const mySeq = ++leadsReqSeq;
    queuedRows = leerArrayLocal(QUEUED_LOCAL_KEY);
    mergePendientes([], queuedRows);
    renderAuditTable();
    renderQueuedList();
    renderCronControl(leerCronCache());

    try {
      const res = await staffFetch(`${API_URL}/api/outreach/leads?owner=${ROLE}`);
      const data = await res.json();
      if (mySeq !== leadsReqSeq || !data.ok) return;

      if (data.cronControl && data.cronControl.ok) {
        const nextCron = { ...data.cronControl, _localCache: false };
        guardarCronCache(nextCron);
        renderCronControl(nextCron);
      } else {
        cargarEstadoCron();
      }

      // Primero actualizar la cola para que el merge de pendientes nunca reviva leads ya enviados
      if (Array.isArray(data.auditQueued)) {
        const serverIds = new Set(data.auditQueued.map((q) => String(q.leadId || '').trim()).filter(Boolean));
        const serverWebs = new Set(data.auditQueued.map((q) => normalizarWeb(q.website || '')).filter(Boolean));
        const localOnly = leerArrayLocal(QUEUED_LOCAL_KEY).filter((q) => {
          if (!q._localOnly) return false;
          const id = String(q.leadId || '').trim();
          const w = normalizarWeb(q.website || '');
          return !(id && serverIds.has(id)) && !(w && serverWebs.has(w));
        });
        queuedRows = dedupeCola([...data.auditQueued, ...localOnly]);
        guardarQueuedLocal();
        renderQueuedList();
      }

      if (Array.isArray(data.auditPending)) {
        mergePendientes(data.auditPending, queuedRows);
        renderAuditTable();
      }

      const sentLocal = leerArrayLocal(SENT_LOCAL_KEY);
      const segDoneLocal = leerArrayLocal(SEG_DONE_LOCAL_KEY);

      const mergedMap = new Map();
      [...(data.auditReady || []), ...(data.dailyManual || [])].forEach((l) => {
        if (l?.leadId && !mergedMap.has(l.leadId)) mergedMap.set(l.leadId, l);
      });
      const daily = Array.from(mergedMap.values());

      const segMap = new Map();
      (data.followUp72h || []).forEach((l) => {
        if (l?.leadId) segMap.set(l.leadId, { ...l, _tier: l.targetTier || '72h' });
      });
      (data.followUp7d || []).forEach((l) => {
        if (l?.leadId) segMap.set(l.leadId, { ...l, _tier: l.targetTier || '7d' });
      });
      const rawSegs = Array.from(segMap.values());

      const active = data.activeLeads || [];
      const segPendientes = [];
      const segListosMap = new Map();

      rawSegs.forEach((l) => {
        const tier = l._tier || (Number(l.progress) > 80 ? '7d' : '72h');
        const hasBackendFlag = typeof l.followUp72hDone === 'boolean' || typeof l.followUp7dDone === 'boolean';
        const doneInDb = estaSeguimientoCompletadoEnBD(l);
        const doneInLocal = segDoneLocal.includes(`${l.leadId}:${tier}`) || segDoneLocal.includes(l.leadId);

        if (doneInDb || (!hasBackendFlag && doneInLocal)) {
          segListosMap.set(l.leadId, l);
        } else {
          segPendientes.push(l);
        }
      });

      active.forEach((l) => {
        if (l?.leadId && estaSeguimientoCompletadoEnBD(l) && !segListosMap.has(l.leadId)) {
          segListosMap.set(l.leadId, l);
        }
      });

      segPendientes.sort((a, b) => {
        const dueA = esVencidoCron(a, a._tier) ? 1 : 0;
        const dueB = esVencidoCron(b, b._tier) ? 1 : 0;
        if (dueA !== dueB) return dueB - dueA;
        const progDiff = (Number(b.progress) || 0) - (Number(a.progress) || 0);
        if (progDiff !== 0) return progDiff;
        return (Number(b.hoursElapsed) || 0) - (Number(a.hoursElapsed) || 0);
      });

      const segListos = Array.from(segListosMap.values());

      const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
      setTxt('kpi-week', daily.length + active.length);
      setTxt('kpi-replies', active.length);
      setTxt('kpi-followups', segPendientes.length);
      setTxt('count-hoy', `${daily.length} hoy`);

      const clientsCount = data.stats?.clients ?? data.clientsCount ?? null;
      const errorsCount = data.stats?.errors ?? data.errorsCount ?? null;
      if (clientsCount !== null) setTxt('kpi-clients', clientsCount);
      if (errorsCount !== null) setTxt('kpi-errors', errorsCount);

      // A) Contactos liberados por CRON
      const listHoy = document.getElementById('list-hoy');
      if (listHoy) {
        listHoy.innerHTML = daily.length ? daily.map((l) => {
          const ya = typeof l.sentByStaff === 'boolean' ? l.sentByStaff : sentLocal.includes(l.leadId);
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
          const mobDetalle = resumenMovil(l.auditDetails);
          const showBtnNote = tieneErrorBotones(l);
          const stepTxt = etiquetaPaso(l.lastStep);
          const trackingParts = [
            l.viewsCount > 0 ? `Clics: ${l.viewsCount}x` : '',
            Number(l.progress) > 0 ? `Avance: ${l.progress}%` : '',
            stepTxt
          ].filter(Boolean).join(' • ');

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
              ${mobDetalle ? `<small class="tbl-err"><strong>Detalle móvil:</strong> ${esc(mobDetalle)}</small>` : ''}
              ${showBtnNote ? `<small class="tbl-err"><strong>Nota botones:</strong> ${esc(BTN_JS_NOTE)}</small>` : ''}
              ${trackingParts ? `<small style="opacity:.9;">${esc(trackingParts)}</small>` : ''}

              <div class="lead-link-row">
                <span class="lead-link-txt">${esc(link)}</span>
                <button type="button" class="mini-btn" data-action="copy-key" data-copy-key="${kLink}">Copiar Link</button>
              </div>

              ${msgHtml}

              <div class="copy-row">
                ${contactButtons}
                <button type="button" class="mini-btn white" ${ya ? 'disabled' : ''} data-action="mark-sent" data-lead-id="${esc(l.leadId)}" data-channel="${esc(canal)}">${ya ? '✓ Enviado' : 'Marcar Enviado'}</button>
                <button type="button" class="mini-btn" data-action="positive" data-lead-id="${esc(l.leadId)}">✓ Respondió</button>
                <button type="button" class="mini-btn" data-action="discard" data-lead-id="${esc(l.leadId)}">✕</button>
              </div>
            </div>`;
        }).join('') : '<div class="empty-box">No hay contactos liberados por el CRON hoy todavía.</div>';
      }

      // B) Seguimientos Activos (+70%)
      const listSeg = document.getElementById('list-seguimiento');
      if (listSeg) {
        listSeg.innerHTML = segPendientes.length ? segPendientes.map((l) => {
          const tier = l._tier || (Number(l.progress) > 80 ? '7d' : '72h');
          const tierLabel = tier === '7d' ? 'DÍA 7' : '72H';
          const isDue = esVencidoCron(l, tier);
          const emp = l.company || l.website || l.name || 'tu web';
          const link = buildLeadLink(l);
          const stepTxt = etiquetaPaso(l.lastStep);
          const metaSeg = [
            Number.isFinite(Number(l.hoursElapsed)) ? `Hace ${l.hoursElapsed}h` : '',
            stepTxt,
            l.viewsCount > 0 ? `${l.viewsCount}x clic` : ''
          ].filter(Boolean).join(' • ');

          const segMsg = tier === '7d'
            ? `Hola, noté que llegaste al tramo final del diagnóstico de ${emp}. ¿Quieres que dejemos activa la auditoría de 24h ($450 acreditables al 100%) o revisamos alguna duda antes de instalar SERYX? Tu enlace sigue aquí: ${link}`
            : `Hola, vi que revisaste el diagnóstico de ${emp}. ¿Te queda alguna duda técnica para activar la auditoría de 24h ($450 acreditables al 100%)? Tu enlace sigue activo aquí: ${link}`;

          const kSeg = setCopy(`seg:${l.leadId}`, segMsg);
          const cronBadgeStyle = isDue
            ? 'style="background:rgba(239,68,68,.18);color:#fca5a5;border-color:rgba(239,68,68,.4);"'
            : '';

          return `
            <div class="lead-card">
              <div class="lead-head">
                <strong>${esc(l.leadId)} • ${esc(l.company || l.website || l.name || 'Sin nombre')}</strong>
                <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;">
                  <span class="badge" ${cronBadgeStyle}>${isDue ? 'Vencido CRON 8am' : 'En seguimiento'}</span>
                  <span class="badge badge-accent">${esc(l.progress)}% • ${tierLabel}</span>
                </div>
              </div>
              ${metaSeg ? `<small style="display:block;margin-bottom:8px;">${esc(metaSeg)}</small>` : ''}
              <div class="copy-row">
                <button type="button" class="mini-btn" data-action="copy-key" data-copy-key="${kSeg}">Copiar Seguimiento</button>
                <button type="button" class="mini-btn white" data-action="seg-done" data-lead-id="${esc(l.leadId)}" data-tier="${tier}">✓ Marcar Listo</button>
                <button type="button" class="mini-btn" data-action="discard" data-lead-id="${esc(l.leadId)}">Descartar</button>
              </div>
            </div>
          `;
        }).join('') : '<div class="empty-box">Sin alertas de seguimiento pendientes.</div>';
      }

      const listSegDone = document.getElementById('list-seguimiento-done');
      if (listSegDone) {
        listSegDone.innerHTML = segListos.length ? segListos.map((l) => {
          const tierLabel = Number(l.progress) > 80 || l.followUpStage === '7D_DONE' ? 'DÍA 7' : '72H';
          const stepTxt = etiquetaPaso(l.lastStep);
          return `
            <div class="feed-item">
              <div>
                <strong>${esc(l.leadId)} • ${esc(l.company || l.website || l.name || 'Sin nombre')}</strong>
                <small>Avance: ${esc(l.progress || 0)}%${stepTxt ? ' • ' + esc(stepTxt) : ''}</small>
              </div>
              <span class="badge">${tierLabel} LISTO</span>
            </div>
          `;
        }).join('') : '<div class="empty-box">Aún no hay seguimientos completados.</div>';
      }

      // C) Respuestas Positivas / Activos con Tracking
      const listResp = document.getElementById('list-respuestas');
      if (listResp) {
        listResp.innerHTML = active.length ? active.map((l) => {
          const stepTxt = etiquetaPaso(l.lastStep);
          const pct = Number(l.progress) || 0;
          const badgeTxt = pct >= 70 ? `${pct}% • +70%` : `${l.status}`;
          return `
            <div class="feed-item">
              <div>
                <strong>${esc(l.leadId)} • ${esc(l.company || l.website || l.name || 'Sin nombre')}</strong>
                <small>Link: ${l.loomViewed ? 'SÍ (' + esc(l.viewsCount || 1) + 'x)' : 'NO'} • Avance: ${esc(pct)}%${stepTxt ? ' • ' + esc(stepTxt) : ''}</small>
              </div>
              <span class="badge ${pct >= 70 ? 'badge-accent' : ''}">${esc(badgeTxt)}</span>
            </div>
          `;
        }).join('') : '<div class="empty-box">Esperando respuestas positivas...</div>';
      }

      // D) Rechazos / Descartados
      const discarded = Array.isArray(data.discardedLeads) ? data.discardedLeads : [];
      setTxt('count-rechazos', `${discarded.length}`);
      const listRech = document.getElementById('list-rechazos');
      if (listRech) {
        listRech.innerHTML = discarded.length ? discarded.map((l) => {
          const contacto = ES_ADMIN ? (l.email || 'Sin correo') : (l.instagram || 'Sin IG');
          const ubicacion = [l.niche, l.city, l.country].filter(Boolean).join(' • ');
          return `
            <div class="feed-item">
              <div style="min-width:0;">
                <strong>${esc(l.leadId)} • ${esc(l.company || l.website || l.name || 'Sin nombre')}</strong>
                <small style="display:block;">${esc(contacto)}${ubicacion ? ' • ' + esc(ubicacion) : ''}</small>
              </div>
              <span class="badge">DESCARTADO</span>
            </div>
          `;
        }).join('') : '<div class="empty-box">No hay leads descartados todavía.</div>';
      }
    } catch (err) {
      if (err?.message) mostrarToast(err.message);
    }
  }

  // 11. PUSH VAPID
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

  // 12. TEST COMPLETO (10s)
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

  document.getElementById('btn-reset-staff-key')?.addEventListener('click', () => {
    localStorage.removeItem('seryx_staff_key');
    const nueva = pedirClaveStaff();
    if (nueva) {
      mostrarToast('✅ Clave Staff actualizada. Recargando panel...');
      cargarLeads();
    }
  });

  // 13. SOLO ADMIN: CARGA MASIVA CSV/EXCEL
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
        if (data.ok) {
          const inserted = typeof data.inserted === 'number' ? data.inserted : data.total;
          const skipped = typeof data.skippedDuplicates === 'number' ? data.skippedDuplicates : 0;
          const skipTxt = skipped > 0 ? ` | ${skipped} duplicado(s) omitido(s)` : '';
          st.textContent = inserted > 0
            ? `✅ Insertados ${inserted} contactos (${data.adminCount} Admin / ${data.supervisorCount} Supervisor)${skipTxt}.`
            : `⚠️ 0 nuevos insertados${skipTxt}.`;
        } else {
          st.textContent = `❌ Error: ${data.error}`;
        }
        cargarLeads();
      } catch (err) {
        st.textContent = `❌ Error leyendo archivo: ${err.message}`;
      }
    };
    reader.readAsArrayBuffer(file);
  });

  // 14. SOLO ADMIN: GENERAR NUEVA API KEY PARA CLIENTE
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

  // 15. CERRAR SESIÓN
  document.getElementById('btn-logout')?.addEventListener('click', () => {
    bio?.cerrarSesion?.();
    window.location.href = '/index.html';
  });

document.getElementById('btn-clear-pending-audit')?.addEventListener('click', async () => {
  const btn = document.getElementById('btn-clear-pending-audit');
  const role = (document.body?.dataset?.role || 'SUPERVISOR').toUpperCase() === 'ADMIN' ? 'ADMIN' : 'SUPERVISOR';
  const storageKey = `seryx_audit_pending_${role}`;
  const apiBase = typeof API_URL !== 'undefined' ? API_URL : 'https://apisimulacion-3re4.onrender.com';

  const ok = confirm(
    '¿Vaciar los pendientes de esta tabla?\n\n' +
    'Solo borra filas sin enviar (AUDIT_PENDING + localStorage). ' +
    'No toca en cola, enviados, seguimientos ni respuestas.'
  );
  if (!ok) return;

  btn.disabled = true;
  const prevText = btn.textContent;
  btn.textContent = 'Vaciando...';

  const toast = document.getElementById('toast');
  const avisar = (msg) => {
    if (toast) {
      toast.textContent = msg;
      toast.classList.remove('hidden');
    } else {
      alert(msg);
    }
  };

  try {
    const rawKey = localStorage.getItem('seryx_staff_key') || '';
    const staffKey = rawKey.replace(/[\u200B-\u200D\uFEFF\r\n\t]/g, '').trim();

    if (!staffKey || /[^\x00-\xFF]/.test(staffKey)) {
      throw new Error('Falta o es inválida la clave staff en este dispositivo.');
    }

    const res = await fetch(`${apiBase}/api/outreach/audit-pending/clear`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-staff-key': staffKey
      },
      body: JSON.stringify({ owner: role })
    });

    if (res.status === 404) {
      throw new Error('HTTP 404: falta subir /api/outreach/audit-pending/clear a Render.');
    }
    if (res.status === 401 || res.status === 403) {
      throw new Error(`HTTP ${res.status}: clave staff rechazada por el servidor.`);
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} al borrar pendientes en el servidor.`);
    }

    const data = await res.json().catch(() => ({}));
    if (!data.deleted) {
      const chk = await fetch(`${apiBase}/api/outreach/leads?owner=${role}`, {
        headers: { 'x-staff-key': staffKey }
      });
      const chkData = await chk.json().catch(() => ({}));
      const muestra = (chkData.auditPending || [])[0];
      localStorage.removeItem(storageKey);
      alert(
        `MongoDB borró 0 documentos AUDIT_PENDING.\n` +
        `auditPending devueltos por /leads: ${(chkData.auditPending || []).length}\n` +
        `Muestra: ${muestra ? JSON.stringify({ leadId: muestra.leadId, owner: muestra.owner, status: muestra.status }) : 'ninguna'}`
      );
      location.reload();
      return;
    }

    localStorage.removeItem(storageKey);
    avisar(`Borrados ${data.deleted} pendiente(s) de MongoDB ✓`);
    setTimeout(() => location.reload(), 600);
  } catch (err) {
    alert(err.message || 'No se pudo vaciar en el servidor.');
    btn.disabled = false;
    btn.textContent = prevText;
  }
});

  cargarLeads();
})();
