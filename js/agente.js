/**
 * SERYX - Motor del Agente en Vivo (js/agente.js)
 * Multi-pregunta + Replay 0 KB + Voz TTS por cola ("sérics") + tracking automático de progreso.
 */
(() => {
  const API_URL = 'https://apisimulacion-3re4.onrender.com';

  const orb = document.getElementById('agent-orb');
  const replayBox = document.getElementById('agent-replay');
  const replayLoading = document.getElementById('replay-loading');
  const replayStage = document.getElementById('replay-stage');
  const replayBar = document.getElementById('replay-bar');
  const replayTime = document.getElementById('replay-time');
  const stateEl = document.getElementById('agent-state');
  const captionsBox = document.getElementById('live-captions');
  const captionUser = document.getElementById('caption-user');
  const captionAgent = document.getElementById('caption-agent');
  const quickEl = document.getElementById('quick-replies');
  const form = document.getElementById('agent-form');
  const input = document.getElementById('agent-input');
  const btnMic = document.getElementById('btn-mic');
  const btnVoice = document.getElementById('btn-toggle-voice');
  const btnBack = document.getElementById('btn-back');

  let voiceEnabled = true;
  let autoListenEnabled = false;
  let isListening = false;
  let listenTimeout = null;
  let replayTimers = [];
  let consultaCount = 0;
  let typeTimer = null;

  let audioUnlocked = false;
  let pendingSpeech = null;
  let speechJobId = 0;
  let speechQueue = [];
  let currentUtterance = null;
  let speechStartTimer = null;
  let cachedVoice = null;

  let calcData = null;
  try {
    calcData = JSON.parse(localStorage.getItem('seryx_calc_results') || 'null');
  } catch {
    calcData = null;
  }
  const yaPago450 = localStorage.getItem('seryx_audit_unlocked') === 'true';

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

  function detenerReplay() {
    replayTimers.forEach((id) => clearTimeout(id));
    replayTimers = [];
    if (replayBox) replayBox.classList.add('hidden');
    if (orb) orb.classList.remove('hidden');
  }

  function iniciarReplay(data) {
    if (!data || !replayBox) return;
    detenerReplay();

    orb.classList.add('hidden');
    replayBox.classList.remove('hidden');
    replayLoading.classList.remove('hidden');
    replayStage.classList.add('hidden');
    replayBar.style.width = '0%';
    replayTime.textContent = '00:00';

    const tLoad = setTimeout(() => {
      replayLoading.classList.add('hidden');
      replayStage.classList.remove('hidden');
      correrBucleReplay(data);
    }, 1000);
    replayTimers.push(tLoad);
  }

  function escribirSubtitulo(pregunta, respuestaVisual) {
    if (!captionsBox || !captionAgent) return;
    const texto = String(respuestaVisual || '');
    clearInterval(typeTimer);
    captionsBox.classList.remove('hidden');
    if (pregunta) {
      captionUser.textContent = `Tú: "${pregunta}"`;
      captionUser.classList.remove('hidden');
    } else {
      captionUser.classList.add('hidden');
    }
    captionAgent.textContent = '';

    let i = 0;
    typeTimer = setInterval(() => {
      captionAgent.textContent += texto.charAt(i);
      i++;
      if (i >= texto.length) clearInterval(typeTimer);
    }, 18);
  }

  function correrBucleReplay(data) {
    const rows = [
      { label: 'Web Analizada', val: data.website || '—', alert: false },
      { label: 'Tráfico / Ticket', val: `${Number(data.monthlyVisits || 0).toLocaleString()} vis • $${data.avgTicket || 0}`, alert: false },
      { label: 'Fuga Mensual', val: `-$${Number(data.monthlyLoss || 0).toLocaleString()}/mes`, alert: true },
      { label: 'Fuga Anual • Nómina extra', val: `-$${Number(data.annualLoss || 0).toLocaleString()} • +${data.extraStaffNeeded || 0} pers.`, alert: true }
    ];

    replayStage.innerHTML = rows.map((r) => `
      <div class="replay-row ${r.alert ? 'alert' : ''}">
        <span>${r.label}</span>
        <strong>${r.val}</strong>
      </div>
    `).join('');

    const domRows = replayStage.querySelectorAll('.replay-row');
    domRows.forEach((el, idx) => {
      replayTimers.push(setTimeout(() => el.classList.add('show'), (idx + 1) * 700));
    });

    let elapsed = 0;
    const totalMs = 6000;
    const step = 100;

    function tick() {
      elapsed += step;
      replayBar.style.width = `${Math.min(100, (elapsed / totalMs) * 100)}%`;
      replayTime.textContent = `00:0${Math.floor(elapsed / 1000)}`;

      if (elapsed < totalMs) replayTimers.push(setTimeout(tick, step));
      else replayTimers.push(setTimeout(() => correrBucleReplay(data), 500));
    }
    tick();
  }

  function elegirVozEspanol() {
    if (cachedVoice) return cachedVoice;
    if (!('speechSynthesis' in window)) return null;
    const voices = window.speechSynthesis.getVoices() || [];
    if (!voices.length) return null;

    cachedVoice =
      voices.find((v) => /^es-(US|MX|419|CO|VE|AR|CL|PE)/i.test(v.lang)) ||
      voices.find((v) => /^es-ES/i.test(v.lang)) ||
      voices.find((v) => /^es/i.test(v.lang)) ||
      null;
    return cachedVoice;
  }

  if ('speechSynthesis' in window) {
    elegirVozEspanol();
    window.speechSynthesis.addEventListener?.('voiceschanged', () => {
      cachedVoice = null;
      elegirVozEspanol();
    });
  }

  function normalizarFonetica(texto) {
    return String(texto || '')
      .replace(/\bS[\s.\-]*E[\s.\-]*R[\s.\-]*Y[\s.\-]*X\b/gi, 'sérics')
      .replace(/\bSERI(?:CS|X|KS)\b/gi, 'sérics')
      .replace(/[➔→]/g, ', ')
      .replace(/[•|]/g, ', ')
      .replace(/[✓✕⚠🔇🔊⏳❌✅]/g, ' ')
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  function dividirEnFragmentos(texto, maxLen = 165) {
    const limpio = String(texto || '').replace(/\n+/g, '. ').replace(/\s{2,}/g, ' ').trim();
    if (!limpio) return [];

    const oraciones = limpio.match(/[^.!?]+[.!?]*/g) || [limpio];
    const bloques = [];

    for (const rawOracion of oraciones) {
      const oracion = rawOracion.trim();
      if (!oracion) continue;

      if (oracion.length <= maxLen) {
        bloques.push(oracion);
        continue;
      }

      const clausulas = oracion.match(/[^,;]+[,;]*/g) || [oracion];
      let actual = '';

      for (const rawClausula of clausulas) {
        const clausula = rawClausula.trim();
        if (!clausula) continue;

        if ((actual + ' ' + clausula).trim().length <= maxLen) {
          actual = (actual + ' ' + clausula).trim();
          continue;
        }
        if (actual) {
          bloques.push(actual);
          actual = '';
        }

        if (clausula.length <= maxLen) {
          actual = clausula;
        } else {
          const palabras = clausula.split(' ');
          let linea = '';
          for (const p of palabras) {
            if ((linea + ' ' + p).trim().length <= maxLen) {
              linea = (linea + ' ' + p).trim();
            } else {
              if (linea) bloques.push(linea);
              linea = p;
            }
          }
          if (linea) actual = linea;
        }
      }
      if (actual) bloques.push(actual);
    }

    const salida = [];
    for (const b of bloques) {
      if (salida.length && b.length < 40 && (salida[salida.length - 1].length + b.length + 1) <= maxLen) {
        salida[salida.length - 1] += ' ' + b;
      } else {
        salida.push(b);
      }
    }
    return salida;
  }

  function detenerVoz() {
    speechJobId++;
    speechQueue = [];
    currentUtterance = null;
    clearTimeout(speechStartTimer);
    if ('speechSynthesis' in window && (window.speechSynthesis.speaking || window.speechSynthesis.pending)) {
      try { window.speechSynthesis.cancel(); } catch {}
    }
    orb?.classList.remove('speaking');
  }

  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  let recognition = null;

  function resetMicUI(textoEstado = 'Conectado • Toca el micrófono') {
    isListening = false;
    clearTimeout(listenTimeout);
    if (btnMic) btnMic.classList.remove('listening');
    if (stateEl) stateEl.textContent = textoEstado;
  }

  function detenerEscucha() {
    clearTimeout(listenTimeout);
    if (recognition && isListening) {
      try { recognition.abort(); } catch {}
    }
    resetMicUI();
  }

  function iniciarEscucha() {
    if (!SpeechRec) { stateEl.textContent = 'Sin soporte de voz • Usa el teclado'; return; }
    if (isListening) { detenerEscucha(); return; }

    pendingSpeech = null;
    detenerVoz();

    try {
      recognition = new SpeechRec();
      recognition.lang = 'es-ES';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        isListening = true;
        autoListenEnabled = true;
        btnMic.classList.add('listening');
        stateEl.textContent = 'Escuchando... puedes hacer varias preguntas';

        clearTimeout(listenTimeout);
        listenTimeout = setTimeout(() => {
          if (isListening) {
            try { recognition.abort(); } catch {}
            resetMicUI('Sin audio • Toca para hablar');
          }
        }, 12000);
      };

      recognition.onresult = (event) => {
        clearTimeout(listenTimeout);
        const transcript = event.results[0]?.[0]?.transcript || '';
        resetMicUI('Analizando...');
        if (transcript.trim()) procesarConsulta(transcript.trim());
      };

      recognition.onerror = (e) => {
        clearTimeout(listenTimeout);
        resetMicUI(e.error === 'no-speech' ? 'No te escuché • Toca para hablar' : 'Micrófono listo');
      };

      recognition.onend = () => {
        clearTimeout(listenTimeout);
        if (isListening) resetMicUI();
      };

      recognition.start();
    } catch {
      resetMicUI('Toca el micrófono para hablar');
    }
  }

  function desbloquearAudioNavegador() {
    if (audioUnlocked || !('speechSynthesis' in window)) return;
    audioUnlocked = true;

    if (pendingSpeech && voiceEnabled && !window.speechSynthesis.speaking) {
      const textoARescatar = pendingSpeech;
      pendingSpeech = null;
      hablar(textoARescatar, false);
    }
  }

  ['pointerdown', 'keydown'].forEach((evt) => {
    window.addEventListener(evt, desbloquearAudioNavegador, { once: true, passive: true });
  });

  function hablar(textoCrudo, esAutoplayInicial = false) {
    if (!voiceEnabled || !('speechSynthesis' in window)) return;

    const textoFonetico = normalizarFonetica(textoCrudo);
    const fragmentos = dividirEnFragmentos(textoFonetico);
    if (!fragmentos.length) return;

    const estabaHablando = window.speechSynthesis.speaking || window.speechSynthesis.pending;
    detenerVoz();

    const myJobId = speechJobId;
    speechQueue = fragmentos.slice();
    let inicioConfirmado = false;

    const voz = elegirVozEspanol();

    function hablarSiguiente() {
      if (myJobId !== speechJobId) return;

      if (!speechQueue.length) {
        currentUtterance = null;
        orb?.classList.remove('speaking');
        if (stateEl) stateEl.textContent = 'Conectado • Esperando respuesta';
        if (autoListenEnabled) {
          setTimeout(() => { if (myJobId === speechJobId && !isListening) iniciarEscucha(); }, 350);
        }
        return;
      }

      const chunk = speechQueue.shift();
      const utter = new SpeechSynthesisUtterance(chunk);
      currentUtterance = utter;
      utter.lang = voz?.lang || 'es-ES';
      if (voz) utter.voice = voz;
      utter.rate = 1.03;

      utter.onstart = () => {
        if (myJobId !== speechJobId) return;
        inicioConfirmado = true;
        audioUnlocked = true;
        pendingSpeech = null;
        clearTimeout(speechStartTimer);
        orb?.classList.add('speaking');
        stateEl?.classList.remove('audio-locked');
        if (stateEl) stateEl.textContent = 'Agente respondiendo...';
      };

      utter.onend = () => {
        if (myJobId !== speechJobId) return;
        hablarSiguiente();
      };

      utter.onerror = (e) => {
        if (myJobId !== speechJobId) return;
        const errType = e?.error || '';
        if (errType === 'canceled' || errType === 'interrupted') return;

        if (esAutoplayInicial && !inicioConfirmado) {
          clearTimeout(speechStartTimer);
          pendingSpeech = textoCrudo;
          orb?.classList.remove('speaking');
          if (stateEl) {
            stateEl.textContent = '🔇 Toca la pantalla para escuchar el diagnóstico';
            stateEl.classList.add('audio-locked');
          }
          return;
        }
        hablarSiguiente();
      };

      if (window.speechSynthesis.paused) {
        try { window.speechSynthesis.resume(); } catch {}
      }
      window.speechSynthesis.speak(utter);
    }

    if (esAutoplayInicial) {
      pendingSpeech = textoCrudo;
      speechStartTimer = setTimeout(() => {
        if (myJobId === speechJobId && !inicioConfirmado && !window.speechSynthesis.speaking && stateEl) {
          stateEl.textContent = '🔇 Toca la pantalla para escuchar el diagnóstico';
          stateEl.classList.add('audio-locked');
        }
      }, 450);
    } else {
      pendingSpeech = null;
    }

    if (estabaHablando) {
      setTimeout(() => { if (myJobId === speechJobId) hablarSiguiente(); }, 60);
    } else {
      hablarSiguiente();
    }
  }

  function irACheckout() {
    detenerEscucha();
    detenerReplay();
    pendingSpeech = null;
    detenerVoz();
    reportarProgreso(92, 'AGENT_CHECKOUT_CLICK');

    const leadId = obtenerLeadIdParaTracking();
    const plan = yaPago450 ? 'SERYX_RESTANTE' : 'SERYX_1500';
    window.location.href = leadId
      ? `/flujo.html?plan=${plan}&leadId=${encodeURIComponent(leadId)}`
      : `/flujo.html?plan=${plan}`;
  }

  function renderQuickReplies(options = [], showPayButton = false) {
    if (!quickEl) return;
    const payLabel = yaPago450 ? 'Pagar Restante ($1,050) e Instalar API ➔' : 'Activar SERYX Ahora ($1,500) ➔';

    let html = '';

    if (Array.isArray(options) && options.length > 0) {
      html += options.map((opt) => {
        const esCheckout = opt.action === 'checkout';
        return `<button type="button" class="chip-btn ${esCheckout ? 'cta' : ''}" data-action="${opt.action || 'ask'}" data-q="${opt.label}">${opt.label}</button>`;
      }).join('');
    }

    if (showPayButton) {
      html += `<button type="button" class="chip-btn cta" data-action="checkout">${payLabel}</button>`;
    }

    quickEl.innerHTML = html;

    quickEl.querySelectorAll('.chip-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.action === 'checkout') {
          irACheckout();
          return;
        }
        procesarConsulta(btn.dataset.q);
      });
    });
  }

  function procesarConsulta(texto, esInicioAutomatico = false) {
    if (!esInicioAutomatico && /(activar.*licencia|pagar restante|ir a pago|pasarela|pagar ahora|instalar.*ahora)/i.test(texto)) {
      irACheckout();
      return;
    }

    const resp = window.SERYX_BRAIN.responder(texto, calcData, consultaCount);
    if (!esInicioAutomatico) {
      consultaCount++;
      if (consultaCount === 1) reportarProgreso(80, 'AGENT_Q1');
      else if (consultaCount >= 2) reportarProgreso(85, 'AGENT_ENGAGED');
    }

    if (resp.showReplay && calcData) iniciarReplay(calcData);
    else detenerReplay();

    escribirSubtitulo(esInicioAutomatico ? '' : texto, resp.fullVisualText);
    renderQuickReplies(resp.options, Boolean(resp.showPayButton));
    hablar(resp.fullSpeechText, esInicioAutomatico);
  }

  btnMic?.addEventListener('click', iniciarEscucha);

  form?.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = input.value.trim();
    if (!val) return;
    input.value = '';
    detenerEscucha();
    procesarConsulta(val);
  });

  btnVoice?.addEventListener('click', () => {
    voiceEnabled = !voiceEnabled;
    btnVoice.textContent = voiceEnabled ? '🔊 Voz: ON' : '🔇 Voz: OFF';
    if (!voiceEnabled) {
      pendingSpeech = null;
      detenerVoz();
    }
  });

  btnBack?.addEventListener('click', () => {
    detenerEscucha();
    detenerReplay();
    pendingSpeech = null;
    detenerVoz();

    const sesion = getSesion();
    if (sesion?.role === 'ADMIN') window.location.href = '/admin.html';
    else if (sesion?.role === 'SUPERVISOR') window.location.href = '/supervisor.html';
    else window.location.href = '/calculadora.html';
  });

  // Marca automáticamente 75% (dentro de seguimiento 72h) al entrar con leadId
  reportarProgreso(75, 'AGENT_OPENED');

  if (calcData) {
    iniciarReplay(calcData);
    stateEl.textContent = `Diagnóstico de ${calcData.website} cargado`;
    procesarConsulta('calcular perdidas resultados', true);
  } else {
    renderQuickReplies([
      { label: '¿Cuánto estoy perdiendo y qué pasa con mi equipo?', action: 'ask' },
      { label: '¿Cómo se instala la API y cómo recupera leads?', action: 'ask' },
      { label: '¿Cómo funcionan los cupos y precios?', action: 'ask' }
    ], false);
  }
})();
