/**
 * SERYX - Motor de Calculadora de Fuga Web (js/calculadora.js)
 * Desglose exacto (incl. móvil y nota de verificación manual en botones JS)
 * + % avance/salida + reporte automático de progreso al embudo SERYX.
 */
(() => {
  const API_URL = 'https://apisimulacion-3re4.onrender.com';
  const BTN_JS_NOTE = 'Puede ser por falta de análisis en JS. Verificar manualmente.';

  const STEPS = [
    {
      key: 'website',
      type: 'url',
      question: '¿Cuál es el enlace de tu sitio web?',
      sub: 'Escanearemos en vivo botones, formularios y velocidad móvil para medir tu fuga real.',
      placeholder: 'Ej. https://tuempresa.com',
      chips: []
    },
    {
      key: 'monthlyVisits',
      type: 'number',
      question: '¿Cuántas visitas mensuales recibe tu sitio web?',
      sub: 'Tráfico aproximado al mes (orgánico + anuncios).',
      placeholder: 'Ej. 10000',
      chips: [3000, 10000, 25000, 50000]
    },
    {
      key: 'conversionRate',
      type: 'number',
      question: '¿Cuál es tu porcentaje (%) actual de compras o leads?',
      sub: 'Ej. 1, 1.5, 2.5 (de cada 100 visitas, cuántas compran o agendan).',
      placeholder: 'Ej. 1.5',
      chips: [0.8, 1.2, 2.0, 3.5]
    },
    {
      key: 'avgTicket',
      type: 'number',
      question: '¿Cuál es tu ticket promedio de venta (USD)?',
      sub: 'Valor promedio de un cliente nuevo o servicio.',
      placeholder: 'Ej. 500',
      chips: [250, 500, 1500, 3500]
    },
    {
      key: 'teamSize',
      type: 'number',
      question: '¿Cuántas personas atienden hoy tu web, soporte o ventas?',
      sub: 'Nos permite medir la sobrecarga real de tu equipo actual.',
      placeholder: 'Ej. 3',
      chips: [1, 3, 6, 12]
    }
  ];

  let currentStep = 0;
  let redirectTimer = null;
  let lastPayload = null;
  const answers = {};

  const wizardEl = document.getElementById('calc-wizard');
  const resultsEl = document.getElementById('calc-results');
  const stepCounter = document.getElementById('step-counter');
  const progressBar = document.getElementById('calc-progress');
  const questionEl = document.getElementById('step-question');
  const subEl = document.getElementById('step-sub');
  const inputEl = document.getElementById('calc-input');
  const chipsEl = document.getElementById('step-chips');
  const btnPrev = document.getElementById('btn-prev-step');
  const btnNext = document.getElementById('btn-next-step');
  const btnMic = document.getElementById('btn-calc-mic');
  const voiceHint = document.getElementById('voice-hint');

  const lossGrid = document.getElementById('loss-grid');
  const lockOverlay = document.getElementById('lock-overlay');
  const unlockedActions = document.getElementById('unlocked-actions');
  const auditBadge = document.getElementById('audit-badge');

  const staffBanner = document.getElementById('staff-redirect-banner');
  const staffBannerText = document.getElementById('staff-redirect-text');
  const btnGoPanelNow = document.getElementById('btn-go-panel-now');
  const btnCancelRedirect = document.getElementById('btn-cancel-redirect');
  const btnSendToTable = document.getElementById('btn-send-to-table');

  function esc(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function plural(n, singular, pluralWord) {
    return `${n} ${n === 1 ? singular : pluralWord}`;
  }

  function clampPct(n, min = 0, max = 99) {
    return Math.max(min, Math.min(max, Math.round(Number(n) || 0)));
  }

  function normalizeUrlKey(raw) {
    return String(raw || '')
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      .replace(/\/+$/, '');
  }

  function getSesion() {
    return typeof SodieBiometria !== 'undefined' ? SodieBiometria.obtenerSesion() : null;
  }

  function obtenerLeadIdParaTracking() {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = params.get('leadId');
    if (fromUrl) {
      localStorage.setItem('seryx_lead_id', fromUrl);
      return fromUrl;
    }
    const sesion = getSesion();
    if (sesion?.role === 'ADMIN' || sesion?.role === 'SUPERVISOR') return '';
    return localStorage.getItem('seryx_lead_id') || '';
  }

  function reportarProgreso(progress, step) {
    const leadId = obtenerLeadIdParaTracking();
    if (!leadId) return;
    try {
      fetch(`${API_URL}/api/outreach/progress`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leadId, progress, step }),
        keepalive: true
      }).catch(() => {});
    } catch {}
  }

  function limpiarClaveStaff() {
    const raw = localStorage.getItem('seryx_staff_key') || '';
    const cleaned = raw.replace(/[\u200B-\u200D\uFEFF\r\n\t]/g, '').trim();
    return /[^\x00-\xFF]/.test(cleaned) ? '' : cleaned;
  }

  function clearRedirectTimer() {
    if (redirectTimer) {
      clearInterval(redirectTimer);
      redirectTimer = null;
    }
  }

  function estaDesbloqueado() {
    const params = new URLSearchParams(window.location.search);
    const leadId = params.get('leadId');
    if (leadId) localStorage.setItem('seryx_lead_id', leadId);

    if (params.get('paid') === 'audit' || params.get('unlocked') === 'true') {
      localStorage.setItem('seryx_audit_unlocked', 'true');
      return true;
    }
    return localStorage.getItem('seryx_audit_unlocked') === 'true';
  }

  function appendLeadParam(basePath) {
    const leadId = obtenerLeadIdParaTracking();
    if (!leadId) return basePath;
    const sep = basePath.includes('?') ? '&' : '?';
    return `${basePath}${sep}leadId=${encodeURIComponent(leadId)}`;
  }

  function aplicarEstadoBloqueo(desbloqueado) {
    if (desbloqueado) {
      lossGrid.classList.remove('blurred');
      lockOverlay.classList.add('hidden');
      unlockedActions.classList.remove('hidden');
      auditBadge.textContent = 'AUDITORÍA ACTIVA ✓';
    } else {
      lossGrid.classList.add('blurred');
      lockOverlay.classList.remove('hidden');
      unlockedActions.classList.add('hidden');
      auditBadge.textContent = 'VISTA PREVIA';

      const sesion = getSesion();
      if (sesion?.role === 'ADMIN') {
        document.getElementById('btn-admin-preview')?.classList.remove('hidden');
      }
    }
  }

  function normalizarItem(item, fallbackLabel = 'Elemento detectado') {
    if (typeof item === 'string') {
      return { label: item.trim(), reason: '' };
    }
    return {
      label: String(item?.label || item?.text || item?.name || item?.selector || item?.form || fallbackLabel).trim(),
      reason: String(item?.reason || item?.issue || item?.detail || '').trim(),
      href: item?.href || item?.url || '',
      durationMs: item?.durationMs || 0
    };
  }

  function agregarNotaBoton(item) {
    const base = normalizarItem(item, 'Botón o enlace sin destino claro');
    const yaTieneNota = /an[aá]lisis en js|verificar manualmente/i.test(`${base.label} ${base.reason}`);
    return {
      ...base,
      reason: yaTieneNota
        ? base.reason
        : (base.reason ? `${base.reason} — ${BTN_JS_NOTE}` : BTN_JS_NOTE)
    };
  }

  function extraerAlertasMoviles(scan, m, d, findings) {
    const rawList =
      (Array.isArray(d.mobileIssuesList) && d.mobileIssuesList) ||
      (Array.isArray(scan.mobileIssuesList) && scan.mobileIssuesList) ||
      (Array.isArray(d.mobileDetails) && d.mobileDetails) ||
      (Array.isArray(scan.mobileDetails) && scan.mobileDetails) ||
      (Array.isArray(d.viewportIssues) && d.viewportIssues) ||
      (Array.isArray(d.responsiveIssues) && d.responsiveIssues) ||
      (Array.isArray(d.mobileIssues) && d.mobileIssues) ||
      (Array.isArray(scan.mobileIssues) && scan.mobileIssues) ||
      [];

    const items = [];
    const seen = new Set();

    const pushUnico = (label, reason = '', extra = {}) => {
      const cleanLabel = String(label || '').trim();
      if (!cleanLabel) return;
      const key = cleanLabel.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      items.push({ label: cleanLabel, reason: String(reason || '').trim(), ...extra });
    };

    rawList.forEach((it) => {
      const n = normalizarItem(it, 'Alerta móvil');
      pushUnico(n.label, n.reason, { href: n.href, durationMs: n.durationMs });
    });

    // Compatibilidad con flags estructurados de móvil si el backend los envía
    const mobObj = d.mobile || scan.mobile || m.mobile || null;
    if (mobObj && typeof mobObj === 'object') {
      if (mobObj.missingViewport || mobObj.hasViewport === false) {
        pushUnico('Falta etiqueta <meta name="viewport">', 'En móvil la página se renderiza alejada o con zoom incorrecto.');
      }
      if (mobObj.horizontalOverflow) {
        pushUnico('Scroll horizontal no deseado', 'El contenido sobresale del ancho de la pantalla del teléfono.');
      }
      if (mobObj.smallTapTargets) {
        pushUnico(
          typeof mobObj.smallTapTargets === 'number'
            ? `${plural(mobObj.smallTapTargets, 'botón/enlace táctil pequeño', 'botones/enlaces táctiles pequeños')}`
            : 'Botones o enlaces táctiles demasiado pequeños',
          'Dificulta tocar botones con el pulgar sin equivocarse.'
        );
      }
      if (mobObj.smallFonts) {
        pushUnico('Tipografía pequeña en móvil', 'Texto difícil de leer sin hacer zoom.');
      }
      if (mobObj.unresponsiveImages) {
        pushUnico(
          typeof mobObj.unresponsiveImages === 'number'
            ? `${plural(mobObj.unresponsiveImages, 'imagen', 'imágenes')} sin ajuste responsivo`
            : 'Imágenes sin ajuste responsivo',
          'Pueden cortarse o romper el diseño en pantallas estrechas.'
        );
      }
      if (mobObj.fixedWidthElements) {
        pushUnico('Elementos con ancho fijo', 'Bloquean la adaptación natural en pantallas pequeñas.');
      }
    }

    // Si aún no hay lista estructurada, rescata líneas específicas de móvil en findings
    if (!items.length && findings.length) {
      findings
        .filter((f) => /m[oó]vil|mobile|viewport|responsive|pantalla|t[aá]ctil|tap|overflow|horizontal|zoom|fuente|legib|ancho fijo/i.test(String(f)))
        .forEach((f) => pushUnico(String(f), ''));
    }

    const declaredCount = Number(m.mobileIssues) || 0;
    const finalCount = Math.max(declaredCount, items.length);

    // Transparencia total: si el backend solo mandó el conteo numérico, lo decimos sin inventar fallos
    if (finalCount > 0 && !items.length) {
      pushUnico(
        `${plural(finalCount, 'alerta móvil detectada', 'alertas móviles detectadas')} (sin detalle exacto desde el servidor)`,
        'El escáner (/api/audit/scan) devolvió solo el número. Actualiza /api/audit/scan en Render para enviar details.mobileIssuesList y mostrar qué falló exactamente (viewport, scroll horizontal, texto pequeño, botones juntos o imágenes rígidas).'
      );
    }

    return { mobileIssues: finalCount, mobileItems: items };
  }

  function construirDetalleAuditoria(scan) {
    const m = scan.metrics || {};
    const d = scan.details || {};
    const findings = Array.isArray(scan.findings) ? scan.findings : [];

    const brokenButtonsList = Array.isArray(d.brokenButtonsList)
      ? d.brokenButtonsList
      : (Array.isArray(scan.brokenButtonsList) ? scan.brokenButtonsList : []);

    const formIssuesList = Array.isArray(d.formIssuesList)
      ? d.formIssuesList
      : (Array.isArray(scan.formIssuesList) ? scan.formIssuesList : []);

    const slowResourcesList = Array.isArray(d.slowResourcesList)
      ? d.slowResourcesList
      : (Array.isArray(scan.slowResourcesList) ? scan.slowResourcesList : []);

    const brokenButtons = Number.isFinite(Number(m.brokenButtons))
      ? Number(m.brokenButtons)
      : brokenButtonsList.length;

    const formFields = Number(m.formFields) || 0;
    const ttfbMs = Number(m.ttfbMs) || 0;
    const leakRate = Number(m.leakRate) || 0;

    const { mobileIssues, mobileItems } = extraerAlertasMoviles(scan, m, d, findings);

    const btnItems = brokenButtonsList.length
      ? brokenButtonsList.map(agregarNotaBoton)
      : (brokenButtons > 0
        ? [agregarNotaBoton({
          label: `${plural(brokenButtons, 'botón/enlace', 'botones/enlaces')} sin destino o con href="#"`
        })]
        : []);

    const formItems = formIssuesList.length
      ? formIssuesList.map((it) => normalizarItem(it, 'Fallo en formulario'))
      : (formFields >= 5
        ? [{ label: `Formulario con ${formFields} campos`, reason: 'Demasiados campos aumentan el abandono en móvil.' }]
        : []);

    const loadItems = slowResourcesList.map((it) => normalizarItem(it, 'Recurso lento'));
    if (ttfbMs >= 1500 && !loadItems.length) {
      loadItems.push({ label: `Respuesta inicial lenta (${(ttfbMs / 1000).toFixed(1)}s)`, reason: 'Supera el umbral recomendado de 1.5s.' });
    }

    // Etiqueta clara de [Móvil] para distinguir cada alerta exacta dentro del bloque de Carga / Móvil
    mobileItems.forEach((mob) => {
      loadItems.push({
        label: `[Móvil] ${mob.label}`,
        reason: mob.reason,
        href: mob.href,
        durationMs: mob.durationMs
      });
    });

    const slowLoad = ttfbMs >= 1500 || slowResourcesList.length > 0;
    const hasFailures =
      brokenButtons > 0 ||
      formIssuesList.length > 0 ||
      formFields >= 5 ||
      mobileIssues > 0 ||
      slowLoad;

    let exitPct = Number(m.exitPct);
    if (!Number.isFinite(exitPct) || exitPct <= 0) {
      const calcLeak = leakRate > 0
        ? Math.round(leakRate * 100)
        : (brokenButtons * 7) + (formFields >= 5 ? 16 : formIssuesList.length * 8) + (slowLoad ? 12 : 0) + (mobileIssues * 6);
      exitPct = hasFailures ? clampPct(calcLeak, 8, 82) : 0;
    } else {
      exitPct = clampPct(exitPct, 0, 95);
    }

    let progressPct = Number(m.progressPct);
    if (!Number.isFinite(progressPct) || progressPct <= 0) {
      if (!hasFailures) progressPct = 100;
      else if (slowLoad && brokenButtons === 0 && formItems.length === 0) progressPct = 28;
      else if (brokenButtons > 0 && formItems.length === 0) progressPct = 55;
      else if (formItems.length > 0) progressPct = 74;
      else progressPct = 65;
      if (slowLoad && formItems.length > 0) progressPct = Math.max(40, progressPct - 18);
    } else {
      progressPct = clampPct(progressPct, 5, 100);
    }

    const summaryParts = [];
    if (brokenButtons > 0) summaryParts.push(`${plural(brokenButtons, 'botón/enlace', 'botones/enlaces')} sin destino`);
    if (formItems.length > 0) {
      summaryParts.push(formIssuesList.length ? `${plural(formIssuesList.length, 'fallo', 'fallos')} en formulario` : `formulario con ${formFields} campos`);
    }
    if (ttfbMs >= 1500) summaryParts.push(`carga lenta (${(ttfbMs / 1000).toFixed(1)}s)`);
    else if (slowResourcesList.length > 0) summaryParts.push(`${plural(slowResourcesList.length, 'recurso lento', 'recursos lentos')}`);
    if (mobileIssues > 0) {
      const mobRes = mobileItems
        .slice(0, 2)
        .map((x) => x.label)
        .filter((lbl) => !/sin detalle exacto/i.test(lbl))
        .join(', ');
      summaryParts.push(mobRes ? `fallo móvil: ${mobRes}` : `${plural(mobileIssues, 'alerta móvil', 'alertas móviles')}`);
    }

    const totalAlerts = brokenButtons + formItems.length + loadItems.length;
    const auditSummary = summaryParts.length
      ? summaryParts.join(', ')
      : (findings[0] || 'Sin fallos críticos detectados en esta pasada.');

    return {
      brokenButtons,
      formFields,
      mobileIssues,
      ttfbMs,
      slowLoad,
      hasFailures,
      totalAlerts,
      progressPct,
      exitPct,
      auditSummary,
      findings,
      auditDetails: {
        brokenButtons: btnItems,
        formIssues: formItems,
        mobileIssues: mobileItems,
        slowLoad,
        slowResources: loadItems
      }
    };
  }

  function formatItemHtml(item) {
    if (typeof item === 'string') return `<li class="detail-item">${esc(item)}</li>`;
    const title = item.label || item.text || item.name || item.selector || item.form || 'Elemento detectado';
    const meta = [item.reason || item.issue || item.detail || '', item.href || item.url || '', item.durationMs ? `${(item.durationMs / 1000).toFixed(1)}s` : '']
      .filter(Boolean)
      .join(' • ');
    return `<li class="detail-item"><strong>${esc(title)}</strong>${meta ? `<small>${esc(meta)}</small>` : ''}</li>`;
  }

  function setTag(el, text, variant) {
    if (!el) return;
    el.textContent = text;
    el.classList.remove('ok', 'warn');
    if (variant) el.classList.add(variant);
  }

  function renderStep() {
    const s = STEPS[currentStep];
    stepCounter.textContent = `PASO ${currentStep + 1} DE ${STEPS.length}`;
    progressBar.style.width = `${((currentStep + 1) / STEPS.length) * 100}%`;
    questionEl.textContent = s.question;
    subEl.textContent = s.sub;
    inputEl.placeholder = s.placeholder;
    inputEl.inputMode = s.type === 'url' ? 'url' : 'decimal';
    inputEl.value = answers[s.key] !== undefined ? answers[s.key] : '';

    if (s.chips.length) {
      chipsEl.innerHTML = s.chips
        .map((val) => `<button type="button" class="q-chip" data-val="${val}">${val.toLocaleString()}</button>`)
        .join('');
      chipsEl.querySelectorAll('.q-chip').forEach((btn) => {
        btn.addEventListener('click', () => {
          inputEl.value = btn.dataset.val;
          avanzar();
        });
      });
    } else {
      chipsEl.innerHTML = '';
    }

    if (currentStep === 0) {
      btnPrev.classList.add('hidden');
      btnNext.style.gridColumn = 'span 2';
    } else {
      btnPrev.classList.remove('hidden');
      btnNext.style.gridColumn = 'span 1';
    }
    btnNext.textContent = currentStep === STEPS.length - 1 ? 'Escanear y Diagnosticar ➔' : 'Siguiente ➔';
  }

  function pintarResultados(payload) {
    lastPayload = payload;
    const d = payload.auditDetails || {};
    const btnItems = Array.isArray(d.brokenButtons) ? d.brokenButtons.map(agregarNotaBoton) : [];
    const formItems = Array.isArray(d.formIssues) ? d.formIssues : [];
    const loadItems = Array.isArray(d.slowResources) ? d.slowResources : [];

    document.getElementById('r-site-label').textContent = `Web analizada: ${payload.scannedUrl || payload.website}`;

    const progressPct = clampPct(payload.progressPct ?? 100, 0, 100);
    const exitPct = clampPct(payload.exitPct ?? Math.round((payload.leakRate || 0) * 100), 0, 95);
    document.getElementById('progress-pct-val').textContent = `${progressPct}%`;
    document.getElementById('progress-pct-bar').style.width = `${progressPct}%`;
    document.getElementById('exit-pct-val').textContent = `${exitPct}%`;
    document.getElementById('exit-pct-bar').style.width = `${exitPct}%`;

    const noteEl = document.getElementById('scan-status-note');
    if (noteEl) {
      if (payload.isFallback) {
        noteEl.textContent = 'No se pudo completar el escaneo en vivo (servidor despertando o web bloqueada). Estas cifras son estimación base y NO se agregaron a tu tabla.';
        noteEl.classList.remove('hidden');
      } else {
        noteEl.classList.add('hidden');
      }
    }

    setTag(
      document.getElementById('scan-buttons'),
      `${payload.brokenButtons} detectados`,
      payload.brokenButtons > 0 ? '' : 'ok'
    );
    document.getElementById('scan-buttons-detail').innerHTML = btnItems.length
      ? btnItems.map(formatItemHtml).join('')
      : '<li class="detail-empty">✓ Sin botones ni enlaces rotos detectados en la vista inicial.</li>';

    setTag(
      document.getElementById('scan-forms'),
      formItems.length
        ? `${plural(formItems.length, 'fallo', 'fallos')} • ${payload.formFields} campos`
        : `${payload.formFields} campos`,
      formItems.length > 0 ? '' : 'ok'
    );
    document.getElementById('scan-forms-detail').innerHTML = formItems.length
      ? formItems.map(formatItemHtml).join('')
      : '<li class="detail-empty">✓ Sin fricciones críticas detectadas en formularios.</li>';

    const loadLabel = payload.ttfbMs
      ? `${(payload.ttfbMs / 1000).toFixed(1)}s carga • ${plural(payload.mobileIssues, 'fallo móvil', 'fallos móviles')}`
      : `${plural(payload.mobileIssues, 'fallo móvil', 'fallos móviles')}`;
    setTag(
      document.getElementById('scan-sections'),
      loadLabel,
      (payload.ttfbMs >= 1500 || payload.mobileIssues > 0 || loadItems.length > 0) ? (payload.ttfbMs >= 2500 ? '' : 'warn') : 'ok'
    );
    document.getElementById('scan-load-detail').innerHTML = loadItems.length
      ? loadItems.map(formatItemHtml).join('')
      : '<li class="detail-empty">✓ Velocidad inicial y estructura móvil dentro de rango.</li>';

    const totalAlerts = Number(payload.totalAlerts) || (payload.brokenButtons + formItems.length + loadItems.length);
    setTag(
      document.getElementById('scan-total-issues'),
      plural(totalAlerts, 'alerta', 'alertas'),
      totalAlerts > 0 ? 'warn' : 'ok'
    );
    const findingsList = document.getElementById('scan-findings-list');
    const items = Array.isArray(payload.findings) && payload.findings.length
      ? payload.findings
      : [payload.auditSummary || 'Sin hallazgos adicionales registrados.'];
    findingsList.innerHTML = items.map((f) => `<li>${esc(f)}</li>`).join('');

    document.getElementById('r-monthly-loss').textContent = `$${payload.monthlyLoss.toLocaleString()}/mes`;
    document.getElementById('r-annual-loss').textContent = `$${payload.annualLoss.toLocaleString()}/año`;
    document.getElementById('r-lost-clients').textContent = plural(payload.lostClientsMonth, 'cliente', 'clientes');
    document.getElementById('r-staff-needed').textContent =
      `+${payload.extraStaffNeeded} pers. ($${payload.manualStaffMonthlyCost.toLocaleString()}/mes)`;

    document.getElementById('cmp-manual-text').innerHTML =
      `Pierdes <strong>$${payload.monthlyLoss.toLocaleString()}/mes</strong> por errores sin aviso. Cubrirlo manualmente obliga a contratar <strong>+${plural(payload.extraStaffNeeded, 'persona', 'personas')}</strong> ($${payload.manualStaffMonthlyCost.toLocaleString()}/mes extra en nómina = <strong>$${payload.totalManualDrain.toLocaleString()}/mes</strong> de impacto) y aun así <strong>sigues perdiendo ventas</strong> porque quienes llegan &gt;${progressPct}% se van sin seguimiento.`;

    document.getElementById('cmp-seryx-text').innerHTML =
      `<strong>0 contrataciones extra</strong> (tu equipo de ${payload.teamSize} no colapsa). SERYX alerta el error al instante a tu equipo, detecta a cada visitante que pasó del <strong>70%</strong> y le avisa por <strong>correo o notificación Push</strong> apenas se corrige para que regrese a comprar.`;

    document.getElementById('r-seryx-roi').textContent =
      `Recuperando solo ${plural(payload.breakEvenClients, 'cliente', 'clientes')} al mes, SERYX ya se pagó solo`;

    wizardEl.classList.add('hidden');
    resultsEl.classList.remove('hidden');
    aplicarEstadoBloqueo(estaDesbloqueado());
  }

  async function registrarFalloParaTabla(role, payload) {
    const targetKey = `seryx_audit_pending_${role}`;
    const urlKey = normalizeUrlKey(payload.scannedUrl || payload.website);
    let existing = [];
    try {
      const parsed = JSON.parse(localStorage.getItem(targetKey) || '[]');
      existing = Array.isArray(parsed) ? parsed : [];
    } catch {
      existing = [];
    }

    const prefix = role === 'ADMIN' ? 'ADM' : 'SUP';
    let leadId = `${prefix}-${Date.now().toString(36).slice(-4).toUpperCase()}${Math.floor(10 + Math.random() * 89)}`;

    const dupIdx = existing.findIndex((r) => normalizeUrlKey(r.website) === urlKey);
    if (dupIdx >= 0) leadId = existing[dupIdx].leadId || leadId;

    const staffKey = limpiarClaveStaff();
    let synced = false;
    if (staffKey) {
      try {
        const res = await fetch(`${API_URL}/api/outreach/audit-fail`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-staff-key': staffKey
          },
          body: JSON.stringify({
            owner: role,
            leadId,
            website: payload.scannedUrl || payload.website,
            auditSummary: payload.auditSummary,
            auditDetails: payload.auditDetails,
            progressPct: payload.progressPct,
            exitPct: payload.exitPct,
            monthlyLoss: payload.monthlyLoss
          })
        });
        if (res.ok) {
          const data = await res.json();
          if (data?.leadId) leadId = data.leadId;
          synced = true;
        }
      } catch {}
    }

    const row = {
      leadId,
      website: payload.scannedUrl || payload.website,
      instagram: dupIdx >= 0 ? (existing[dupIdx].instagram || '') : '',
      email: dupIdx >= 0 ? (existing[dupIdx].email || '') : '',
      niche: dupIdx >= 0 ? (existing[dupIdx].niche || '') : '',
      country: dupIdx >= 0 ? (existing[dupIdx].country || '') : '',
      city: dupIdx >= 0 ? (existing[dupIdx].city || '') : '',
      auditSummary: payload.auditSummary,
      auditDetails: payload.auditDetails,
      progressPct: payload.progressPct,
      exitPct: payload.exitPct,
      selected: true
    };

    if (dupIdx >= 0) existing[dupIdx] = row;
    else existing.unshift(row);

    localStorage.setItem(targetKey, JSON.stringify(existing));
    return { leadId, synced, hasStaffKey: Boolean(staffKey) };
  }

  function iniciarRedireccionSupervisor(reg) {
    clearRedirectTimer();
    let secs = 3;
    const syncNote = reg.synced ? '' : (reg.hasStaffKey ? ' • guardado local (revisa Render)' : ' • guardado local (falta clave staff)');
    staffBanner?.classList.remove('hidden');
    if (staffBannerText) {
      staffBannerText.textContent = `Fallo detectado (${reg.leadId})${syncNote}. Abriendo panel Supervisor en ${secs}s...`;
    }
    redirectTimer = setInterval(() => {
      secs--;
      if (secs <= 0) {
        clearRedirectTimer();
        window.location.href = '/supervisor.html';
      } else if (staffBannerText) {
        staffBannerText.textContent = `Fallo detectado (${reg.leadId})${syncNote}. Abriendo panel Supervisor en ${secs}s...`;
      }
    }, 1000);
  }

  async function escanearWebReal(rawUrl) {
    try {
      const res = await fetch(`${API_URL}/api/audit/scan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: rawUrl })
      });
      const data = await res.json();
      if (data.ok && data.metrics) return { ...data, isFallback: false };
    } catch {}
    return {
      ok: true,
      isFallback: true,
      scannedUrl: rawUrl,
      metrics: { brokenButtons: 0, formFields: 0, mobileIssues: 0, ttfbMs: 0, leakRate: 0.22 },
      findings: [
        'No se obtuvo respuesta en vivo del escáner; se usó referencia base de fricción.',
        'Reintenta en unos segundos cuando Render esté despierto para capturar botones y formularios exactos.'
      ]
    };
  }

  async function calcularYMostrar() {
    clearRedirectTimer();
    staffBanner?.classList.add('hidden');
    btnSendToTable?.classList.add('hidden');

    const website = String(answers.website || 'tuweb.com').trim();
    const monthlyVisits = Number(answers.monthlyVisits) || 10000;
    const conversionRate = Number(answers.conversionRate) || 1.2;
    const avgTicket = Number(answers.avgTicket) || 500;
    const teamSize = Math.max(1, Math.round(Number(answers.teamSize) || 2));

    btnNext.disabled = true;
    btnNext.textContent = '⏳ Escaneando web...';

    const scan = await escanearWebReal(website);
    const m = scan.metrics || {};
    const audit = construirDetalleAuditoria(scan);
    const leakRate = Number(m.leakRate) || (audit.exitPct > 0 ? audit.exitPct / 100 : 0.22);

    const currentSales = Math.max(1, Math.round(monthlyVisits * (conversionRate / 100)));
    const lostClientsMonth = Math.max(2, Math.round(currentSales * leakRate));
    const monthlyLoss = lostClientsMonth * avgTicket;
    const annualLoss = monthlyLoss * 12;

    const extraStaffNeeded = monthlyVisits >= 30000 ? 3 : monthlyVisits >= 10000 ? 2 : 1;
    const manualStaffMonthlyCost = extraStaffNeeded * 1800;
    const totalManualDrain = monthlyLoss + manualStaffMonthlyCost;
    const breakEvenClients = Math.max(1, Math.ceil(1500 / avgTicket));

    const payload = {
      website,
      scannedUrl: scan.scannedUrl || website,
      isFallback: Boolean(scan.isFallback),
      monthlyVisits,
      conversionRate,
      avgTicket,
      teamSize,
      currentSales,
      leakRate,
      lostClientsMonth,
      monthlyLoss,
      annualLoss,
      extraStaffNeeded,
      manualStaffMonthlyCost,
      totalManualDrain,
      breakEvenClients,
      brokenButtons: audit.brokenButtons,
      formFields: audit.formFields,
      mobileIssues: audit.mobileIssues,
      ttfbMs: audit.ttfbMs,
      totalAlerts: audit.totalAlerts,
      progressPct: audit.progressPct,
      exitPct: audit.exitPct,
      hasFailures: audit.hasFailures,
      auditSummary: audit.auditSummary,
      auditDetails: audit.auditDetails,
      findings: audit.findings,
      updatedAt: new Date().toLocaleTimeString()
    };

    localStorage.setItem('seryx_calc_results', JSON.stringify(payload));
    btnNext.disabled = false;
    pintarResultados(payload);

    // Avance real del prospecto al ver resultados (50%)
    reportarProgreso(50, 'CALC_RESULTS');

    const sesion = getSesion();
    if (!payload.isFallback && payload.hasFailures) {
      if (sesion?.role === 'SUPERVISOR') {
        const reg = await registrarFalloParaTabla('SUPERVISOR', payload);
        iniciarRedireccionSupervisor(reg);
      } else if (sesion?.role === 'ADMIN') {
        btnSendToTable?.classList.remove('hidden');
      }
    }
  }

  function avanzar() {
    const s = STEPS[currentStep];
    if (s.type === 'url') {
      const val = inputEl.value.trim();
      if (!val || val.length < 4) { inputEl.focus(); return; }
      answers[s.key] = val;
    } else {
      const raw = inputEl.value.replace(/[^0-9.]/g, '');
      if (!raw) { inputEl.focus(); return; }
      answers[s.key] = parseFloat(raw);
    }

    if (currentStep === 0) reportarProgreso(35, 'CALC_STARTED');

    if (currentStep < STEPS.length - 1) {
      currentStep++;
      renderStep();
    } else {
      calcularYMostrar();
    }
  }

  btnNext.addEventListener('click', avanzar);
  btnPrev.addEventListener('click', () => {
    if (currentStep > 0) { currentStep--; renderStep(); }
  });
  inputEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') avanzar(); });

  btnGoPanelNow?.addEventListener('click', () => {
    clearRedirectTimer();
    window.location.href = '/supervisor.html';
  });

  btnCancelRedirect?.addEventListener('click', () => {
    clearRedirectTimer();
    if (staffBannerText) staffBannerText.textContent = '✓ Guardado en tu tabla. Puedes revisar aquí y volver cuando quieras.';
    btnCancelRedirect.classList.add('hidden');
  });

  btnSendToTable?.addEventListener('click', async () => {
    if (!lastPayload) return;
    btnSendToTable.disabled = true;
    btnSendToTable.textContent = '⏳ Guardando en tabla Gmail...';
    await registrarFalloParaTabla('ADMIN', lastPayload);
    window.location.href = '/admin.html';
  });

  document.getElementById('btn-unlock-450')?.addEventListener('click', () => {
    reportarProgreso(75, 'UNLOCK_450_CLICK');
    window.location.href = appendLeadParam('/flujo.html?plan=CONSULTORIA_450&from=calc');
  });

  document.getElementById('btn-goto-restante')?.addEventListener('click', () => {
    reportarProgreso(90, 'CHECKOUT_RESTANTE_CLICK');
    window.location.href = appendLeadParam('/flujo.html?plan=SERYX_RESTANTE');
  });

  document.getElementById('btn-admin-preview')?.addEventListener('click', () => {
    localStorage.setItem('seryx_audit_unlocked', 'true');
    aplicarEstadoBloqueo(true);
  });

  document.getElementById('btn-recalc')?.addEventListener('click', () => {
    clearRedirectTimer();
    staffBanner?.classList.add('hidden');
    btnCancelRedirect?.classList.remove('hidden');
    btnSendToTable?.classList.add('hidden');
    currentStep = 0;
    resultsEl.classList.add('hidden');
    wizardEl.classList.remove('hidden');
    renderStep();
  });

  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  btnMic?.addEventListener('click', () => {
    if (!SpeechRec) { voiceHint.textContent = 'Voz no soportada aquí'; return; }
    const rec = new SpeechRec();
    rec.lang = 'es-ES';
    rec.interimResults = false;

    rec.onstart = () => {
      btnMic.classList.add('listening');
      voiceHint.textContent = 'Escuchando...';
    };
    rec.onresult = (e) => {
      const spoken = (e.results[0]?.[0]?.transcript || '').trim();
      const s = STEPS[currentStep];
      if (s.type === 'url') {
        inputEl.value = spoken.replace(/\s+/g, '').toLowerCase();
        voiceHint.textContent = `Captado: ${inputEl.value}`;
      } else {
        const num = spoken.replace(/[^0-9.,]/g, '').replace(',', '.');
        if (num) {
          inputEl.value = num;
          voiceHint.textContent = `Captado: ${num}`;
          setTimeout(() => avanzar(), 450);
        } else {
          voiceHint.textContent = 'Di solo el número';
        }
      }
    };
    rec.onend = () => btnMic.classList.remove('listening');
    rec.start();
  });

  document.getElementById('btn-calc-back')?.addEventListener('click', () => {
    clearRedirectTimer();
    const sesion = getSesion();
    if (sesion?.role === 'ADMIN') window.location.href = '/admin.html';
    else if (sesion?.role === 'SUPERVISOR') window.location.href = '/supervisor.html';
    else window.location.href = '/flujo.html';
  });

  const saved = JSON.parse(localStorage.getItem('seryx_calc_results') || 'null');
  if (saved && estaDesbloqueado()) {
    reportarProgreso(80, 'AUDIT_UNLOCKED');
    pintarResultados(saved);
  } else {
    renderStep();
  }
})();
