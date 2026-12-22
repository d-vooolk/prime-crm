import { Router } from 'express';
import { instagramController } from '../controllers/instagram.controller';
import { requireRole } from '../middleware/requireRole';
import { ROLES } from '../utils/roles';

const router = Router();

// «Директ» — переписка с клиентами в Instagram: те же, кто разбирает заявки, — менеджер и выше
const manager = requireRole(ROLES.MANAGER);

// Мгновенное обновление открытых страниц (Server-Sent Events, utils/liveEvents.ts)
router.get('/events', manager, instagramController.events);
router.get('/dialogs', manager, instagramController.dialogs);
router.get('/dialogs/unread-count', manager, instagramController.unreadCount);
router.get('/dialogs/:igUserId', manager, instagramController.dialog);
router.post('/dialogs/:igUserId/read', manager, instagramController.markRead);
router.post('/dialogs/:igUserId/handled', manager, instagramController.clearWaiting);
router.post('/dialogs/:igUserId/messages', manager, instagramController.send);
// Отложенная часть черновика («Вас записать?»): поставить, отправить сейчас, отменить
router.post('/dialogs/:igUserId/delayed', manager, instagramController.delayedSchedule);
router.post('/dialogs/:igUserId/delayed/send', manager, instagramController.delayedSendNow);
router.delete('/dialogs/:igUserId/delayed', manager, instagramController.delayedCancel);

// Быстрые ответы — заготовки текста для поля сообщения
router.get('/quick-replies', manager, instagramController.quickReplies);
router.post('/quick-replies', manager, instagramController.quickReplyCreate);
router.patch('/quick-replies/:id', manager, instagramController.quickReplyUpdate);
router.delete('/quick-replies/:id', manager, instagramController.quickReplyRemove);

// Уведомления из Instagram у своего аккаунта (Настройки → Базовые)
router.get('/notifications', manager, instagramController.notifications);
router.put('/notifications', manager, instagramController.setNotifications);

// Нейросеть: настройки (раздел «Нейросеть»), черновик и пауза в диалоге
router.get('/ai/settings', manager, instagramController.aiSettings);
router.put('/ai/settings', manager, instagramController.updateAiSettings);
router.post('/dialogs/:igUserId/ai/suggest', manager, instagramController.aiSuggest);
router.post('/dialogs/:igUserId/ai/dismiss', manager, instagramController.aiDismiss);
router.post('/dialogs/:igUserId/ai/booking', manager, instagramController.aiBooking);
router.put('/dialogs/:igUserId/ai/paused', manager, instagramController.aiPaused);

// Раздел «Нейросеть»: вопросы на разбор (от бота и кнопкой «На разбор» в диалоге) и прайс стёкол
router.get('/ai/questions', manager, instagramController.aiQuestions);
router.get('/ai/questions/count', manager, instagramController.aiQuestionsCount);
router.post('/dialogs/:igUserId/ai/review', manager, instagramController.aiToReview);
router.patch('/ai/questions/:id', manager, instagramController.aiQuestionUpdate);
router.post('/ai/questions/:id/knowledge', manager, instagramController.aiQuestionToKnowledge);
router.delete('/ai/questions/:id', manager, instagramController.aiQuestionRemove);
router.get('/ai/glass', manager, instagramController.aiGlass);
router.put('/ai/glass', manager, instagramController.aiGlassReplace);
router.put('/ai/glass/markup', manager, instagramController.aiGlassMarkup);

export default router;
