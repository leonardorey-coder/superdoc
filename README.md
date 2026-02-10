# SuperDoc - Editor DOCX local y colaborativo

Proyecto simple con [SuperDoc](https://docs.superdoc.dev): subir un DOCX, editar en local o en modo colaborativo en tiempo real.

## Estructura

- **app/**: Cliente React (Vite) con `@superdoc-dev/react`.
- **server/**: Servidor de colaboración Fastify + `@superdoc-dev/superdoc-yjs-collaboration` (almacenamiento en memoria).

## Requisitos

- [Bun](https://bun.sh) (recomendado) o Node.js 18+

## Instalación

```bash
bun run install:all
```

O por carpeta:

```bash
cd app && bun install --ignore-scripts
cd ../server && bun install
```

(`--ignore-scripts` en app evita fallos con dependencias nativas como `canvas` si no tienes `pkg-config` instalado.)

Desde la raíz también necesitas las dependencias del monorepo:

```bash
bun install
```

## Uso

**Recomendado (una sola terminal):** desde la raíz del proyecto:

```bash
bun run dev
```

Abre http://localhost:5173. El servidor escucha en `ws://localhost:3050`.

**Por separado:**

```bash
# Terminal 1
cd server && bun run dev

# Terminal 2
cd app && bun run dev
```

Si el modo Colaborativo no conecta, verás un aviso con instrucciones y la opción de abrir el documento en modo local.

## Modos

- **Local**: Sube un `.docx`, edita y usa "Exportar DOCX" para descargar.
- **Colaborativo**: Sube un DOCX, pulsa "Conectar" (el archivo se sube al servidor). Copia el enlace y compártelo; quien abra el enlace verá el mismo documento y podrá editar en tiempo real.

## Variables de entorno

- **app**: `VITE_COLLAB_WS`: URL del WebSocket (por defecto `ws://localhost:3050`). `VITE_API_BASE`: API del servidor (en dev se usa proxy `/api`).
- **server**: `PORT`: Puerto del servidor (por defecto 3050).

## Despliegue en Vercel

Solo el **frontend** (carpeta `app`) se puede desplegar en Vercel. El servidor de colaboración (WebSockets) no corre en Vercel; hay que alojarlo aparte (Railway, Render, Fly.io, etc.).

1. En [Vercel](https://vercel.com), importa el repo y configura:
   - **Root Directory**: `app`
   - **Build Command**: `bun run build` (o `npm run build`)
   - **Output Directory**: `dist`
   - **Install Command**: `bun install --ignore-scripts` (o `npm install --ignore-scripts`)

2. Si quieres que el modo colaborativo funcione en producción, despliega el servidor (carpeta `server`) en Railway, Render o Fly.io y define en Vercel (Environment Variables):
   - `VITE_COLLAB_WS`: URL del WebSocket (ej. `wss://tu-proyecto.railway.app`)
   - `VITE_API_BASE`: URL base del API (ej. `https://tu-proyecto.railway.app`)

Sin esas variables, la app en Vercel sigue funcionando en modo **Local** (subir DOCX, editar, exportar).
