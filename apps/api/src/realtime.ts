import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { verifyToken } from './auth.ts';

let io: Server | undefined;

/**
 * Socket.IO is only used to nudge clients ("booking 12 changed", "offers changed").
 * Clients always re-read state over HTTP, so a missed message is never fatal.
 */
export function initRealtime(server: HttpServer, corsOrigins: string[]) {
  io = new Server(server, { cors: corsOrigins.length ? { origin: corsOrigins } : undefined });
  io.use((socket, next) => {
    try {
      socket.data.user = verifyToken(String(socket.handshake.auth?.token ?? ''));
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });
  io.on('connection', (socket) => {
    const { role, id } = socket.data.user;
    if (role === 'admin') socket.join('admin');
    else socket.join(`${role}:${id}`);
    if (role === 'driver') socket.join('drivers');
  });
  return io;
}

export function emit(room: string, event: string, payload: unknown) {
  io?.to(room).emit(event, payload);
}
