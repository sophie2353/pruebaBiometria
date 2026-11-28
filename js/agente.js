/**
 * S#1 - Motor del Agente en Vivo (js/agente.js)
 * Fix anti-congelamiento Android, auto-escucha tipo videollamada, videos sincronizados y conexión con Calculadora.
 */
(() => {
  const orb = document.getElementById('agent-orb');
  const videoEl = document.getElementById('agent-video');
  const stateEl = document.getElementById('agent-state');
  const speechEl = document.getElementById('agent-speech');
  const closingEl = document.getElementById('agent-closing');
  const quickEl = document.getElementById('quick-replies');
  const form = document.getElementById('agent-form');
  const input = document.getElementById('agent-input');
  const btnMic = document.getElementById('btn-mic');
  const btnVoice = document.getElementById('btn-toggle-voice');
  const btnBack = document.getElementById('btn-back');

  let voiceEnabled = true;
  let autoListenEnabled = false; // Se activa tras el primer toque del usuario
  let isListening = false;
  let listenTimeout = null;
  let consultaCount = 0;

  // 1. LEE DATOS DE LA CALCULADORA SI EXISTEN
  const calcData = JSON.parse(localStorage.getItem('sodie_calc_results') || 'null');

  // 2. CONFIGURACIÓN DE VOZ (SPEECH RECOGNITION CON PROTECCIÓN ANTI-FREEZE)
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
      stateEl.textContent = 'Tu navegador no soporta voz. Usa el teclado.';
      return;
    }
    if (isListening) {
      detenerEscucha();
      return;
    }

    // Cancela cualquier voz del agente antes de abrir el micrófono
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

        // Timeout de seguridad (9s): evita que Android se quede congelado en "Escuchando"
        clearTimeout(listenTimeout);
        listenTimeout = setTimeout(() => {
          if (isListening) {
            try { recognition.abort(); } catch {}
            resetMicUI('Sin audio detectado • Toca para hablar');
          }
        }, 9000);
      };

      recognition.onresult = (event) => {
        clearTimeout(listenTimeout);
        const transcript = event.results[0]?.[0]?.transcript || '';
        resetMicUI('Procesando consulta...');
        if (transcript.trim()) {
          procesarConsulta(transcript.trim());
        }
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

  // 3. MANEJO DE VIDEO SINCRONIZADO VS ORBE S
  function mostrarVisual(videoSrc) {
    if (videoSrc && videoEl) {
      orb.classList.add('hidden');
      videoEl.src = videoSrc;
      videoEl.classList.remove('hidden');
      videoEl.play().catch(() => {});
    } else if (videoEl) {
      videoEl.pause();
      videoEl.classList.add('hidden');
      orb.classList.remove('hidden');
    }
  }

  // 4. SÍNTESIS DE VOZ + AUTO-ESCUCHA AL TERMINAR
  function hablar(texto) {
    if (!voiceEnabled || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();

    const utter = new SpeechSynthesisUtterance(texto);
    utter.lang = 'es-ES';
    utter.rate = 1.03;

    utter.onstart = () => {
      orb.classList.add('speaking');
      stateEl.textContent = 'Agente respondiendo...';
    };

    utter.onend = () => {
      orb.classList.remove('speaking');
      stateEl.textContent = 'Conectado • Esperando respuesta';
      // Modo videollamada: abre el micrófono automáticamente tras 350ms
      if (autoListenEnabled) {
        setTimeout(() => {
          if (!isListening) iniciarEscucha();
        }, 350);
      }
    };

    window.speechSynthesis.speak(utter);
  }

  // 5. MOTOR DE RESPUESTAS (CONECTADO A GUION + CALCULADORA)
  function buscarEnGuion(texto) {
    const q = texto.toLowerCase();
    const guion = window.GUION_AGENTE || {};

    // Si pregunta por sus números, pérdidas o calculadora
    if (calcData && /(calcul|perdid|ahorro|gasto|roas|tiempo|numero|dato)/i.test(q)) {
      return {
        video: '/videos/calculadora-demo.mp4',
        answer: `Según tus datos, inviertes $${calcData.adSpend.toLocaleString()}/mes en anuncios y $${calcData.agencySpend.toLocaleString()}/mes en gestión. Estás perdiendo aprox. $${calcData.monthlyLoss.toLocaleString()} cada mes ($${calcData.annualLoss.toLocaleString()} al año) y ${calcData.monthlyHoursLost}h mensuales esperando métricas y soporte.`,
        closing: 'Con S#1 cortas esa fuga desde la primera semana. ¿Activamos tu licencia ahora?',
        cta: true
      };
    }

    for (const key of Object.keys(guion)) {
      const item = guion[key];
      if (Array.isArray(item.keywords) && item.keywords.some(k => q.includes(k))) {
        return item;
      }
    }

    // Fallback inteligente con cierre agresivo tras 2 consultas
    if (consultaCount >= 2) {
      return {
        answer: calcData
          ? `Ya validamos lo clave. Cada mes sin automatizar te cuesta $${calcData.monthlyLoss.toLocaleString()} en ineficiencia y gestión.`
          : 'Ya validamos los puntos técnicos principales. Tu infraestructura queda lista en menos de 48 horas tras activar.',
        closing: '¿Pasamos directo a la pasarela para asegurar tu cupo?',
        cta: true
      };
    }

    return {
      answer: 'En S#1 centralizas tus campañas, métricas en vivo y soporte técnico automatizado sin depender de agencias ni tiempos muertos.',
      closing: '¿Quieres validar precio, seguridad o tiempos de activación?'
    };
  }

  function renderQuickReplies(isCta = false) {
    if (isCta) {
      quickEl.innerHTML = `
        <button type="button" class="chip-btn cta" data-go="/flujo.html">Activar Licencia Ahora ($50,000) ➔</button>
        <button type="button" class="chip-btn" data-q="Seguridad de mi cuenta">Seguridad</button>
        <button type="button" class="chip-btn" data-q="Respaldo y contrato">Ver Contrato</button>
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
    consultaCount++;
    const resp = buscarEnGuion(texto);

    speechEl.textContent = resp.answer;
    closingEl.textContent = resp.closing || '¿Qué más necesitas validar para avanzar?';
    mostrarVisual(resp.video || null);
    renderQuickReplies(Boolean(resp.cta || consultaCount >= 2));
    hablar(`${resp.answer} ${resp.closing || ''}`);
  }

  // 6. EVENTOS INICIALES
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
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    const sesion = window.SodieBiometria?.obtenerSesion?.();
    if (sesion?.role === 'ADMIN') window.location.href = '/panel.html';
    else if (sesion?.role === 'SUPERVISOR') window.location.href = '/supervisor.html';
    else window.location.href = '/flujo.html';
  });

  // 7. SALUDO INICIAL (PERSONALIZADO SI VIENE DE LA CALCULADORA)
  if (calcData) {
    speechEl.textContent = `Detecté tu diagnóstico: pierdes aprox. $${calcData.monthlyLoss.toLocaleString()}/mes ($${calcData.annualLoss.toLocaleString()}/año) y ${calcData.monthlyHoursLost}h mensuales.`;
    closingEl.textContent = '¿Quieres ver cómo S#1 elimina esa fuga o vamos directo a activar tu licencia?';
    renderQuickReplies(true);
  } else {
    renderQuickReplies(false);
  }
})();
