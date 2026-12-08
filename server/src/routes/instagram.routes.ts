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

export default router;
