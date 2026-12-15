# Seguimiento personal en Rueda

[Abrir Seguimiento](https://rueda-inky.vercel.app/?seguimiento) · [Volver al screener](https://rueda-inky.vercel.app/)

Puedes investigar una empresa hoy y retomar tu tesis desde otro dispositivo
sin crear una cuenta. Rueda guarda una nota y un estado por acción en Turso.
El PIN protege **una sola lista**: no crea un perfil distinto por visitante.

## Guardar tu primera acción

1. Abre una ficha, por ejemplo [RIPLEY](https://rueda-inky.vercel.app/accion/RIPLEY).
2. En **Notas y tesis personal**, pulsa **Desbloquear notas** si aparece e introduce tu PIN.
3. Elige **En estudio** y anota qué quieres comprobar. Puedes usar Markdown, por ejemplo: `**Pendiente:** comparar la deuda neta con el último balance de la CMF.`
4. Pulsa **Guardar** y espera la confirmación. La vista previa no guarda cambios.
5. Abre **Seguimiento** y filtra por estado. Si no encuentras la acción, limpia los filtros y revisa **Solo elegibles**.

| Estado | Uso sugerido | Aparece en Seguimiento |
| --- | --- | --- |
| Sin revisar | Dejar fuera de la lista | No |
| En estudio | Hay información pendiente de revisar | Sí |
| Watchlist | Seguir el precio o esperar nuevos resultados | Sí |
| Descartada | Recordar por qué decidiste no seguir investigando | Sí |

Para sacar una acción de la lista, elige **Sin revisar** y guarda. La nota
se conserva si dejas el texto intacto. Para quitar también el texto, vacía
el editor antes de guardar. Las actualizaciones financieras no borran tus notas.
El estado es una decisión personal: no modifica el score ni el semáforo de datos.

## ¿Qué pasa si compartes el enlace?

| En la web de producción | Sin PIN | Con el PIN correcto |
| --- | --- | --- |
| Consultar precios, ratios, alertas y gráficos | Sí | Sí |
| Usar filtros y ordenar el screener | Sí | Sí |
| Ver la lista personal y las notas | No | Sí |
| Editar estados y tesis | No | Sí |
| Iniciar una actualización de datos | No | Sí |

El servidor omite las notas y devuelve **Sin revisar** para todas las
acciones cuando no se ha desbloqueado el acceso. Abrir el enlace directo
a una ficha o a Seguimiento no revela los estados reales.

El PIN queda en la sesión de la pestaña y se conserva al recargar. Si alguien
usa tu pestaña desbloqueada, podrá leer y modificar la lista. En un equipo
compartido, usa una ventana privada y cierra todas las ventanas privadas
al terminar. No hay bloqueo automático por inactividad.

## Sin cuenta no significa sin protección

Si solo tú conoces el PIN, puedes usar la misma lista en tu teléfono y
computador. Usa una clave larga, aleatoria y exclusiva, no un número corto.
Si la compartiste, cambia `RUEDA_ADMIN_PIN` en Vercel y vuelve a desplegar.
Cambiar el PIN no borra las notas.

Si cada visitante necesita una lista independiente **sin PIN ni cuenta**,
una alternativa sería guardarla solo en su navegador. No es el modo actual:
esas listas no se sincronizarían entre dispositivos y podrían perderse al
borrar los datos del sitio.

El PIN controla el acceso desde Rueda. No sustituye los permisos de la base
de datos. Mantén privados los tokens de Turso y revoca los que se hayan
expuesto. En local, sin `RUEDA_ADMIN_PIN`, la aplicación permite leer y
editar sin pedir clave. Consulta la [guía de despliegue](DEPLOY.md).
