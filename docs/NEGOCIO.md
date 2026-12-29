# Negocio y contenido

Qué ofrece XZ TRADERS, cómo se habla de ello y lo que el dueño ha decidido. Si un cambio choca con algo de aquí, pregunta antes.

## 1. Cómo funciona para el socio

1. **Elige exchange** (LBANK o BingX; ninguno recomendado) y abre una **cuenta nueva con el enlace de XZ TRADERS**. Es obligatorio aunque ya tenga cuenta: si no, no cuenta como referido.
   - LBANK: `https://www.lbank.com/ref/XZTRADERS`
   - BingX: `https://bingxdao.com/partner/baezza/`
   - Los dos están en `LINKS`, en `assets/js/main.js`.
2. **Se registra en la web** (`/empezar/`) con su UID, email y contraseña, y confirma el email.
3. La API comprueba en el exchange que el UID es **referido directo** de XZ TRADERS.
4. Con un **depósito de 100 USDT/USDC** (`MIN_DEPOSIT`) y su **primera operación de futuros**, desbloquea los indicadores y las herramientas. Sin eso, las páginas salen bloqueadas (`applyDepositGate`).
5. **Niveles** (sin «XZ» delante desde el 28-12-2026; en la web se enseña el rango con división, ver 6) según el volumen de futuros acumulado (nunca baja): Hierro (0), BRONCE (100 K), PLATA (1 M), ORO (2,5 M), ESMERALDA (10 M), PLATINO (50 M), DIAMANTE (100 M), ÉLITE (250 M), MAESTRO (500 M), LEYENDA (1.000 M USDT). Están en `TIERS` y `BENEFITS`, en `src/tiers.js`. Si cambias uno, cámbialo también en la portada.
6. **Rangos de trader** (Ranking): cada nivel partido en divisiones de la V (la más baja) a la I, como en los juegos competitivos. Hierro (0, 20 K, 40 K, 60 K, 80 K), Bronce (100 K, 250 K, 400 K, 600 K, 800 K), Plata (1 M, 1,3 M, 1,6 M, 1,9 M, 2,2 M), Oro (2,5 M, 4 M, 5,5 M, 7 M, 8,5 M), Esmeralda (10 M, 18 M, 26 M, 34 M, 42 M), Platino (50 a 90 M, de 10 en 10), Diamante (100, 130, 160, 190, 220 M), Élite (250 a 450 M, de 50 en 50); Maestro (500 M) y Leyenda (1.000 M) sin divisiones. Sin volumen nunca: «Sin rango». Por el volumen de futuros acumulado de siempre; no baja. Los aprobó el dueño el 28-12-2026. Están en `RANK_DIVISIONS`, en `src/tiers.js`.

## 2. Cashback (solo LBANK)

- Es el **10 % de la comisión de futuros** que paga el socio, nunca del volumen. Lo paga **LBANK** cada día a las **10:02 de China**: **3:02 en España en invierno y 4:02 en verano**, por el día de LBANK anterior (UTC+8). Visto en la captura de un socio (pagos entre 03:01:57 y 03:02:14 en diciembre). En la web, los textos fijos llevan `<span data-cb-hora>3:02</span>` y `main.js` pone la hora de la época del año.
- La página de cashback dice, en una línea pequeña y discreta bajo el subtítulo: «Solo se devuelve cuando operas en futuros en LBANK.» Mantenlo sutil (el dueño no quiere un recuadro de aviso).
- **No es automático:** el socio lo solicita en `/socios/cashback/` y queda «pendiente». El dueño lo da de alta en su panel de afiliado de LBANK y lo aprueba en `/socios/admin/`. Las solicitudes llegan en el Excel del informe diario.
- En la web las cifras van siempre con «≈» y **redondeadas a la baja**, solo con la comisión pagada de verdad. Nunca mostrar más de lo que recibirá.
- Inicio muestra arriba la tarjeta de cashback:
  - aprobado: Hoy, Este mes, Total y el próximo pago;
  - pendiente: «Solicitud enviada»;
  - sin pedir: «Activa tu cashback»;
  - socios de BingX: oculta.
- **Abierto:** el 27-12-2026 el dueño mira «Comprobar el 10 %» para saber si el 10 % del código de LBANK ya se aplica a todos y evitar pagarlo dos veces.

## 3. Exchanges

- **LBANK:** sin «Recomendado». Es el único con cashback.
- **BingX:** «Futuros fáciles y transparentes». **Nunca copy trading.**
- La portada tiene una sección simple de exchanges. El marketing largo (imágenes, «por qué operamos aquí», chips) va solo en `/socios/exchanges/`.

## 4. Tono y textos

- Poco texto, directo y bonito. Marketing sutil. Frases cortas.
- **Nunca inventes** testimonios, resultados, cifras ni ganancias.
- Mantén las frases «No es un pago» y «no es una recomendación de inversión».
- Español de España; cifras con coma decimal (1,20 USDT) y espacio fino antes de % (`10&nbsp;%`).

## 5. Lo que el dueño ha quitado o rechazado (no volver a poner)

| Qué | Cuándo |
| --- | --- |
| Torneo, racha «7 días», premio por operar del mes | 24-12-2026 |
| Ranking mensual (el viejo). El 27-12-2026 el dueño pidió uno nuevo: semanal, volumen de futuros en LBANK, solo socios de la web, alias o UID con asteriscos. Premios: solo «Premios en USDT próximamente» (lo pidió el dueño); ni cifras ni premios inventados. El 28-12-2026: cifras en «Vol. Trading» y rango de trader debajo de cada alias (ver «Rangos de trader») | 24-12-2026 |
| Miedo y codicia | 24-12-2026 |
| Win rate (y pedir claves de API de LBANK para calcularlo): «nada déjalo, no hagas eso» | dic. 2026 |
| «Cashback próximamente» | 25-12-2026 |
| Copy trading en BingX | 26-12-2026 |
| «Recomendado» en LBANK y exchange preseleccionado en el registro | 26-12-2026 |
| Marketing de exchanges en la portada (va solo en el área privada) | 25-12-2026 |
| Promo de Thanksgiving (caducada) | 26-12-2026 |

## 6. Privacidad

- Ni datos del titular en la web ni páginas legales con su identidad (rama `legal`, sin publicar).
- El email del dueño va solo en la variable de Netlify `REPORT_TO`.
- No uses capturas de saldo del dueño.
- Registros y contadores sin datos personales: ni emails ni IP.
- En el chat, no muestres emails ni UIDs de socios.
- **Telegram del socio** (opcional, lo pidió el dueño el 29-12-2026): se pide en el popup del alias y en Mi perfil y se guarda en `socios.telegram` para poder escribirle. **Oculto**: solo lo ven el socio y el dueño (administración → Socios y su Excel; informe diario y su Excel del cashback). Nunca en el Ranking ni a otros socios, ni en el chat ni en los registros.

## 7. Administración (`/socios/admin/`)

Solo la cuenta `master` puede entrar, con su email y contraseña. Secciones:
- solicitudes de cashback;
- Consultar UID;
- estadísticas en directo;
- equipo y registros en los exchanges;
- «Comprobar el 10 %»;
- **Revenue**: volumen de los directos y **comisión que te pagan** LBANK y BingX (no la generada). Periodos: hoy, ayer, 7 días, mes y 30 días; cajas «Hoy» y «Este mes».
