import { Router } from 'express';
import { wikiController } from '../controllers/wiki.controller';
import { WIKI_MEDIA_DIR } from '../utils/uploads';
import { mediaUpload } from '../utils/mediaUpload';
import { requireRole } from '../middleware/requireRole';
import { ROLES } from '../utils/roles';

// Видео с телефона бывают тяжёлыми, фото — нет
const uploadMedia = mediaUpload({ dir: WIKI_MEDIA_DIR, maxPhotoMb: 40, maxVideoMb: 300 });

const router = Router();
const manager = requireRole(ROLES.MANAGER);

router.get('/entries', wikiController.listEntries);
router.get('/entry', wikiController.getEntry);
router.put('/entry', wikiController.saveContent);
// Поправить текст нейросетью (через vdf.by) — только возвращает исправленный текст
router.post('/polish', wikiController.polish);
router.post('/media', uploadMedia, wikiController.uploadMedia);
router.delete('/media/:id', wikiController.deleteMedia);

// Товары магазина vdf.by в разделах карточки
router.get('/catalog', wikiController.catalog);
router.post('/products', wikiController.addProduct);
router.delete('/products/:id', wikiController.removeProduct);

router.get('/revisions', wikiController.listRevisions);
router.get('/revisions/pending-count', wikiController.pendingCount);
router.post('/revisions/:id/review', wikiController.markReviewed);
router.post('/revisions/:id/reward', wikiController.reward);
router.post('/revisions/:id/request-changes', wikiController.requestChanges);
router.put('/revisions/:id/text', wikiController.editRevisionText);
// Предложения оптовиков vdf.by
router.post('/revisions/:id/accept', wikiController.acceptProposal);
router.post('/revisions/:id/reject', wikiController.rejectProposal);
// Возвращённые на доработку — автору: посмотреть замечания и отправить снова
router.get('/revisions/rework', wikiController.listRework);
router.post('/revisions/:id/resubmit', wikiController.resubmit);

// Разделы карточки и услуги, после которых раздел нужно заполнить (Настройки → Упущенная прибыль)
router.get('/sections', wikiController.listSections);
router.post('/sections', manager, wikiController.createSection);
router.patch('/sections/:id', manager, wikiController.updateSection);
router.delete('/sections/:id', manager, wikiController.deleteSection);

router.get('/settings', wikiController.getSettings);
router.patch('/settings', wikiController.updateSettings);

export default router;
