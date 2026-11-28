/**
 * S#1 - Motor de Calculadora Interactiva (js/calculadora.js)
 * Texto + Voz a Texto -> Calcula fuga mensual/anual y tiempo perdido -> Conecta con agente.js
 */
(() => {
  const STEPS = [
    {
      key: 'adSpend',
      question: '¿Cuánto invierten actualmente al mes en anuncios (USD)?',
      sub: 'Presupuesto mensual en LinkedIn Ads / Meta Ads.',
      placeholder: 'Ej. 15000',
      chips: [5000, 10000, 25000, 50000]
    },
    {
      key: 'roas',
      question: '¿Cuál es su ROAS actual aproximado?',
      sub: 'Retorno por cada dólar invertido (ej. 1.5, 2.0, 3.0).',
      placeholder: 'Ej. 1.8',
      chips: [1.2, 1.8, 2.5, 3.5]
    },
    {
      key: 'agencySpend',
      question: '¿Cuánto pagan al mes en agencias o gestión en LinkedIn (USD)?',
      sub: 'Fee de agencia, freelancers o equipo dedicado.',
      placeholder: 'Ej. 4500',
      chips: [2000, 4500, 8000, 12000]
    },
    {
      key: 'metricsHours',
      question: '¿Cuántas horas tardan en ver métricas claras de sus campañas?',
      sub: 'Tiempo promedio entre reportes o revisión manual.',
      placeholder: 'Ej. 24',
      chips: [4, 12, 24, 72]
    },
    {
      key: 'supportHours',
      question: '¿Cuántas horas tarda el soporte actual en resolver un fallo?',
      sub: 'Tiempo de respuesta de tu agencia o equipo técnico.',
      placeholder: 'Ej. 18',
      chips: [2, 8, 24, 48]
    }
  ];

  let currentStep = 0;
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

  function renderStep() {
    const s = STEPS[currentStep];
    stepCounter.textContent = `PASO ${currentStep + 1} DE ${STEPS.length}`;
    progressBar.style.width = `${((currentStep + 1) / STEPS.length) * 100}%`;
    questionEl.textContent = s.question;
    subEl.textContent = s.sub;
    inputEl.placeholder = s.placeholder;
    inputEl.value = answers[s.key] !== undefined ? answers[s.key] : '';

    chipsEl.innerHTML = s.chips.map(val => `<button type="button" class="q-chip" data-val="${val}">${val.toLocaleString()}</button>`).join('');
    chipsEl.querySelectorAll('.q-chip').forEach(btn => {
      btn.addEventListener('click', () => {
        inputEl.value = btn.dataset.val;
        avanzar();
      });
    });

    if (currentStep === 0) {
      btnPrev.classList.add('hidden');
      btnNext.style.gridColumn = 'span 2';
    } else {
      btnPrev.classList.remove('hidden');
      btnNext.style.gridColumn = 'span 1';
    }
    btnNext.textContent = currentStep === STEPS.length - 1 ? 'Calcular Diagnóstico ➔' : 'Siguiente ➔';
  }

  function calcularYMostrar() {
    const adSpend = Number(answers.adSpend) || 10000;
    const roas = Number(answers.roas) || 1.8;
    const agencySpend = Number(answers.agencySpend) || 4000;
    const metricsHours = Number(answers.metricsHours) || 24;
    const supportHours = Number(answers.supportHours) || 18;

    // Fuga mensual estimada: 22% de ineficiencia en pauta + costo de agencia
    const adWaste = Math.round(adSpend * 0.22);
    const monthlyLoss = adWaste + agencySpend;
    const annualLoss = monthlyLoss * 12;
    const monthlyHoursLost = Math.round((metricsHours * 4) + (supportHours * 2));
    const projectedRoas = (roas * 1.45).toFixed(1);
    const netImpact = annualLoss - 50000;

    const payload = {
      adSpend, roas, agencySpend, metricsHours, supportHours,
      monthlyLoss, annualLoss, monthlyHoursLost, projectedRoas,
      updatedAt: new Date().toLocaleTimeString()
    };

    // Guarda en localStorage para que agente.js lo lea automáticamente
    localStorage.setItem('sodie_calc_results', JSON.stringify(payload));

    document.getElementById('r-monthly-loss').textContent = `$${monthlyLoss.toLocaleString()}`;
    document.getElementById('r-annual-loss').textContent = `$${annualLoss.toLocaleString()}`;
    document.getElementById('r-hours-lost').textContent = `${monthlyHoursLost}h`;
    document.getElementById('r-roas-target').textContent = `${projectedRoas}x`;
    document.getElementById('r-net-impact').textContent = netImpact > 0
      ? `+$${netImpact.toLocaleString()} / año recuperables`
      : `$${annualLoss.toLocaleString()} / año en ahorro directo`;

    wizardEl.classList.add('hidden');
    resultsEl.classList.remove('hidden');
  }

  function avanzar() {
    const raw = inputEl.value.replace(/[^0-9.]/g, '');
    if (!raw) {
      inputEl.focus();
      return;
    }
    answers[STEPS[currentStep].key] = parseFloat(raw);

    if (currentStep < STEPS.length - 1) {
      currentStep++;
      renderStep();
    } else {
      calcularYMostrar();
    }
  }

  btnNext.addEventListener('click', avanzar);
  btnPrev.addEventListener('click', () => {
  clearTimeout(autoNextTimer); 
    if (currentStep > 0) {
      currentStep--;
      renderStep();
    }
  });
  inputEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') avanzar(); });

  document.getElementById('btn-recalc').addEventListener('click', () => {
    currentStep = 0;
    resultsEl.classList.add('hidden');
    wizardEl.classList.remove('hidden');
    renderStep();
  });

  // Auto-avance al escribir (espera 1.1s tras la última tecla)
  let autoNextTimer = null;
  inputEl.addEventListener('input', () => {
    clearTimeout(autoNextTimer);
    const raw = inputEl.value.replace(/[^0-9.]/g, '');
    if (raw.length > 0) {
      autoNextTimer = setTimeout(() => avanzar(), 1100);
    }
  });

  // VOZ A TEXTO EN LA CALCULADORA
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  btnMic.addEventListener('click', () => {
    if (!SpeechRec) {
      voiceHint.textContent = 'Voz no soportada aquí';
      return;
    }
    const rec = new SpeechRec();
    rec.lang = 'es-ES';
    rec.interimResults = false;

    rec.onstart = () => {
      btnMic.classList.add('listening');
      voiceHint.textContent = 'Escuchando número...';
    };
      rec.onresult = (e) => {
      const spoken = e.results[0]?.[0]?.transcript || '';
      const num = spoken.replace(/[^0-9.,]/g, '').replace(',', '.');
      if (num) {
        inputEl.value = num;
        voiceHint.textContent = `Captado: ${num}`;
        setTimeout(() => avanzar(), 450); // Salta solo a la siguiente pregunta
      } else {
        voiceHint.textContent = 'Di solo el número (ej. 15000)';
      }
    };

    rec.onend = () => btnMic.classList.remove('listening');
    rec.start();
  });

  // VOLVER AL PANEL CORRECTO SEGÚN ROL
  document.getElementById('btn-calc-back').addEventListener('click', () => {
    const sesion = window.SodieBiometria?.obtenerSesion?.();
    if (sesion?.role === 'ADMIN') window.location.href = '/panel.html';
    else if (sesion?.role === 'SUPERVISOR') window.location.href = '/supervisor.html';
    else window.location.href = '/flujo.html';
  });

  renderStep();
})();
