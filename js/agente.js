/**
 * SERYX - Motor del Agente en Vivo (js/agente.js)
 * Multi-pregunta (SERYX_BRAIN) + Replay 0 KB de fuga web + Voz TTS Natural + Cierre Progresivo.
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

  const calcData = JSON.parse(localStorage.getItem('seryx_calc_results') || 'null');
  const yaPago450 = localStorage.getItem('seryx_audit_unlocked') === 'true';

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
      captionAgent.textContent += respuestaVisual.charAt(i);
      i++;
      if (i >= respuestaVisual.length) clearInterval(typeTimer);
    }, 18);
  }

  function correrBucleReplay(data) {
    const rows = [
      { label: 'Web Analizada', val: data.website, alert: false },
      { label: 'Tráfico / Ticket', val: `${data.monthlyVisits.toLocaleString()} vis • $${data.avgTicket}`, alert: false },
      { label: 'Fuga Mensual', val: `-$${data.monthlyLoss.toLocaleString()}/mes`, alert: true },
      { label: 'Fuga Anual • Nómina extra', val: `-$${data.annualLoss.toLocaleString()} • +${data.extraStaffNeeded} pers.`, alert: true }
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

  // VOZ ANTI-FREEZE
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

    // ==========================================
  // BLINDAJE DE AUDIO (AUTOPLAY + KEEP-ALIVE)
  // ==========================================
  let audioUnlocked = false;
  let pendingSpeech = null;
  let speechKeepAlive = null;

  function desbloquearAudioNavegador() {
    if (audioUnlocked || !('speechSynthesis' in window)) return;
    try {
      // Utterance silencioso para despertar el motor en iOS Safari y Chrome Android
      const primer = new SpeechSynthesisUtterance('');
      primer.volume = 0;
      window.speechSynthesis.speak(primer);
      audioUnlocked = true;

      // Si había un diagnóstico inicial esperando voz, lo lanza ahora mismo
      if (pendingSpeech && voiceEnabled) {
        const textoARescatar = pendingSpeech;
        pendingSpeech = null;
        hablar(textoARescatar);
      }
    } catch {}
  }

  // Escucha el primer toque o tecla en cualquier parte de la pantalla
  ['pointerdown', 'touchstart', 'keydown'].forEach((evt) => {
    window.addEventListener(evt, desbloquearAudioNavegador, { once: true, passive: true });
  });

  function hablar(textoFonetico, esAutoplayInicial = false) {
    if (!voiceEnabled || !('speechSynthesis' in window)) return;

    // Si es el arranque automático y el usuario aún no ha tocado la pantalla,
    // intentamos hablar pero dejamos el respaldo listo por si el navegador lo bloquea.
    if (esAutoplayInicial && !audioUnlocked) {
      pendingSpeech = textoFonetico;
    }

    window.speechSynthesis.cancel();
    clearInterval(speechKeepAlive);

    const utter = new SpeechSynthesisUtterance(textoFonetico);
    utter.lang = 'es-ES';
    utter.rate = 1.05;

    let inicioConfirmado = false;

    utter.onstart = () => {
      inicioConfirmado = true;
      audioUnlocked = true;
      pendingSpeech = null;
      orb?.classList.add('speaking');
      if (stateEl) stateEl.textContent = 'Agente respondiendo...';

      // Evita que Chrome corte audios largos (como el análisis profundo) a los 15s
      speechKeepAlive = setInterval(() => {
        if (window.speechSynthesis.speaking && !window.speechSynthesis.paused) {
          window.speechSynthesis.pause();
          window.speechSynthesis.resume();
        }
      }, 10000);
    };

    utter.onend = () => {
      clearInterval(speechKeepAlive);
      orb?.classList.remove('speaking');
      if (stateEl) stateEl.textContent = 'Conectado • Esperando respuesta';
      if (autoListenEnabled) {
        setTimeout(() => { if (!isListening) iniciarEscucha(); }, 350);
      }
    };

    utter.onerror = () => {
      clearInterval(speechKeepAlive);
      orb?.classList.remove('speaking');
      // Si falló por bloqueo de autoplay, avisamos sutilmente para que toque
      if (esAutoplayInicial && !inicioConfirmado && stateEl) {
        stateEl.textContent = '🔇 Toca la pantalla para escuchar el diagnóstico';
      }
    };

    window.speechSynthesis.speak(utter);

    // Fallback para Safari iOS (que a veces ignora speak() sin disparar onerror)
    if (esAutoplayInicial) {
      setTimeout(() => {
        if (!inicioConfirmado && !window.speechSynthesis.speaking && stateEl) {
          stateEl.textContent = '🔇 Toca la pantalla para escuchar el diagnóstico';
        }
      }, 450);
    }
  }

  function hablar(textoFonetico) {
    if (!voiceEnabled || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();

    const utter = new SpeechSynthesisUtterance(textoFonetico);
    utter.lang = 'es-ES';
    utter.rate = 1.05;

    utter.onstart = () => {
      orb.classList.add('speaking');
      stateEl.textContent = 'Agente respondiendo...';
    };
    utter.onend = () => {
      orb.classList.remove('speaking');
      stateEl.textContent = 'Conectado • Esperando respuesta';
      if (autoListenEnabled) {
        setTimeout(() => { if (!isListening) iniciarEscucha(); }, 350);
      }
    };

    window.speechSynthesis.speak(utter);
  }

  function irACheckout() {
    detenerEscucha();
    detenerReplay();
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    window.location.href = yaPago450 ? '/flujo.html?plan=SERYX_RESTANTE' : '/flujo.html?plan=SERYX_1500';
  }

  // Renderiza dinámicamente las opciones estratégicas que devuelve SERYX_BRAIN
  function renderQuickReplies(options = [], showPayButton = false) {
    if (!quickEl) return;
    const payLabel = yaPago450 ? 'Pagar Restante ($1,050) e Instalar API ➔' : 'Activar SERYX Ahora ($1,500) ➔';

    let html = '';

    // 1. Pintar las opciones tácticas generadas por el cerebro
    if (Array.isArray(options) && options.length > 0) {
      html += options.map((opt) => {
        const esCheckout = opt.action === 'checkout';
        return `<button type="button" class="chip-btn ${esCheckout ? 'cta' : ''}" data-action="${opt.action || 'ask'}" data-q="${opt.label}">${opt.label}</button>`;
      }).join('');
    }

    // 2. El botón directo de pago SOLO aparece cuando el cierre progresivo lo habilita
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
    hablar(resp.fullSpeechText, esInicioAutomatico);
    if (!esInicioAutomatico && /(activar.*licencia|pagar restante|ir a pago|pasarela|pagar ahora|instalar.*ahora)/i.test(texto)) {
      irACheckout();
      return;
    }

    // Pasamos el contador actual (0 en el primer arranque) y luego incrementamos
    const resp = window.SERYX_BRAIN.responder(texto, calcData, consultaCount);
    if (!esInicioAutomatico) consultaCount++;

    if (resp.showReplay && calcData) iniciarReplay(calcData);
    else detenerReplay();

    // Pantalla recibe números/marca real ($1,500 / SERYX)
    escribirSubtitulo(esInicioAutomatico ? '' : texto, resp.fullVisualText);

    // Botones progresivos según etapa
    renderQuickReplies(resp.options, Boolean(resp.showPayButton));

    // Voz recibe texto fonético limpio (mil quinientos dólares / SERICS)
    hablar(resp.fullSpeechText);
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
    if (!voiceEnabled && 'speechSynthesis' in window) window.speechSynthesis.cancel();
  });

  btnBack?.addEventListener('click', () => {
    detenerEscucha();
    detenerReplay();
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();

const sesion = typeof SodieBiometria !== 'undefined' ? SodieBiometria.obtenerSesion() : null;
if (sesion?.role === 'ADMIN') window.location.href = '/admin.html';
else if (sesion?.role === 'SUPERVISOR') window.location.href = '/supervisor.html';
else window.location.href = '/calculadora.html';
});
// Arranque inicial: Si hay resultados de calculadora, inicia Etapa 1 (Gancho sin botón de pago aún)
if (calcData) {
iniciarReplay(calcData);
stateEl.textContent = Diagnóstico de ${calcData.website} cargado;
procesarConsulta('calcular perdidas resultados', true);
} else {
renderQuickReplies([
{ label: '¿Cuánto estoy perdiendo y qué pasa con mi equipo?', action: 'ask' },
{ label: '¿Cómo se instala la API y cómo recupera leads?', action: 'ask' },
{ label: '¿Cómo funcionan los cupos y precios?', action: 'ask' }
], false);
}
})();
