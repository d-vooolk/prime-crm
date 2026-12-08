import { Router } from 'express';
import { bookingController } from '../controllers/booking.controller';
import { requireRole } from '../middleware/requireRole';
import { ROLES } from '../utils/roles';

const router = Router();

// «Согласование» записей от ИИ-бота — те же, кто создаёт записи: менеджер и выше
const manager = requireRole(ROLES.MANAGER);

router.get('/proposals', manager, bookingController.list);
router.get('/proposals/count', manager, bookingController.pendingCount);
router.post('/proposals/:id/reject', manager, bookingController.reject);
router.post('/proposals/:id/record', manager, bookingController.attachRecord);
router.get('/load', manager, bookingController.dayLoads);
router.get('/settings', manager, bookingController.getSettings);
router.put('/settings', manager, bookingController.updateSettings);

export default router;
