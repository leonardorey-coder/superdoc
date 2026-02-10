import Fastify from 'fastify';
import websocketPlugin from '@fastify/websocket';
import multipart from '@fastify/multipart';
import cors from '@fastify/cors';
import { CollaborationBuilder } from '@superdoc-dev/superdoc-yjs-collaboration';

const fastify = Fastify({ logger: true });
fastify.register(websocketPlugin);
fastify.register(multipart, { limits: { fileSize: 50 * 1024 * 1024 } });
fastify.register(cors, { origin: true });

const fileStore = new Map();

const collaboration = new CollaborationBuilder()
  .withName('SuperDoc Collab')
  .withDebounce(2000)
  .onLoad(async () => null)
  .onAutoSave(async () => {})
  .build();

fastify.register(async (app) => {
  app.get('/doc/:documentId', { websocket: true }, (socket, request) => {
    collaboration.welcome(socket, request);
  });
});

fastify.post('/doc/:documentId/file', async (request, reply) => {
  const { documentId } = request.params;
  const data = await request.file();
  if (!data) return reply.code(400).send({ error: 'No file' });
  const buffer = await data.toBuffer();
  fileStore.set(documentId, { buffer, name: data.filename, mime: data.mimetype });
  return { ok: true, documentId };
});

function safeFilename(name) {
  if (!name || typeof name !== 'string') return 'document.docx';
  return name.replace(/[\r\n"]/g, '').replace(/[^\x20-\x7E]/g, '_') || 'document.docx';
}

fastify.get('/doc/:documentId/file', async (request, reply) => {
  const { documentId } = request.params;
  const entry = fileStore.get(documentId);
  if (!entry) return reply.code(404).send({ error: 'Not found' });
  const name = safeFilename(entry.name);
  return reply
    .header('Content-Type', entry.mime || 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
    .header('Content-Disposition', `attachment; filename="${name}"`)
    .send(entry.buffer);
});

fastify.get('/doc/:documentId/file/exists', async (request) => {
  const { documentId } = request.params;
  return { exists: fileStore.has(documentId) };
});

fastify.get('/health', (_request, reply) => {
  reply.send({ status: 'healthy' });
});

const port = Number(process.env.PORT) || 3050;
fastify.listen({ port, host: '0.0.0.0' }, (err) => {
  if (err) {
    fastify.log.error(err);
    process.exit(1);
  }
});
