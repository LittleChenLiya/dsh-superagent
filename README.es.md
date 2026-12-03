[中文](README.md) | [English](README.en.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | Español

# teamlead

Le das un objetivo y lo divide en líneas de trabajo que pueden correr en paralelo, las reparte entre varios subagentes y al final las une en un solo informe. Funciona con o sin host, y también como plugin de DeepSeek Harness.

![Panel de tareas del escritorio](https://raw.githubusercontent.com/LittleChenLiya/dsh-superagent/main/docs/images/desktop-playtest.jpg)

## Sin host: un comando

```bash
npx -y @xiangyixie/teamlead run "Agrupa los comentarios de feedback.csv en tres temas recurrentes y escribe una nota de versión 0.8.0 de una página. Ponlo todo en deliverables/"
```

Las subtareas se ejecutan con el CLI `claude` o `codex` que ya tengas instalado y con sesión iniciada. El avance queda en `~/.teamlead/state`, así que matar el proceso no pierde la ejecución: `teamlead status <runId> --wait 600` sigue esperando y `teamlead report <runId>` devuelve solo el informe. Ejecuta `teamlead doctor` para ver qué comando se usa.

También vale otro comando: `--agent-command "gemini -p -"`, siempre que lea el prompt de stdin y escriba la respuesta en stdout; la línea completa puede ir en `TEAMLEAD_AGENT_COMMAND`.

Configuración MCP para Claude Code / Cursor:

```json
{
  "mcpServers": {
    "teamlead": { "command": "npx", "args": ["-y", "@xiangyixie/teamlead", "mcp"] }
  }
}
```

## Instalar

```bash
dsh plugin --profile web add @xiangyixie/teamlead
```

Escritorio: **Plugins** → **Add plugin** → `@xiangyixie/teamlead`. Reinicia DSH después. Usa la misma ruta de modelo que la sesión, así que no necesita una API key adicional. La versión corta en inglés está en [README.en.md](README.en.md).

Debajo queda el manual completo.

---

## Por qué existe

Una persona puede seguir de tres a cinco sesiones a la vez. Pasado ese punto, te conviertes en el planificador: quién lleva qué parte, por dónde va, qué línea espera tu respuesta, dónde quedó el entregable. Cambiar de ventana, volver a explicar el contexto, reenviar el error a otra sesión y, al final, unir los resultados a mano.

Yo llevo muchas sesiones a la vez: unas diseñan experimentos y descargan datos para un paper, una hace tareas de Xuexitong y DingTalk, varias avanzan en un juego, otra tramita un PR. El progreso se queda en el contexto de cada una y ninguna sabe que las demás existen. Así que las atiendo una por una: mando el siguiente prompt, busco qué sesión hizo antes tal tarea, reparto el trabajo y gestiono las sesiones: crear, archivar, borrar.

dsh-superagent se hace cargo de esa capa. Le das un objetivo en una frase: lo divide en líneas de tarea paralelas y las reparte entre sesiones. El progreso de cada línea, los entregables y lo que pidas a mitad de camino vuelven a una sola conversación. Al terminar, tienes un resumen. Solo se detiene cuando la decisión es tuya.

Antes de repartir el trabajo lee la ontología del repositorio (módulos, puntos de entrada, dependencias, convenciones), así que sabe dónde tocar. No tienes que explicar el proyecto cada vez.

Hacerlo a mano se ve así:

- Una fila de pestañas para recordar quién hace qué y qué línea espera tu respuesta
- Cambiar de pestaña, repetir el contexto, volver a pegar la captura
- Revisar cada línea y empujar el siguiente paso
- Copiar los entregables de varias líneas en un sitio y escribir tú el resumen

![La entrada «Superagente» en la barra lateral del escritorio](https://raw.githubusercontent.com/LittleChenLiya/dsh-superagent/main/docs/images/sidebar-entry.png)

## Puesta en marcha en 30 segundos

1. **Instalar.** Escritorio: **Plugins** → **Add plugin** → `@xiangyixie/teamlead`. CLI:

   ```bash
   dsh plugin --profile web add @xiangyixie/teamlead
   ```

   Después, **reinicia DSH**. La ruta por defecto usa `deepseek-official` / `deepseek-flash`; pon la clave en el entorno que inicia el host: `export DEEPSEEK_API_KEY=sk-...` (PowerShell: `$env:DEEPSEEK_API_KEY="sk-..."`).

2. **Abrir.** Pulsa **Superagente** en la barra lateral (host CLI: abre la dirección de la consola local que imprime).

3. **Di una frase.**

   > Cierra lo de esta semana: agrupa los comentarios de feedback.csv en tres temas recurrentes y escribe una página de notas de la versión 0.8.0. Ponlo todo en deliverables/.

4. **Míralo dividirse.** Decide qué puede ir en paralelo, convierte el objetivo en varias líneas de tarea y mantiene el progreso de cada una en la misma conversación.

5. **Recibe un único resumen.** Al terminar tienes un resumen y puedes abrir los entregables. Las acciones que salen del espacio de trabajo o piden privilegios se detienen y te preguntan una vez.

<!-- Marcador del GIF de demostración: sustituir por ![demostración de dsh-superagent](docs/images/demo.gif) cuando el vídeo esté listo. -->

## Qué gestiona por ti

- **Define el objetivo.** Basta una frase para decir qué quieres. Él mismo lo planifica en subtareas que pueden ir en paralelo y ejecuta cuatro a la vez por defecto. No tienes que descomponer los pasos.
- **Sigue una sola conversación.** El progreso y los entregables de cada línea de tarea quedan en la misma conversación. Al terminar todo, entrega un resumen. Los entregables se abren directamente.
- **Las acciones peligrosas las apruebas tú.** Para acciones como escribir archivos fuera del espacio de trabajo o necesitar escalado de privilegios, se detiene y muestra una tarjeta con el origen, la herramienta, la ruta y el motivo. Solo continúa si das el visto bueno. Si no lo das, se cancela. Nunca decide por ti.

### Tarjeta de líneas de tarea: varios encargos en paralelo

![La tarjeta de líneas de tarea en la conversación de la consola](https://raw.githubusercontent.com/LittleChenLiya/dsh-superagent/main/docs/images/console-task-lines.png)

### Todo listo: resumen y entregables

![Resumen y entregables al terminar todo](https://raw.githubusercontent.com/LittleChenLiya/dsh-superagent/main/docs/images/console-summary.png)

### Una tarjeta aparece solo cuando hace falta tu visto bueno

![La tarjeta de aprobación esperando una decisión](https://raw.githubusercontent.com/LittleChenLiya/dsh-superagent/main/docs/images/approval-card.png)

## Inicio rápido

Tres pasos. La versión de escritorio y la línea de comandos usan el mismo plugin. Cada paso indica dónde hacer clic.

### 1. Instalar

Escritorio: en la barra lateral, **Plugins** → **Add plugin** → introduce `@xiangyixie/teamlead` → instalar.

Línea de comandos:

```bash
dsh plugin --profile web add @xiangyixie/teamlead
```

Después de instalar, **reinicia DSH**. El plugin solo se carga una vez, al arrancar el host. También puedes añadir el [índice de plugins](https://raw.githubusercontent.com/LittleChenLiya/dsh-superagent/main/plugin-index.json) desde la página «Descubrir» e instalarlo desde ahí. Para actualizar, siempre `remove` primero y luego `add`.

### 2. Configurar un modelo

El profile por defecto usa `deepseek-official` / `deepseek-flash`; coloca la key en el mismo entorno que inicia el host:

```bash
export DEEPSEEK_API_KEY=sk-...      # PowerShell: $env:DEEPSEEK_API_KEY="sk-..."
```

Un profile que ya conversa con normalidad no necesita cambios. Si quieres cambiar a otras rutas como DashScope o una pasarela propia, consulta [Otras rutas](#otras-rutas).

### 3. Primera ejecución

Tras reiniciar, haz clic en **Superagente** en la barra lateral (host de línea de comandos: abre la dirección de la consola local que imprime), y envía una frase en la caja de entrada:

> Reúne el trabajo de esta semana: clasifica los comentarios de feedback.csv en tres tipos de problemas frecuentes y escribe una página de notas de la versión 0.8.0; deja ambos en deliverables/.

Las líneas de tarea empiezan a ejecutarse de inmediato; el progreso, el resumen y los entregables quedan en esta misma conversación. Los workers que necesiten ejecutar comandos como `npm test` deben activar antes [Permisos de comando por worker](#permisos-de-comando-por-worker).

## Preguntas frecuentes

**¿Por qué me pregunta?**

Solo pregunta por acciones que cruzan los límites del espacio de trabajo o que requieren escalado de privilegios. La tarjeta indica el origen (qué línea de tarea, qué subtarea), el nombre de la herramienta, la ruta de destino y el motivo; si no respondes en 10 minutos, se trata como cancelación y no se aprueba automáticamente.

**¿Se puede usar sin instalar la versión de escritorio?**

Sí. El plugin se monta sobre DeepSeek Harness, y el host local que arranca `dsh --profile web` también tiene consola, líneas de tarea y tarjetas de aprobación; la versión de escritorio solo añade la entrada en la barra lateral y te ahorra recordar la dirección.

**¿Cuánto cuesta aproximadamente?**

Una ejecución incluye como mínimo una planificación, varias llamadas al modelo por subtarea y una agregación. El ejemplo de dos subtareas de la documentación son 4 llamadas, unos 4.6k tokens de entrada / 0.5k de salida; cuanto más largo el trabajo, más llamadas. Por defecto no se incluyen precios: una vez configurados en `pricing`, cada ejecución imprime el importe; además hay un tope duro `maxModelCallsPerRun` (80 por defecto); `maxTokensPerRun` es `0` por defecto (sin tope duro de tokens) y solo se activa si el usuario lo configura explícitamente.

## Cuándo no usarlo

No vale la pena para encargos que se resuelven con una sola llamada al modelo, para tareas que requieren que los subagentes sigan delegando (el límite de profundidad es 1) ni para escenarios que necesitan credenciales separadas o un aislamiento más fuerte para los subagentes. Cobra un coste extra de planificación y agregación en cada ejecución, y tampoco es adecuado para tareas de un solo paso extremadamente sensibles a la latencia.

## Requisitos del entorno

- Node `>= 24.9.0`.
- DeepSeek Harness `>= 0.2.2-rc.1 < 0.3.0`, con el base bundle (`tools`, `agents`, `subagents`).
- Una ruta de modelo capaz de llamar herramientas, con la key ya puesta en el entorno.

## Configuración

Escribe la configuración de línea en `<profile>/cordis.patch.yml`:

```yaml
- id: superagent
  config:
    maxSubtasks: 8
    maxParallel: 4
    maxActiveRuns: 2
```

| Opción | Valor por defecto | Significado |
| --- | --- | --- |
| `stateDir` | `$DSH_HOME/state/superagent` | Directorio raíz del estado de las ejecuciones. |
| `provider` | `spawn` | Backend de subagentes que usan planner, worker y aggregator. |
| `childProvider` | Hereda del padre | Sobrescritura opcional de la ruta de provider para los subagentes. |
| `childModel` | Hereda del padre | Sobrescritura opcional del modelo de los subagentes. |
| `childPreset` | Ninguno | agent preset que usan los subagentes. El preset determina el conjunto de herramientas de los subagentes; este host no tiene capacidad para filtrar herramientas por ejecución. |
| `reviewerEnabled` | `false` | Añade una llamada independiente al subagente revisor tras cada respuesta correcta de un worker; si no pasa o no se puede verificar, la subtarea queda como `unverified` y no se vuelve a ejecutar el worker. |
| `reviewerModel` | Hereda del padre | Sobrescritura de modelo exclusiva del revisor; solo tiene efecto si el revisor está activo. |
| `reviewerPreset` | Ninguno | Obligatorio al activar el revisor y debe usar explícitamente un preset restringido; si no se configura, no se lanza el revisor y la subtarea queda como `unverified`. |
| `plannerPreset` | Ninguno | Preset usado solo por el subagente planner. Usa un preset sin herramientas: el planner solo lee su propio prompt y devuelve JSON; las herramientas heredadas provocan toda una ronda de llamadas a herramientas en lugar de un plan. Requiere que el host componga el registro `agentPresets`. |
| `plannerProvider` | Hereda del padre | Opcional, sobrescritura de la ruta de provider del subagente planner. |
| `plannerModel` | Hereda del padre | Opcional, sobrescritura del modelo del subagente planner. La planificación es solo un turno JSON, así que usar aquí un modelo más potente suele salir más barato que corregir el plan después de que los workers hayan terminado. |
| `plannerTimeoutSeconds` | `120` | Límite de tiempo de pared para un intento de planificación. Al expirar, el intento se detiene y se registra; no se lanza en su lugar un worker de respaldo. |
| `plannerMaxModelCalls` | `20` | Número de llamadas al modelo que la fase de planificación puede gastar entre varios intentos; `0` significa sin límite. Al agotarse, falla con «no se pudo planificar» en lugar de vaciar el presupuesto de toda la ejecución. |
| `maxSubagentDepth` | `1` | Cuántos niveles más pueden delegar los subagentes. `1` prohíbe los subagentes nietos; `provider-managed` lo deja al backend. |
| `commandWorkerPermission` | `inherit` | Modo de sandbox que usan los workers cuyo elemento de plan declara capacidad de comando (`shell`, `bash`, `pwsh`, …). `danger-full-access` hace que esos workers ejecuten realmente comandos en un host `workspace-write`; los demás subagentes mantienen la herencia. Véase [Permisos de comando por worker](#permisos-de-comando-por-worker). |
| `maxSubtasks` | `8` | Límite del número de subtareas en un plan. Los parámetros de la herramienta solo pueden bajarlo, no subirlo; tope duro 16. |
| `maxParallel` | `4` | Número de subtareas que se ejecutan a la vez. Los parámetros de la herramienta solo pueden bajarlo; tope duro 8. |
| `maxActiveRuns` | `2` | Número de ejecuciones activas por directorio de estado, contando entre los profiles y hosts que comparten ese directorio. Al superarlo, los nuevos lanzamientos entran en cola por defecto a esperar un hueco; `superagent_resume` no cuenta para la cuota y puede usarse aunque esté llena, porque solo termina trabajo que ya existe. |
| `maxQueuedRuns` | `5` | Número de ejecuciones que pueden esperar en cola a la vez; tope duro 32. `0` desactiva la cola y los lanzamientos que superan `maxActiveRuns` vuelven a rechazarse siempre. |
| `queueTimeoutMinutes` | `30` | Cuánto espera en cola una ejecución antes de fallar sin haber empezado; durante ese tiempo no se gasta nada. |
| `queueOnFull` | `true` | Hace que todos los lanzamientos que superan `maxActiveRuns` se pongan en cola, no solo los que pasan `queue: true` explícitamente. |
| `attempts` | `2` | Número de intentos por subtarea; al agotarlos se marca como fallida. Los fallos que parecen transitorios (cuota, limitación de tasa, timeout, 5xx) se reintentan esperando 2s, 4s y 8s sucesivamente. |
| `deadlineMinutes` | `120` | Presupuesto de tiempo de pared; al vencer, la ejecución termina como `partial` o `failed`. |
| `maxModelCallsPerRun` | `80` | Tope duro del número de llamadas de los subagentes al modelo por ejecución; `0` lo desactiva. |
| `maxTokensPerRun` | `0` | Tope duro de tokens de prompt + completion por ejecución; desactivado por defecto, solo se activa si se configura explícitamente. |
| `pricing` | Vacío | Precio por millón de tokens; las claves deben coincidir exactamente con el nombre del modelo en el registro de uso (`provider/model`). La ruta de modelos también requiere que cada precio declare explícitamente `capabilities` (como `planning`, `reasoning`, `coding`, `review`, `summarization`); se pueden añadir `available` y `maxContextTokens`. De fábrica no hay ningún precio y la ruta devuelve explícitamente que no hay candidatos. |
| `resultCapBytes` | `32768` | Bytes que se conservan de cada informe de subtarea. |
| `notifyOnComplete` | `true` | Interruptor maestro de los mensajes proactivos. Una vez apagado, el plugin nunca despierta la sesión. |
| `maxNotificationsPerHour` | `3` | Número de mensajes proactivos permitidos por hora. Las ejecuciones que superan el límite se agrupan en un resumen; `0` elimina el límite. |
| `notifyRetries` | `2` | Número de entregas adicionales cuando el host rechaza el despertar; los mensajes de una misma sesión se entregan en orden. |
| `notifyRetryDelayMs` | `2000` | Intervalo inicial de esos reintentos, que se duplica cada vez hasta un máximo de 60s. |
| `autoResumeRounds` | `1` | Número de rondas en las que se reintentan subtareas por fallos «que parecen transitorios» antes de informar del fallo; `0` lo desactiva. |
| `childModelFallback` | Ninguno | Modelo que se usa en estos reintentos (cuota, limitación de tasa, timeout). Si no se define, se mantiene la ruta configurada. |
| `injectPollMs` | `250` | Intervalo de sondeo del estado de la inyección en tiempo real, en milisegundos; rango 10–1000. |
| `memory` | `true` | Cuaderno entre ejecuciones. Véase [Memoria entre ejecuciones](#memoria-entre-ejecuciones). |
| `memoryScope` | `default` | Un archivo por scope, que separa proyectos no relacionados. Aquí se escriben las notas de las ejecuciones; `rules` y `profile` se leen en cada ejecución. |
| `memoryMaxEntries` | `60` | Umbral de compactación: una escritura que lo supere compacta el cuaderno hasta ese número de entradas (400 líneas / 128 KB también son topes duros). |
| `memoryMaxAgeDays` | `30` | Las notas más antiguas que esto se ignoran y se eliminan al compactar. |
| `memoryDigestEntries` | `12` | Número de notas que se inyectan en el prompt. |
| `memoryDigestChars` | `1600` | Presupuesto de caracteres de la parte de notas en ese prompt. |
| `memoryUserProfile` | `true` | Perfil de usuario entre tareas (hechos, preferencias, decisiones), en `<stateDir>/user-memory`. Activado por defecto, se guarda y se lee por separado. Véase [Perfil de usuario](#perfil-de-usuario). |
| `repoWiki.enabled` | `true` | Ontología del repositorio local y fichas de conocimiento. Véase [Ontología del repositorio y RepoWiki](#ontología-del-repositorio-y-repowiki). |
| `repoWiki.autoContext` | `true` | Escanea automáticamente el espacio de trabajo actual antes de ejecutar tareas e inyecta el conocimiento de los módulos relevantes en el contexto del planner/worker. |
| `repoWiki.maxFiles` | `4000` | Límite de archivos incluidos en un escaneo; si se supera, se marca como truncado. |
| `repoWiki.maxBytes` | `8388608` | Límite total de bytes incluidos en un escaneo. |
| `repoWiki.maxDepth` | `8` | Límite de profundidad del escaneo de directorios. |
| `repoWiki.contextChars` | `5000` | Presupuesto de caracteres de conocimiento inyectado en el contexto de ejecución. |
| `keepRuns` | `0` | Al montar, elimina las ejecuciones en estado terminal anteriores a tantos días; `0` las conserva todas. |
| `guard` | Activado | Política de rutas y comandos de los workers. Los valores por defecto de cada regla y su justificación están en [Barreras de seguridad del worker](#barreras-de-seguridad-del-worker). |
| `audit` | `true` | Rastro de auditoría de solo anexado. Solo observa; desactivarlo únicamente elimina el rastro y no cambia el comportamiento de la ejecución. |
| `policyFile` | Cuando existe, `<stateDir>/policy.json` | Archivo de política de permisos. Si no se define y el archivo no existe, significa que no hay política, es decir, el comportamiento anterior. |
| `auditDir` | `<stateDir>/audit` | Directorio donde están `audit.jsonl` y sus archivos exportados. |
| `sources` | Desactivado | Integración de fuentes de GitHub / Feishu; las credenciales solo se escriben como nombres de variables de entorno. Véase [Integración de fuentes](#integración-de-fuentes). |
| `runtime` | Activado | Control del runtime de navegador y escritorio; las subclaves y sus valores por defecto están en [Control del runtime](#control-del-runtime). |
| `observability` | Véase abajo | Adaptador opcional de observabilidad del host; las subclaves y sus valores por defecto son los siguientes. |
| `observability.enabled` | `true` | Activa los adaptadores de OTel, consulta de sesiones y medición de tokens del host; solo trata metadatos. |
| `observability.serviceName` | `dsh-superagent` | Nombre del resource y del scope de OTel. |
| `observability.endpoint` | Vacío | Dirección de exportación de eventos OTel; si está vacía, no se crea ningún reporter. |
| `observability.exportSessionLogs` | `false` | Indicador de compatibilidad; incluso con `true` no activa la exportación de registros de Session sin procesar. |
| `mcpMemory` | Véase abajo | Puente opcional de registro de MCP memory en el host; las subclaves y sus valores por defecto son los siguientes. |
| `mcpMemory.enabled` | `false` | Registra el MCP de memoria a través del `mcpManager` del host; el plugin no instala el server. |
| `mcpMemory.serverName` | `superagent-memory` | Nombre de registro en el host, de 1 a 32 letras, dígitos, `_` o `-`. |
| `mcpMemory.transport` | `stdio` | `stdio` o `streamable-http`; `http` es un alias de este último. |
| `mcpMemory.command` | `npx` | Comando stdio; el ejecutable debe existir ya en el entorno del host, el plugin no se encarga de instalarlo. |
| `mcpMemory.args` | `["-y", "@modelcontextprotocol/server-memory"]` | Array de argumentos stdio. |
| `mcpMemory.env` | `{}` | Variables de entorno stdio; los valores pueden referenciarse con `$NAME` o `{ env: "NAME" }`. |
| `mcpMemory.url` | Vacío | Dirección HTTP(S) absoluta de streamable-http; no debe incluir credenciales incrustadas. |
| `mcpMemory.headers` | `{}` | Cabeceras de streamable-http; para las credenciales se recomienda usar referencias a variables de entorno. |
| `controlPort` | Desactivado | Puerto de loopback de la interfaz de integración; `0` hace que el sistema elija un puerto libre. Véase [docs/embedding.md](https://github.com/LittleChenLiya/dsh-superagent/blob/main/docs/embedding.md). |
| `workspaceIsolation` | `false` | Da a cada worker su propio git worktree para evitar que los workers en paralelo se sobrescriban entre sí. Véase [Aislamiento del espacio de trabajo por worker](#aislamiento-del-espacio-de-trabajo-por-worker). |
| `workspaceRoot` | Directorio de la sesión (véase `workspaceBase`) | Cuando `workspaceIsolation` está activo, el repositorio en el que se aíslan los workers. Debe ser un árbol de trabajo git con al menos un commit. |
| `workspaceBase` | `session` | Directorio base del aislamiento. `session` usa el directorio de la sesión actual (o la raíz del repositorio que git resuelve a partir de él), y `workspaceRoot` solo tiene efecto si apunta al mismo directorio; `config` restaura el comportamiento anterior y usa siempre `workspaceRoot`. Si no coinciden, status imprime `workspace warning` y lo explica en el log; no cambia en silencio a otro proyecto. |
| `workspaceProvider` | `local` | `local` usa el Git worktree integrado; `host` usa explícitamente el servicio de worktrees reservados del host, requiere activar también `workspaceIsolation` y fuerza `maxParallel=1`. |
| `workbenchPort` | Desactivado | Puerto de loopback del panel local del espacio de trabajo; `0` hace que el sistema elija un puerto libre. El panel lee y escribe archivos por sí mismo, sin pasar por la API del host. |
| `workbenchRoot` | `process.cwd()` | Directorio que el panel puede explorar y editar. Cualquier ruta fuera de él se rechaza. |
| `consolePort` | Desactivado | Puerto de loopback de la consola de conversación; `0` hace que el sistema elija un puerto libre. Requiere el servicio `sessionController` del host. |
| `consoleRoot` | Primero `workbenchRoot`, luego el cwd del host | Directorio al que se une la sesión de conversación de la consola. |
| `consolePreset` | Valor por defecto del host | Id del agent preset que monta la sesión de consola. Las herramientas siguen a este preset, no a este plugin. |
| `boardPort` | Desactivado | Puerto de loopback del tablero de tareas; `0` hace que el sistema elija un puerto libre. Una página con tarjetas de subtareas, bandeja de pendientes y plantillas integradas. Véase [Tablero de tareas](#tablero-de-tareas). |
| `boardRoot` | Primero `consoleRoot`, luego `workbenchRoot` | Directorio al que se une la propia sesión de conversación del tablero, y también el directorio de trabajo de las ejecuciones lanzadas desde plantillas. |
| `scheduleProvider` | `auto` | `auto` prefiere el Schedule del host cuando está completamente disponible; `local` fuerza el temporizador del plugin. Los planes del host incompatibles vuelven a local. |
| `schedulerTickSeconds` | `30` | Frecuencia con la que se comprueba si un plan activo ha llegado a su hora, en segundos (1–3600). Antes de que exista un plan no se arma nada, así que no afecta a las instalaciones sin tareas programadas. |
| `schedulerHumanPriority` | `true` | Valor por defecto de `human_priority` en los planes: una ejecución programada no puede ocupar el último hueco de concurrencia libre. |
| `schedulerMaxConsecutiveFailures` | `3` | Tras cuántos fallos consecutivos el plan se pausa automáticamente y se notifica una sola vez (1–20). |

### Integración con el host

Todas son extensiones opcionales; copia solo las líneas que necesites, no actives todo el bloque por defecto. Los modelos, presets, URLs y variables de entorno del ejemplo deben sustituirse por valores que realmente existan en el host:

```yaml
- id: superagent
  config:
    reviewerEnabled: true
    reviewerModel: review/model
    reviewerPreset: read-only-review
    observability:
      enabled: true
      endpoint: https://otel.example.test/v1/events
      exportSessionLogs: false
    mcpMemory:
      enabled: true
      transport: streamable-http
      url: https://memory.example.test/mcp
      headers:
        Authorization:
          env: MEMORY_MCP_TOKEN
    scheduleProvider: auto
    workspaceIsolation: true
    workspaceProvider: host
```

- **Revisor independiente:** desactivado por defecto. Al activarlo, cada respuesta correcta de un worker añade una llamada independiente a un subagente, que cuenta en el presupuesto de llamadas de la misma ejecución; `reviewerModel` / `reviewerPreset` solo afectan al revisor. `reviewerPreset` es obligatorio al activar el revisor y debe limitar explícitamente el conjunto de herramientas del revisor; si no se configura, no se lanza el revisor y la subtarea queda como `unverified`. Si la revisión falla, devuelve JSON inválido o no se puede verificar, también se mantiene `unverified` y no se vuelve a ejecutar el worker automáticamente.
- **observability:** activado por defecto; solo exporta metadatos como identificadores, estados, tipos de evento, duraciones y recuentos de tokens; el goal, el prompt, los informes y los registros de Session sin procesar no entran en OTel. `exportSessionLogs` no cambia este límite aunque valga `true`. Un endpoint vacío solo desactiva la exportación de eventos; si el host ofrece `sessionQuery` / `tokenMeter`, aún se pueden generar instantáneas ligeras.
- **MCP memory:** desactivado por defecto; solo se registra en el `mcpManager` del host. Admite `stdio` y `streamable-http` (alias `http`); stdio requiere que el comando esté instalado de antemano, HTTP requiere una URL. El host es dueño de la conexión, del proceso y de la limpieza del registro; el plugin no instala nada automáticamente ni arranca el server por su cuenta.
- **Programación:** `scheduleProvider: auto` prefiere el Schedule del host cuando está totalmente disponible, y `local` fuerza el temporizador del plugin. Si el host no está disponible, si la llamada proviene de un subagente delegado, o si el plan incluye budget, budget en modo Goal, `miss_policy: "none"` o `human_priority: false`, el plan se queda en local y se explica el motivo.
- **Espacio de trabajo:** `workspaceProvider: host` es un opt-in explícito que requiere `workspaceIsolation: true` y los servicios `worktrees.create/restore` y `workingDirectory.set` del host, y fuerza `maxParallel=1`. create/restore cambia brevemente el cwd del padre y luego lo restaura; el registro `<stateDir>/workspace-host.json` está protegido por el bloqueo entre procesos `<stateDir>/workspace-host.json.lock`. Resume reutiliza el checkout ya reservado, lo restaura a través del host si es necesario y luego restaura el cwd del padre. Si falta el servicio, se informa claramente de que el aislamiento no está disponible y se comparte el directorio, sin volver en silencio al worktree local.
- **Límites de estado y verificación:** `superagent_audit(format: "status")` muestra el estado de reviewer, observability, MCP memory, Host Schedule y workspace provider. En un host Windows real, `sessionQuery` está disponible y `tokenPressure` marca `40`; sin endpoint OTel configurado, reporting es `inactive`. El Host Schedule se creó correctamente, con ID `schedule-08a772e7-1618-4b3f-8515-0480659c8ca0`, pero eso no significa que se haya verificado la ejecución posterior de planes. `workspace-write` falló por ACL; un host temporal con `danger-full-access` creó después correctamente el worktree reservado y restauró el cwd del padre. El revisor aún no tiene evidencia de éxito en un host real; MCP memory solo tiene verificación fake/unit y no se arrancó ningún server de terceros. Actualmente `check-pack` cubre 77 archivos y 57 puntos de entrada; la suite de pruebas offline tiene 747 elementos y los resultados de cinco rondas consecutivas están registrados en `docs/PROGRESS.md`.

### Cambiar de modelo

La elección de modelo es configuración, no código. Por defecto los subagentes heredan el modelo de la sesión, es decir, el `agent-default-model` del profile. Para fijar los subagentes en una ruta concreta, define las dos claves y reinicia el host:

```yaml
- id: superagent
  config:
    childProvider: dashscope
    childModel: qwen-flash
```

No hay ningún id de modelo compilado en el plugin. La API key solo se lee de la variable de entorno que indica la ruta; el plugin nunca guarda la key. La ruta del profile por defecto es `deepseek-official`, que lee `DEEPSEEK_API_KEY`.

### Otras rutas

El ejemplo anterior supone que el profile ya tiene instalada la ruta de DashScope. No forma parte del base bundle: el profile por defecto no tiene el provider `dashscope`, y tener solo `DASHSCOPE_API_KEY` no lo crea por arte de magia. Instala primero esa ruta (consulta la documentación del harness sobre plugins LLM) y luego escribe su nombre en `childProvider`.

### Herramientas y recursión de los subagentes

`maxSubagentDepth: 1` se pasa al host como `maxDepth`, así que los workers no pueden crear sus propios subagentes. Este límite lo impone el host, no se pide amablemente mediante el prompt; si algún provider no puede cumplirlo, `superagent_start` falla directamente con un error en lugar de seguir ejecutándose sin límite en silencio.

En `dsh@0.2.2-rc.1` **no** hay lista blanca de herramientas obligatoria. La petición de arranque de subagentes del host no tiene un campo de filtrado de herramientas, y su propia herramienta `subagent` rechaza la configuración `toolFilter` y remite al agent preset. Por eso `childPreset` es la forma soportada de reducir el conjunto de herramientas de los subagentes; sin un preset dedicado, los workers heredan las herramientas de la sesión. Las herramientas `superagent_*` siguen en su lista de herramientas, pero las que gestionan ejecuciones (`superagent_start`, `superagent_resume`, `superagent_cancel`,
`superagent_followup`, `superagent_inject`, `superagent_answer`) se niegan a ejecutarse desde una sesión de worker; solo el agente de nivel superior puede gestionar ejecuciones.

### Permisos de comando por worker

El sandbox del host en `workspace-write` rechaza iniciar procesos hijos con stdio por tubería (`EPERM`). Por eso un worker que necesita ejecutar `npm test` no puede hacerlo con la política heredada, y este plugin tampoco desactiva el sandbox para toda la máquina. `commandWorkerPermission` eleva los permisos solo para los workers que declaran esa capacidad:

```yaml
- id: superagent
  config:
    commandWorkerPermission: danger-full-access
```

Con esta configuración, los workers cuyo `requires` en el elemento de plan incluye una capacidad de comando (`shell`, `bash`, `sh`, `zsh`, `fish`, `terminal`, `pwsh`,
`powershell`, `cmd`, `run_command`, `exec_command`) obtienen acceso total. El planner, el aggregator, la validación de aceptación y los workers sin ese tipo de capacidad siguen en modo heredado.

Cómo funciona, y por qué esto es un «truco de delegación» y no una característica del host:

- El host no tiene un campo para definir permisos por subagente. Lo que tiene es un mecanismo de herencia: `subagents.startActivation` captura **de forma síncrona, antes del primer `await`**, el último evento
  `sandbox/mode` de la sesión padre y siembra ese modo en la sesión hija.
- Para un worker que cumple los requisitos, el plugin añade primero `sandbox/mode:
  danger-full-access` a la sesión padre, llama a `startActivation` y luego, en el `finally`, vuelve a añadir el modo anterior; todo el proceso ocurre dentro del mismo tick síncrono, sin ningún `await` intermedio. Así las llamadas concurrentes nunca ven esta sobrescritura temporal, mientras que la sesión hija sí la captura.
- Los dos pasos añaden cada uno un evento `sandbox/mode`; el plugin nunca usa
  `permissionPresets.set()`, porque su estado `custom` no se puede restaurar por nombre.
- La política de aprobación de esa sesión hija queda fijada en `never`; esto es comportamiento de captura de delegación del propio host, no algo que haga este plugin.
- Cada paso se escribe en el rastro de auditoría como `worker.escalate` y `worker.restore`, con `runId`, `subtaskId` y el motivo (la capacidad declarada). Con `audit` desactivado no se escriben líneas de auditoría, pero la escalada en sí no cambia.

Limitaciones: esto solo se aplica a los providers en proceso en los que la sesión hija la crea una sesión padre del mismo proceso del host (`provider: spawn`). Si el upstream cambia el momento de captura, o cambia la propia herencia de delegación, aquí se vuelve al modo heredado sin avisar, en lugar de hacer fallar la ejecución. Además, cuando la sesión padre no tiene una sobrescritura explícita, este evento temporal también fija el «modo por defecto del despliegue» en el log del padre: registra el valor por defecto del despliegue, y el comportamiento es idéntico hasta que ese valor por defecto cambie.

### Aislamiento del espacio de trabajo por worker

Los workers en paralelo son agentes independientes, pero por defecto comparten un mismo directorio de trabajo: si dos subtareas tocan el mismo archivo se sobrescriben y gana la última escritura. `workspaceIsolation` resuelve esto dando a cada worker su propio checkout.

```yaml
- id: superagent
  config:
    workspaceIsolation: true
    workspaceRoot: /home/me/projects/api      # or C:\work\api on Windows
```

**Por qué usar git worktree en lugar de copiar el directorio.** La mitad difícil del aislamiento es volver a fusionar los resultados. El worktree lo ofrece gratis: una fusión a tres bandas real, con detección de conflictos, ambos lados conservados como refs, y un comando que deja al usuario terminar a mano. Una copia recursiva o bien necesitaría un motor diff3 (este paquete no tiene esa dependencia) o bien sobrescribiría directamente el checkout principal, que es justo el bug que esta función quiere evitar. Los worktrees además comparten el almacén de objetos y las reglas de ignorado, así que el worker ve el repositorio real y no una copia completa de él. Los worktrees se colocan en `.superagent/worktrees/<runId>/w<n>` bajo el directorio de arranque del host; si el host se inició dentro del repositorio, es el propio repositorio. El sandbox `workspace-write` del host usa el cwd de la sesión como límite escribible, así que si se colocan bajo el directorio de estado, o en un repositorio en el que el host no se inició, se rechazará cada escritura del checkout. Este pool de worktrees trae su propio `.gitignore`, de modo que el checkout del worker no se cuela en el siguiente commit del usuario ni hace que el checkout principal parezca sucio.

**Qué ocurre durante la ejecución.** Cada worker recibe una rama
`superagent/<runId>-w<n>` creada a partir del `HEAD` del checkout principal. Su prompt indica la ruta absoluta y le prohíbe tocar cualquier otra cosa, cambiar de rama, hacer commit, merge o push. Cuando el worker termina, la ejecución hace commit de lo que haya dejado en su checkout (así un modelo que olvidó hacer commit no pierde nada; se omiten los hooks de git para que un hook pre-commit no bloquee la fusión), y después, cuando terminan todas las subtareas, fusiona las ramas de vuelta al checkout principal **una por una**.

**Qué ves cuando hay un conflicto de fusión.** La fusión se aborta y el checkout principal vuelve exactamente a como estaba, sin dejar marcadores de conflicto. El resultado se registra en la ejecución y lo imprime `superagent_status`:

```
workspace conflict: [2] src/routes.js, src/index.js — branch superagent/20261115T101500-ab12-w2
kept at <repository>/.superagent/worktrees/20261115T101500-ab12/w2; the main checkout was restored, so nothing
was lost. Resolve with: git -C "/home/me/projects/api" merge superagent/20261115T101500-ab12-w2
```

El mensaje de despertar de esa ejecución dirá lo mismo en una línea. Mientras haya alguna rama sin fusionar de vuelta al checkout principal (por conflicto, o porque el checkout principal estaba sucio en el momento de fusionar), la ejecución no informa de `completed`: pasa a `partial` y escribe una entrada de attention en la bandeja, indicando la rama, dónde sigue el worktree, por qué no se fusionó y el comando que hay que ejecutar para terminar a mano. No se descarta nada: la rama y su checkout se conservan hasta que las fusiones o las elimines. Otros dos casos también se informan, en lugar de perderlos en silencio:

- cuando toca fusionar y el checkout principal aún tiene cambios sin commitear: no se fusiona ninguna rama, porque fusionar sobre un árbol sucio mezcla tus cambios con los del worker y, al abortar, restauraría un estado incorrecto;
- cuando la ejecución se cancela o alcanza el deadline antes de la fusión: las ramas se conservan y resume reutiliza el mismo lote de worktrees.

**Directorio base.** Por defecto el aislamiento toma como referencia el directorio de la sesión actual (`workspaceBase: "session"`), es decir, el directorio al que apuntan el límite del sandbox, los entregables declarados y el destino de la fusión; `workspaceRoot` solo tiene efecto si apunta al mismo directorio, y cuando no coincide, `superagent_status` imprime `workspace warning` e indica qué directorio usó, en lugar de aislar en silencio en otro proyecto. `workspaceBase: "config"` restaura el comportamiento anterior y usa siempre `workspaceRoot`.

**Cuando no se puede aislar (provider local).** Si el directorio base no es un árbol de trabajo git, si no hay git en el `PATH` o si el repositorio aún no tiene ningún commit, la ejecución no falla. Retrocede al directorio compartido (es decir, al comportamiento anterior) y tanto `superagent_status` como las notificaciones lo explican. `workspaceProvider: host` consulta en su lugar los servicios de worktree y workingDirectory del host; si faltan, también comparte el directorio y explica el motivo, pero no usa el provider local en silencio:

```
workspace: isolation was requested but is unavailable — /tmp/notes is not a git working tree,
so a per-worker worktree cannot be created; workers shared /tmp/notes, so their edits can
overwrite each other
```

**Concurrencia y estado del provider de host.** `workspaceProvider: host` fuerza `maxParallel=1`. create/restore cambia brevemente el cwd del padre y luego lo restaura; el registro de reservas en `<stateDir>/workspace-host.json` está protegido por el bloqueo entre procesos `<stateDir>/workspace-host.json.lock`. En Windows, una ejecución real de `workspace-write` falló por ACL; un host temporal con `danger-full-access` creó después correctamente el worktree y restauró el cwd del padre.

**Limitaciones, sin rodeos.** `dsh@0.2.2-rc.1` no ofrece un campo `cwd` a los subagentes, así que el plugin no puede entregar un directorio al worker en el momento del spawn. El aislamiento es un pacto en el prompt más una rama real: un worker que ignore el prompt todavía puede modificar el checkout principal, pero ese cambio aparecerá en `git status` antes de cualquier fusión y no puede romper las ramas hermanas. Con el aislamiento desactivado, el comportamiento es idéntico a antes de que existiera esta opción.

### Barreras de seguridad del worker

Los workers heredan el sistema de archivos y las credenciales de la sesión, así que cada llamada de herramienta de un subagente de superagent pasa por la barrera enganchada a la ruta
`tools/pre-execute` del host (si existe `ctx.tools.guard`, va por él). La barrera solo restringe los subagentes que lanza este plugin; la sesión padre no se ve afectada.

```yaml
- id: superagent
  config:
    guard:
      enabled: true
      allowWriteRoots: []        # extra writable roots, absolute or ~-relative
      denyPaths: []              # extra read+write denials
      denyCommands: []           # [{ id, pattern, reason }] extra regex denials
      allowCommands:             # explicit overrides; every use is recorded
        - id: clean-build
          pattern: '^rm -rf build$'
          reason: clean build output
      maxEvents: 50
```

Los valores por defecto, y por qué están así:

| Regla | Valor por defecto | Motivo |
| --- | --- | --- |
| Raíces escribibles | El directorio de trabajo de la sesión hija más el directorio temporal del sistema operativo | El worker necesita su propio espacio de trabajo y una zona de borradores. Todo lo demás es ajeno a la tarea y por eso se rechaza. El directorio de estado **deliberadamente** no es escribible: el worker no puede reescribir registros de ejecución ni informes. |
| Rechazo permanente (lectura y escritura) | `~/.ssh`, `~/.aws`, `~/.gnupg`, `~/.netrc`, `~/.npmrc`, `~/.yarnrc`, `~/.pypirc`, `~/.git-credentials`, `~/.docker/config.json`, `~/.kube/config`, `~/.config/gcloud`, `~/.config/gh/hosts.yml`, `~/.azure`, cualquier `.git/config` y `.git/hooks` | Son credenciales o puntos de entrada de ejecución de código. Por grande que sea el espacio de trabajo, nunca se abren. |
| Directorios del sistema | Nunca escribibles (`C:\Windows`, `C:\Program Files`, `C:\ProgramData`, `/etc`, `/usr`, `/bin`, `/boot`, `/dev`, `/System`, `/Library`, …), salvo el directorio temporal del sistema operativo | Leerlos es normal (`win.ini`, `/etc/hosts`); escribirlos no es una tarea de desarrollo. La excepción del directorio temporal se debe a que el `%TEMP%` de una cuenta de servicio puede caer bajo `C:\Windows\TEMP`, y el worker debe poder escribir archivos de borrador allí. |
| `cmd/recursive-force-delete` | Se rechaza cuando el destino es `/`, la raíz de una unidad, `~`, `.`, `..`, `*`, está fuera de las raíces escribibles o contiene uno de ellos | `rm -rf build` y `rm -rf node_modules` son normales; `rm -rf /` y `rm -rf .` no. Bloquear en bloque todo `rm -rf` impediría la limpieza diaria, así que lo decide el destino. |
| `cmd/disk-format` | `mkfs`, `diskpart`, `wipefs`, `format X:`, `dd of=/dev/sd*` | Nunca es una acción de desarrollo. |
| `cmd/system-scheduler` | `schtasks /create`, `Register-ScheduledTask`, `crontab -r`, `systemctl enable\|disable\|mask`, `launchctl load` | Establece persistencia fuera del espacio de trabajo. |
| `cmd/system-registry` | `reg add/delete` sobre `HKLM`/`HKCR`, y cualquier clave `\Run` | Cambios de alcance global de la máquina o de autoarranque. |
| `cmd/system-write` | Redirecciones o cmdlets de escritura cuyo destino son directorios del sistema, incluidos `%SystemRoot%`/`$env:SystemRoot` | Atrapa escrituras escondidas detrás de variables. |
| `cmd/permission-nuke` | `chmod -R 777 /`, `chown /` recursivo, `icacls … /grant Everyone /t` | Destruye el modelo de acceso de la máquina. |
| `cmd/credential-access` | Comandos de shell que nombran las ubicaciones de credenciales anteriores, `id_rsa`, `id_ed25519`, … | Que un worker lea una key es tan dañino como escribirla. |

Un rechazo es un error de herramienta real, no un fallo silencioso: el worker recibe
`[guard] blocked <tool>: rule <id> — <reason>. The call did not run.` y el evento también se añade a la ejecución. `superagent_status` imprime
`guard: N tool call(s) blocked; M explicit allow(s) recorded (rule ×count)`
junto con un máximo de tres comandos bloqueados, y el informe final añade una sección `## Safety guard` que enumera cada evento conservado. Aunque `maxEvents` trunque la lista, los contadores cuentan todos los eventos.

`allowCommands` es el único canal de excepción. Prevalece sobre el rechazo, pero cada coincidencia se registra como `decision: allowed` indicando qué regla anuló, así que la excepción nunca pasa desapercibida. Los rechazos de credenciales, de los elementos de control `.git` y de directorios del sistema no se pueden anular; para permitir un directorio de compilación legítimo fuera del espacio de trabajo, añádelo a `allowWriteRoots`. La barrera se basa en lexemas y realpath, así que un enlace simbólico dentro del espacio de trabajo que apunte a una ruta rechazada también se detecta.

La barrera es una capa de política sobre los parámetros de las herramientas, no un sandbox del sistema operativo. Un comando que delega la escritura a un programa (`node build.js`, un compilador) todavía puede escribir donde ese programa pueda escribir; bloquearlo requeriría un sandbox a nivel de host, que `dsh@0.2.2-rc.1` no expone. La barrera bloquea los destinos directos de `write`/`edit`/
`apply_patch`, las redirecciones de shell y los tipos de comando destructivos anteriores; eso cubre justo el «`rm` borrado por error» y la «escritura en `C:\Windows`» que de verdad provocaría un worker descarriado.

### Límites de gasto y precios

Dos presupuestos duros que detienen un objetivo patológico antes de que empiece a quemar dinero en silencio. Ambos se comprueban antes de cada spawn de subagente, así que los bucles de reintento tampoco pueden esquivarlos:

```yaml
- id: superagent
  config:
    maxModelCallsPerRun: 40
    maxTokensPerRun: 500000
    pricing:
      deepseek-official/deepseek-flash:
        input: 0.28          # price per 1M uncached prompt tokens (example)
        output: 0.42         # price per 1M completion tokens (example)
        cacheRead: 0.028     # optional; defaults to the input price
        currency: CNY
```

Las claves de precio se emparejan con el id de modelo del registro de uso, que es
`provider/model`; `superagent_status` lo imprime en la línea `usage:`, de donde puedes copiar la clave. Primero se busca una coincidencia exacta y, en su defecto, por el nombre de modelo simple, así que sin una entrada exacta `qwen-flash` también puede poner precio a `dashscope/qwen-flash`. El plugin no incluye precios para ninguna ruta, porque un precio obsoleto es peor que no tener precio.

Cuando se alcanza el presupuesto, no se lanzan nuevos subagentes y se deja que el abort controller detenga el que sigue en ejecución, de modo que el gasto se queda en el tope en lugar de vaciar otro worker. Los informes ya completados se siguen agregando. La ejecución termina como `partial` si al menos una subtarea terminó, y como `failed` si no terminó ninguna (las subtareas sin terminar quedan en `pending`). `superagent_resume` reconstruye el límite con la configuración actual y conserva lo ya gastado. Desde ahí continúa, y esa es también la forma de subir el límite. En un host real, subir
`maxModelCallsPerRun` de 2 a 80 y reanudar una ejecución detenida en 2/2 hizo que terminara, sin perder el gasto anterior.

Aunque no se puedan leer los registros de la sesión hija, un spawn cuenta como una llamada al modelo, así que el presupuesto de llamadas sigue siendo válido en hosts cuyo diseño de logs haya cambiado. La contabilidad de tokens sigue dependiendo de los logs; cuando no se pueden leer, la ejecución imprime una línea
`usage note:` que indica que esas cifras son solo una cota inferior.

El coste se estima a partir de la tabla anterior y nunca de conjeturas integradas. Los modelos no listados se informan como `unpriced` y quedan excluidos del total, así que la cifra que ves siempre es una cota inferior:

```
cost: at least ¥0.0041 (estimate; no price for haoduo/gpt-6.1-sol)
```

Los importes se contabilizan por divisa y nunca se suman entre divisas. Una ejecución que usa rutas en CNY y USD imprime un subtotal por cada divisa:

```
cost: ¥0.0952 + $0.0248 (estimate; all models priced)
```

La misma regla se aplica a las líneas de contabilidad de `superagent_list`, al pie del `watch` en vivo, al `README.md` exportado y a los informes HTML: una ventana mixta devuelve una cifra por divisa, no un único número de unidad incierta.

## Control del runtime

El plugin puede controlar el navegador y, en Windows, también el escritorio. Ambas partes están **activadas por defecto**: el navegador funciona en modo headless y solo permite direcciones de loopback; el escritorio permite por defecto clics y escritura en segundo plano, pero no trae automáticamente las ventanas al frente. Todas las acciones siguen pasando por el interruptor STOP, las restricciones de dominio/protocolo, la confirmación de operaciones irreversibles y la auditoría. Aquí no hace falta ninguna dependencia de npm: el navegador habla por el protocolo DevTools usando el `WebSocket` integrado de Node, y el escritorio se alcanza a través de `powershell.exe` y `user32.dll`.

```json
{
  "@xiangyixie/teamlead": {
    "runtime": {
      "enabled": true,
      "browser": {
        "headless": true,
        "allowedHosts": ["localhost", "127.0.0.1"],
        "executablePath": null,
        "attachPort": null,
        "userDataDir": null
      },
      "desktop": { "enabled": false, "allowActivation": false }
    }
  }
}
```

`enabled` activa esta capa. `browser.enabled` y `desktop.enabled` deciden qué mitad se registra; el escritorio tiene su propia compuerta porque puede tocar cualquier aplicación de la máquina. `allowedHosts` sustituye el valor por defecto de loopback: un `*.` al principio coincide con cualquier subdominio. `stopFile` y `shotDir` son por defecto
`<stateDir>/runtime/STOP` y `<stateDir>/runtime/shots`.

`attachPort` y `userDataDir` son dos formas de llegar a «páginas que requieren inicio de sesión», con costes distintos:

- **`attachPort`** (por ejemplo `9222`) toma prestado el navegador que tú mismo arrancaste con `--remote-debugging-port`. La enumeración de elementos, los clics, la escritura y las capturas usan esa conexión; la pestaña conserva el tamaño de su ventana, y
  `browser_close` solo se desconecta: nunca termina tu navegador. Si el puerto no está escuchando, la llamada falla indicando el puerto y el comando de arranque; jamás recurre a un profile completamente nuevo a tus espaldas. Como ese profile ya tiene iniciadas las sesiones que usas, cada acción hereda esos permisos.
- **`userDataDir`** reserva un profile dedicado para el navegador que lanza este plugin: inicia sesión una vez (código QR, SMS, lo que pida el sitio) y las ejecuciones posteriores reutilizan el mismo cookie jar. Este directorio es un almacén real de credenciales en disco: colócalo donde estés dispuesto a poner archivos de contraseñas, no lo apuntes al profile de tu navegador de uso diario. Se ignora cuando se define `attachPort`.

Por defecto se sigue usando un profile temporal en `%TEMP%/dsh-runtime-profile-*`, así que una ejecución normal no ve las cookies de tu navegador de uso diario.

### Herramientas registradas

| Herramienta | Función |
| --- | --- |
| `browser_open(url, headless?, width?, height?)` | Arranca el navegador con un profile nuevo o persistente, o se une a tu navegador si definiste `attachPort`; abre la URL y devuelve la URL, el título, el viewport y la ruta de una captura. Las páginas de inicio de sesión, CAPTCHA, SMS o código QR se devuelven como `[attention]`. |
| `browser_elements(text?, role?, limit?)` | Enumera los elementos accionables con un índice estable, el nombre accesible, el rol, el rectángulo delimitador y si están dentro del viewport. La coincidencia se basa en el texto visible, el nombre ARIA o el rol, no solo en CSS. |
| `browser_click(index?, css?, text?, role?, confirm?, screenshot?)` | Desplaza el elemento al viewport, envía una pulsación y liberación reales del ratón en su centro y luego hace una captura. |
| `browser_type(index?, css?, text?, value, submit?, screenshot?)` | Enfoca el campo de entrada, inserta el texto a través del pipeline de entrada del navegador, opcionalmente pulsa Enter e informa del valor actual de la página (los campos de contraseña se enmascaran). |
| `browser_screenshot(path?, full_page?)` | PNG de la página, con ruta, dimensiones en píxeles y tamaño en bytes. |
| `browser_script(expression, await_promise?)` | Evalúa una expresión y devuelve su valor JSON; se usa para leer, no para hacer clic. |
| `browser_wait(text?, css?, url_contains?, milliseconds?, timeout_ms?)` | Espera a una condición o a una duración fija. |
| `browser_await_human(timeout_ms?, poll_ms?, screenshot?)` | Espera a que una persona complete el inicio de sesión, CAPTCHA, SMS, verificación en dos pasos o escaneo de QR; devuelve ok cuando se puede reanudar la automatización, y `[attention]` mientras siga esperando. Nunca resuelve la verificación por sí mismo. |
| `browser_close()` | Cierra el navegador que lanzó este plugin. En una conexión attach solo se desconecta y tu navegador sigue funcionando. |
| `desktop_screenshot(window?, path?)` | Todo el escritorio, o la ventana con un título concreto mediante `PrintWindow` (una ventana tapada también obtiene sus propios píxeles). |
| `desktop_windows(filter?, limit?)` | Ventanas de nivel superior visibles: handle, título, pid y rectángulo en pantalla. |
| `desktop_click(x, y, window?, activate?, right?, confirm?)` | Hace clic en coordenadas de pantalla. En segundo plano por defecto; un clic en primer plano requiere `activate`. |
| `desktop_type(text, window?, activate?)` | Escribe texto en una ventana, por defecto en segundo plano con `WM_CHAR`. |
| `desktop_keys(keys, window?, activate?)` | Pulsa teclas con nombre en orden (`enter`, `tab`, `f5`, `a`, `1`, …). |
| `runtime_status()` | Estado de parada, partes registradas, hosts permitidos, ejecutable del navegador, modo attach/arranque y sesiones. |

Cada llamada de navegador y de escritorio escribe una línea en el rastro de auditoría existente (`lib/audit.js`), con `source: "runtime"`, la acción, el destino, la decisión,
el resultado y la duración. Las acciones rechazadas por la compuerta escriben
`decision: "deny"` o `"confirm"` y `result: "blocked"`, así que el log nunca afirma que un clic rechazado tuvo éxito. Las líneas del navegador llevan además `meta.session`:
`"attach"` cuando la acción se ejecuta en el navegador que tú arrancaste (con `meta.port` y la pestaña que reutiliza), y `"launch"` cuando se ejecuta en el navegador que lanzó
este plugin (con `meta.profile` y `meta.persistentProfile`); así el rastro nunca confunde tu sesión con un profile desechable. Las páginas que requieren intervención humana escriben
`kind: "attention"`, `decision: "attention"` y `result: "needs-human"`.

### Compuertas

- **Parada de emergencia.** Mientras exista el archivo de parada —o si se define `DSH_RUNTIME_STOP=1`— toda acción se rechaza y el rechazo se audita. Crea ese archivo y esta capa se detiene en la siguiente llamada; bórralo y se recupera.
- **Navegación.** Solo se permiten `http:` y `https:`, y el host debe estar en la lista blanca. `file://` se rechaza porque una página capaz de leer archivos locales eludiría la barrera del espacio de trabajo; `javascript:`, `data:` y `chrome:` también se rechazan.
- **Carga de archivos.** `browser_click` rechaza `<input type="file">`, porque el selector nativo de archivos que aparece no se puede manejar y acabaría cayendo en el sistema de archivos del propio usuario.
- **Acciones irreversibles.** Los objetivos cuya etiqueta contenga submit, delete, pay, publish, transfer o sus equivalentes en chino (enviar, eliminar, pagar) requieren `confirm: true`. Sin ello el clic no ocurre y la línea de auditoría registra `decision: "confirm"`.
- **Verificación humana.** Las páginas que piden inicio de sesión, CAPTCHA, código SMS, confirmación en dos pasos o escaneo de QR detienen la acción en ese punto y devuelven
  `[attention]`, explicando qué pide la página y cómo entregar el control. El contenido de la verificación se lee del texto de la página, así que una página de ajustes normal con campo de contraseña pero sin la palabra de inicio de sesión no se clasifica mal; aquí no se resuelve ni se rellena esa verificación. En la ventana lanzada o en la pestaña attach, la persona la completa en el navegador y luego
  `browser_await_human` sondea hasta que desaparece, y la ejecución continúa. Una verificación en espera es un relevo, no una ejecución fallida.
- **Foco.** Un clic o una pulsación en segundo plano nunca trae la ventana al frente. Las acciones en primer plano requieren `activate: true` **y**
  `runtime.desktop.allowActivation: true`, y cada activación se registra en
  `meta.activated`.
- **Agentes worker.** `browser_*` y `desktop_*` pertenecen a la sesión que monta el plugin. La barrera permite por defecto que los subagentes vinculados llamen a estas herramientas de runtime (`guard.allowRuntimeTools: true`), siempre sujetas a las restricciones de dominio, protocolo, confirmación de irreversibles y auditoría; ponlo en false para volver a que solo esté disponible para la sesión padre.

### Lo que deliberadamente no hace

- **Tomar prestada tu sesión iniciada sin más.** El navegador lanzado usa un profile completamente nuevo en
  `%TEMP%/dsh-runtime-profile-*`, así que tus cookies, contraseñas guardadas y sesiones iniciadas no están ahí. Llegar a páginas que requieren autenticación es una elección explícita: adjuntarse al navegador que tú arrancaste con
  `--remote-debugging-port` y definir `browser.attachPort`, o apuntar
  `browser.userDataDir` a un profile dedicado e iniciar sesión una vez allí. Ambas opciones dejan esos permisos disponibles para cada acción posterior y aparecen en
  `meta.session` del log de auditoría; un puerto attach mal escrito falla con una explicación, en lugar de arrancar en silencio un profile nuevo.
- **Superar la verificación humana por ti.** Los CAPTCHA, códigos SMS, páginas intermedias de «confirma que eres humano» e inicios de sesión por QR detienen la acción y la devuelven a la persona. Nunca introduce el código ni escanea el QR por ti; espera a que termines y luego informa de que la ejecución puede continuar.
- **Eludir la detección de bots.** El Chromium lanzado se puede detectar por sus características de CDP, y los sitios que bloquean la automatización lo bloquearán junto con ella. Aquí no se parchea `navigator.webdriver` ni se falsifica la huella.
- **Escribir en cualquier aplicación.** El `WM_CHAR` en segundo plano llega a los controles Win32 clásicos; Chromium, Electron, Qt y la mayoría de los juegos ignoran los mensajes enviados. Para ellos, o bien usa `activate: true` y acepta el cambio de foco, o bien usa `browser_*` para manejar la página.
- **Adivinar coordenadas.** `desktop_*` usa píxeles físicos de pantalla. Con escalados DPI mezclados, haz primero
  `desktop_screenshot` y lee el rectángulo de
  `desktop_windows`, en lugar de calcularlo tú.
- **Controlar el escritorio de macOS o Linux.** La mitad de escritorio solo es compatible con Windows. La mitad de navegador funciona en cualquier lugar que tenga un binario de la familia Chromium.

El repositorio incluye dos verificaciones que se pueden ejecutar directamente. `node scripts/runtime-demo.mjs`
arranca una página local, pulsa un botón, lee el contador desde el DOM, escribe en un campo de entrada, es rechazado en un botón irreversible y en una entrada de archivo, invierte el interruptor de parada e imprime las líneas de auditoría y la ruta de la captura.
`node scripts/runtime-desktop-demo.mjs` abre una ventana de prueba sin activarla, le envía clics y texto, verifica ambos con el archivo de estado del propio proceso objetivo
y captura esa ventana.

## Herramientas

Si el objetivo tiene dos o más entregables independientes, o contiene una dependencia previa del tipo «primero A para poder hacer B», usa `superagent_start` en lugar de orquestarlo tú con el `subagent` del propio host: solo la ejecución deja un plan, la secuencia temporal en paralelo y un informe consolidado. Al inicio de cada sesión se recibe una sola vez un aviso breve con la misma idea (ya no se repite en cada turn), y las sesiones hijas no lo reciben. Una acción única (una consulta, una edición, un comando, un texto corto) no necesita una ejecución; hazla directamente.

Por defecto solo se declaran 8 herramientas de uso común (`superagent_start` / `status` / `list` / `cancel` / `resume` / `followup` / `answer` / `help`), de modo que la descripción de herramientas que acompaña a cada petición es pequeña. Las otras 7 herramientas (objetivos de largo plazo, tareas programadas, inyección en tiempo real, notas entre ejecuciones, ontología del repositorio, plantillas y auditoría) se despliegan a demanda: llama una vez a `superagent_help` y aparecerán automáticamente en la lista de herramientas en el siguiente paso, quedando disponibles durante el resto de la sesión.

- `superagent_help()` enumera las otras 7 herramientas a demanda y el escenario en que se usa cada una, y las despliega para esta sesión. Llámalo primero cuando necesites programación, objetivos de largo plazo, memoria, conocimiento del repositorio, plantillas, auditoría o inyección en tiempo real.
- `superagent_start(goal, mode?, queue?, max_subtasks?, max_parallel?, deadline_minutes?, allow_duplicate?, wait_seconds?)`
  Inicia una ejecución y devuelve el run id de inmediato. `mode: "direct"` hace que un único worker ejecute directamente ese goal, sin planner ni aggregator, y devuelve la respuesta de ese worker tal cual como informe: es adecuado para una consulta, modificación, búsqueda o redacción breve autocontenida, y no para objetivos que se puedan descomponer en paralelo. El `mode: "planned"` por defecto sigue el flujo completo planner → worker → informe consolidado. Las subtareas del plan pueden declarar `dependsOn` respecto a otra subtarea: la dependiente la espera y recibe su informe en su propio prompt, mientras que las subtareas independientes siguen en paralelo. Un ciclo de dependencias descarta todo el plan antes de que empiece cualquier trabajo, y una dependencia de una tarea que el plan nunca declaró se omite indicando el motivo. Ambos modos producen el mismo registro de ejecución, cuota, deadline, cancelación y contabilidad de uso. `goal_mode: true` añade un paso de aceptación y replanifica en las rondas fallidas; véase [Modo Goal](#modo-goal).
  `queue: true` hace que, cuando `maxActiveRuns` está lleno, el lanzamiento espere un hueco en lugar de fallar: devuelve `status: "queued"` y
  `queue.position` / `queue.of`, empieza automáticamente cuando termina alguna ejecución activa y falla tras
  `queueTimeoutMinutes` si no encuentra hueco. Pueden esperar como máximo `maxQueuedRuns`; las ejecuciones en cola no cuentan para `maxActiveRuns` mientras esperan, y cancelarlas las quita limpiamente de la cola. Lanzar un goal que ya cubre una ejecución activa en la misma sesión devuelve ese run id marcado con
  `deduped: true`, en lugar de pagar un segundo plan: antes de comparar se recortan los espacios de los extremos, se colapsan los espacios consecutivos y se ignora el uso de mayúsculas, y la comprobación se hace bajo un lock de claim con el nombre del goal, dentro del directorio de estado, así que dos procesos que compartan ese directorio también lanzarán una sola ejecución. La coincidencia es por sesión, porque es razonable que dos sesiones pidan a la vez el mismo goal genérico.
  `allow_duplicate: true` permite lanzar otra. Las ejecuciones terminadas nunca impiden volver a lanzar el mismo goal. `wait_seconds` bloquea hasta el estado terminal y conserva la marca `deduped` en el resultado.
- `superagent_status(run_id, wait_seconds?)` devuelve el estado, los hitos,
  el resultado de cada subtarea, el uso real de tokens, el coste estimado, la ruta del archivo de informe y el informe final.
- `superagent_list(limit?)` enumera las ejecuciones, de la más reciente a la más antigua, e indica el número y el tamaño de los archivos del directorio de estado.
- `superagent_cancel(run_id)` detiene la ejecución y se puede llamar desde cualquier proceso; véase más abajo.
- `superagent_resume(run_id, wait_seconds?, force?)` continúa una ejecución `interrupted`,
  `failed`, `partial` o `cancelled`; las subtareas ya completadas se conservan. Se informa al worker de qué falló y se le pide que compruebe qué hizo ya el intento anterior. Solo la sesión que lanzó la ejecución puede reanudarla. Resume no cuenta para
  `maxActiveRuns`, así que funciona aunque la cuota esté llena; `force` se sigue aceptando, pero ya no es necesario. Una ejecución `completed` se mantiene completed, salvo que contenga una respuesta que nunca entró en ningún prompt; en ese caso, resume la vuelve a abrir, pues de lo contrario esa decisión quedaría varada.
- `superagent_followup(run_id, message)` añade una instrucción a una ejecución que ya está en marcha, en lugar de crear otra. Esta herramienta es explícitamente «efectiva en el siguiente prompt»: la instrucción se encola en la ejecución y el siguiente prompt que se construya para ella la incluirá, ya sea el spawn del siguiente worker o la agregación, lo que llegue primero. Las subtareas que ya están en ejecución o ya completadas conservan su resultado y nunca la ven. La respuesta señala este límite, y status muestra lo mismo; una instrucción que llega después del último límite se registra como
  `never took effect`, en lugar de parecer entregada. Una ejecución en pausa
  (`interrupted`, `failed`, `partial`, `cancelled`) conserva la instrucción para la siguiente ronda y la aplica al reanudarse; una ejecución `completed` la rechaza. Una ejecución que pertenece a otro proceso se rechaza, porque la siguiente escritura de ese owner la sobrescribiría. Solo la sesión que lanzó la ejecución puede añadirla. Si un worker en ejecución debe leer la instrucción de inmediato, usa
  `superagent_inject`.
- `superagent_inject(run_id, message, subtask_index?, wait_seconds?)` envía una instrucción al worker que se está ejecutando en este momento. Usa el canal de guía en tiempo real del host (`subagents.sendMessage`, el mismo buzón de entrada que el bucle del agente vacía en el siguiente pre-step), así que el mensaje forma parte de la siguiente petición al modelo del subagente. No interrumpe una llamada al modelo que ya está en vuelo: la latencia es lo que queda del paso actual (esa respuesta del modelo más su lote de herramientas). Un subagente vivo que ya había decidido cerrar ejecutará otra ronda para leerlo, así que un subagente no cancelado lo consumirá. La respuesta informa de la latencia medida desde la aceptación hasta la siguiente petición del subagente, y marca el mensaje como `missed` —no como delivered— cuando el subagente se cancela,
  se libera o termina antes de otro límite. En un host real
  `dsh@0.2.2-rc.1` se midió el peor caso: **6978 ms** con un paso del subagente de 8 s, y **2986 ms** con un paso de 4 s; es decir, la cota superior sigue al tamaño del paso, no al plugin. Cuando el host no expone el canal en tiempo real, la herramienta degrada a la cola de followup y lo explica en la respuesta; nunca llama a eso tiempo real.
- `superagent_answer(run_id, attention_id?, answer, wait_seconds?)` responde a un elemento de attention estructurado para que la ejecución continúe con esa decisión. Una ejecución activa aplica la respuesta en el siguiente límite; una ejecución terminada se vuelve a abrir y solo reejecuta su agregación, con la respuesta en el prompt, de modo que el informe refleja esa decisión en lugar de obligar al usuario a lanzar otra ejecución.
  Cuando hay varios problemas a la vez, `attention_id` es obligatorio. Las respuestas se emparejan por id, no por posición en el array: se rechazan los ids que nunca se preguntaron, las preguntas ya respondidas y las retiradas por un resume posterior; y si el texto de la respuesta coincide exactamente con una opción de otra pregunta, se indica ese id en lugar de adivinar.
- `superagent_memory(action, key?, kind?, text?, scope?, query?, tags?, limit?)`
  Enumera, busca, añade, corrige u olvida las notas del cuaderno. `set` sobre una key existente sustituye la anterior; `forget` la retira. `scope` apunta a `rules`
  (reglas del proyecto), `profile` (preferencias del usuario) o al scope de la ejecución. `search`
  ordena las notas por `query` (el goal actual funciona bien) y/o por `tags` exactas, de modo que las notas antiguas relevantes se encuentren y no solo las más recientes; las notas pueden llevar `tags` al definirse. Esta herramienta es incremental: los parámetros y salidas de las otras catorce herramientas no cambian.
- `superagent_repo_wiki(action, project_path?, path?, query?, source_path?, target_path?, kind?, reason?)`
  Genera, consulta o pregunta la ontología del repositorio local. `action` admite `generate`, `status`, `list`, `read`, `query`, `link`, `unlink`; si no se pasa `project_path`, se usa el espacio de trabajo de la sesión actual. Las fichas de conocimiento y las relaciones entre módulos incluyen referencias a archivos y números de línea reales; véase [Ontología del repositorio y RepoWiki](#ontología-del-repositorio-y-repowiki).
- `superagent_template(action, id?, params?, template?, limit?)` enumera, muestra, expande, guarda o elimina una plantilla de flujo de trabajo: un esqueleto fijo de goal con parámetros obligatorios, casos de uso y casos en que no se debe usar. `expand` devuelve una cadena de goal normal, y `superagent_start` la planifica como si fuera un goal escrito a mano; los parámetros faltantes o vacíos se rechazan por nombre, en lugar de tomar un valor por defecto. Las plantillas no pueden fijar límites, presupuesto, modo ni sobrescrituras, así que usar una plantilla nunca amplía los permisos de la ejecución. Los ids integrados son de solo lectura; las plantillas personalizadas van en el directorio de plantillas del directorio de estado, y un fallo allí se registra pero no invalida las herramientas de ejecución.
- `superagent_schedule(action, id?, name?, goal?, template_id?, params?, cron?,
  every_minutes?, timezone?, miss_policy?, goal_mode?, acceptance?, max_rounds?,
  max_wall_clock_minutes?, no_progress_rounds?, budget?, human_priority?)` crea, enumera, pausa, reanuda, elimina o ejecuta de inmediato un plan programado. El plan guarda un goal (o una plantilla expandida), un reloj y sus propios límites; sobrevive a los reinicios del host y lanza ejecuciones que nadie inicia a mano. Antes de que exista un plan no se arma nada. Véase [Ejecuciones programadas](#ejecuciones-programadas).
- `superagent_goal(action, goal_id?, goal?, phases?, cwd?, budget?, phase_budget?,
  max_parallel_phases?, max_attempts_per_phase?, auto_resume?, decision_id?, answer?,
  note?, limit?)` divide un objetivo en lenguaje natural en fases con dependencias; cada fase es una ejecución normal que avanza en paralelo según
  `max_parallel_phases` y no se pierde al reiniciar el host. `create`, si no se dan `phases`, primero usa una ejecución
  direct para dividir las fases; `status`/`list` dan el estado de las fases, el run id, el uso y las decisiones pendientes; `answer` resuelve
  el agotamiento de fases, los conflictos de evidencia de aceptación y las decisiones estancadas; `pause`/`resume`/`cancel` controlan
  todo el objetivo. El presupuesto de fase se ajusta al saldo restante del objetivo, y el presupuesto del objetivo suma todas las fases, reintentos y ejecuciones de división de fases. Extiende las ejecuciones en lugar de sustituirlas: el planner, el grafo de dependencias de subtareas, el presupuesto, la attention, la persistencia y el resume son los mismos; véase
  [docs/LONG-GOAL.md](docs/LONG-GOAL.md).
- `superagent_audit(run_id?, subtask_id?, kind?, decision?, result?, target?,
  since?, until?, limit?, order?, format?, out_path?)` lee el rastro de auditoría y exporta los eventos coincidentes a JSONL o CSV; `format: "status"` devuelve el estado de integración con el host y, si se pasa `run_id`, añade una instantánea ligera de observability de esa sesión. Véase
  [Permisos y auditoría](#permisos-y-auditoría).


## Modo Goal

Una ejecución normal termina cuando terminan las subtareas. Eso no es lo mismo que «el objetivo se ha alcanzado»: un plan puede perfectamente informar de éxito con la compilación ya rota. El modo Goal es opcional (se activa con `goal_mode: true` en `superagent_start` o `superagent_schedule`) y añade un paso de aceptación independiente, además de mantener la ejecución en marcha hasta que se cumpla cada condición o hasta que algún punto de parada duro indique que debe decidir una persona.

- **Condiciones de aceptación.** `acceptance` es obligatorio y es una lista de `{id?, text, check?}`.
  Un `check` como `{"type":"command","command":"npm test"}` o `{"type":"file","path":"dist/app.js"}` lo ejecuta el propio plugin, así que ese veredicto se basa en un código de salida real o en un archivo que existe de verdad, nunca en la afirmación del modelo. Las condiciones sin check las decide otro modelo de aceptación, y `superagent_status` anota el origen de cada veredicto. Se aceptan como máximo 12 condiciones; una lista más larga indica que el propio objetivo no está bien delimitado y que no es una lista.
- **Rondas.** Una ronda fallida no repite el mismo trabajo: el plan de la siguiente ronda recibe qué falló y por qué.
  `max_rounds` (5 por defecto, máximo 20),
  `max_wall_clock_minutes` (60 por defecto) y `no_progress_rounds` (2 por defecto) le ponen límites. Cuando la aceptación incluye comprobaciones automáticas, una ronda que no modificó ningún archivo se detiene de inmediato, en lugar de pagar otra ronda.
- **Paradas duras.** El bucle se detiene con un motivo en lugar de girar para siempre: límite de rondas, tiempo de pared, deadline de la ejecución, parada por presupuesto, un elemento de attention pendiente, dos rondas con exactamente el mismo fallo, o una ronda que no pudo avanzar. El informe de parada enumera cada condición con su último resultado y lo que se intentó.
- **Notificaciones.** Solo se notifica una vez al alcanzar el goal o al detenerse el bucle: no se notifica entre rondas. El registro de la ejecución, la línea de estado y el informe incluyen el recuento de rondas y el veredicto de cada condición.

El modo Goal está desactivado por defecto, no añade herramientas propias y no cambia ninguna ejecución que no lleve `goal_mode: true`.

## Ejecuciones programadas

`superagent_schedule` guarda un plan —un goal más un reloj— y lo lanza sin que nadie llame a `superagent_start`. Una ejecución programada es una ejecución normal: el mismo planner, la misma cuota, el mismo presupuesto, cancelación, contabilidad de uso, informe y estado. El planificador es solo un llamador del orquestador con forma de temporizador, no un segundo motor de ejecución.

```text
superagent_schedule(action: "create", name: "nightly audit",
  goal: "Audit yesterday's error logs and list anything new",
  cron: "0 3 * * *", timezone: "Asia/Shanghai",
  budget: { max_total_runs: 30, max_total_tokens: 5000000 })
```

Las acciones son `create`, `list`, `pause`, `resume`, `delete` y `run-now`.
`run-now` inicia una ejecución de inmediato, pero no mueve la siguiente ventana programada. Un plan puede usar `template_id` y `params` en lugar de un `goal` literal; la plantilla se expande al crear, así que editar la plantilla después no cambia en silencio un plan ya existente.

El plan guarda su reloj (`cron` o `every_minutes`, más `timezone`), el goal,
los opcionales `mode` / `goal_mode` y acceptance, su propio `budget` y
`human_priority`. Con el provider local, el plan se persiste en `schedules.json` dentro del directorio de estado y se recarga al montar; el temporizador del plugin solo se inicia cuando existe al menos un plan local. Con `scheduleProvider: auto`, los planes compatibles los almacena y despacha el Schedule del host, sin escribir el archivo de planes local ni armar el temporizador del plugin. Lo que se describe a continuación sobre ventanas perdidas, presupuesto y prioridad humana se aplica a los planes locales; las tareas del host siguen la política del host.

### Ventanas perdidas

Las ventanas que vencen mientras el host está detenido **no** se reproducen todas. La política por defecto `miss_policy: "latest"` ejecuta solo la última ventana perdida, registra cada una de las demás ventanas vencidas como `missed` con su hora programada y el motivo (el host no estaba en marcha entonces); luego el plan avanza por su rejilla normal hasta la siguiente ventana. La ejecución de esa última ventana es una puesta al día, y el plan lo indica: `totalRuns` la cuenta, `catchUpRuns` registra cuántas fueron puestas al día, y la entrada histórica `started` indica qué ventana era y a cuántas ventanas perdidas representaba. `miss_policy: "none"` omite todas las ventanas vencidas durante la parada del host, registra el número y se reanuda en la siguiente ventana programada. El trabajo de puesta al día está acotado, así que un portátil apagado un mes no generará miles de ejecuciones.

Estos contadores están separados a propósito: `missedRuns` es el número de ventanas que nunca se ejecutaron, `catchUpRuns` el número de veces que se ejecutó con retraso, y `skippedRuns` el número de veces que se omitió porque la ejecución anterior seguía activa. `list` imprime los tres.

Un plan tampoco se solapa nunca consigo mismo: si al vencer una nueva ventana la ejecución anterior sigue activa, esa ventana no se inicia y se registra como
`skipped: previous run still active`. La siguiente ventana se evalúa con normalidad.

### Completar exige un entregable

Que un worker termine su turno con `completed` no equivale por sí mismo a que la subtarea esté completa. Cuando la subtarea declara `deliverables` (rutas de archivo relativas a su directorio de trabajo), cada archivo listado debe existir, ser un archivo y no estar vacío para que la subtarea cuente. Si no se declaran archivos, el texto de la respuesta es el entregable, así que una respuesta vacía o con solo espacios se rechaza con
`empty deliverable: ...`, y la subtarea se reintenta o falla como cualquier otro intento incompleto. Una ejecución cuyo informe queda reducido a nada se registra como
`partial` y nunca como `completed`, así que una tarea programada no puede informar de éxito con un resultado vacío.

### Cuota y prioridad humana

Las ejecuciones programadas comparten `maxActiveRuns` con las manuales. Con
`human_priority: true` (el valor por defecto, también configurable con
`schedulerHumanPriority`), una ejecución programada no puede ocupar el último hueco libre: si solo queda uno, espera al siguiente tick en lugar de bloquear un
`superagent_start`. Las ejecuciones programadas además nunca entran en cola, así que un
`superagent_start(..., queue: true)` humano nunca se retrasa por el temporizador. Cuando la cuota está llena, la ventana vencida permanece vencida, se reintenta en el siguiente tick,
y durante ese tiempo no cuesta nada.

### Presupuesto y fallos

`budget.max_model_calls` / `max_tokens` limitan una sola ejecución;
`budget.max_total_model_calls` / `max_total_tokens` / `max_total_runs` limitan el total del plan a lo largo de varias ejecuciones. Alcanzar el total del plan pausa el plan y registra el motivo en el plan y en el informe de su ejecución; alcanzar el límite de una sola ejecución termina esa ejecución del mismo modo que una ejecución manual.

Una ejecución fallida no notifica en cada reintento. El primer fallo se informa una sola vez, y
`schedulerMaxConsecutiveFailures` (3 por defecto) fallos consecutivos pausan el plan y se informan solo de esa vez. Un éxito reinicia el contador. Aparte de eso, las notificaciones se limitan a: objetivo alcanzado, presupuesto agotado, o una ejecución que necesita una decisión. Los hitos y el progreso normal quedan en
`list` / `status` y nunca despiertan la sesión.

### Compatibilidad con Cron

El análisis de Cron está integrado, sin dependencias. Admite: los cinco campos estándar (minuto hora día mes día de la semana), `*`, `*/n`, rangos
(`1-5`), listas (`1,15,30`), nombres de meses y días de la semana (`JAN`, `MON-FRI`), y el domingo escrito como `0`
o `7`. Cuando aparecen a la vez día del mes y día de la semana, se aplica un OR como en el cron clásico.

No se admiten, y se rechazan al crear indicando el número del campo erróneo: el campo de segundos, el campo de año, macros como `@daily`, y las extensiones `L`, `W`, `#`, `?`. Una expresión de seis campos se rechaza con «field 1 is not a minute» en lugar de reinterpretarse. La zona horaria usa nombres IANA y se evalúa siempre en la zona en que se escribió la expresión, nunca en la del host; en el salto de DST de primavera se omiten las horas inexistentes, y en las horas ambiguas de otoño se usa el desfase más temprano.

### Requisitos de los planes para el host

Cada plan pertenece a la sesión que lo creó (o a un
`session_id` explícito), y ese owner se resuelve **en cada ventana**, no se captura una sola vez. Si la sesión sigue viva, se usa directamente. Tras reiniciar el host, el plugin pide al host que restaure la sesión persistida (`agents.resume`, o la Host Session API si es la única interfaz disponible); si la sesión se eliminó, crea un sustituto y el plan adopta el nuevo id (registrado como `owner-recovered`). Así los planes sobreviven a los reinicios sin depender de que el proceso o la conversación originales sigan abiertos.

Cuando el host no ofrece ninguna vía para restaurar o crear sesiones, esta limitación se registra en el momento de `create`, en lugar de descubrirse después en forma de pausa. La respuesta incluye una advertencia y el plan se marca como
`requires a resident session`; cuando una ventana detecta que no hay owner vivo, se registra como `blocked`, se avisa una sola vez y el plan permanece activo. No se pausa en silencio tras tres ventanas.

Antes del primer `create` no se ejecuta nada ni se escribe nada. Una instalación sin ningún plan se comporta exactamente igual que antes de que existiera esta herramienta.

## Progreso, decisiones y entregables

- **Honestidad del plan.** Antes de que empiecen los workers, el planner señala lo que no puede asociar a un objeto concreto: las formulaciones ambiguas van a `ambiguities`, y las preguntas que solo el usuario puede responder van a `needsInput`, de modo que la ejecución se detiene a preguntar en lugar de inventar un nombre que suene razonable. Cada supuesto que el planner sí hace se registra en esa subtarea (`assumptions`) y se imprime en status y en el informe, así que las conjeturas son visibles y no silenciosas. Un plan cuyas preguntas llegan todas juntas es un punto de decisión, no una retahíla de avisos a cuentagotas.
- **Verificación previa de capacidades.** Una subtarea puede declarar `requires` (`shell`,
  `net.http`, `browser`, `gui`, `desktop`, `git`, `gh`). El host compara esa lista con las herramientas que realmente tiene esta sesión antes de lanzar cualquier worker. Una subtarea a la que le falta una capacidad queda como `blocked`, indicando qué capacidad falta y qué la habilitaría; nunca empieza y nunca se cuenta como éxito, y todo lo que depende de ella se omite por ese motivo. Cuando el host no puede enumerar sus propias herramientas, la verificación previa registra `unavailable` y no bloquea nada, en lugar de adivinar una lista.
- **Hitos.** Cada ejecución registra `plan_ready`, `running`, `aggregating` y
  `settled` con marcas de tiempo, que se muestran en `superagent_status`. Nunca generan mensajes proactivos; el progreso sigue visible sin convertirse en ruido.
- **Attention.** Un worker o el aggregator puede añadir un bloque `attention` delimitado, planteando una pregunta que solo el usuario puede responder. Se quita del informe, se guarda en la ejecución como `attention.items`, se muestra en status como `needs your decision:` y encabeza la notificación al terminar la ejecución. Cada elemento recibe un id estable del contador de la ejecución (`q1`, `q2`, …), así que la misma pregunta significa lo mismo entre guardados y resumes. La pregunta, las opciones y el motivo se pliegan en una línea y se limitan a 500 / 200 / 300 caracteres respectivamente, de modo que el bloque no puede inyectar líneas de estado o de notificación falsas. Un bloque que no es JSON válido o que no contiene preguntas se queda en el informe, y status imprime
  `attention: <reason>` en lugar de ocultar la petición.
- **Respuesta.** `superagent_answer` registra la decisión en ese elemento y deja que la ejecución continúe: una ejecución activa la lleva al siguiente prompt, y una ejecución en estado terminal se vuelve a abrir para reejecutar la agregación con la respuesta. Cuando un resume retira una pregunta, esta se archiva en lugar de borrarse; eso es justo lo que permite que una respuesta tardía se rechace con `expired at <time>` en lugar de adjuntarse a cualquier pregunta actual.
- **Instrucciones durante la ejecución.** Dos límites, que se mantienen distintos.
  `superagent_followup` se añade al registro de conversación y lo lleva el siguiente prompt que se construya para la ejecución: cada instrucción registra `appliedAt` /
  `appliedAtStage` cuando algún prompt la lleva por primera vez, y `missedAt` si la ejecución termina antes. `superagent_inject`, en cambio, guía el buzón de entrada de un subagente vivo y se reclama en su siguiente pre-step; el recibo registra el `latencyMs` desde la aceptación hasta ese reclamo, o un `missedReason` si el subagente se va antes. Status imprime ambos, así que las instrucciones en cola y las de tiempo real nunca se confunden.
- **Archivos de informe.** Una ejecución en estado terminal escribe el informe en
  `<stateDir>/reports/<runId>.md`, con renombrado atómico, de modo que el resultado tiene una ruta que se puede abrir o adjuntar. Ese directorio incluye un `.gitignore` cuyo contenido es `*`, y la ruta se registra en `run.artifacts` y se muestra en status.
- **Dependencias entre subtareas.** El planner puede dar a una subtarea un id y una lista
  `dependsOn`; la dependiente entonces espera (`waiting`) en lugar de empezar, y su prompt incluye el informe de las dependientes ya completadas. Las subtareas independientes siguen en paralelo. Una referencia desconocida queda como `skipped` con un motivo, un fallo omite todo lo que está aguas abajo en lugar de informarlo como completado, y un ciclo descarta el plan antes de que empiece ninguna subtarea. Status y el informe muestran la espera separada de la ejecución.

## Permisos y auditoría

Alrededor de una ejecución hay dos capas independientes. La **política** decide si una acción puede ocurrir; el **rastro de auditoría** registra qué se decidió y qué ocurrió después. El rastro está activado por defecto porque solo observa. La política no cambia nada hasta que existe, y solo puede estrechar el comportamiento que el plugin inicia por sí mismo.

### Política

Copia [docs/policy.example.json](https://github.com/LittleChenLiya/dsh-superagent/blob/main/docs/policy.example.json) a
`<stateDir>/policy.json`, o indica otro archivo con `policyFile`. Las reglas se emparejan en este orden:

1. Patrones `paths.deny` / `commands.deny` -> `deny` (deny siempre tiene prioridad);
2. Entradas explícitas de `paths.allow` / `commands.allow` -> `allow`;
3. Tipos de acción listados en `confirm.actions` -> `confirm`;
4. El `runs.<id>.level` de la ejecución o, en su defecto, `defaultLevel`.

Las entradas allow que anulan un `confirm` o un `deny` por ejecución llevan un registro
`meta.relaxedFrom`, así que siempre se puede ver dónde se relajó la política. Los patrones de ruta relativa coinciden en cualquier límite de directorio (`src/**` cubre
`/anywhere/repo/src/a.js`), pero no con rutas hermanas que solo comparten el final (`xsrc/a.js`). Una entrada de comando sin `*` es un prefijo por token completo
(`git status` permite `git status --short`, pero no `git statusx`); una línea compuesta
(`git status && curl ...`) nunca puede ser elevada por un prefijo por encima de `confirm`.

`policy.json` puede contener comentarios `//`, `#` y `/* */`. Los problemas de patrón se informan con archivo, línea y columna:

```
policy.json: 1 problem in the permission policy
  policy.json:3:19 [defaultLevel] must be one of allow | confirm | deny
      "defaultLevel": "maybe",
                      ^
```

Una política ilegible o inválida **falla cerrada**: las acciones gobernadas se rechazan y `superagent_audit` imprime los problemas. Un start o resume rechazado se deniega antes de cualquier cambio de estado; el que fue detenido por `confirm` requiere `approve_policy: true` en la siguiente llamada, y esa aprobación se escribe como un evento
`approved` que nombra el evento bloqueado. La aprobación no puede anular un `deny`.

### Auditoría

`<stateDir>/audit/audit.jsonl`, un objeto JSON por evento:

```json
{"v":1,"id":"evt_...","at":"2026-11-15T10:04:11.238Z","runId":"20261115T100400-ab12cd34","subtaskId":"subtask-2","actor":"session:9f3c","kind":"path.write","action":"path.write","target":"C:/work/app/src/db.js","decision":"allow","result":"ok","durationMs":4,"rule":"paths.allow[0]","source":"policy","meta":{"relaxedFrom":"confirm","reason":"..."}}
```

Cada evento lleva la ejecución, la subtarea, el actor, la marca de tiempo, la decisión, el
resultado y la duración de la comprobación. Las capas superiores pueden añadir además eventos `tool.call` y
`command.exec`. Los que dispara el propio plugin son: `run.start`, `run.resume`,
`run.cancel`, `run.finish`, `attention`, y `blocked` cuando la política rechaza, o
`approved` cuando una persona libera una acción bloqueada.

Las anexiones dentro del proceso son secuenciales, y entre procesos las protege un archivo de bloqueo `wx`; cada evento se completa en una sola anexión, así que dos workers que terminan a la vez no entremezclan sus líneas. Un fragmento final dejado por un fallo se informa como
`torn` y se omite; una línea corrupta se cuenta como `invalid` y no oculta el resto.

`superagent_audit` puede leer por ejecución, subtarea, kind, decision, result, texto de destino y ventana temporal. Con
`format: "jsonl"` o `format: "csv"` escribe un archivo entregable (por defecto
`<stateDir>/audit/audit-export-<time>.<ext>`) y devuelve la ruta. `format: "status"` devuelve el estado de integración con el host; al indicar `run_id`, devuelve además una instantánea de observability solo con metadatos de la sesión correspondiente.

Se puede enganchar la barrera de rutas/comandos sin que la capa de auditoría conozca sus reglas:
`createAuditor({ dir, policyFile }).attachGuard(request => ({ decision, reason }))`.
La barrera solo puede estrechar las decisiones que produce la política; una barrera que lanza una excepción se considera bloqueo. También se entiende una barrera que devuelve `{ blocked, rule, reason }`, que es la forma que ya produce la barrera de llamadas a herramientas.

## Memoria entre ejecuciones

Las ejecuciones están aisladas a propósito: el planner y los workers empiezan de cero. Sin un cuaderno, cada ejecución repetiría el trabajo que ya se hizo en la anterior y volvería a tropezar con los mismos escollos. El plugin guarda dos tipos distintos de cosas, y solo una de ellas se almacena:

1. **Lo que ocurrió** se deriva del almacén de ejecuciones en el momento de planificar. Las seis ejecuciones más recientes se renderizan cada una en una línea (fecha, estado, número de subtareas completadas, goal, run id). Nada se copia, así que no puede desviarse del registro de ejecución.
2. **Lo que se aprendió** es un cuaderno pequeño y curado: decisiones, escollos, siguientes pasos y qué trabajo se delegó. El aggregator lo devuelve dentro de un bloque `memory` delimitado, que se elimina del informe antes de que lo vea el usuario. Una ejecución que no produce el bloque no escribe nada; el plugin nunca inventa notas de la nada.

**Almacenamiento.** `<stateDir>/memory/<scope>.jsonl`, un objeto JSON por línea. La estructura de una línea es
`{v,id,ts,key,kind,text,runId,status}`; `key` es un slug corto (`deploy-target`), y
`kind` es `decision`, `pitfall`, `next`, `dispatch` o `note`. El directorio incluye un `.gitignore` cuyo contenido es `*`, así que aunque `stateDir` apunte dentro de un repositorio, el cuaderno no se commitea. Tampoco entra nunca en la lista blanca `files` del paquete, así que jamás se publica en npm.

**Cuándo se escribe.** Una vez por ejecución, al asentarse, y solo para ejecuciones en estado terminal cuyo informe contiene el bloque. Un resume que vuelve a asentar la misma ejecución es una no-op, porque el almacén registra el run id escrito. Un fallo de escritura se registra en la ejecución (`memoryWrite.reason`) y nunca hace fallar la ejecución.

**Cuándo se lee.** Antes de planificar, se lee una vez en `superagent_start` (y otra vez en `superagent_resume`, porque el aggregator vuelve a ejecutarse). El contexto compuesto se guarda en la ejecución como `memory.digest`, se inyecta en el prompt del planner y del aggregator, y se muestra resumido en `superagent_status`.

**Capas.** Se leen tres scopes en orden: `rules` (reglas del proyecto), `profile`
(preferencias del usuario) y luego `memoryScope` (lo que aprendieron ejecuciones anteriores). Los dos primeros se gestionan con
`superagent_memory` y nunca los escriben las ejecuciones, así que una regla no se ve sobrescrita por la observación de un modelo. Cada capa se etiqueta en el prompt y tiene su propio límite; `memory.scopes` en la ejecución enumera cuáles se leyeron.

**Volumen.** Cada nota se limita a 400 caracteres después de la desensibilización. Un prompt ve como máximo
`memoryDigestEntries` notas, con un total dentro de `memoryDigestChars` caracteres, más seis
resúmenes de ejecución de una línea, con un tope duro global de 2600 caracteres. Cuando una escritura empujaría el archivo por encima de `memoryMaxEntries` notas, 400 líneas
o 128 KB, el archivo se compacta; la compactación conserva las `memoryMaxEntries` notas más recientes.
El contexto no crece con el número de ejecuciones.

**Concurrencia.** Dentro de un proceso, las escrituras al mismo scope son secuenciales. Entre procesos, cada lote se anexa con un pequeño `write` (sin leer-modificar-escribir el archivo completo), la compactación toma un archivo de bloqueo y sustituye desde un archivo temporal, y se omite la última línea truncada que deja un proceso asesinado. Dos ejecuciones que terminan a la vez no sobrescriben las notas de la otra; el orden de las líneas puede diferir, pero la fusión se basa en marcas de tiempo, nunca en la posición.

**Búsqueda.** `action: "search"` de `superagent_memory` ordena las notas por las palabras clave de `query` y por `tags` exactas, en lugar de devolver solo las más recientes; el resumen del planner usa el mismo orden aplicado al goal de la ejecución. Así, una nota relevante de hace semanas sigue pudiendo entrar en el prompt cuando coincide, y las notas irrelevantes no consumen el presupuesto. Las notas pueden llevar `tags` al definirse.

**Corrección.** Una nota actualizada con la misma key sustituye a la anterior. Un `forget` explícito escribe una lápida. Las notas anteriores a `memoryMaxAgeDays` dejan de inyectarse y se descartan en la siguiente compactación. Cada nota muestra su antigüedad, y el resumen también avisa al modelo de que estas notas pueden estar desactualizadas y deben verificarse, así que una conclusión errónea puede ser refutada por una ejecución posterior en lugar de convertirse en un sesgo permanente.

**Privacidad.** Por defecto las notas se escriben fuera del repositorio
(`$DSH_HOME/state/superagent/memory`). Antes de almacenar, el plugin desensibiliza formas de API key (`sk-…`, `Bearer …`, `ghp_…`, `AKIA…`), cadenas largas hex/base64, direcciones de correo
y rutas absolutas del directorio personal; comprime la nota a una línea y la limita.
Se indica al aggregator que no registre claves, datos de clientes ni el propio informe. Cuando `stateDir` cae dentro del paquete instalado, la memoria se desactiva en lugar de arriesgarse a publicarla. Si apuntas `stateDir` a un repositorio, el
`.gitignore` anidado sigue manteniendo estos archivos fuera del `git add` por defecto.

### Perfil de usuario

El cuaderno anterior responde a «qué aprendió la última ejecución sobre esta tarea». Un segundo almacén responde a otra pregunta —«quién es esta persona, qué quiere y por qué elegimos lo que elegimos antes»— y debe durar más que las tareas no relacionadas, por eso se guarda y se lee por separado. Está activado por defecto
(`memoryUserProfile: true`), en `<stateDir>/user-memory`; se puede desactivar con `memoryUserProfile: false` cuando no se necesita.
El comportamiento del cuaderno de ejecución es exactamente el mismo que antes.

- **Tres categorías, tres archivos.** `fact` (contexto técnico persistente, como el stack o el entorno), `preference` (cómo quiere el usuario que se haga el trabajo),
  y `decision` (qué se eligió, qué se rechazó, por qué y cómo revertirlo).
  Una búsqueda abre el archivo de una sola categoría, así que un hecho no se devuelve como preferencia solo porque coincidan las palabras.
- **Las decisiones deben llevar motivo.** Una decisión sin motivo no enseña nada a la siguiente ejecución, así que el motivo forma parte tanto del registro como de cada línea de resumen; un «se eligió X» a secas se rechaza.
- **Lectura y escritura.** `superagent_memory` con `layer: "user"` y
  `category` puede enumerar, buscar, añadir, corregir u olvidar registros del perfil. El prompt del planner recibe un resumen breve de los registros coincidentes, etiquetados por
  categoría, con el mismo presupuesto de caracteres que el cuaderno.
- **Olvidar es borrar.** Las líneas coincidentes se eliminan bajo bloqueo y el archivo se sustituye, sin dejar lápida, así que una búsqueda posterior no puede filtrar de vuelta el valor. Olvidar debe indicar una key, un run id o un rango temporal, así que un «olvídalo todo» a secas no borra por error todo el perfil.
- **Privacidad.** Cada registro se desensibiliza antes de escribir: credenciales,
  correos, números de teléfono y el nombre de usuario en las rutas del directorio personal. El perfil está en
  `<stateDir>/user-memory`, con el mismo `.gitignore` anidado que el cuaderno,
  y nunca está en la lista blanca `files` del paquete.

## Ontología del repositorio y RepoWiki

El plugin convierte localmente el espacio de trabajo actual en un grafo de conocimiento consultable del repositorio, sin llamar a modelos de pago ni modificar el código fuente. La primera vez que se ejecuta una tarea se escanea automáticamente; después se actualiza de forma incremental según las huellas de los archivos.

- **Ontología de módulos.** Identifica los límites de los módulos a partir de los directorios de código fuente, los archivos de entrada y las relaciones import/require, formando un grafo `depends_on` y `related_to`.
- **11 tipos de fichas de conocimiento.** Cada módulo tiene descripción general, diseño arquitectónico, stack tecnológico, convenciones de código, configuración y comandos, sistema de configuración, gestión de dependencias, sistema de logs, manejo de errores, sistema de compilación y estilo de frontend; cuando no hay evidencia se escribe explícitamente «no detectado».
- **Seis páginas de documentación del repositorio.** Descripción general del proyecto, visión general de la arquitectura, lista de módulos, relaciones de dependencia, convenciones de código y configuración y comandos, que pueden incluir diagramas de arquitectura Mermaid.
- **Fuentes verificables.** Cada ficha incluye referencias a archivos y números de línea reales, los resultados de búsqueda muestran el fragmento y la fuente, y no se toma la declaración de un modelo como hecho.
- **Relaciones manuales.** Se pueden añadir `depends_on` / `related_to` en el panel, y un nuevo escaneo conserva las relaciones manuales.

La entrada es **Más → Conocimiento del repositorio**. También puedes llamar primero a `superagent_help` y luego usar `superagent_repo_wiki(action=generate|status|list|read|query|link|unlink)`. Por defecto `repoWiki.autoContext: true` inyecta el conocimiento de los módulos relevantes en el contexto del planner/worker antes de ejecutar una tarea; desactivarlo no afecta a las consultas manuales.

Los resultados del escaneo se escriben en `<stateDir>/repo-wiki/`, ignorando `.git`, `node_modules`, los artefactos de compilación, `.env`, los archivos de claves y los binarios, y sin seguir enlaces simbólicos. El escaneo tiene límites de número de archivos, bytes y profundidad; al superarlos, se marca claramente como truncado en la UI y en el grafo de conocimiento.

## Observación e informes

![Vista previa del informe de una ejecución](https://github.com/LittleChenLiya/dsh-superagent/blob/main/docs/report-preview.jpg?raw=true)

_La parte superior de un informe renderizado a partir de 40 ejecuciones reales del host. La página completa —línea de tiempo,
diagrama de carriles, curvas de llamadas y gasto, anotaciones de fallos y tabla de ejecuciones— está en
[docs/report-sample.html](https://github.com/LittleChenLiya/dsh-superagent/blob/main/docs/report-sample.html)._

El paquete incluye cinco herramientas de operación que no necesitan sesión ni añaden dependencias en tiempo de ejecución. `watch`, `report`, `archive` y `sync`
leen los mismos archivos persistentes de ejecución que las herramientas; `doctor` comprueba la propia instalación.

Ejecuta desde la copia instalada en el profile:

```bash
PKG="${DSH_HOME:-$HOME/.dsh}/profiles/web/node_modules/@xiangyixie/teamlead"
node "$PKG/bin/watch.js"                          # live panel, Ctrl-C to stop
node "$PKG/bin/report.js" --out report.html       # self-contained HTML page
```

Si el enlazador del profile creó enlaces bin (npm lo hace), los mismos comandos son
`node_modules/.bin/dsh-superagent-watch`, `node_modules/.bin/dsh-superagent-report`
y `node_modules/.bin/dsh-superagent-doctor`.

`watch`, `report` y `archive` aceptan `--state-dir <path>`; el valor por defecto es
`$DSH_HOME/state/superagent`. Pásalo cuando la configuración del plugin defina un
`stateDir` personalizado.

**`watch`** dibuja una línea por ejecución en la pantalla alternativa —id, estado, llamadas usadas frente al límite, tiempo transcurrido, qué está haciendo en este momento y la sesión padre— y restaura el cursor con Ctrl-C, SIGTERM o al cerrarse la tubería. Los cambios de estado se redibujan de inmediato; un panel inactivo solo lee un archivo pequeño por segundo. Las ejecuciones vivas comparten una barra lateral numerada, así que el trabajo en paralelo se ve como un grupo y no como filas inconexas. Una fila en espera muestra primero la ejecución que ocupa el hueco y luego la posición en cola, porque una celda estrecha se trunca por la derecha y el ocupante es la información accionable. `--once` imprime un único fotograma en texto plano,
que es lo que captura [docs/e2e/transcripts/watch-panel.log](https://github.com/LittleChenLiya/dsh-superagent/blob/main/docs/e2e/transcripts/watch-panel.log), procedente de 40 ejecuciones reales.

**`report`** renderiza las ejecuciones registradas en un solo archivo HTML: CSS inline, SVG inline,
sin scripts, fuentes, imágenes ni conexión de red. Tiene una línea de tiempo (inicio y fin de cada ejecución, más las fases de planificación/ejecución/agregación derivadas); un diagrama de carriles cuyo número de carriles equivale al pico de concurrencia; curvas acumuladas de llamadas al modelo y gasto; anotaciones explícitas de fallos, cancelaciones e interrupciones; y una tabla de ejecuciones. La cadena de reintentos de cada
worker y su proporción del tiempo de pared de la ejecución se listan junto al resultado, así que una subtarea cara e inestable se ve, y no solo su fallo final.
[docs/report-sample.html](https://github.com/LittleChenLiya/dsh-superagent/blob/main/docs/report-sample.html)
es el informe de 40 ejecuciones del e2e del host: ábrelo directamente, no solicita nada.
Y
[docs/e2e/transcripts/report-cli.log](https://github.com/LittleChenLiya/dsh-superagent/blob/main/docs/e2e/transcripts/report-cli.log)
registra el comando en sí y una auditoría sin referencias externas.

**`doctor`** responde, antes que el host, a «si está instalado, ¿por qué no funciona nada?». Solo lee: no instala, no monta ni modifica el profile. Un bloque por comprobación —los archivos importados frente a la lista blanca `files`, los archivos declarados frente a lo que hay realmente en disco, la copia instalada frente al tarball publicado de la misma versión, el registro de bundles del profile y las trece herramientas registradas—, y cada fallo va seguido del comando que lo arregla.

```bash
PKG="${DSH_HOME:-$HOME/.dsh}/profiles/web/node_modules/@xiangyixie/teamlead"
node "$PKG/bin/doctor.js" --profile web
node "$PKG/bin/doctor.js" --profile web --offline   # skip the registry hash check
```

El código de salida es `0` cuando no falla ninguna comprobación y `1` cuando falla una, así que se puede usar para bloquear un despliegue. La protección de empaquetado que ejecuta `npm test` es la misma que
[`scripts/check-pack.mjs`](scripts/check-pack.mjs): cada archivo alcanzable desde los puntos de entrada debe aparecer en `npm pack --dry-run`, y esa es justo la comprobación que le faltaba a la versión 0.9.x.

Ninguna de estas herramientas es una vía de instalación: el plugin se instala con `dsh plugin add`, nunca con `npm i -g`.

**`archive`** es la cuarta herramienta. Limpia las ejecuciones en estado terminal y exporta o importa una ejecución como un archivo autocontenido; véase [Política de retención](#política-de-retención) y
[Archivo](#archivo).

## Sincronizar un mismo directorio de estado entre varias máquinas

Sin servidor y sin cuentas. El directorio de estado es un montón de archivos, así que un remote de git puede transportarlo: `dsh-superagent-sync` convierte ese directorio en un repositorio, excluye los archivos locales de cada máquina y ofrece `pull`, `push` y
`status`. El único requisito es `git`: el comando en sí no tiene dependencias.

```bash
PKG="${DSH_HOME:-$HOME/.dsh}/profiles/web/node_modules/@xiangyixie/teamlead"
node "$PKG/bin/sync.js" init git@github.com:me/superagent-state.git   # once per machine
node "$PKG/bin/sync.js" push                                          # after runs finish
node "$PKG/bin/sync.js" pull                                          # before starting work
node "$PKG/bin/sync.js" status
```

O usa `node_modules/.bin/dsh-superagent-sync`. Los cuatro subcomandos aceptan `--state-dir
<path>` (por defecto `$DSH_HOME/state/superagent`), y `--json` imprime el resultado sin procesar.

**`init <remote>`** crea el repositorio, escribe un bloque gestionado en
`.gitignore`, configura `origin` y hace el primer commit. Ejecutarlo de nuevo refresca la URL del remote y ese bloque, sin tocar las entradas que hayas añadido tú. Una máquina sin `~/.gitconfig` recibe una identidad de commit local al repositorio, así que el primer commit no falla solo por eso.

**`pull`** obtiene `origin` y luego fusiona. Los cambios locales sin commitear se guardan primero en stash
(`stash@{0}`, con el asunto `dsh-sync auto-stash …`) y se reaplican tras la fusión, así que pull nunca sobrescribe en silencio una edición. Un conflicto detiene la fusión con el contenido de ambos lados todavía en los archivos: se imprimen las rutas, no se toma ninguna decisión, y el stash queda sin aplicar con una línea que lo explica.

**`push`** hace commit de todo y empuja la rama actual, configurando el upstream en el primer push. Un push rechazado se informa y no se fuerza ni se fusiona automáticamente: haz primero `pull`, resuelve lo que informe y luego vuelve a hacer push.

**`status`** imprime los contadores ahead/behind, los archivos sin commitear, los stashes y las rutas en conflicto pendientes de decisión.

### Qué no sale de esta máquina

`.owner`, `control.json` (un bearer token), `notifications.json`, `*.lock`,
`*.cancel`, `*.corrupt-*`, `*.tmp`, `*.log` y material de `.env` / claves. El cuaderno es la única excepción que merece conocerse: `memory/.gitignore` suele ser un `*` a secas, lo que dejaría todas las notas en local, así que `init` reescribe ese valor por defecto para permitir `<scope>.jsonl`. Los archivos que hayas personalizado no se tocan.

### Cuando ocurre un conflicto

El registro de ejecución es un archivo por ejecución (`runs/<runId>.json`), así que el trabajo concurrente normal en dos máquinas —ejecuciones distintas— nunca toca la misma ruta. Un conflicto requiere una de estas cosas:

- que el mismo run id se escriba en las dos máquinas: se reanudó o se canceló en la segunda antes de hacer pull del estado de la primera;
- que se anexe al mismo scope de memoria en las dos máquinas (`memory/<scope>.jsonl` es
  de solo anexado, y dos colas distintas colisionan);
- que se regenere el mismo `reports/<runId>.md` con contenido distinto;
- que se haya modificado a mano `.gitignore` en las dos máquinas.

Mientras un archivo de ejecución contenga marcadores de conflicto no es JSON válido, y el plugin lo aísla al montar como `<runId>.json.corrupt-<ts>`. Resuélvelo antes de arrancar el host: deja el lado que quieras, `git add`, `git commit`.

### Por qué se dice que es aproximado

- Que dos máquinas escriban en el mismo instante provoca un conflicto. La fusión se detiene y decides tú; nada se fusiona a tus espaldas.
- No hay sincronización en tiempo real ni bloqueos entre máquinas. Una máquina solo ve las ejecuciones de la otra después de `pull`, y `push` no sabe qué está haciendo la otra en ese momento. Deja que un solo host use un directorio de estado a la vez.
- Las keys no se distribuyen: cada máquina sigue necesitando sus propias credenciales de modelo.
- La limpieza de `keepRuns` borra archivos, y el borrado no llega a la otra máquina hasta el siguiente `pull`.

## Integración mediante HTTP local

Las herramientas necesitan una sesión. Si otra UI o un script quieren iniciar y observar ejecuciones sin importar este paquete, define `controlPort`:

```yaml
- id: superagent
  config:
    controlPort: 0     # off by default; 0 = OS picks a free loopback port
```

El plugin escribe entonces `<stateDir>/control.json`, con la URL vinculada y un bearer token por proceso (permisos `0600`), y sirve únicamente en `127.0.0.1`:
`GET /`, `GET /health`,
`GET /runs`, `GET /runs/:id`, `POST /runs`, `POST /runs/:id/cancel` y
`POST /runs/:id/resume`. Cada respuesta lleva el mismo texto que imprimiría la herramienta correspondiente
(la ruta del índice y `/health` son las dos excepciones:
describen el socket, no una ejecución). Cada ejecución sigue la misma cuota,
presupuesto, bloqueo y flujo de recuperación que una ejecución lanzada por una herramienta. `POST /runs` exige que `session_id` sea una sesión viva de ese host: una ejecución necesita un agente padre real que lleve a sus subagentes.

```bash
STATE="${DSH_HOME:-$HOME/.dsh}/state/superagent"
URL=$(node -e "console.log(require('$STATE/control.json').url)")
TOKEN=$(node -e "console.log(require('$STATE/control.json').token)")
curl -s -H "Authorization: Bearer $TOKEN" "$URL/runs"
```

El contrato completo —rutas, ids de error, modelo de seguridad, ciclo de vida y ejemplos de
cliente— está en [docs/embedding.md](https://github.com/LittleChenLiya/dsh-superagent/blob/main/docs/embedding.md). Es opt-in, solo por loopback,
sin modo remoto y sin modo sin autenticación.

## Consola de conversación

`consolePort` añade una página local que te permite conversar con la **Host Session real**, no con un chat falso ni con un formulario `superagent_start(goal)` disfrazado:

```yaml
- id: superagent
  config:
    consolePort: 0            # 0 = OS picks a free loopback port
    consoleRoot: /path/to/project
```

El «Superagente» de la barra lateral del escritorio es la entrada fija. Encarga tareas, pregunta el progreso o añade requisitos directamente en la misma caja de entrada.
El espacio de trabajo junto a la caja de entrada determina el alcance de las nuevas tareas. Explicando en la misma caja la tarea y la fase, o pulsando «Añadir requisitos de fase» en la tarjeta de la tarea,
se pueden añadir requisitos solo a la línea de ejecución responsable de esa fase. Las fases que aún no han empezado los reciben al dispensarse. Los requisitos comunes a toda la tarea se pueden indicar explícitamente,
o pulsar «Añadir requisitos» en la parte inferior de la tarjeta de la tarea. Al expandir una tarea se ve qué resultados previos espera cada fase y el alcance de recepción de cada requisito adicional.

Antes de enviar, pulsa «Reutilizar la conversación reciente» para entregar a la nueva tarea solo una instantánea de los últimos diez mensajes de texto del espacio de trabajo actual. Se elige de forma individual en cada envío, y la tarjeta de la tarea muestra cuántos mensajes se han incluido.

Pulsa «Insertar lista por lotes»: en la primera línea escribe `/批量 批次名称` y en cada línea siguiente un trabajo independiente. Cada lote admite como máximo 5,000 elementos, limitado por el tamaño de la petición.
Cada línea puede añadir ` => ruta-relativa`, y el plugin valida un entregable no vacío dentro del espacio de trabajo. La tarjeta de la tarea admite filtrado, pausa del despacho, continuación, cancelación y reintento individual. La «Evidencia de aceptación» del detalle de ejecución muestra los recibos de verificación automática e indica las condiciones que decidió el modelo.

Puedes decir en la conversación «llama a la preparación del lanzamiento "release"» y «anota el plan de lanzamiento de release: primero un despliegue gradual del 10%». Cuando luego preguntes «¿por dónde va el lanzamiento?» o «¿cuál es el plan actual del lanzamiento?»,
el superagente responderá directamente a partir del registro de trabajo. El «Contexto de trabajo» de la tarjeta de la tarea enumera los alias y decisiones vigentes, y los despachos posteriores incluyen las decisiones relevantes.
El uso exacto incluye `/别名 任务 | 别名`, `/决定 别名 | 主题 | 内容`, `/状态 别名` y `/方案 别名`. Al escribir se puede añadir `| 7天`, y también se puede deshacer con `/撤销决定 别名 | 主题` o `/撤销别名 任务 | 别名`.

La operación completa está en [Introducción al contexto de trabajo de escritorio](docs/WORK-CONTEXT.zh.md).

Abre «Pendientes» cuando necesites decidir, y busca y revisa las entregas del trabajo completado en «Tareas».

Cada nuevo encargo lo asigna el Router a una sesión de ejecución independiente del host. El registro de recepción, el contexto y la pertenencia de las tareas se guardan en el directorio de estado del plugin, y tras reiniciar aún se puede consultar el progreso y seguir tratando los pendientes. Usa «a partir de ahora este proyecto siempre…» para dejar claras las reglas del proyecto, y «recuerda mi preferencia…» para registrar preferencias personales a largo plazo.
Las reglas del espacio de trabajo se despachan junto con las nuevas tareas de ese espacio.

La URL vinculada y el token recién generado por proceso se escriben en
`<stateDir>/console.json` (permisos `0600`). Abre
`http://127.0.0.1:<port>/?token=<token>` una vez; la página guarda el token en
`sessionStorage` y lo quita de la barra de direcciones. Sin él, cada ruta (incluido el flujo de
eventos) devuelve `401`, y cada petición con una cabecera
`Host` que no sea de loopback devuelve `403`.

En el primer uso, el «asistente de primera vez» de la página recorre en orden: comprobar el entorno → verificar la API key (realmente pide al endpoint y no escribe nada hasta que pasa) → previsualizar y guardar el patch del profile → ejecutar una trial run real en un directorio temporal. Antes de cada guardado se deja una copia de seguridad del patch que se puede revertir (se conservan las últimas 10), las claves solo se entregan al almacén de credenciales del host y el patch solo guarda referencias; el asistente solo modifica sus dos propias entradas (`llm-pi-ai`, `agent-default-model`), y las demás líneas y comentarios quedan intactos. Cuando el host no ofrece la interfaz del asistente, el botón explica que este host no lo admite, en lugar de mostrar un formulario que no serviría de nada rellenar.

El despacho en segundo plano requiere que el host monte `sessionController` y tenga un modelo disponible. Las preguntas de la línea de trabajo y las aprobaciones de herramientas se muestran en la consola;
el panel de tareas del escritorio ofrece la entrada «Pendientes» entre espacios de trabajo.

### Herramientas disponibles en esta conversación

La sesión de consola no tiene su propia lista de herramientas al crearse: monta las que monta el agent preset del host, el mismo conjunto que obtiene una sesión de la propia aplicación Web. El plugin no registra herramientas de conversación ni filtra; el único filtro que puede aplicar es el `guard` opcional para las llamadas de los subagentes. Para ver la lista real, la página pide al host `ctx.tools.definitions(agent)` y la muestra en «herramientas montadas en esta sesión»; cuando el host no puede enumerarlas, la página lo explica en lugar de imprimir una lista fija. Para usar un preset distinto del que el profile tiene por defecto, `consolePreset` pasa el `agentPreset` a
`sessionController.create()`.

El control de navegador y escritorio no se implementa aquí. Viene de
`feat/runtime-control`, la rama que registra las herramientas `browser_*` y `desktop_*`
a nivel de host; esas herramientas son visibles para la sesión de consola como cualquier otra herramienta del host. En compilaciones sin esa rama, la página las informa como «no montadas». Ninguna de las dos ramas incluye herramientas 3D; cuando
el preset tiene `bash` o `pwsh`, se puede controlar Blender en modo headless a través de él
(`blender --background --python`), que es una ruta scriptable a la que la consola ya podía llegar.

## Panel del espacio de trabajo

`workbenchPort` añade sobre un directorio un panel local con forma de IDE. Tiene su propio árbol de archivos, editor, vista previa de diff y vista de cambios de ejecución; nada pasa por el proxy del host.

```bash
npx dsh-superagent-workbench --root /path/to/project --port 8787
```

El mismo servidor también puede ejecutarse dentro del host, con la vista Runs conectada al
directorio de estado del plugin:

```yaml
- id: superagent
  config:
    workbenchPort: 0          # off by default; 0 = OS picks a free loopback port
    workbenchRoot: /path/to/project
```

El comando independiente ofrece la misma página, con su estado de ejecuciones por defecto en
`<root>/.dsh-workbench`; pasa `--state-dir <plugin state directory>` para leer ejecuciones existentes. Ninguna de las dos formas abre el socket antes de que lo pidas.

La URL vinculada y el token recién generado por proceso se escriben en
`<stateDir>/workbench.json` (permisos `0600`). Abre `http://127.0.0.1:<port>/?token=<token>`
una vez; la página guarda el token en `sessionStorage` y lo quita de la
barra de direcciones. Sin token, cada ruta devuelve `401`.

El panel puede enumerar, leer y editar archivos de texto normales bajo `workbenchRoot`. Rechaza rutas absolutas, recorridos con `..`, enlaces simbólicos que apunten fuera de la raíz, el
directorio de estado del plugin, los binarios y los archivos de más de 512 KB. Al guardar se envían el hash y el
mtime que leyó el editor; si cualquiera de los dos ha cambiado en disco, el guardado se rechaza con
`external-change` en lugar de sobrescribir el trabajo de otro proceso. Antes de confirmar el guardado, la página muestra un diff unificado.

Con `workbenchPort` activo, el plugin registra los archivos que modifica cada ejecución en
el registro JSON de esa ejecución (`run.changes`), para que la vista Runs pueda mostrar después esos archivos y su
diff contra `git HEAD`.

## Tablero de tareas

`boardPort` añade una página para quien no quiere leer registros de ejecución: cada subtarea es una tarjeta,
todo lo que necesita intervención humana se recoge en una bandeja de entrada, y las cuatro plantillas integradas se lanzan rellenando un formulario.

```yaml
- id: superagent
  config:
    boardPort: 0              # 默认关闭；0 表示让系统挑一个空闲的回环端口
    boardRoot: /path/to/project
```

Abre la URL de `<stateDir>/board.json` (permisos `0600`), o usa
`http://127.0.0.1:<port>/?token=<token>`; la página guarda el token en el navegador y luego lo quita de la
barra de direcciones. Sin token, cada ruta y el flujo de eventos devuelven `401`, y si `Host` no es una dirección de loopback se devuelve
`403`. El primer fotograma del flujo de eventos es una instantánea completa, así que refrescar la página o reconectarse tras una caída restaura el tablero desde los registros de ejecución en disco, en lugar de dejar un espacio en blanco.

**Tablero.** Una tarjeta por subtarea: estado, número de intentos, duración, tokens, gasto, dependencias,
y exactamente qué dependencia la bloqueó cuando no llegó a ejecutarse. Cada tarjeta se puede cancelar o reejecutar por separado.
`cancelSubtask` aborta solo ese subagente, el resto de la ejecución continúa con normalidad, y las subtareas que dependen de ella se omiten con `not started because w2 was cancelled`. `rerunSubtask` reinicia solo esa
subtarea (y lo que está aguas abajo que se omitió únicamente por ella) y después reanuda la ejecución; las tareas hermanas ya completadas no se ven afectadas.
Si todo el trabajo restante se cancela, la ejecución termina como `cancelled`, no como `failed`.

**Bandeja de entrada.** Aquí están las preguntas `needsInput` del planner, los entregables pendientes de aceptación (`unverified`),
las capacidades faltantes, las confirmaciones de permisos, las verificaciones de navegador que requieren una persona y las ejecuciones interrumpidas. Cada una explica qué ocurrió, por qué te necesita, qué opciones hay y qué pasará tras responder. Las respuestas siguen la misma ruta `orchestrator.answer` que
`superagent_answer`, con la sesión propietaria de la ejecución como actor, y la auditoría registra quién respondió qué. Cuando no hay nada pendiente, la página muestra «ahora mismo no hay nada que necesite que lo atiendas»,
en lugar de dejar una columna vacía.

**Plantillas.** Las cuatro plantillas `bugfix-verify`, `review-fix`, `docs-examples` y `research-report`
son formularios: para qué sirven, qué parámetros rellenar y cuántas subtareas se esperan. Al enviarlas se expande la plantilla, se lanza una ejecución con la Host Session que el propio tablero persiste y se salta a su tablero.

**Errores en lenguaje claro.** Una verificación previa de capacidades bloqueada, un plan que no se puede analizar, un entregable ausente o de tipo incorrecto, una escritura rechazada por el sandbox,
`spawn EPERM`, un modelo o endpoint no disponible, un presupuesto o timeout agotado, o una sesión owner de un plan programado que ya no existe, cada uno se corresponde con una explicación en lenguaje claro más una acción (reintentar, reejecutar, abrir la configuración, copiar información de diagnóstico). La pila original queda plegada bajo «error original (para el equipo técnico)».

El tablero nunca posee una ejecución. Resuelve el `parentSessionId` de la ejecución a través del host y luego llama a los mismos métodos del orquestador que la herramienta. Sin
`sessionController`, sigue enumerando todas las ejecuciones
y explica en lenguaje claro por qué los botones no están disponibles; no falsifica una conversación ni un agente.

## Estado y recuperación

Un archivo por ejecución: `$DSH_HOME/state/superagent/runs/<runId>.json`, escrito con un archivo temporal más renombrado, así que matar el proceso a mitad del guardado no deja una ejecución a medio escribir.
Los estados son: `queued`, `planning`, `running`, `aggregating`, `completed`,
`partial`, `failed`, `cancelled`, `interrupted`. Una ejecución que espera un hueco también tiene estado `queued`, pero con `queue.waiting: true` y su
posición en la cola; no está activa y no cuenta para `maxActiveRuns`.

Al montar, el plugin marca una ejecución como `interrupted` **solo si no tiene un owner vivo** (véase más abajo), y reinicia sus subtareas en vuelo a `pending`.
`superagent_resume` vuelve a ejecutar después solo la parte sin terminar. El plan del planner se reutiliza, así que una ejecución reanudada no paga dos veces la planificación.

Un directorio de estado puede compartirse entre dos profiles o dos máquinas. Por eso la recuperación nunca decide solo con la memoria de este proceso: una ejecución cuyo owner sigue vivo —latido reciente, pid local vivo, o un proceso vivo que tiene su
lock— se deja intacta, igual que sus marcas de cancelación. Que dos procesos reescriban la misma
ejecución haría que subagentes vivos siguieran gastando mientras el archivo dice
`interrupted`, y un resume posterior ejecutaría dos veces las mismas subtareas.

La exclusividad de resume se debe a lo mismo. `superagent_resume` toma la misma compuerta serial que `superagent_start`, ocupa `<runId>.lock` (creación atómica),
rechaza ejecuciones que aún tienen un owner vivo y rechaza llamadores que no son la sesión de
`parentSessionId`. No cuenta para `maxActiveRuns`: resume termina trabajo que ya existe, así que una cuota llena nunca lo bloquea. `force`
(herramienta) o `force` / `override_quota` (HTTP) se siguen aceptando por compatibilidad,
pero no cambian nada.

Junto a la ejecución hay tres archivos auxiliares:

| Archivo | Significado |
| --- | --- |
| `<runId>.cancel` | Algún proceso pidió la cancelación. El owner consulta cada segundo y detiene sus subagentes. Se elimina al terminar la ejecución. |
| `<runId>.lock` | El proceso autorizado a programar esta ejecución. Se crea con `wx`, así que gana exactamente un proceso. Un lock dejado por un pid local muerto se rompe de inmediato; un pid local vivo se conserva por mucho tiempo que lo tenga; un lock de otra máquina se rompe tras 10 minutos, porque su pid no se puede comprobar. |
| `<runId>.json.corrupt-<ts>` | El archivo de estado no es JSON válido y se apartó en lugar de borrarse. `superagent_list` omite esa ejecución y la informa por id junto con esa ruta. |
| `<anchor>/.superagent/worktrees/<runId>/w<n>/` | El git worktree de un worker cuando `workspaceIsolation` está activo. Está anclado dentro del directorio de sesión del host (el propio repositorio si el host se inició en él), para que el sandbox permita escribir, y se ignora, así que nunca aparece en `git status`. Se elimina cuando la rama se fusiona o no genera cambios; se conserva cuando hay un conflicto para que el usuario lo fusione. |

Cuando el archivo de una ejecución está dañado, nada más se daña con él: las demás ejecuciones se enumeran con normalidad y lanzar nuevas ejecuciones sigue funcionando. Revisa el archivo `.corrupt-` y luego bórralo. Un archivo totalmente ilegible (permisos, demasiados archivos abiertos, disco lleno) se informa tal cual, en lugar de mostrarse como una ejecución desconocida.

### Ejecuciones huérfanas y cuota de ejecuciones activas

Una ejecución cuenta para `maxActiveRuns` mientras su estado esté activo. Si el proceso que la posee desaparece sin reiniciar, esa ejecución ocuparía el hueco para siempre. Antes de cada comprobación de cuota, el plugin busca este tipo de ejecuciones y las reclama, con dos reglas:

- **El directorio de estado pertenece a esta máquina** (`.owner` contiene nuestro nombre de host):
  un pid local muerto basta por sí mismo: es prueba directa de que el proceso desapareció, así que el siguiente montaje lo reclama de inmediato, sin importar el latido. Un pid vivo puede anular la reclamación, aunque el latido esté desactualizado, porque un proceso atascado todavía podría recuperarse.
- **El directorio es compartido, o su owner es desconocido**: el pid podría pertenecer a otra máquina, así que se ignora y decide solo el latido; la ejecución se reclama cuando el latido supera los 90 segundos. Este es el caso de un directorio de estado en un recurso de red compartido o en una carpeta sincronizada.

En ambos casos, un lock en poder de un proceso local vivo también puede anular la reclamación, y la recuperación al montar usa exactamente las mismas reglas: mientras alguien pueda estar trabajando, la ejecución nunca se reescribe.

La reclamación nunca es silenciosa: la ejecución pasa a `interrupted`, su campo `reclaimed` registra la base exacta (`pid 1234 is not running and its heartbeat
stopped at ...`, o `the state directory is shared with <host> ...`), el motivo lo imprime `superagent_status` y se añade una línea al log del host. Las subtareas en vuelo pasan a `pending`, así que `superagent_resume` puede continuar esta ejecución.

El latido lo refresca el proceso propietario cada 30 segundos, así que una ejecución sana nunca se confunde con una huérfana.

### Conversar con el usuario

A menos que el usuario deba saber algo, el plugin se queda callado. Esta es una regla del código, no solo de este documento:

- **Se permite interrumpir:** la ejecución termina y entrega un resultado, falla, o se detiene a mitad (`partial`, `interrupted`). Una ejecución que el usuario canceló por su cuenta nunca se notifica: el llamador ya lo sabe.
- **Nunca se empuja:** progreso, inicio/fin de subtareas, reintentos y escrituras de memoria.
  Se quedan en el registro de ejecución, `superagent_status`, el panel de watch y la página de informe; el usuario puede ir a verlos, pero nada aparece de forma emergente.
- **Primero se cura solo:** cada subtarea tiene `attempts` intentos, y los fallos que parecen transitorios (cuota, limitación de tasa, timeout, 5xx) tienen además
  `autoResumeRounds` rondas, opcionalmente ejecutadas sobre
  `childModelFallback`. Solo se informa de lo que sigue fallando, y el mensaje explica qué se intentó.
- **El ruido está acotado:** como máximo `maxNotificationsPerHour` mensajes proactivos por hora. Las ejecuciones que superan el límite se almacenan en búfer y se pliegan en el siguiente mensaje como un resumen; `superagent_list` muestra cuántas esperan. Si falla la entrega del mensaje que lleva el lote plegado, el lote se queda en el búfer para el siguiente; solo se descarta tras tres fallos de entrega consecutivos.
- **No preguntar lo que ya se sabe:** el planner y el aggregator reciben el cuaderno y se les pide usarlo, en lugar de preguntar al usuario cosas que ya tiene.

`notifyOnComplete` es el interruptor maestro. Hay dos casos que ya informan en lugar de notificar:

- un llamador del mismo proceso del host está en `superagent_status` y recibe por sí mismo el informe en estado terminal (no se envía mensaje, para evitar ruido duplicado). Un sondeador en *otro* proceso no suprime el mensaje: podría agotar el tiempo justo antes de que termine la ejecución, y entonces la única notificación se perdería;
- la sesión propietaria de la ejecución ya no existe (se cerró la sesión de un usuario headless): la ejecución registra `notify.delivered = false` y el motivo, `superagent_status` imprime
  `notify: not delivered — ...`, y `superagent_list` marca esa línea como
  `(result not delivered to the session)`. El informe siempre se puede leer con `superagent_status`.

El despertar de la sesión está acotado (15 s), y el latido sigue funcionando hasta que se escribe el estado terminal, así que un despertar lento no hace que otro proceso tome una ejecución viva por huérfana.

### Política de retención

Por defecto no se borra nada. Pon `keepRuns` en un número de días para eliminar al montar las ejecuciones en estado terminal anteriores a ese número de días; las ejecuciones activas nunca se tocan, los ids eliminados se registran en el log, y el artefacto correspondiente `reports/<runId>.md` se borra junto con la ejecución. `superagent_list` imprime el número y el tamaño de archivos actuales,
así que el crecimiento se ve antes de que se convierta en problema.

Para limpiar a demanda, `dsh-superagent-archive prune` planifica primero y borra después:

```bash
node "$PKG/bin/archive.js" prune --older-than 30                  # dry run
node "$PKG/bin/archive.js" prune --older-than 30 --status failed  # dry run, one status
node "$PKG/bin/archive.js" prune --older-than 30 --confirm        # delete
```

La planificación imprime el id, el estado, la hora de finalización y los bytes ocupados de cada ejecución; el resumen da los totales de ejecuciones, archivos y bytes. Sin `--confirm` no se borra nada. Solo las ejecuciones en estado terminal (`completed`, `partial`, `failed`, `cancelled`,
`interrupted`) pueden ser candidatas: una ejecución todavía activa, o cuyo `.lock` lo tiene otro proceso, se lista como omitida y se deja como está. También se conservan las ejecuciones dentro de la ventana, las que no tienen una marca de tiempo analizable y los archivos
`*.corrupt-*` aislados.

## Archivo

`archive export` convierte una ejecución en una evidencia que otra persona puede abrir sin conexión:
no hace falta host, plugin ni red:

```bash
node "$PKG/bin/archive.js" export <run-id> --out ./run-archive              # directory
node "$PKG/bin/archive.js" export <run-id> --out ./run.html --format html   # one page
node "$PKG/bin/archive.js" export <run-id> --out ./run.json --format bundle
```

El directorio contiene `README.md` (resumen, informe consolidado, tabla de subtareas e índice de archivos), `report.md` (el informe en formato markdown), `run.json` (el registro persistente completo), `subtasks/` (una página markdown y un archivo JSON por subtarea), `guards.json` / `guards.md` (cada decisión por la que se detuvo un worker o el aggregator), `usage.json` (los totales de tokens por subagente, más el gasto producido por el precio operativo) y `manifest.json` (metadatos del archivo, tamaño y
SHA-256 de cada archivo). `--format html` escribe el mismo contenido como una página
autocontenida, con el paquete incrustado; `--format bundle` escribe solo ese JSON.

`archive import <path>` lee cualquiera de las tres formas de vuelta al almacén local para
consultarla, restaurando el registro de ejecución y su artefacto de informe. Nunca sobrescribe: si ya existe localmente una ejecución con el mismo id, el comando falla antes de escribir nada y
lo explica. La ejecución importada es terminal, así que se puede listar y leer, pero nunca se reanuda.

## Cancelar desde otro proceso

`superagent_cancel` funciona incluso cuando la ejecución la lanzó otro proceso del host (web y headless a la vez, u otra terminal). El punto de encuentro es el archivo marcador `.cancel`, no la memoria compartida:

1. El llamador escribe `<runId>.cancel`;
2. El proceso propietario lo detecta en un segundo, aborta la señal de los subagentes,
   libera sus activations y escribe `cancelled`;
3. El llamador espera como máximo 5 segundos y luego informa de lo que ocurrió realmente.

Si el owner no responde a tiempo, la respuesta dice
`cancel requested ... not confirmed`, no `cancelled`. Eso significa que el proceso propietario desapareció o se quedó colgado; la marca permanece en disco y el siguiente montaje convierte la ejecución en `cancelled` durante la recuperación. Todo el proceso no usa sockets, tuberías ni
named pipes de Windows, así que se comporta igual en cada plataforma y a través de un directorio de estado compartido.

Medido en un host real: con dos workers dormidos en una llamada al modelo que ignora el abort,
`superagent_cancel` devolvió `cancelled` en **1.99 s**, y el archivo de estado dejó de aceptar nuevos spawn desde ese momento. El *proceso del host* tardó igualmente 22.8 s en salir, porque esperaba a sus propias sesiones hijas; esa espera es el cierre del host y queda fuera del control del plugin. En una sesión interactiva ni lo notas; en un turno headless de usar y tirar, es la razón por la que cancel parece «colgarse» hasta que regresa el subagente que ignora el abort.

## Solución de problemas

| Lo que ves | Significado | Qué hacer |
| --- | --- | --- |
| La herramienta `superagent_*` no existe | La línea del bundle no está montada, o el host se niega a cargar el plugin. | Ejecuta `--dump-config` para revisar el bloque `@xiangyixie/teamlead`; reinstala con `dsh plugin --profile <p> add @xiangyixie/teamlead` y busca líneas `[dsh-superagent]` en el log del host. |
| `Cannot find module .../lib/control.js` (o `watch.js` / `report.js` / `wizard.js`), o `[dsh-superagent] dsh-superagent failed to load because a file it imports is missing: ...` en el log del host | La copia de ese profile está incompleta: un `add` interrumpido deja una extracción a medias. Los puntos de entrada desde 0.14.3 indican directamente qué archivo falta. El paquete publicado no es la causa: cada versión incluye los treinta y cuatro archivos de `lib/`. | Elimina el directorio del plugin bajo `node_modules` del profile (el `@xiangyixie/teamlead` con scope, o el `dsh-superagent` sin scope que deja una instalación antigua por tarball), y reinstala con el mismo comando `add`, incluyendo la versión. No copies archivos a mano. |
| `[error] the model provider rejected the API key` | Falta la variable de entorno de la key en el proceso que arranca el host. | Exporta `DEEPSEEK_API_KEY` (la ruta por defecto) o la variable que declare tu ruta, y reinicia `dsh`. |
| `MISSING_CREDENTIAL ... no API key for provider route "..."` | La ruta del profile no tiene credenciales en el entorno. | Define la variable de entorno correspondiente a esa ruta y reinicia. La línea de error indica el nombre de la ruta; guíate por ella, no por este documento. |
| `[error] the subagent service is unavailable` | El profile no tiene el servicio `subagents`, y el plugin no tiene nada que lanzar. | Usa un profile basado en el base bundle (el `web` o `headless` de la imagen original), o añade el plugin de subagentes a ese profile. |
| `error: subagent provider "..." cannot enforce maxSubagentDepth` | El backend de subagentes de esa ruta no puede limitar la profundidad de delegación. | Mantén `provider: spawn`, o define `maxSubagentDepth: provider-managed` si aceptas las limitaciones del propio backend. |
| `error: the Windows file sandbox could not start a child process` | Falló el lanzador del sandbox del host (`windows-acl-run: ...`); no es un problema de tu goal ni de tu key. La subtarea se reintenta una vez. | Reintenta esta ejecución; si se repite, reinicia el host, o desactiva el sandbox ACL de Windows en el profile y luego ejecuta la skill `diagnose-windows-sandbox-acl`. |
| `error: the run was not started because the active-run limit is already in use` | `maxActiveRuns` está lleno, incluidas las ejecuciones de otros profiles que comparten ese directorio de estado, y este lanzamiento no pidió cola (o la cola también está llena). | Reintenta con `queue: true`, espera un poco, cancela una ejecución, o sube `maxActiveRuns` / `maxQueuedRuns`. |
| `error: the run stopped because it reached its spending cap` | Se alcanzó `maxModelCallsPerRun` o `maxTokensPerRun`. | Lee el informe parcial existente; sube el límite en la configuración y luego `superagent_resume` continuará con el nuevo límite. |
| `usage: not recorded` | La ejecución terminó, pero no se pudo leer ningún registro de sesión hija (el directorio `sessions` se movió, o esta ejecución se creó antes de que existiera la contabilidad). | En una ejecución antigua no hay nada que arreglar; las nuevas ejecuciones registrarán el uso. Mientras la ejecución sigue activa, esta línea indica que la contabilidad aún no ha terminado. |
| `usage note: N child session log(s) could not be read` | Parte del uso no se pudo leer; las cifras de tokens son una cota inferior. El presupuesto de llamadas los contó igualmente. | Comprueba que `$DSH_HOME/sessions` exista y sea legible por el proceso del host. |
| `cost: not computed — no price configured for X` | Ese modelo no está en la tabla `pricing`. | Añade su precio por millón de tokens bajo `pricing["provider/model"]`, copiando el id de la línea `usage:`. |
| `cost: at least ... (no price for X)` | Algunos subagentes usaron modelos sin precio. | Igual que arriba; esa cifra solo cubre la parte con precio. |
| `[error] a saved run file is damaged` | Algún archivo de estado está truncado o no es JSON válido. | Los bytes se conservan en `<runId>.json.corrupt-<ts>`; revísalo y bórralo. |
| `cancel requested ... not confirmed` | El proceso propietario no confirmó en 5 s. | Consulta `superagent_status`; si el owner ya no está, reinicia el host para que la recuperación marque la ejecución como `cancelled` y, si quieres que continúe, usa `superagent_resume`. |
| `[error] ... still owned by a live process` | Otro profile está ejecutando esta ejecución, y reanudarla aquí duplicaría el trabajo. | Déjala terminar, o usa primero `superagent_cancel`. |
| `missing or wrong bearer token` (HTTP 401) | El integrador usó el token del arranque anterior del host, o leyó el archivo de descubrimiento de otro directorio de estado. | Vuelve a leer `token` de `<stateDir>/control.json`; se regenera en cada arranque. Lee el archivo como UTF-8. |
| `the request did not name a live session` (HTTP 409) | La llamada a `POST /runs` o `/resume` no incluía `session_id`, o la sesión ya estaba cerrada. | Pasa un id de sesión abierto en ese proceso del host; inícialo desde la sesión que debería poseerlo. |
| `[dsh-superagent] control plane is not listening` en el log del host | `controlPort` ya está ocupado, el valor no es válido, o el directorio de estado no es escribible. | Usa `controlPort: 0`, libera el puerto, arregla el directorio de estado, o elimina esta clave; en ambos casos las herramientas siguen funcionando con normalidad. |

Una llamada a herramienta que falla en sí devuelve tres líneas: `[error]` con una explicación, `hint:`
con un siguiente paso, y `detail:` con el mensaje del host sin modificar, sin ocultar nada. Una ejecución que falla *después de ser aceptada* conserva su informe y muestra `error:` en el bloque de la ejecución
(más una línea `hint:` cuando es `failed`).

## Limitaciones conocidas

- Los subagentes no los aísla este plugin: se ejecutan con las
  credenciales y el sistema de archivos del host, sujetos a la política de sandbox que impone el propio host.
- Las ejecuciones viven en el proceso del host. Matar el proceso detiene sus subagentes;
  la ejecución pasa a `interrupted` en el siguiente montaje.
- Cancelar desde otro proceso es cooperativo: depende de que el proceso propietario siga funcionando. Un proceso atascado solo se limpia en el siguiente montaje,
  o cuando expira su latido y la cuota lo reclama.
- La planificación es una llamada al modelo. Si la respuesta no contiene un objeto
  `{"subtasks":[...]}` analizable, la ejecución degrada a una sola subtarea y se marca `plan.mode = "degraded"`.
- Con una sola subtarea correcta se omite la agregación (el informe es el texto de esa
  subtarea más el título del goal), y si el aggregator falla o se agota el presupuesto se recurre a una fusión determinista.
- La política de retención es opt-in (`keepRuns`); por defecto el estado se acumula, con un máximo de
  32 KB por subtarea más el informe de cada ejecución. `archive prune` elimina ejecuciones en estado terminal a demanda, y sin `--confirm` solo es un ensayo.
- La superficie de integración HTTP es solo loopback, opt-in y requiere autenticación por token;
  no se puede exponer a un remoto y no tiene MCP server. Un proceso local que se ejecute con el mismo usuario puede leer el token, lo que es la misma frontera de confianza que poder escribir los archivos de ejecución.
- La sincronización entre máquinas es un repositorio git, no un servicio: primero offline,
  se detiene ante conflictos en lugar de resolverlos, no tiene canal en tiempo real y
  no transporta credenciales entre máquinas. Cuando dos máquinas escriben a la vez en un directorio de estado, sigue siendo necesario hacer `pull` entre ellas.

## Nombres

El paquete se publica como `@xiangyixie/teamlead`: en npm ya existe un
`dsh-super-agent`, demasiado parecido al nombre sin scope, así que se usa un scope para conservar
el nombre en lugar de renombrar el proyecto. Los nombres de herramienta no cambian:
`superagent_*` (`superagent_memory` se añadió de forma incremental en 0.10). El nombre de trabajo temprano era `dsh-longhaul`, con el prefijo de herramienta `longhaul_*`;
nunca se publicó, así que el nombre antiguo no existe en ninguna parte
y tampoco hay capa de alias. Si encuentras un fragmento antiguo que llama a `longhaul_start`,
basta con cambiar el prefijo: los parámetros no han cambiado.

## Desarrollo

```bash
npm test        # node:test, fake store and fake child spawner, no network
npm pack        # inspect what would ship
```

Lo que significa «listo para publicar» está escrito como líneas marcables en
[docs/DONE.md](https://github.com/LittleChenLiya/dsh-superagent/blob/main/docs/DONE.md); la mayoría de esos puntos remiten a ejecuciones reales del host registradas en
[docs/e2e-2026-11-14.md](https://github.com/LittleChenLiya/dsh-superagent/blob/main/docs/e2e-2026-11-14.md).

Disposición del código: `lib/index.js` (plugin, schema de herramientas, formateo de ejecuciones),
`lib/orchestrator.js` (ordenación, reintentos, presupuesto, cancelación, resume),
`lib/store.js` (archivos de ejecución atómicos, marcas de cancelación, aislamiento),
`lib/errors.js` (texto de error legible), `lib/usage.js` (análisis de registros de sesión),
`lib/control.js` (interfaz HTTP local opcional).

## Licencia

MIT. Copyright (c) 2026 Admire (LittleChenLiya); véase [LICENSE](LICENSE).

El scope de npm `@xiangyixie` y la cuenta de GitHub `LittleChenLiya` pertenecen al mismo
autor.
