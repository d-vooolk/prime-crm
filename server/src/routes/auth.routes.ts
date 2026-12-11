import { Router } from 'express';
import { authController } from '../controllers/auth.controller';
import { authMiddleware } from '../middleware/auth.middleware';

const router = Router();

router.post('/code', authController.requestCode);
router.post('/verify', authController.verify);
router.get('/me', authMiddleware, authController.me);

export default router;
