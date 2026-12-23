import { Router } from 'express';
import { telephonyController as c } from '../controllers/telephony.controller';
import { requireRole } from '../middleware/requireRole';
import { ROLES } from '../utils/roles';

const router = Router();

// Подключение и выключатель — только Создатель, доступны и при выключенной АТС
const creator = requireRole(ROLES.CREATOR);
router.get('/settings', creator, c.settings);
router.put('/settings', creator, c.updateSettings);
router.post('/settings/token', creator, c.resetToken);
router.get('/directory', creator, c.directory);
router.put('/directory', creator, c.saveDirectory);

// Звонки клиентов — менеджер и выше; АТС выключена — раздела нет
router.use(requireRole(ROLES.MANAGER), c.requireEnabled);
router.get('/active', c.active);
router.get('/calls', c.list);
router.get('/calls/:id/recording', c.recording);
router.post('/calls/:id/analyze', c.analyze);
router.get('/callbacks', c.callbacks);
router.get('/callbacks/count', c.callbacksCount);
router.post('/callbacks/handle', c.handle);
router.post('/make-call', c.makeCall);
router.get('/analytics', c.analytics);
router.get('/my-line', c.myLine);
router.put('/my-line/receiving', c.setReceiving);
router.put('/my-line/notifications', c.setNotifications);
router.get('/blacklist', c.blacklist);
router.post('/blacklist', c.block);
router.delete('/blacklist', c.unblock);

export default router;
