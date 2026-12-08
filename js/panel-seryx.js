(() => {
  const API_URL = 'https://apisimulacion-3re4.onrender.com';
  const ROLE = document.body.dataset.role || 'ADMIN'; // 'ADMIN' | 'SUPERVISOR'

  // 1. VALIDACIÓN BIOMÉTRICA
  const bio = typeof SodieBiometria !== 'undefined' ? SodieBiometria : window.SodieBiometria;
  const sesion = bio?.obtenerSesion?.();
  const isAdminParam = new URLSearchParams(window.location.search).get('admin') === 'true';
  if (!sesion || (ROLE === 'ADMIN' && sesion.role !== 'ADMIN') || (ROLE === 'SUPERVISOR' && !['SUPERVISOR', 'ADMIN'].includes(sesion.role))) {
    window.location.href = '/index.html';
    return;
  }

  // Mostrar botón volver a Admin si entras a Supervisor como Admin
  if (ROLE === 'SUPERVISOR' && (isAdminParam || sesion.role === 'ADMIN')) {
    const backBtn = document.getElementById('btn-back-admin');
    if (backBtn) {
      backBtn.classList.remove('hidden');
      backBtn.addEventListener('click', () => { window.location.href = '/admin.html'; });
    }
  }

  // Toast rápido
  function mostrarToast(msg) {
    const t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(window._tTimer);
    window._tTimer = setTimeout(() => t.classList.add('hidden'), 3000);
  }

  // Clave Staff guardada solo en el dispositivo (nunca en GitHub/Vercel)
  async function staffFetch(url, options = {}) {
    let key = localStorage.getItem('seryx_staff_key') || '';
    if (!key) {
      key = prompt('🔐 Clave de Acceso Staff (solo se pide una vez en este dispositivo):') || '';
      if (key.trim()) localStorage.setItem('seryx_staff_key', key.trim());
    }
    const headers = { ...(options.headers || {}), 'x-staff-key': key.trim() };
    const res = await fetch(url, { ...options, headers });

    if (res.status === 401) {
      localStorage.removeItem('seryx_staff_key');
      mostrarToast('❌ Clave Staff incorrecta. Recarga e ingrésala de nuevo.');
    } else if (res.status === 503) {
      mostrarToast('⚠️ Falta configurar STAFF_API_SECRET en Render.');
    }
    return res;
  }

  // 2. NAVEGACIÓN DE PESTAÑAS (Barra flotante / derecha)
  document.querySelectorAll('.nav-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.nav-tab').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.view-panel').forEach((p) => p.classList.remove('active'));
      tab.classList.add('active');
      document.getElementById(tab.dataset.target)?.classList.add('active');
    });
  });

  // 3. UTILIDADES DE COPIADO Y PLANTILLAS
  window.copiarTexto = (txt, btn) => {
    if (!txt) return mostrarToast('Sin dato para copiar');
    navigator.clipboard?.writeText(txt);
    const prev = btn.textContent;
    btn.textContent = '✓ Copiado';
    setTimeout(() => { btn.textContent = prev; }, 1300);
  };

  window.copiarMensaje = (tipo, empresa, btn) => {
    const emp = empresa || 'tu agencia';
    const msg = tipo === 'CONTACTO'
      ? `Hola, revisé la web de ${emp} y vi puntos donde suelen perderse leads por fricción en botones y formularios. Grabé un video corto de cómo detectarlo en 24h sin llamadas. ¿Te lo paso?`
      : `Hola, vi que revisaste la demo para ${emp}. ¿Te queda alguna duda técnica para activar la auditoría de 24h ($450) y detectar las fugas de tu web?`;
    window.copiarTexto(msg, btn);
  };

  // 4. ACCIONES SOBRE LEADS (Enviado manual, Positivo -> Link, Descartar, Seguimiento Listo)
  window.marcarEnviadoLocal = (leadId, btn) => {
    const done = JSON.parse(localStorage.getItem(`seryx_sent_${ROLE}`) || '[]');
    if (!done.includes(leadId)) done.push(leadId);
    localStorage.setItem(`seryx_sent_${ROLE}`, JSON.stringify(done));
    btn.textContent = '✓ Enviado';
    btn.disabled = true;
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
    const done = JSON.parse(localStorage.getItem(`seryx_seg_done_${ROLE}`) || '[]');
    if (!done.includes(leadId)) done.push(leadId);
    localStorage.setItem(`seryx_seg_done_${ROLE}`, JSON.stringify(done));
    mostrarToast(`✓ Seguimiento de ${leadId} completado`);
    cargarLeads();
  };

  // 5. CARGAR LEADS DESDE RENDER (AISLADO POR ROLE)
  async function cargarLeads() {
    try {
      const res = await staffFetch(`${API_URL}/api/outreach/leads?owner=${ROLE}`);
      const data = await res.json();
      if (!data.ok) return;

      const sentLocal = JSON.parse(localStorage.getItem(`seryx_sent_${ROLE}`) || '[]');
      const segDoneLocal = JSON.parse(localStorage.getItem(`seryx_seg_done_${ROLE}`) || '[]');

      const daily = data.dailyManual || [];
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

      // A) Contactos Hoy
      const listHoy = document.getElementById('list-hoy');
      if (listHoy) {
        listHoy.innerHTML = daily.length ? daily.map((l) => {
          const ya = sentLocal.includes(l.leadId);
          return `
            <div class="lead-card">
              <div class="lead-head">
                <strong>${l.leadId} • ${l.company || l.name || 'Sin nombre'}</strong>
                <span class="badge">${l.type || 'CONSULTORIA'}</span>
              </div>
              <small>${l.email || 'Sin correo'} ${l.instagram ? '• ' + l.instagram : ''}</small>
              <div class="copy-row">
                <button class="mini-btn" onclick="copiarTexto('${l.email || ''}', this)">Correo</button>
                <button class="mini-btn" onclick="copiarTexto('${l.instagram || ''}', this)">IG</button>
                <button class="mini-btn" onclick="copiarTexto('${l.linkedin || ''}', this)">LinkedIn</button>
                <button class="mini-btn" onclick="copiarMensaje('CONTACTO', '${(l.company || '').replace(/'/g, '')}', this)">Msg Contacto</button>
                <button class="mini-btn white" ${ya ? 'disabled' : ''} onclick="marcarEnviadoLocal('${l.leadId}', this)">${ya ? '✓ Enviado' : 'Marcar Listo'}</button>
                <button class="mini-btn" onclick="marcarPositivo('${l.leadId}')">✓ Respondió</button>
                <button class="mini-btn" onclick="descartarLead('${l.leadId}')">✕</button>
              </div>
            </div>`;
        }).join('') : '<div class="empty-box">No hay contactos pendientes hoy.</div>';
      }

      // B) Seguimientos Activos + Listos
      const listSeg = document.getElementById('list-seguimiento');
      if (listSeg) {
        listSeg.innerHTML = segPendientes.length ? segPendientes.map((l) => `
          <div class="lead-card">
            <div class="lead-head">
              <strong>${l.leadId} • ${l.company || l.name}</strong>
              <span class="badge">${l.progress}% • ${l.progress > 80 ? 'DÍA 7' : '72H'}</span>
            </div>
            <div class="copy-row">
              <button class="mini-btn" onclick="copiarMensaje('SEGUIMIENTO', '${(l.company || '').replace(/'/g, '')}', this)">Copiar Seguimiento</button>
              <button class="mini-btn white" onclick="marcarSeguimientoListo('${l.leadId}')">✓ Marcar Listo</button>
              <button class="mini-btn" onclick="descartarLead('${l.leadId}')">Descartar</button>
            </div>
          </div>
        `).join('') : '<div class="empty-box">Sin alertas de seguimiento pendientes.</div>';
      }

      const listSegDone = document.getElementById('list-seguimiento-done');
      if (listSegDone) {
        listSegDone.innerHTML = segListos.length ? segListos.map((l) => `
          <div class="feed-item">
            <div><strong>${l.leadId} • ${l.company || l.name}</strong><small>Avance: ${l.progress}%</small></div>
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
              <strong>${l.leadId} • ${l.company || l.name}</strong>
              <small>Video visto: ${l.loomViewed ? 'SÍ (' + l.viewsCount + 'x)' : 'NO'} • Avance: ${l.progress}%</small>
            </div>
            <span class="badge">${l.status}</span>
          </div>
        `).join('') : '<div class="empty-box">Esperando respuestas positivas...</div>';
      }
    } catch {
      // Silencioso si Render está despertando
    }
  }

  // 6. PUSH VAPID (ADMIN O SUPERVISOR)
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

  // 7. BOTÓN DE TEST COMPLETO (10s DIFERENCIA ANDROID / IPHONE)
  document.getElementById('btn-run-test')?.addEventListener('click', async () => {
    const st = document.getElementById('push-status');
    st.textContent = '⏳ Disparando test: Push a Admin ahora y a Supervisor en 10s...';
    try {
      const res = await staffFetch(`${API_URL}/api/test/full-flow`, { method: 'POST' });
      const data = await res.json();
      st.textContent = data.ok ? '✅ Test disparado. Bloquea las pantallas y revisa.' : `❌ ${data.error || 'Error en test.'}`;
    } catch {
      st.textContent = '❌ Error conectando con Render.';
    }
  });

  // 8. SOLO ADMIN: CARGA MASIVA CSV/EXCEL (DIVIDE 50/50)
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

  // 9. SOLO ADMIN: GENERAR NUEVA API KEY PARA CLIENTE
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
        out.innerHTML = `<strong>${data.clientId} (${data.plan})</strong><small style="word-break:break-all;">${data.apiKey}</small>`;
        mostrarToast(`✅ API Key generada: ${data.clientId}`);
      } else {
        mostrarToast(`❌ ${data.error || 'Error generando API Key'}`);
      }
    } catch {
      mostrarToast('❌ Error generando API Key');
    }
  });

  // 10. CERRAR SESIÓN
  document.getElementById('btn-logout')?.addEventListener('click', () => {
    bio?.cerrarSesion?.();
    window.location.href = '/index.html';
  });

  cargarLeads();
})();
