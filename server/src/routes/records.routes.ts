import { Router } from 'express';
import { recordsController } from '../controllers/records.controller';
import { recordMediaController } from '../controllers/recordMedia.controller';
import { requireRole } from '../middleware/requireRole';
import { ROLES } from '../utils/roles';
import { RECORD_MEDIA_DIR } from '../utils/uploads';
import { mediaUpload } from '../utils/mediaUpload';
import { hiddenInLiteMode } from '../utils/liteMode';
import { RECORDS_EVENTS, liveEvents } from '../utils/liveEvents';

const router = Router();
// Расписание видят все; создают, правят и закрывают записи — от менеджера, удаляет — создатель
const manager = requireRole(ROLES.MANAGER);

const uploadMedia = mediaUpload({ dir: RECORD_MEDIA_DIR, maxPhotoMb: 40, maxVideoMb: 300 });

// Любое удавшееся изменение записи — открытые расписания перечитываются сами
router.use((req, res, next) => {
  if (req.method !== 'GET') {
    res.on('finish', () => { if (res.statusCode < 400) liveEvents.publish({ type: 'records' }); });
  }
  next();
});

// Поток событий расписания: без данных, только «записи изменились» — всем ролям
router.get('/events', (req, res) => liveEvents.stream(req, res, RECORDS_EVENTS));

router.get('/', recordsController.getByDate);
router.get('/incomplete', recordsController.getIncomplete);
router.get('/closed-on', recordsController.getClosedOnDate);
router.get('/companies', manager, recordsController.searchCompanies);
router.get('/dates', recordsController.getDatesWithRecords);
router.get('/:id', recordsController.getById);
// Допродажи — только руководителям (менеджер, директор, создатель)
router.get('/:id/opportunities', hiddenInLiteMode, manager, recordsController.getOpportunities);
router.post('/', manager, recordsController.create);
router.patch('/:id', manager, recordsController.update);
router.post('/:id/close', manager, recordsController.close);
router.post('/:id/cancel', manager, recordsController.cancel);
router.post('/:id/restore', manager, recordsController.restore);
router.post('/:id/send-sms', manager, recordsController.sendSms);
router.patch('/:id/salary-month', hiddenInLiteMode, manager, recordsController.setSalaryMonth);
router.delete('/:id', requireRole(ROLES.CREATOR), recordsController.delete);

// «Скрыть сумму» — запись не входит в суммы расписания
router.patch('/:id/sum-hidden', manager, recordsController.setSumHidden);
// Основной сотрудник и модули, если пусты, — выбираются прямо в карточке записи
router.patch('/:id/details', manager, recordsController.fillDetails);
// «Готов к выдаче» — отмечает любая роль: о готовности первым знает мастер
router.patch('/:id/ready', recordsController.setReady);
// Обнаруженные недостатки, фото и видео нюансов авто — добавляет любая роль
router.patch('/:id/defects', recordsController.setDefects);
router.get('/:id/media', recordMediaController.list);
router.post('/:id/media', uploadMedia, recordMediaController.upload);
router.delete('/:id/media/:mediaId', recordMediaController.delete);

export default router;
