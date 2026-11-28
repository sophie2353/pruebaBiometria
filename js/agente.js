/**
 * S#1 - Motor del Agente en Vivo (js/agente.js)
 * UI minimalista (solo Logo S o Replay Animado 0 KB) + Voz anti-freeze + Auto-escucha.
 */
(() => {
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

  const calcData = JSON.parse(localStorage.getItem('sodie_calc_results') || 'null');

  // 1. REPLAY ANIMADO DE DATOS DE CALCULADORA (0 KB)
  function detenerReplay() {
    replayTimers.forEach(id => clearTimeout(id));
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

    // Simula 1.2s de carga de video
    const tLoad = setTimeout(() => {
      replayLoading.classList.add('hidden');
      replayStage.classList.remove('hidden');
      correrBucleReplay(data);
    }, 1200);
    replayTimers.push(tLoad);
  }
  
function escribirSubtitulo(pregunta, respuesta) {
    if (!captionsBox || !captionAgent) return;
    clearInterval(typeTimer);
    captionsBox.classList.remove('hidden');
    captionUser.textContent = `Tú: "${pregunta}"`;
    captionAgent.textContent = '';

    let i = 0;
    typeTimer = setInterval(() => {
      captionAgent.textContent += respuesta.charAt(i);
      i++;
      if (i >= respuesta.length) clearInterval(typeTimer);
    }, 22); // Velocidad sincronizada con la voz
  }
  
  
  function correrBucleReplay(data) {
    const rows = [
      { label: 'Inversión Anuncios', val: `$${data.adSpend.toLocaleString()}/mes`, alert: false },
      { label: 'Gestión / Agencia', val: `$${data.agencySpend.toLocaleString()}/mes`, alert: false },
      { label: 'Fuga Mensual', val: `-$${data.monthlyLoss.toLocaleString()}`, alert: true },
      { label: 'Fuga Anual + Tiempo', val: `-$${data.annualLoss.toLocaleString()} • ${data.monthlyHoursLost}h`, alert: true }
    ];

    replayStage.innerHTML = rows.map(r => `
      <div class="replay-row ${r.alert ? 'alert' : ''}">
        <span>${r.label}</span>
        <strong>${r.val}</strong>
      </div>
    `).join('');

    const domRows = replayStage.querySelectorAll('.replay-row');
    domRows.forEach((el, idx) => {
      const t = setTimeout(() => el.classList.add('show'), (idx + 1) * 750);
      replayTimers.push(t);
    });

    // Barra de progreso de 6 segundos en bucle
    let elapsed = 0;
    const totalMs = 6000;
    const step = 100;

    function tick() {
      elapsed += step;
      const pct = Math.min(100, (elapsed / totalMs) * 100);
      replayBar.style.width = `${pct}%`;
      replayTime.textContent = `00:0${Math.floor(elapsed / 1000)}`;

      if (elapsed < totalMs) {
        replayTimers.push(setTimeout(tick, step));
      } else {
        replayTimers.push(setTimeout(() => correrBucleReplay(data), 500));
      }
    }
    tick();
  }

  // 2. VOZ (SPEECH RECOGNITION ANTI-FREEZE)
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
    if (!SpeechRec) {
      stateEl.textContent = 'Sin soporte de voz • Usa el teclado';
      return;
    }
    if (isListening) {
      detenerEscucha();
      return;
    }

    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    orb.classList.remove('speaking');

    try {
      recognition = new SpeechRec();
      recognition.lang = 'es-ES';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        isListening = true;
        autoListenEnabled = true;
        btnMic.classList.add('listening');
        stateEl.textContent = 'Escuchando... habla ahora';

        clearTimeout(listenTimeout);
        listenTimeout = setTimeout(() => {
          if (isListening) {
            try { recognition.abort(); } catch {}
            resetMicUI('Sin audio • Toca para hablar');
          }
        }, 9000);
      };

      recognition.onresult = (event) => {
        clearTimeout(listenTimeout);
        const transcript = event.results[0]?.[0]?.transcript || '';
        resetMicUI('Procesando...');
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

  // 3. SÍNTESIS DE VOZ + AUTO-ESCUCHA
  function hablar(texto) {
    if (!voiceEnabled || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();

    const utter = new SpeechSynthesisUtterance(texto);
    utter.lang = 'es-ES';
    utter.rate = 1.04;

    utter.onstart = () => {
      orb.classList.add('speaking');
      stateEl.textContent = 'Agente respondiendo...';
    };

    utter.onend = () => {
      orb.classList.remove('speaking');
      stateEl.textContent = 'Conectado • Esperando respuesta';
      if (autoListenEnabled) {
        setTimeout(() => {
          if (!isListening) iniciarEscucha();
        }, 350);
      }
    };

    window.speechSynthesis.speak(utter);
  }

  // 4. MOTOR DE RESPUESTAS
  function buscarEnGuion(texto) {
    const q = texto.toLowerCase();
    const guion = window.GUION_AGENTE || {};

    if (calcData && /(calcul|perdid|ahorro|gasto|roas|tiempo|numero|dato|video)/i.test(q)) {
      return {
        showReplay: true,
        answer: `Según tus datos, inviertes $${calcData.adSpend.toLocaleString()} al mes en anuncios y $${calcData.agencySpend.toLocaleString()} en gestión. Estás perdiendo aproximadamente $${calcData.monthlyLoss.toLocaleString()} cada mes, $${calcData.annualLoss.toLocaleString()} al año y ${calcData.monthlyHoursLost} horas mensuales. Con S#1 cortas esa fuga desde la primera semana. ¿Activamos tu licencia ahora?`,
        cta: true
      };
    }

    for (const key of Object.keys(guion)) {
      const item = guion[key];
      if (Array.isArray(item.keywords) && item.keywords.some(k => q.includes(k))) {
        return item;
      }
    }

    if (consultaCount >= 2) {
      return {
        showReplay: Boolean(calcData),
        answer: calcData
          ? `Ya validamos lo clave. Cada mes sin automatizar te cuesta $${calcData.monthlyLoss.toLocaleString()}. ¿Pasamos directo a la pasarela para asegurar tu cupo?`
          : 'Ya validamos los puntos técnicos principales. Tu infraestructura queda lista en menos de 48 horas. ¿Pasamos directo a la pasarela?',
        cta: true
      };
    }

    return {
      answer: 'En S#1 centralizas tus campañas, métricas en vivo y soporte técnico automatizado sin depender de agencias. ¿Quieres validar precio, seguridad o tiempos de activación?'
    };
  }

  function renderQuickReplies(isCta = false) {
    if (isCta) {
      quickEl.innerHTML = `
        <button type="button" class="chip-btn cta" data-go="/flujo.html">Activar Licencia Ahora ($50,000) ➔</button>
        <button type="button" class="chip-btn" data-q="Ver mis pérdidas">Ver Replay Datos</button>
        <button type="button" class="chip-btn" data-q="Seguridad de mi cuenta">Seguridad</button>
      `;
    } else {
      const opciones = calcData
        ? ['Ver mis pérdidas', '¿Cuál es el precio?', 'Seguridad de mi cuenta', 'Respaldo y contrato']
        : ['¿Cuál es el precio?', 'Seguridad de mi cuenta', '¿Cuánto tarda activar?', 'Respaldo y contrato'];

      quickEl.innerHTML = opciones.map(op => `<button type="button" class="chip-btn" data-q="${op}">${op}</button>`).join('');
    }

    quickEl.querySelectorAll('.chip-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (btn.dataset.go) {
          window.location.href = btn.dataset.go;
          return;
        }
        procesarConsulta(btn.dataset.q);
      });
    });
  }

    function procesarConsulta(texto) {
    // 1. SALTO DIRECTO A PASARELA SIN REPETIR NADA
    if (/(activar.*licencia|licencia ahora|ir a pago|pasarela|pagar ahora)/i.test(texto)) {
      detenerEscucha();
      detenerReplay();
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
      window.location.href = '/flujo.html';
      return;
    }

    consultaCount++;
    const resp = buscarEnGuion(texto);

    if (resp.showReplay && calcData) {
      iniciarReplay(calcData);
    } else {
      detenerReplay();
    }

    const fullText = `${resp.answer} ${resp.closing || ''}`.trim();
    escribirSubtitulo(texto, fullText);
    renderQuickReplies(Boolean(resp.cta || consultaCount >= 2));
    hablar(fullText);
  }
  

  // 5. EVENTOS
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
    if (!voiceEnabled && 'speechSynthesis' in window) window.speechSynthesis.cancel();
  });

  btnBack?.addEventListener('click', () => {
    detenerEscucha();
    detenerReplay();
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    const sesion = window.SodieBiometria?.obtenerSesion?.();
    if (sesion?.role === 'ADMIN') window.location.href = '/panel.html';
    else if (sesion?.role === 'SUPERVISOR') window.location.href = '/supervisor.html';
    else window.location.href = '/flujo.html';
  });

  // 6. ARRANQUE INICIAL: SI VIENE DE CALCULADORA, LANZA EL REPLAY DE UNA VEZ
  if (calcData) {
    iniciarReplay(calcData);
    renderQuickReplies(true);
    stateEl.textContent = 'Diagnóstico cargado • Toca el micrófono';
  } else {
    renderQuickReplies(false);
  }
})();
