# Guía para Isabel y Vicente

Todo lo que necesitan para llevar la web sin ayuda de nadie. La web es
**vichisa.com** y es privada: solo entran los invitados, con el enlace que
lleva su invitación o, si no les funciona, con un código que les llega por
correo.

Si algo falla o no les sale, escríbanos a **boda@vichisa.com** y lo arreglamos.

## 1. Entrar al panel

1. Entren en <https://vichisa.com/login>.
2. Escriban el correo que usaron para la boda (el que está en `ADMIN_EMAILS`).
3. Les llega un código de 6 dígitos por correo. Caduca en 10 minutos y solo se
   puede usar una vez.
4. Escriban el código y entran. Si no les llega, miren la carpeta de spam; si
   sigue sin llegar, pidan otro código (se puede pedir las veces que necesiten).

**El panel tiene tres secciones:** Confirmaciones (quién viene), Sincronización
(la lista de invitados) y los enlaces de utilidad.

## 2. Ver quién viene

En `/admin`, la sección **Confirmaciones** se lo dice todo:

- **Confirmaciones** y **Pendientes**: cuántos han respondido, cuántos sí y
  cuántos no.
- Cada invitado aparece en una fila de la lista con una **casilla para
  seleccionarlo** (solo para enviar correos), su estado (Sí / No / Pendiente), sus
  plazas, los nombres de los que vienen y, si lo han escrito, sus **alergias e
  intolerancias**. En cada fila tienen también **Editar** y **Eliminar** (punto 3,
  «Corregir, editar o quitar invitados desde el panel»).
- La lista vive en su propio recuadro con scroll: la página no se alarga aunque
  haya muchos invitados.
- **Buscar**: escriban un nombre, apellido o alergia y la lista se filtra al
  momento (sin tildes también funciona).
- **Filtros**: por estado (Sí / No / Pendiente), plazas, confirmados y
  alergias. **Limpiar** lo quita todo.
- **Descargar CSV** les baja la lista completa en una hoja de cálculo, con la
  columna de alergias incluida. Es lo que llevan al catering.

Los pendientes (quien aún no ha contestado) son los que necesitan un recordatorio.

### Enviar invitaciones, reenviarlas y recordatorios

Los botones de envío solo funcionan **cuando han seleccionado invitados**.
Marquen las casillas de las filas que quieran o usen **Seleccionar todos**: este
marca todos los invitados que se ven ahora en la lista (teniendo en cuenta la
búsqueda y los filtros), y vuelve a pulsarlo para desmarcarlos.

Con algo seleccionado se encienden los tres botones:

- **Enviar invitaciones**: manda un correo con la tarjeta de invitación en
  imagen grande, un saludo breve, el nombre de la invitación, un botón
  **Confirmar asistencia** y el enlace con el plazo para confirmar en la web; va
  dirigido a los invitados seleccionados que tienen correo y que aún no la han
  recibido.
  Es seguro de pulsar varias veces: no vuelve a escribir a quien ya la recibió.
  El botón lleva un **enlace de acceso**: quien lo pulse entra directamente en
  la web, sin escribir nada. Si el enlace no le funciona, en el mismo correo hay
  la alternativa de entrar con el correo electrónico y un código.
- **Enviar recordatorios**: manda un recordatorio de texto (sin la tarjeta en
  imagen) a los seleccionados que todavía no han contestado y tienen correo.
- **Reenviar invitaciones**: vuelve a mandar la invitación completa (con la
  tarjeta actual en imagen) a todos los seleccionados que tienen correo,
  **aunque ya la hayan recibido antes**. Sirve para mandar la tarjeta nueva a
  quien recibió la antigua o cuando un invitado les pide que se la manden otra
  vez. Da igual si ya contestaron Sí o No: si solo quieren reenviar a quien aún
  no ha contestado, pongan el filtro **Estado** en **Pendiente** y pulsen
  **Seleccionar todos** antes de **Reenviar invitaciones**.

Los tres piden confirmación antes de enviar: verán cuántas invitaciones (o
recordatorios) y a cuántas direcciones se mandarán, solo de su selección.
En reenvío la confirmación les avisa de que se manda aunque ya la hayan recibido
antes y el botón dice **Confirmar reenvío**. Para deseleccionar a mano,
desmarquen la casilla de cada fila. Un invitado sin correo no recibe nada: para
esos usen **Enlaces de invitación** (punto 7). Los recordatorios no se repiten
a la misma invitación hasta pasadas 24 horas.

## 3. Añadir un invitado

Para **dar de alta un grupo nuevo desde cero** siguen usando **una hoja de cálculo
de Google** que solo ustedes tienen: editen esa hoja y luego sincronicen (punto 4).
Para **corregir o quitar invitados que ya existen** también pueden hacerlo
directamente desde el panel, sin tocar la hoja (miren abajo, en «Corregir, editar
o quitar invitados desde el panel»).

En la hoja, cada persona es una fila y las personas que comparten invitación
comparten el mismo **ID**:

```
ID,Invitado,Correo,Plazas
3,María Núñez,mar@example.com,4
3,Pedro Núñez,,4
```

- **ID**: el número de la invitación. Las filas con el mismo ID son el mismo grupo.
- **Invitado**: el nombre, como quieran que aparezca.
- **Correo**: el email para entrar. Si lo dejan vacío, esa persona no podrá
  entrar por correo (pero pueden darle un enlace, punto 7).
- **Plazas**: cuántas personas entran con esa invitación (4 en el ejemplo).

### Corregir, editar o quitar invitados desde el panel

No hace falta tocar la hoja para corregir datos de un grupo que ya existe.

**Editar** (botón en la propia fila de la lista, o en la página
`/admin/invitados`): se abre un formulario con los datos de esa invitación. Pueden
cambiar:

- **Nombre de la invitación y plazas**: las plazas no pueden bajar del número de
  personas que ya han confirmado que vienen.
- **Personas de la invitación**: el nombre de cada una, quién es **Principal**
  (la titular), quién entra nuevo (filas «Añadir persona») y quién sale (casilla
  **Quitar**).
  - Si renombran a alguien que ya había confirmado, su plaza confirmada pasa al
    nombre nuevo (y si el título del grupo era ese nombre, el título le acompaña).
  - Si quitan a alguien que ya había confirmado, también sale de los asistentes
    confirmados. Si la invitación había dicho que sí, tiene que quedar al menos
    una persona confirmada: si al final no viene nadie, cambien antes su
    respuesta a «No» en **Responder por un invitado** (punto 5).
  - Añadir a alguien aquí **no** lo marca como confirmado: solo añade su nombre
    para que pueda marcarlo en su formulario (o ustedes desde «Responder por un
    invitado»).
- **Correos de acceso**: añadir, cambiar o quitar correos. Cada correo solo puede
  pertenecer a un grupo (si está repetido o en otro grupo, la web les avisa y no
  guarda nada hasta que lo corrijan). Si cambian o quitan un correo, la
  dirección antigua **deja de dar acceso enseguida**. Un grupo puede quedarse sin
  correo: para entrar usará un enlace (punto 7).

Al pulsar **Guardar cambios** vuelven al formulario con el aviso «Cambios
guardados», y en la lista esa fila enseña la nota **«Editado a mano»**.

**Importante con la hoja:** en cuanto guardan un grupo desde el panel, ese grupo
pasa a depender del panel. Las sincronizaciones con Google (automáticas o con
**Sincronizar ahora**) ya **no** pisan sus datos ni sus correos. De ese grupo,
cámbienlo siempre desde el panel para no confundirse editando la hoja.

**Eliminar** (botón en la fila de la lista, o «Eliminar invitación» dentro de
Editar): primero sale un recuadro de confirmación. Nada se hace hasta que pulsen
**Confirmar eliminación** (con **Cancelar** vuelven sin tocar nada). Al confirmar:

- La invitación **desaparece** del listado del panel, de las estadísticas y del
  CSV, y no recibe invitaciones ni recordatorios por correo.
- Sus invitados pierden el acceso **en el acto**: ni por código al correo, ni con
  una sesión que ya tuvieran abierta, ni con sus enlaces de invitación.
- **No se borra su respuesta**: sus datos de asistencia y alergias se conservan
  guardados, y tampoco se elimina la fila de la base de datos (queda
  desactivada). La hoja tampoco puede reactivarla por su cuenta.

**Ver eliminados y reactivar:** cuando hay invitaciones eliminadas aparece el
enlace **Ver eliminados** debajo de la lista. Ahí ven quiénes están y pueden
pulsar **Reactivar** (también está dentro de **Editar** de esa invitación).
Reactivar la devuelve a la lista, a las estadísticas y al CSV, y devuelve el
acceso a sus invitados (su correo y sus enlaces vuelven a funcionar).

## 4. Sincronizar la hoja

En `/admin`, abajo del todo, botón **Sincronizar ahora**.

- Si la hoja ha cambiado, se lo dice: "Invitados sincronizados correctamente".
- Si no ha cambiado nada, avisa: "La hoja no ha cambiado". Es normal, se puede
  pulsar sin miedo.
- Si hay algún problema, se lo indica abajo: revisen las filas marcadas.

La sincronización también se hace sola cada 6 horas, pero después de tocar la
hoja pulsen el botón para no esperar.

**Importante:** lo que se borra de la hoja no se borra de la web, se **desactiva**.
La invitación deja de aparecer, pero sus respuestas se conservan por si
quieren volver a activarla. Los grupos que tengan la nota «Editado a mano» (porque
los editaron o los quitaron desde el panel) no se ven afectados por la
sincronización.

## 5. Cambiar una respuesta

Los invitados pueden cambiar su respuesta hasta el **15 de mayo de 2027**, y la
web les avisa por correo cada vez que cambian algo.

Si alguien les dice por teléfono o en persona que sí o que no, no hace falta que
toquen nada: respondan ustedes desde **Responder por un invitado** (enlace
arriba en el panel). Es la misma web, con las mismas validaciones, y se les
envía el aviso por correo igual que si lo hubieran hecho ellos.

Desde ahí también se rellena su **alergia o intolerancia**, que les llega a
ustedes por correo (a ellos no, para que no se lo lleve el móvil a la mesa).

## 6. Si un invitado no entra

Cada invitación lleva su propio **enlace de acceso**, en el correo de
invitación. Con ese enlace el invitado entra en la web directamente, sin escribir
nada: es la forma normal de entrar.

Si a alguien **no le funciona el enlace** (o no lo ha abierto), que entre en
<https://vichisa.com/login> y pulse **Enviar código**:

1. Escribe su correo y pulsa **Enviar código**.
2. Les llega un código nuevo por correo (se puede pedir varias veces).
3. El código anterior queda invalidado en cuanto se pide uno nuevo.
4. En la siguiente pantalla solo tiene que escribir el código de 6 dígitos; el
   correo ya está escrito, así que no vuelve a escribirlo.

Si el problema es que **ya no les llega ningún correo**, comprueben que la casilla
no esté llena de spam, y si sigue igual, escríbanos.

## 7. Enlaces de invitación

En **Enlaces de invitación** están los enlaces de acceso de cada invitación:

- Los que se enviaron **por correo** se marcan como «enviado por correo». Son los
  que lleva el botón del correo de invitación.
- Los que crearon **a mano** se marcan como «creado a mano».

Para los invitados que **no tienen correo** (o a quien prefieran no darle el
suyo):

1. Elijan la invitación y pulsen **Crear enlace**.
2. Les aparece el enlace **una sola vez**: cópienlo y envíaselo por el medio que
   quieran (WhatsApp, mensaje…).
3. Ese enlace abre su invitación directamente. Si se pierde o se filtra,creen
   uno nuevo y revoken el viejo con **Revocar**: el enlace deja de funcionar al
   instante y las sesiones que abrió también.

Cada reenvío de la invitación genera un enlace nuevo, así que el enlace del
correo anterior **sigue funcionando**. Si quieren cortar el acceso de alguien,
revoken su enlace aquí.

## 8. Cambiar el correo de Zelle

El correo de Zelle del apartado **Regalo** sale de `src/config.ts`, en la
constante `ZELLE`. Se cambia ahí y se publica con una _pull request_ como en el
punto 9. Un error de escritura mandaría el regalo a otra cuenta, así que los
tests comprueban que el valor tiene forma de correo y que aparece en la página
antes de fusionar nada. El titular que se enseña al invitado ("Titular: Vicente
Hoyos") está en `src/components/SinglePage.astro`, en la sección Regalo.

## 9. Publicar un cambio en la web

Los cambios de textos (nombres, horarios, direcciones, fotos) se hacen en
GitHub y se publican solos al fusionar el cambio:

1. Editan el archivo (`src/components/SinglePage.astro` tiene todas las
   secciones de la web, una detrás de otra).
2. Abren una rama, por ejemplo `mi-cambio`, y guardan el cambio.
3. Abren una _pull request_ y la revisan.
4. Al fusionarla, la web se actualiza sola en unos minutos.

Si es un cambio pequeño de texto, escríbanos y lo hacemos nosotros.

Para textos que no van en la web pero sí en un correo (por ejemplo, la
confirmación de asistencia), también escríbanos: se cambian en un archivo
aparte.

## 10. Checklist antes de la boda

- [ ] La hoja de invitados está al día y la sincronización no da errores.
- [ ] **Descargar CSV** y revisar la lista de confirmados y las alergias.
- [ ] Comprobar con un invitado real que entra y que su respuesta aparece en el
      panel.
- [ ] Revisar que el correo de Zelle está publicado en el apartado Regalo.
- [ ] Copia de seguridad de la base de datos: `npm run db:backup` (guarda el
      volcado en `backups/`, que no se sube al repositorio).
- [ ] Revisar los textos de cada sección una última vez.

## 11. Si algo falla

| Síntoma                                | Qué hacer                                                                                                                                                                                                                                                                                                                               |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No les llega el código                 | Pidan otro en `/login`. Si persiste, es probable que el correo esté en spam.                                                                                                                                                                                                                                                            |
| Un invitado no puede entrar            | Lo normal es que pulse el enlace del correo de invitación: así entra sin escribir nada. Si no le funciona, que use el código (`/login` → **Enviar código**). Comprueben en **Editar** (o en la hoja) que su correo es exactamente ese y que la invitación está activa (no eliminada). Si no tiene correo, usen un enlace de invitación. |
| Un enlace se ha filtrado               | En **Enlaces de invitación**, localicen el de esa invitación y pulsen **Revocar**: deja de funcionar al instante y cierra las sesiones que abrió.                                                                                                                                                                                       |
| La sincronización falla                | Revisen las filas que les marque el aviso (ID o nombre vacío, email inválido, plazas distintas entre filas del mismo grupo) y corrijan la hoja.                                                                                                                                                                                         |
| Un invitado no aparece                 | Miren **Ver eliminados** debajo de la lista: si está ahí, pulsen **Reactivar**. Si tiene «Editado a mano», revísenlo con **Editar** en vez de la hoja.                                                                                                                                                                                  |
| No les cuadra el número de confirmados | Comprueben que las **plazas** y las personas confirmadas de cada invitación son las correctas (en la hoja o con **Editar**).                                                                                                                                                                                                            |

Si nada de esto lo resuelve, escríbanos a **boda@vichisa.com** con lo que
vean en pantalla.
