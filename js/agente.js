/**
 * SERYX - Guion Inteligente Multi-Pregunta y Cierre Operativo (js/guion-agente.js)
 */
window.SERYX_BRAIN = (() => {
  const INTENTS = [
    {
      id: 'perdidas',
      keywords: ['calcul', 'perdid', 'pierd', 'dinero', 'fuga', 'numero', 'dato', 'resultado', 'cuanto pierdo', 'video'],
      showReplay: true,
      reply: (d) => d
        ? `Con ${d.monthlyVisits.toLocaleString()} visitas al mes y un ticket de $${d.avgTicket.toLocaleString()}, los errores en botones, formularios y móvil en ${d.website} te están haciendo perder cerca de $${d.monthlyLoss.toLocaleString()} al mes ($${d.annualLoss.toLocaleString()} al año).`
        : 'Cuando un botón falla o un formulario corta a un visitante al 70% del recorrido, pierdes entre un 10% y 20% de tus ventas mensuales sin enterarte.'
    },
    {
      id: 'precio',
      keywords: ['precio', 'cuesta', 'valor', 'pagar', 'restante', 'diferencia', '450', '1500', '2750', 'cupo', 'costo'],
      reply: (d) => {
        const yaPago450 = localStorage.getItem('seryx_audit_unlocked') === 'true';
        if (yaPago450) {
          return 'Como ya cubriste los $450 de la auditoría, ese monto se acredita al 100%: solo pagas el restante de $1,050 USD para activar tu licencia completa de SERYX (cupos 1–2) y frenar esa fuga hoy mismo.';
        }
        return 'La auditoría de 24 horas cuesta $450 USD y es 100% acreditable si activas SERYX en los próximos 7 días: la licencia completa es de $1,500 USD para los primeros 2 cupos (solo $1,050 restantes) y $2,750 USD del cupo 3 al 10.';
      }
    },
    {
      id: 'instalacion',
      keywords: ['instal', 'api', 'script', 'codigo', 'integr', 'tarda', 'tiempo', 'como se pone', 'web'],
      reply: () => 'La instalación toma menos de 5 minutos: te entregamos tu API Key única y un solo script ligero que pegas en tu web. No ralentiza la página y empieza a rastrear botones, idioma, formularios y dispositivos al instante.'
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
        ? `Para revisar manualmente cada abandono y fallo en ${d.website} tendrías que contratar al menos ${d.extraStaffNeeded} persona(s) extra (unos $${d.manualStaffMonthlyCost.toLocaleString()}/mes en nómina). Si en cambio se lo cargas a tu equipo actual de ${d.teamSize} persona(s), trabajan saturados y estresados: baja la calidad, bajan los resultados y pierdes todavía más clientes.`
        : 'Vigilar fallos y recuperar visitantes manualmente te obliga a contratar personal extra cada mes, o a sobrecargar a tu equipo actual. Un equipo estresado trabaja peor, entrega menos resultados y hace que se escapen más clientes.'
    },
    {
      id: 'seguridad',
      keywords: ['segur', 'dato', 'privac', 'aislad', 'cliente', 'compart', 'contrato', 'respaldo'],
      reply: () => 'Cada empresa opera 100% aislada con su propia API Key y Client ID. Tus alertas, errores y notificaciones de recuperación jamás se cruzan con otros clientes, y el pago se procesa directamente por KunfuPay según tu país.'
    }
  ];

  // Cierre dinámico obligatorio cuando ya hay contexto o múltiples preguntas
  function construirCierre(d, yaIncluyoEquipo) {
    const yaPago450 = localStorage.getItem('seryx_audit_unlocked') === 'true';
    const restanteTxt = yaPago450 ? 'solo el restante ($1,050 USD)' : 'tu acceso a SERYX ($1,500 acreditando tus $450)';

    if (d) {
      const bloqueEquipo = yaIncluyoEquipo
        ? ''
        : ` Mantener esto manual te obliga a contratar ${d.extraStaffNeeded} persona(s) extra o sobrecargar a tu equipo actual de ${d.teamSize}: más estrés significa menor rendimiento, peores resultados y menos clientes.`;
      return `En números fríos: estás dejando ir $${d.monthlyLoss.toLocaleString()} al mes ($${d.annualLoss.toLocaleString()} al año).${bloqueEquipo} Con ${d.breakEvenClients} cliente(s) recuperado(s), SERYX ya se pagó solo. ¿Pasamos a pagar ${restanteTxt} e instalamos tu API ahora?`;
    }

    return `Cada semana sin alertas en tiempo real son clientes perdidos y más estrés para tu equipo, lo que termina en menor rendimiento y menos ventas. ¿Pasamos a activar ${restanteTxt} ahora?`;
  }

  function responder(textoUsuario, calcData, consultaCount) {
    const q = (textoUsuario || '').toLowerCase();
    const matches = INTENTS.filter((intent) => intent.keywords.some((k) => q.includes(k)));

    // Si hizo 1, 2 o 3 preguntas juntas en el mismo mensaje, responde TODAS sin omitir ninguna
    if (matches.length > 0) {
      const conectores = ['', ' Además, ', ' Y sobre lo otro: ', ' Por último, '];
      const partes = matches.slice(0, 4).map((m, idx) => `${conectores[idx] || ' '}${m.reply(calcData)}`);
      const showReplay = matches.some((m) => m.showReplay);
      const yaIncluyoEquipo = matches.some((m) => m.id === 'equipo_estres');

      const debeCerrar = matches.length >= 2 || consultaCount >= 2 || Boolean(calcData);
      const closing = debeCerrar ? construirCierre(calcData, yaIncluyoEquipo) : '¿Tienes otra duda técnica o activamos tu API ahora?';

      return {
        answer: partes.join(' ').trim(),
        closing,
        showReplay,
        cta: debeCerrar
      };
    }

    // Fallback inteligente si no matchea palabra exacta
    return {
      answer: calcData
        ? `Ya tengo tus datos de ${calcData.website}: estás perdiendo $${calcData.monthlyLoss.toLocaleString()}/mes ($${calcData.annualLoss.toLocaleString()}/año). SERYX detecta cada error en botones o formularios, avisa a tu equipo al instante y recupera al cliente automáticamente.`
        : 'SERYX detecta en tiempo real por qué abandonan tu web (botones, formularios, idioma o dispositivo), avisa a tu equipo y recupera al visitante apenas se corrige.',
      closing: construirCierre(calcData, false),
      showReplay: Boolean(calcData),
      cta: consultaCount >= 2 || Boolean(calcData)
    };
  }

  return { responder };
})();
