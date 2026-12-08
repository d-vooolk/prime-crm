import { Router } from 'express';
import { instagramController } from '../controllers/instagram.controller';
import { requireRole } from '../middleware/requireRole';
import { ROLES } from '../utils/roles';

const router = Router();

// «Директ» — переписка с клиентами в Instagram: те же, кто разбирает заявки, — менеджер и выше
const manager = requireRole(ROLES.MANAGER);

router.get('/dialogs', manager, instagramController.dialogs);
router.get('/dialogs/unread-count', manager, instagramController.unreadCount);
router.get('/dialogs/:igUserId', manager, instagramController.dialog);
router.post('/dialogs/:igUserId/read', manager, instagramController.markRead);
router.post('/dialogs/:igUserId/messages', manager, instagramController.send);

// Уведомления из Instagram у своего аккаунта (Настройки → Базовые)
router.get('/notifications', manager, instagramController.notifications);
router.put('/notifications', manager, instagramController.setNotifications);

// Нейросеть: настройки (Настройки → Базовые), черновик и пауза в диалоге
router.get('/ai/settings', manager, instagramController.aiSettings);
router.put('/ai/settings', manager, instagramController.updateAiSettings);
router.post('/dialogs/:igUserId/ai/suggest', manager, instagramController.aiSuggest);
router.post('/dialogs/:igUserId/ai/dismiss', manager, instagramController.aiDismiss);
router.post('/dialogs/:igUserId/ai/booking', manager, instagramController.aiBooking);
router.put('/dialogs/:igUserId/ai/paused', manager, instagramController.aiPaused);

export default router;
