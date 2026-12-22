# Sesiones de Claude

Panel de escritorio para Windows que muestra de un vistazo tus chats de Claude Code, con un gato que cambia según el estado de cada uno.

- **Te necesitan:** esperan una respuesta tuya o han fallado
- **Trabajando:** Claude sigue con la tarea
- **Terminadas:** han acabado y aún no las has abierto
- **En reposo:** las 6 más recientes sin actividad

## Uso

- Pulsa un chat para abrirlo en la app de Claude
- Arrastra el panel por la cabecera para ponerlo donde quieras, en cualquier monitor
- «Solo gatos» lo reduce a una tira que se despliega al pasar el ratón
- «–» lo minimiza a la barra de tareas
- El icono de la bandeja permite ocultarlo, iniciarlo con Windows o salir

## Instalación

Necesitas Windows y la app de escritorio de Claude.

Descarga el instalador de la [última versión](https://github.com/arocafull00/sesiones-escritorio/releases/latest) y ábrelo. No está firmado, así que Windows puede mostrar un aviso.

## Desarrollo

Con [Node.js](https://nodejs.org) instalado:

```powershell
git clone https://github.com/arocafull00/sesiones-escritorio.git
cd sesiones-escritorio
npm install
npm run dist
```

El instalador queda en `dist`. Para probarlo sin instalar, usa `npm start`.

## Privacidad

Solo lee en tu equipo los archivos de sesión de Claude y no envía nada a ningún servidor.

Esos archivos son internos de Claude y no están documentados: una actualización de la app puede cambiar su formato y hacer que el panel deje de funcionar. Este proyecto no es oficial ni está vinculado a Anthropic.

## Créditos

Tipografía [Poppins](https://github.com/itfoundry/Poppins), con licencia [SIL Open Font License 1.1](src/assets/poppins-LICENSE.txt).
