/**
 * SERYX - Guion Inteligente Multi-Pregunta, TTS Natural y Cierre Progresivo (js/guion-agente.js)
 */
window.SERYX_BRAIN = (() => {
  function fmt(val) {
    return Math.round(Number(val) || 0).toLocaleString('en-US');
  }

  function normalizarClave(str) {
    return String(str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
  }

  // 1. Conversor de números a letras en español para evitar lectura robótica en TTS
  function numeroALetras(num) {
    num = Math.round(Number(num) || 0);
    if (num === 0) return 'cero';

    const unidades = ['', 'un', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve'];
    const especiales = ['diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve'];
    const decenas = ['', '', 'veinte', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
    const centenas = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];

    function convertirMenorMil(n) {
      if (n === 0) return '';
      if (n === 100) return 'cien';
      let texto = '';
      if (n > 100) {
        texto += centenas[Math.floor(n / 100)] + ' ';
        n %= 100;
      }
      if (n >= 10 && n <= 19) {
        return (texto + especiales[n - 10]).trim();
      }
      if (n >= 21 && n <= 29) {
        const u = n === 21 ? 'ún' : unidades[n - 20];
        return (texto + 'veinti' + u).trim();
      }
      if (n >= 20) {
        texto += decenas[Math.floor(n / 10)];
        if (n % 10 > 0) texto += ' y ' + unidades[n % 10];
        return texto.trim();
      }
      return (texto + unidades[n]).trim();
    }

    if (num >= 1000000) {
      const millones = Math.floor(num / 1000000);
      const resto = num % 1000000;
      const prefijo = millones === 1 ? 'un millón' : `${convertirMenorMil(millones)} millones`;
      return `${prefijo} ${resto > 0 ? numeroALetras(resto) : ''}`.trim();
    }

    if (num >= 1000) {
      const miles = Math.floor(num / 1000);
      const resto = num % 1000;
      const prefijo = miles === 1 ? 'mil' : `${convertirMenorMil(miles)} mil`;
      return `${prefijo} ${resto > 0 ? convertirMenorMil(resto) : ''}`.trim();
    }

    return convertirMenorMil(num);
  }

  // 2. Transforma el texto visual en texto limpio para el sintetizador de voz (TTS)
  function prepararParaVoz(textoVisual) {
    return String(textoVisual || '')
      // Limpia URLs antes de tocar barras "/" (evita "https: por por sodie.app por")
      .replace(/https?:\/\/(?:www\.)?([a-z0-9.-]+\.[a-z]{2,})(?:\/[^\s),;.!?]*)?/gi, '$1')
      .replace(/\b([a-z0-9.-]+\.[a-z]{2,})\/(?=\s|$|[.,;:!?])/gi, '$1')
      // Fuerza pronunciación natural en minúsculas + tilde (no deletrea sigla)
      .replace(/\bS[\s.\-]*E[\s.\-]*R[\s.\-]*Y[\s.\-]*X\b/gi, 'sérics')
      .replace(/\bSERI(?:CS|X|KS)\b/gi, 'sérics')
      // Montos en dólares (soporta miles con coma o punto)
      .replace(/\$([0-9]{1,3}(?:[.,][0-9]{3})+|[0-9]+)(?:\s*USD)?/gi, (_, cifra) => {
        const limpio = parseInt(cifra.replace(/[.,]/g, ''), 10);
        if (limpio === 1) return 'un dólar';
        if (limpio >= 1000000 && limpio % 1000000 === 0) return `${numeroALetras(limpio)} de dólares`;
        return `${numeroALetras(limpio)} dólares`;
      })
      // Números con separador de miles (coma o punto)
      .replace(/\b([0-9]{1,3}(?:[.,][0-9]{3})+)\b/g, (_, cifra) => {
        const limpio = parseInt(cifra.replace(/[.,]/g, ''), 10);
        return numeroALetras(limpio);
      })
      .replace(/\b([0-9]{4,9})\b/g, (_, cifra) => numeroALetras(parseInt(cifra, 10)))
      // Barras por contexto real
      .replace(/\/\s*(mes|año|día|dia)\b/gi, ' al $1')
      .replace(/\/\s*(hora|semana)\b/gi, ' por $1')
      .replace(/\s+\/\s+/g, ' o ')
      .replace(/>\s*/g, 'más del ')
      // Singular/plural correcto antes de limpiar (s)
      .replace(/\b1\s+persona\(s\)/gi, 'una persona')
      .replace(/\b1\s+cliente\(s\)/gi, 'un cliente')
      .replace(/\(s\)/g, 's')
      .replace(/(\d)\s*[–—-]\s*(\d)/g, '$1 a $2')
      .replace(/[•|]/g, ', ')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  // 3. Base de conocimiento (Intents — keywords normalizadas sin tildes)
  const INTENTS = [
    {
      id: 'perdidas',
      keywords: ['calcul', 'perdid', 'pierd', 'dinero', 'fuga', 'numero', 'dato', 'resultado', 'cuanto pierdo', 'video'],
      showReplay: true,
      reply: (d) => d
        ? `Con ${fmt(d.monthlyVisits)} visitas al mes y un ticket de $${fmt(d.avgTicket)}, los errores silenciosos en botones, formularios y móvil en ${d.website || 'tu web'} te están drenando cerca de $${fmt(d.monthlyLoss)} al mes ($${fmt(d.annualLoss)} al año).`
        : 'Cuando un botón falla o un formulario corta a un visitante al 70% del recorrido, pierdes entre un 10% y 20% de tus ventas mensuales sin que nadie te avise.'
    },
    {
      id: 'precio',
      keywords: ['precio', 'cuesta', 'valor', 'pagar', 'restante', 'diferencia', '450', '1500', '2750', 'cupo', 'costo', 'inversion'],
      reply: () => {
        const yaPago450 = localStorage.getItem('seryx_audit_unlocked') === 'true';
        if (yaPago450) {
          return 'Como ya cubriste los $450 de la auditoría, ese monto se acredita al 100%: solo cubres el restante de $1,050 USD para activar tu licencia completa de SERYX (cupos 1–2) y blindar tu embudo hoy mismo.';
        }
        return 'La auditoría de 24 horas cuesta $450 USD y es 100% acreditable si activas SERYX en los próximos 7 días: la licencia completa queda en $1,500 USD para los primeros 2 cupos (solo $1,050 restantes) y sube a $2,750 USD del cupo 3 al 10.';
      }
    },
    {
      id: 'instalacion',
      keywords: ['instal', 'api', 'script', 'codigo', 'integr', 'tarda', 'tiempo', 'como se pone', 'web', 'compatibil'],
      reply: () => 'La instalación toma menos de 5 minutos: te entregamos tu API Key única y un script ultraligero que pegas en tu web. No afecta la velocidad de carga y empieza a rastrear botones, idioma, formularios y dispositivos al instante.'
    },
    {
      id: 'alertas_recuperacion',
      keywords: ['avisa', 'notif', 'slack', 'push', 'correo', 'email', 'recuper', 'funciona', 'error', 'boton'],
      reply: () => 'Cuando un visitante avanza al 70% u 80% y sale por un fallo, SERYX alerta al instante a tu equipo por Slack, Push o correo indicando exactamente qué ocurrió. Apenas lo corrigen, se dispara el aviso de recuperación al cliente ("ya lo solucionamos, vuelve aquí") por Push de SERYX o desde tu propio soporte.'
    },
    {
      id: 'equipo_estres',
      keywords: ['equipo', 'personal', 'contratar', 'soporte', 'empleado', 'estres', 'manual', 'nosotros'],
      reply: (d) => d
        ? `Vigilar manualmente cada abandono en ${d.website || 'tu web'} te obligaría a contratar al menos ${d.extraStaffNeeded || 1} persona(s) extra (unos $${fmt(d.manualStaffMonthlyCost)}/mes en nómina). Si se lo cargas a tu equipo actual de ${d.teamSize || 1} persona(s), trabajan saturados y estresados: baja su rendimiento y pierdes todavía más ventas.`
        : 'Vigilar fallos y recuperar visitantes manualmente te obliga a contratar personal extra cada mes, o a quemar a tu equipo actual. Un equipo estresado comete más errores y deja escapar más clientes.'
    },
    {
      id: 'seguridad',
      keywords: ['segur', 'dato', 'privac', 'aislad', 'cliente', 'compart', 'contrato', 'respaldo'],
      reply: () => 'Cada empresa opera 100% aislada con su propia API Key y Client ID. Tus alertas, métricas y notificaciones de recuperación jamás se cruzan con otros clientes, y la activación se procesa directamente por KunfuPay según tu país.'
    }
  ];

  // 4. Generador de 3 opciones estratégicas
  function generarOpcionesCierre(matches) {
    const ids = matches.map((m) => m.id);
    const yaPago450 = localStorage.getItem('seryx_audit_unlocked') === 'true';

    if (ids.includes('precio')) {
      return [
        { label: 'Reservar uno de los 2 cupos de $1,500', intent: 'activar_cupo', action: 'checkout' },
        { label: 'Ver cómo recuperar la inversión en 1 semana', intent: 'ver_roi', action: 'deep_roi' },
        { label: 'Revisar qué necesito para instalarlo hoy', intent: 'instalacion', action: 'ask' }
      ];
    }

    if (ids.includes('equipo_estres') || ids.includes('perdidas')) {
      return [
        { label: 'Calcular con cuántos clientes se paga solo', intent: 'ver_roi', action: 'deep_roi' },
        { label: 'Ver condiciones y cupos disponibles ($450 / $1,500)', intent: 'precio', action: 'ask' },
        { label: 'Activar monitoreo ahora antes de perder más tráfico', intent: 'activar_cupo', action: 'checkout' }
      ];
    }

    return [
      { label: 'Ver proyección de recuperación de ventas', intent: 'ver_roi', action: 'deep_roi' },
      { label: yaPago450 ? 'Aplicar mis $450 y ver cupo restante' : 'Ver cómo acreditar los $450 de auditoría', intent: 'precio', action: 'ask' },
      { label: 'Confirmar compatibilidad con mi web', intent: 'instalacion', action: 'ask' }
    ];
  }

  // 5. Cierre progresivo (sin botón de pago en el primer render)
  function construirCierreProgresivo(d, matches, consultaCount, esAceptacionAnalisis) {
    const yaPago450 = localStorage.getItem('seryx_audit_unlocked') === 'true';
    const restanteTxt = yaPago450 ? 'el restante de $1,050 USD' : 'tu licencia con los $450 acreditados ($1,500 USD)';

    if (consultaCount === 0 && !esAceptacionAnalisis) {
      return {
        closingText: d
          ? `Estamos hablando de $${fmt(d.monthlyLoss)} que se están evaporando cada mes en ${d.website || 'tu web'}. ¿Quieres empezar un análisis más profundo para ver exactamente cómo frenar esta fuga y qué opciones tienes?`
          : 'Cada día sin visibilidad en tiempo real son ventas que se caen en silencio. ¿Quieres empezar un análisis más profundo de cómo SERYX blinda tu embudo?',
        options: [
          { label: 'Sí, empezar análisis profundo', intent: 'iniciar_analisis', action: 'deep_analysis' },
          { label: 'Ir directo a precios y cupos', intent: 'precio', action: 'ask' }
        ],
        showPayButton: false
      };
    }

    const opciones = generarOpcionesCierre(matches);
    const golpeRealidad = d
      ? `En números fríos: con recuperar apenas ${d.breakEvenClients || 2} cliente(s) que hoy se te caen por fallos técnicos, SERYX ya se pagó solo y todo lo demás es utilidad neta.`
      : 'La diferencia entre seguir adivinando por qué no cierran y detectar el fallo en vivo se paga sola con tus primeras ventas recuperadas.';

    const mostrarPagoDirecto = consultaCount >= 2 || matches.some((m) => m.id === 'precio');

    return {
      closingText: `${golpeRealidad} ¿Por cuál de estos frentes quieres avanzar para asegurar ${restanteTxt}?`,
      options: opciones,
      showPayButton: mostrarPagoDirecto
    };
  }

  // 6. Función principal
  function responder(textoUsuario, calcData, consultaCount = 0) {
    const qNorm = normalizarClave(textoUsuario);

    const tienePreguntaDirecta = /(precio|cuesta|pagar|450|1500|2750|instal|api|segur|cupo)/.test(qNorm);
    const esAceptacionAnalisis =
      /^(si|dale|va|claro|ok|empecemos|quiero|analisis|profundo|mostrar)/.test(qNorm) &&
      consultaCount <= 1 &&
      !tienePreguntaDirecta;

    const pideROI =
      qNorm.includes('roi') ||
      qNorm.includes('recuperar la inversion') ||
      qNorm.includes('se paga solo') ||
      qNorm.includes('proyeccion');

    let respuestaVisual = '';
    let closingData = null;
    let showReplay = false;

    if (esAceptacionAnalisis) {
      const bloqueDatos = calcData
        ? `Al cruzar tus ${fmt(calcData.monthlyVisits)} visitas mensuales con tu ticket de $${fmt(calcData.avgTicket)}, detectamos un punto ciego crítico en ${calcData.website || 'tu web'}: estás perdiendo cerca de $${fmt(calcData.monthlyLoss)} cada mes ($${fmt(calcData.annualLoss)} al año) por fricciones invisibles en móvil y formularios. `
        : 'La mayoría de las empresas invierten miles en tráfico pero pierden entre el 10% y el 20% de sus ventas en los últimos clics por errores que Google Analytics jamás reporta a tiempo. ';

      const bloqueOperativo = `Para cubrir esto manualmente necesitarías sumar ${calcData ? (calcData.extraStaffNeeded || 1) : 2} persona(s) extra en soporte (${calcData ? '$' + fmt(calcData.manualStaffMonthlyCost) + '/mes en nómina' : 'miles de dólares en nómina'}) o saturar a tu equipo actual hasta quemarlo. SERYX automatiza todo en menos de 5 minutos: detecta el fallo en vivo, alerta a tu equipo por Slack o Push, y dispara el mensaje de recuperación al cliente apenas se resuelve.`;

      respuestaVisual = bloqueDatos + bloqueOperativo;
      closingData = construirCierreProgresivo(calcData, [], consultaCount + 1, true);
      showReplay = Boolean(calcData);
    } else if (pideROI) {
      respuestaVisual = calcData
        ? `Hagamos la matemática simple para ${calcData.website || 'tu web'}: tu fuga actual es de $${fmt(calcData.monthlyLoss)} al mes. Con la auditoría de $450 USD (acreditable al 100% hacia los $1,500 USD de los primeros 2 cupos), basta con rescatar ${calcData.breakEvenClients || 2} cliente(s) este mes para quedar en positivo. El resto del año es margen puro rescatado.`
        : 'Con la auditoría inicial de $450 USD —que se descuenta íntegra de los $1,500 USD de la licencia para los primeros 2 cupos— solo necesitas rescatar 1 o 2 ventas perdidas para cubrir la inversión completa.';

      closingData = construirCierreProgresivo(calcData, [{ id: 'precio' }], consultaCount + 1, true);
    } else {
      const matches = INTENTS.filter((intent) => intent.keywords.some((k) => qNorm.includes(k)));

      if (matches.length > 0) {
        const conectores = ['', ' Además, ', ' Sobre el otro punto: ', ' Y por último, '];
        const partes = matches.slice(0, 4).map((m, idx) => `${conectores[idx] || ' '}${m.reply(calcData)}`);
        respuestaVisual = partes.join(' ').trim();
        showReplay = matches.some((m) => m.showReplay);
        closingData = construirCierreProgresivo(calcData, matches, consultaCount, false);
      } else {
        respuestaVisual = calcData
          ? `Ya tengo el diagnóstico de ${calcData.website || 'tu web'}: estás dejando ir $${fmt(calcData.monthlyLoss)}/mes ($${fmt(calcData.annualLoss)}/año). SERYX detecta cada error en botones o formularios, avisa a tu equipo al instante y recupera al cliente automáticamente.`
          : 'SERYX detecta en tiempo real por qué abandonan tu web (botones, formularios, idioma o dispositivo), avisa a tu equipo y recupera al visitante apenas se corrige.';
        closingData = construirCierreProgresivo(calcData, [], consultaCount, false);
        showReplay = Boolean(calcData);
      }
    }

    const textoCompletoVisual = `${respuestaVisual} ${closingData.closingText}`.trim();

    return {
      answer: respuestaVisual,
      closing: closingData.closingText,
      fullVisualText: textoCompletoVisual,
      speechAnswer: prepararParaVoz(respuestaVisual),
      speechClosing: prepararParaVoz(closingData.closingText),
      fullSpeechText: prepararParaVoz(textoCompletoVisual),
      options: closingData.options,
      showPayButton: closingData.showPayButton,
      cta: closingData.showPayButton,
      showReplay
    };
  }

  return { responder, prepararParaVoz, numeroALetras };
})();
