import { Router } from 'express';
import { authController } from '../controllers/auth.controller';
import { authMiddleware } from '../middleware/auth.middleware';
import { requireRole } from '../middleware/requireRole';
import { ROLES } from '../utils/roles';

const router = Router();

router.post('/code', authController.requestCode);
router.post('/verify', authController.verify);
router.get('/me', authMiddleware, authController.me);
// «Сменить пользователя» в Настройках → Базовые — только Создатель (и мастер-доступ)
router.post('/impersonate', authMiddleware, requireRole(ROLES.CREATOR), authController.impersonate);

export default router;
