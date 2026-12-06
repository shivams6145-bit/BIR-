import type { Response } from 'express';
import { getCurrentAppMode, type AppMode } from './envConfig.ts';

interface ClientStream {
  id: string;
  userId: string;
  role: string;
  mode: AppMode;
  res: Response;
}

const clients = new Map<string, ClientStream>();

export function registerSseClient(streamId: string, userId: string, role: string, res: Response, mode: AppMode = getCurrentAppMode()): void {
  clients.set(streamId, { id: streamId, userId, role, mode, res });
}

export function removeSseClient(streamId: string): void {
  clients.delete(streamId);
}

export function emitToUser(userId: string, event: string, payload: unknown): void {
  const activeMode = getCurrentAppMode();
  const data = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of clients.values()) {
    if (client.mode === activeMode && client.userId === userId) {
      try {
        client.res.write(data);
      } catch {
        clients.delete(client.id);
      }
    }
  }
}

export function emitToAdmins(event: string, payload: unknown): void {
  const activeMode = getCurrentAppMode();
  const data = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of clients.values()) {
    if (client.mode === activeMode && (client.role === 'admin' || client.role === 'super_admin')) {
      try {
        client.res.write(data);
      } catch {
        clients.delete(client.id);
      }
    }
  }
}

export function broadcastEvent(event: string, payload: unknown): void {
  const activeMode = getCurrentAppMode();
  const data = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of clients.values()) {
    if (client.mode === activeMode) {
      try {
        client.res.write(data);
      } catch {
        clients.delete(client.id);
      }
    }
  }
}
