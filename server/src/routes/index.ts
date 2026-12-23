import { Router } from 'express';
import clientsRouter from './clients.routes';
import recordsRouter from './records.routes';
import servicesRouter from './services.routes';
import carsRouter from './cars.routes';
import authRouter from './auth.routes';
import accountingRouter from './accounting.routes';
import notesRouter from './notes.routes';
import wikiRouter from './wiki.routes';
import expensesRouter from './expenses.routes';
import stockRouter from './stock.routes';
import pushRouter from './push.routes';
import securityRouter from './security.routes';
import integrationsRouter from './integrations.routes';
import mailRouter from './mail.routes';
import siteLeadsRouter from './siteLeads.routes';
import bookingRouter from './booking.routes';
import contactsRouter from './contacts.routes';
import tasksRouter from './tasks.routes';
import instagramRouter from './instagram.routes';
import telephonyRouter from './telephony.routes';
import { authMiddleware } from '../middleware/auth.middleware';
import { hiddenInLiteMode } from '../utils/liteMode';

const router = Router();

router.use('/auth', authRouter);
router.use('/cars', carsRouter);
// Другие наши сайты — по общему ключу, без входа пользователя
router.use('/integrations', integrationsRouter);

router.use(authMiddleware);

router.use('/clients', clientsRouter);
router.use('/records', recordsRouter);
router.use('/services', servicesRouter);
router.use('/accounting', accountingRouter);
router.use('/notes', notesRouter);
// Облегчённый режим (после тревожной кнопки) — маршруты скрытых разделов отвечают 404
router.use('/wiki', hiddenInLiteMode, wikiRouter);
router.use('/expenses', expensesRouter);
router.use('/stock', stockRouter);
router.use('/push', pushRouter);
router.use('/security', securityRouter);
router.use('/mail', mailRouter);
router.use('/site-leads', siteLeadsRouter);
// Записи от ИИ-бота на согласование — клиентские данные, в облегчённом режиме раздела нет
router.use('/booking', hiddenInLiteMode, bookingRouter);
router.use('/contacts', contactsRouter);
router.use('/tasks', tasksRouter);
// Переписка в Instagram — клиентские данные, в облегчённом режиме раздела нет
router.use('/instagram', hiddenInLiteMode, instagramRouter);
// Звонки клиентов (виртуальная АТС) — в облегчённом режиме раздела нет
router.use('/telephony', hiddenInLiteMode, telephonyRouter);

export default router;
