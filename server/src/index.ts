import http from 'node:http';
import express from 'express';
import cors from 'cors';
import { Server as SocketServer } from 'socket.io';
import { config } from './config';
import { closePool } from './db/pool';
import { migrate } from './db/migrate';
import { verifyToken } from './auth/auth';
import { AlertService } from './modules/alerts/alert-service';
import { TurretService } from './modules/turrets/turret-service';
import { MapService } from './modules/map/map-service';
import { MarkerService } from './modules/map/marker-service';
import { VendingService } from './modules/vending/vending-service';
import { TimerService } from './modules/timers/timer-service';
import { RustSessionManager } from './rustplus/manager';
import { createTransport } from './rustplus/transport';
import { createApiRouter } from './http/routes';
import { TelegramBotFactory, TelegramNotifier } from './bot/telegram';
import { NullNotifier } from './notify';
import { closeQueues } from './queue/queue';

async function main(): Promise<void> {
  await migrate();

  const app = express();
  const origins = config.webOrigin === '*' ? true : config.webOrigin.split(',').map((s) => s.trim()).filter(Boolean);
  app.use(cors({ origin: origins, credentials: false }));
  app.use(express.json({ limit: '1mb' }));

  const server = http.createServer(app);
  const io = new SocketServer(server, {
    cors: { origin: origins },
    maxHttpBufferSize: 1e6,
  });
  io.use((socket, next) => {
    const token = socket.handshake.auth?.token;
    const payload = typeof token === 'string' ? verifyToken(token) : null;
    if (!payload) {
      next(new Error('unauthorized'));
      return;
    }
    next();
  });
  io.on('connection', (socket) => {
    for (const status of manager?.getStatuses() || []) socket.emit('sessionStatus', status);
  });
  const emit = (event: string, payload: unknown) => {
    io.emit(event, payload);
  };

  const alertService = new AlertService();
  const mapService = new MapService();
  const markerService = new MarkerService();
  const vendingService = new VendingService();
  const timerService = new TimerService();

  let manager: RustSessionManager | null = null;
  const turretService = new TurretService((serverId) => manager?.getSession(serverId) || null);

  manager = new RustSessionManager({
    factory: createTransport,
    alertService,
    mapService,
    vendingService,
    onStatus: (status) => emit('sessionStatus', status),
    onTeam: (serverId, members) => emit('teamUpdate', { serverId, members }),
    onMap: (serverId) => emit('mapUpdate', { serverId }),
    onVending: (serverId) => emit('vendingUpdate', { serverId }),
  });
  alertService.setOnAlert((alert) => emit('alert', alert));

  const botFactory = new TelegramBotFactory({
    turrets: turretService,
    onTurretAction: (action) => emit('turretAction', action),
  });
  const bot = botFactory.start();
  alertService.setNotifier(bot ? new TelegramNotifier(bot) : new NullNotifier());

  app.use(
    '/api',
    createApiRouter({
      alerts: alertService,
      turrets: turretService,
      map: mapService,
      markers: markerService,
      vending: vendingService,
      timers: timerService,
      manager,
      emit,
    }),
  );

  // В продакшене фронтенд (nginx) раздаёт статику сам; здесь только API.
  app.get('/', (_req, res) => {
    res.json({ name: 'Rust Clan Companion API', ok: true });
  });

  await new Promise<void>((resolve) => server.listen(config.port, '0.0.0.0', resolve));
  const managerRef = manager;
  await managerRef.start();
  console.log(`[api] слушаю порт ${config.port}, WebSocket готов, серверов в работе: ${managerRef.getStatuses().length}`);

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[api] остановка (${signal})…`);
    try {
      await managerRef.stop();
      if (bot) await bot.stop().catch(() => undefined);
      io.close();
      server.close();
      await closeQueues();
      await closePool();
    } finally {
      process.exit(0);
    }
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((error) => {
  console.error('[api] не удалось запуститься:', error);
  process.exit(1);
});
