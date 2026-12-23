# CLAUDE.md — Prime CRM

Архитектурные решения, соглашения и правила для разработки.
Этот файл обязателен к прочтению перед любыми изменениями в проекте.

---

## Обзор проекта

**Prime CRM** — система управления записями для автосервиса.
Деплой на выделенный Linux-сервер. Клиент и сервер работают в Docker-контейнерах.

---

## Стек технологий

### Frontend
- **React 19 + TypeScript** — UI
- **Webpack** — сборка
- **Ant Design 5** — UI-компоненты (уже настроен, локаль ru_RU)
- **Zustand** — глобальный стейт
- **React Router v6** — навигация между страницами
- **SCSS-модули** — стилизация компонентов
- **dayjs** — работа с датами (поставляется с antd)

### Backend
- **Node.js + TypeScript**
- **Express 5** — HTTP-сервер
- **Prisma ORM** — работа с базой данных
- **PostgreSQL** — база данных (production-ready, выделенный сервер)
- **Zod** — валидация входящих данных
- **cors, helmet** — безопасность
- **multer** — загрузка файлов (если потребуется)

### Инфраструктура
- **Docker + docker-compose** — контейнеризация
- **Nginx** — reverse proxy (клиент + проксирование к API)
- **PostgreSQL** в отдельном контейнере

---

## Структура проекта

```
prime-crm/
├── client/                        # React-приложение
│   ├── public/
│   │   └── index.html
│   ├── src/
│   │   ├── api/                   # Функции запросов к серверу
│   │   │   ├── clients.api.ts
│   │   │   ├── records.api.ts
│   │   │   ├── services.api.ts
│   │   │   ├── analytics.api.ts
│   │   │   └── http.ts            # Базовый fetch/axios инстанс
│   │   ├── components/            # Переиспользуемые компоненты
│   │   │   ├── Layout/            # Основной layout (sidebar + content)
│   │   │   ├── Calendar/          # Виджет-календарь (слева)
│   │   │   ├── RecordCard/        # Карточка записи
│   │   │   ├── RecordModal/       # Модал создания/редактирования записи
│   │   │   │   ├── steps/
│   │   │   │   │   ├── Step1Client.tsx    # Данные клиента и авто
│   │   │   │   │   ├── Step2Services.tsx  # Список услуг и стоимость
│   │   │   │   │   └── Step3Summary.tsx   # Итог + печать заявки
│   │   │   │   └── RecordModal.tsx
│   │   │   ├── CloseRecordModal/   # Модал закрытия сделки
│   │   │   ├── PrintTemplates/     # Шаблоны для печати
│   │   │   │   ├── WorkOrderPrint.tsx    # Заявка на работы
│   │   │   │   └── CompletionActPrint.tsx # Акт выполненных работ
│   │   │   └── Shared/             # Базовые UI-компоненты
│   │   │       ├── Button/
│   │   │       ├── StatusBadge/
│   │   │       └── PageHeader/
│   │   ├── pages/                  # Страницы (роуты)
│   │   │   ├── SchedulePage/       # Расписание (главная)
│   │   │   ├── DashboardPage/      # Дашборд с аналитикой
│   │   │   ├── ClientsPage/        # Список клиентов
│   │   │   ├── ServicesPage/       # Управление услугами
│   │   │   └── SettingsPage/       # Настройки
│   │   ├── store/                  # Zustand-сторы
│   │   │   ├── recordsStore.ts
│   │   │   ├── uiStore.ts          # тема, боковое меню и т.д.
│   │   │   └── settingsStore.ts
│   │   ├── hooks/                  # Кастомные хуки
│   │   │   ├── useRecords.ts
│   │   │   ├── useClients.ts
│   │   │   └── useServices.ts
│   │   ├── types/                  # Общие TypeScript-типы
│   │   │   ├── record.types.ts
│   │   │   ├── client.types.ts
│   │   │   └── service.types.ts
│   │   ├── utils/                  # Вспомогательные функции
│   │   │   ├── formatters.ts       # Форматирование дат, сумм
│   │   │   └── print.ts            # Утилиты печати
│   │   ├── styles/
│   │   │   ├── _variables.scss     # CSS-переменные (цвета, отступы)
│   │   │   ├── _theme.scss         # Светлая/тёмная тема
│   │   │   └── global.scss
│   │   ├── config/
│   │   │   └── antd.theme.ts       # Конфиг темы Ant Design
│   │   ├── App.tsx
│   │   └── main.tsx
│   ├── webpack.config.js
│   ├── tsconfig.json
│   └── package.json
│
├── server/                         # Express API
│   ├── src/
│   │   ├── routes/                 # Маршруты
│   │   │   ├── clients.routes.ts
│   │   │   ├── records.routes.ts
│   │   │   ├── services.routes.ts
│   │   │   ├── equipment.routes.ts
│   │   │   └── analytics.routes.ts
│   │   ├── controllers/            # Обработчики запросов
│   │   │   ├── clients.controller.ts
│   │   │   ├── records.controller.ts
│   │   │   ├── services.controller.ts
│   │   │   └── analytics.controller.ts
│   │   ├── services/               # Бизнес-логика
│   │   │   ├── clients.service.ts
│   │   │   ├── records.service.ts
│   │   │   └── analytics.service.ts
│   │   ├── middleware/
│   │   │   ├── errorHandler.ts     # Глобальный обработчик ошибок
│   │   │   └── validate.ts         # Zod-валидация
│   │   ├── prisma/
│   │   │   └── client.ts           # Singleton Prisma-клиент
│   │   └── index.ts                # Точка входа
│   ├── prisma/
│   │   ├── schema.prisma           # Схема БД
│   │   └── seed.ts                 # Сиды (начальные данные)
│   ├── tsconfig.json
│   └── package.json
│
├── docker-compose.yml
├── docker-compose.prod.yml
└── CLAUDE.md
```

---

## Схема базы данных (Prisma)

```prisma
// Клиент
model Client {
  id        String   @id @default(cuid())
  name      String
  phone     String   @unique
  notes     String?
  createdAt DateTime @default(now())
  records   Record[]
  cars      Car[]
}

// Автомобиль клиента
model Car {
  id             String   @id @default(cuid())
  clientId       String
  brand          String
  model          String
  generation     String?
  generationName String?
  year           String
  plateNumber    String?
  mileage        String?
  client         Client   @relation(fields: [clientId], references: [id])
  records        Record[]
}

// Запись (визит)
model Record {
  id          String       @id @default(cuid())
  clientId    String
  carId       String
  date        String       // DD.MM.YYYY
  time        String       // HH:mm
  serviceman  String
  notes       String?      // Примечание (только внутри системы)
  status      RecordStatus @default(ACTIVE)
  createdAt   DateTime     @default(now())
  client      Client       @relation(fields: [clientId], references: [id])
  car         Car          @relation(fields: [carId], references: [id])
  items       RecordItem[]
  deal        Deal?
}

enum RecordStatus {
  ACTIVE     // Активная запись
  CLOSED     // Сделка закрыта
  CANCELLED  // Отменена
}

// Услуга в записи (позиция)
model RecordItem {
  id        String  @id @default(cuid())
  recordId  String
  serviceId String
  price     Float   // Цена может отличаться от стандартной
  quantity  Int     @default(1)
  record    Record  @relation(fields: [recordId], references: [id])
  service   Service @relation(fields: [serviceId], references: [id])
}

// Справочник услуг
model Service {
  id            String       @id @default(cuid())
  name          String
  categoryId    String
  standardPrice Float
  estimatedTime Int          // В минутах
  category      Category     @relation(fields: [categoryId], references: [id])
  recordItems   RecordItem[]
}

// Категория услуг
model Category {
  id       String    @id @default(cuid())
  name     String
  services Service[]
}

// Закрытая сделка
model Deal {
  id                  String          @id @default(cuid())
  recordId            String          @unique
  finalPrice          Float
  priceIncreaseReason String?
  warranty            String?
  closedAt            DateTime        @default(now())
  record              Record          @relation(fields: [recordId], references: [id])
  equipment           DealEquipment[]
}

// Оборудование установленное в авто (в сделке)
model DealEquipment {
  id          String    @id @default(cuid())
  dealId      String
  equipmentId String
  deal        Deal      @relation(fields: [dealId], references: [id])
  equipment   Equipment @relation(fields: [equipmentId], references: [id])
}

// Справочник оборудования/деталей
model Equipment {
  id    String          @id @default(cuid())
  name  String
  deals DealEquipment[]
}
```

---

## API-эндпоинты

### Клиенты
```
GET    /api/clients              — список (с пагинацией, поиском)
GET    /api/clients/search?phone= — поиск по телефону (для автодополнения)
GET    /api/clients/:id          — клиент + все его записи
POST   /api/clients              — создать клиента
PATCH  /api/clients/:id          — обновить клиента
```

### Записи
```
GET    /api/records?date=        — записи на дату
GET    /api/records/incomplete   — незавершённые за прошлые дни
GET    /api/records/:id          — одна запись
POST   /api/records              — создать запись
PATCH  /api/records/:id          — обновить запись
POST   /api/records/:id/close    — закрыть сделку
```

### Услуги
```
GET    /api/services             — все услуги (с категориями)
GET    /api/categories           — все категории
POST   /api/services             — создать услугу
PATCH  /api/services/:id         — обновить услугу
DELETE /api/services/:id         — удалить услугу
POST   /api/categories           — создать категорию
PATCH  /api/categories/:id       — обновить категорию
DELETE /api/categories/:id       — удалить категорию
```

### Оборудование
```
GET    /api/equipment            — список
POST   /api/equipment            — добавить
PATCH  /api/equipment/:id        — обновить
DELETE /api/equipment/:id        — удалить
```

### Аналитика
```
GET    /api/analytics/summary?period=day|week|month|quarter|year
GET    /api/analytics/revenue?from=&to=
```

---

## UI-страницы и их поведение

### Расписание (`/schedule`) — главная страница
**Десктоп:** слева — календарь (фиксированный), справа — два столбца:
- «Сегодня» — записи выбранного дня: активные по времени, под ними закрытые, в самом низу отменённые (`sortDayRecords`)
- «Не завершены» — записи прошлых дней со статусом ACTIVE

**Мобильный:** нижняя навигация, календарь сворачивается, столбцы стекаются в один список.

### Дашборд (`/dashboard`)
Карточки с цифрами (закрытые сделки, выручка) + графики (antd Charts или recharts).
Периоды: день / неделя / месяц / квартал / год.

### Клиенты (`/clients`)
Таблица: ФИО, телефон, автомобили, кол-во визитов.
Клик → боковая панель или страница с полной историей.

### Услуги (`/services`)
Список категорий и услуг. Кнопки добавить/редактировать/удалить.

### Настройки (`/settings`)
- Светлая / тёмная тема
- Список мастеров-приёмщиков (добавить / удалить)
- Название компании и реквизиты (для печатных документов)
- Список оборудования

---

## Правила разработки

### Общие
- Всегда TypeScript, без `any` (исключение — явно помечается комментарием `// TODO: type`)
- Все запросы к серверу — через функции в `client/src/api/`
- Zustand — только для глобального UI-стейта и кеша данных; серверные данные получаются через хуки
- Бизнес-логика — в `server/src/services/`, контроллеры только принимают/отдают данные
- Валидация входных данных на сервере — всегда через Zod

### Стили
- Только SCSS-модули, никаких inline-стилей
- Переменные цветов, отступов — только через CSS-переменные из `_variables.scss`
- Тёмная тема реализуется через `data-theme="dark"` на `<html>` + CSS-переменные
- Оформление — фирменный стиль prime-auto.by, как у страницы записи для клиента: графит, салатовый `--color-brand` (#A2DB00, текст на нём — `--color-on-accent`), Montserrat (`--font-display`: заголовки, цифры, кнопки, меню; файлы в `client/src/assets/fonts`), Inter — данные и поля. Тёмная тема по умолчанию. Значения antd дублируются в `config/antdTheme.ts`
- Дашборд «Сотрудники»: пьедестал (`/accounting/leaders`, всем ролям; суммы — от менеджера), упущенная премия за вики (`/accounting/missed-wiki`, логика — `missedWiki.logic.ts`: в закрытой сделке была услуга раздела вики, а главный сотрудник не заполнил этот раздел карточки, пустой до закрытия; один раздел поколения — одна премия; период ЗП 25-е–24-е). Разделы карточки (`WikiSection`, текст — `WikiEntrySection`, у файлов и правок — `sectionId`, null — «Общее») и их услуги (`Service.wikiSectionId`) — Настройки → «Упущенная прибыль», менеджер и выше. Услуги без раздела (полировка, оклейка) вики не требуют. Ссылки ведут сразу в раздел: `/wiki?…&section=<id>`. В карточке заполненные разделы (текст, файлы или товары) — зелёные и первыми, даже перед пустым «Общим», пустые — красные в конце (`orderSections`); без `section` в адресе открывается первый заполненный, «Общее» — `section=general`. В вики кабинета vdf.by при просмотре пустые разделы скрыты (`WikiCarView`). В разделе Wiki список упущенного показывается только сотрудникам (`WikiMissedBanner`), руководителям — нет. Сотрудник видит в дашборде только пьедесталы, свою карточку и упущенную прибыль. Скрыть сотрудника из дашборда — `Serviceman.showInDashboard`. Значок сотрудника (`Serviceman.badge`: сотрудник / администратор / другое) задаётся в Настройках → Сотрудники и показывается в списках выбора исполнителя и приёмщика (`components/ServicemanBadge`). «Зарплатный фонд» рядом с балансом кассы (`/accounting/salary/fund`) — начислено за текущий период всем, у кого `Serviceman.inSalaryFund`
- Гарантии (`accounting/warranty.logic.ts`, `warranty.service.ts`): гарантийный возврат — закрытая запись с услугой `Service.isWarranty` (галочка «Гарантийная работа» в окне услуги, стоит у «Гарантийные обязательства»), месяц — по дате закрытия, календарный. Засчитывается тому, кто делал автомобиль: у гарантийной услуги под сотрудником — «Чья гарантия» (`RecordItem.warrantyServiceman`, `components/WarrantyServicemanSelect`, в окне записи и при закрытии), по умолчанию (null) — основной сотрудник записи, нет его — исполнитель услуги; ЗП идёт исполнителю. Показываются: плитка на дашборде (`/accounting/warranties/summary`, менеджер и выше), антирейтинг во вкладке «Сотрудники» (`WarrantyAntiPodium`, все роли), по месяцам за всё время — `components/WarrantyStats` в карточке сотрудника (Настройки и дашборд; сотруднику — только свои)
- Товары vdf.by в разделах вики (`WikiProduct`, `pages/WikiPage/WikiProducts.tsx`): поиск и разделы каталога идут через `GET /api/wiki/catalog` → `services/vdfCatalog.service.ts` → `VDF_URL/api/integrations/catalog/` с `VDF_INTEGRATION_KEY` (в магазине — `CRM_INTEGRATION_KEY`). Клиент присылает только id товара, название, ссылку и картинку сервер берёт у магазина. На правки и премию вики товары не влияют. Без поиска — дерево разделов магазина (подразделы свёрнуты), у раздела переходных рамок (`frameTypes`) — тип рамки → машины этого типа (`WikiProductPicker.tsx`)
- Вики для оптовиков vdf.by (кабинет магазина, `vdf-by/docs/wiki.md`): магазин ходит в `/api/integrations/vdf/wiki/*` (`controllers/wikiVdf.controller.ts`, покупатель — в заголовках `x-vdf-customer-*`). Предложение оптовика — `WikiRevision` с `isExternal`, `authorId` = `vdf:<id>`, статусы DRAFT → PENDING → CHANGES_REQUESTED / REVIEWED (принято) / REJECTED. Только дописывает блок (`proposalText`), принятое в карточке не меняет и не удаляет; своё предложение правит, пока его не приняли или не отклонили (в т.ч. на проверке — `EDITABLE`, отправить — `SUBMITTABLE`). Счётчики заполненных карточек (принятые, по разным карточкам) — `/vdf/wiki/stats` и `/vdf/wiki/contributors`. В карточку ничего не попадает до «Принять» (`services/wikiProposals.service.ts`): текст дописывается в конец раздела (`appendProposalText`), файлы и товары с `revisionId` скрыты везде, где читается карточка (`revisionId: null`). Премии оптовикам нет, пуш о новой информации — менеджерам и выше
- «Поправить нейросетью» под полем текста вики: `POST /api/wiki/polish` → `services/textPolish.service.ts` → `VDF_URL/api/integrations/text-polish/` (модель, прокси до OpenRouter и журнал запросов — в магазине, `vdf-by/src/lib/text-polish.ts`, промпт там же). Только орфография, пунктуация и тяжёлые фразы, без рерайта; результат подставляется в поле, сохраняет человек, есть «Вернуть как было». Предел — 10 000 знаков, таймаут меньше 60 с nginx
- Раздел вики «Для нейросети» (`WikiSection.forAi`, id `for-ai`): особенности машины для бота в Instagram — особые цены, что уточнить у клиента, что не делаем. Бот получает их в `car_lookup` (`notes` у поколения, `wikiService.aiNotes`) и зовёт его, как только понятны марка и модель; они главнее общих «Знаний и правил», где остались только общие правила (и машины, которых нет в справочнике). Раздел без услуг и премии, не удаляется, в карточке — последним и без цвета заполненности, заполненной карточку не делает (пометка «● wiki» и «Заполненные карточки» — `listEntries`: текст, файлы или товары других разделов), в «Упущенной прибыли» не показывается, оптовикам vdf.by скрыт (список разделов, карточка, предложения, «заполненные» карточки)
- Проверка правок вики: правка сотрудника (`WikiRevision`, раздел карточки) — «На проверке» → «Просмотрено» / премия или «На доработку» с замечанием (`CHANGES_REQUESTED`, замечания по кругам — `reviewNotes`, пуш автору со ссылкой на раздел). Проверяющий может сам поправить текст открытой правки — «Редактировать» (`PUT /wiki/revisions/:id/text`, `editText`): у сотрудника меняются раздел и итог правки (если раздел после неё уже меняли — 409), у оптовика — `proposalText`. Пока правка на доработке, изменения автора в разделе копятся в ней и к проверяющему не уходят, пока он сам не нажмёт «Отправить на проверку» (`WikiReworkBanner`). Бейдж вики в меню: проверяющим — на проверке, сотрудникам — возвращённые им
- Вкладка VDF в бухгалтерии: под ожидающими — «Не выплачено» и «Выплатить» (`POST /accounting/vdf-orders/pay`, `planVdfBulkPayment`): одна сумма раскладывается по ожидающим заказам от старых к новым, на каждый — свой расход «vdf.by» в кассе; не хватило на последний — он оплачен частично и остаётся с остатком
- Вики, одновременная правка: клиент шлёт `baseContent` (текст, с которого начали) и `seenAt` (`updatedAt` правки у проверяющего); изменилось — 409 (`wikiVersions.logic.ts`), без этих полей проверки нет (магазин vdf.by, `baseText` необязателен). Несохранённый текст раздела — черновик на устройстве (`WikiPage/wikiDraft.ts`, 30 дней, при выходе удаляется)
- Печать: HTML документа собирается только из `escapeFields(record)` / `escapeFields(settings)`, текст шаблонов — через `escapeHtml`; суммы — `docAmount` / `docPrice` (копейки, только если есть) и `kopecksInWords`. Браузер заблокировал окно — `PrintBlockedNotice` с кнопкой «Печать»
- Удалённая категория прайса или склада со скрытыми услугами или товарами скрывается (`isActive`), её название освобождается; модуль с названием удалённого при добавлении возвращается
- Расписание обновляется само: успешный не-GET в `records.routes.ts` → событие `records` → `GET /api/records/events` (все роли, работает в облегчённом режиме, без данных) → `useRecordsLive`. Новый поток событий исключать в `sw.ts`
- Список клиентов листает сервер: `GET /clients?page=&pageSize=` → `{ data, total }`; без `page` — весь список
- Повтор заметки: не раньше её даты, 29–31 в коротком месяце — последний день (`noteReminders.ts` и `client/src/utils/noteRepeat.ts` — одинаково)
- Перенос работ в ЗП другого месяца (иконка в расчёте ЗП) — у каждого сотрудника свой: `DealSalaryTransfer` (сделка + сотрудник → год/месяц), перенос одному не двигает долю остальных участников сделки. Без переноса — месяц по дате закрытия (`salaryMonthFor`, `dealInSalaryMonth`). Штрафы и премии переносятся той же иконкой и окном (`SalaryTransferModal`): меняется `SalaryAdjustment.year/month`, исходный месяц — в `originYear/originMonth` (`transferredAdjustmentMonth`), «Сбросить перенос» возвращает его
- Процент сотрудника запоминается в позиции при закрытии сделки (`RecordItem.salaryPercents`), цена модуля — `equipmentCost`: новый процент (сотрудника, услуги, категории) и новая цена действуют только на сделки, закрытые после. Процент брать через `itemPercent` (`salaryCalc.ts`), итоги позиций закрытой сделки считает только `settleDealItems` (`dealItems.service.ts`): прибыль, проценты, модули сделки (`DealEquipment`) и доли разделения (`fitSplit` — вслед за прибылью, не больше неё)
- Выручка — `revenueOperations` (`stats.service.ts`): приходы минус возвраты клиентам (`CLIENT_REFUND_WHERE` — возврат предоплаты и сдача; в расходах — группа «Возвраты и сдача клиентам»)
- Удаление операции кассы: погашение долга возвращает долг, расход по заказу VDF — заказ в ожидающие (`deleteCashTransaction`). Выплаты ЗП одному сотруднику идут по очереди, `seenPaidTotal` не совпал — 409
- Роль «Сотрудник» не получает от сервера цен, прибыли, клиента и ссылки на его страницу (`forViewer` в `records.controller.ts`), телефонов, процентов и окладов коллег (`servicemen.controller.ts`), оптовых цен. Новое поле с деньгами или данными клиента добавлять и туда
- «Открытые возможности» (BETA) в карточке записи — `services/opportunities.logic.ts`: попутные работы из прошлых визитов той же модели/поколения, без причины визита и не дороже текущего заказа; только менеджер и выше
- Графики дашборда — неоновые серии `--color-chart-1..6` (тон `Tone` в `useChartColors.ts`), сила свечения — `--chart-glow-opacity`; игровая панель считается в `DashboardPage/gamification.ts`
- Просмотр фото — antd `Image` / `Image.PreviewGroup`; жесты как в галерее товара vdf.by — глобально в `utils/imagePreviewSwipe.ts` (ставится в `main.tsx`): влево/вправо лента едет за пальцем и доезжает до соседнего фото, вниз — фото уменьшается и закрывается. Соседние кадры в ленте — `imageRender: previewStrip(urls)` у группы (`components/PreviewStrip`), без него едет только текущее фото. Печать фото в просмотре — `toolbarRender: toolbarWithPrint` (`components/PhotoPrintButton`, `printPhoto`), сейчас в «Фото и видео» записи
- Бухгалтерия: списки — новые сверху (сортировка на сервере); приход и расход кассы, пополнения и списания капитала — одной таблицей с переключателем. Править и удалять суммы капитала — только Создатель (`PATCH/DELETE /accounting/capital/:id`, `canEditCapital`): меняется лишь строка капитала, касса, долги и связанный расход «Отчисление в капитал» не трогаются
- «Задания» (`/tasks`) — все роли (`canSeeTasks`). Кому можно поставить — `assigneeRolesFor` в `tasks.service.ts`: менеджер и выше — любому работающему сотруднику с ролью, роль «Сотрудник» — только сотрудникам и менеджерам (можно себе). «Контакты» (`/contacts`) — менеджер и выше (`canSeeContacts`, на сервере `requireRole(ROLES.MANAGER)`). Задание — текст и исполнитель, вкладки «Мне» / «От меня» / «Выполненные»; отметить выполненным — исполнитель или автор, изменить текст и исполнителя (пока не выполнено) и удалить — только автор. Автор хранится без внешнего ключа (`Task.authorId/authorName`) — мастер-доступа нет в `Serviceman`. Таблица `Task` — в `PANIC_WIPE_TABLES`. Контакты при появлении заполнены из заметок администратора (миграция `contacts_tasks`), сами заметки остались только у Создателя
- Настройки → Сотрудники: в списке нет кнопок действий — нажатие открывает карточку (`ServicesPage/ServicemanCard`, как карточка клиента в vdf.by), «Редактировать / Уволить / Восстановить / Удалить» — в меню «⋯» с подтверждением
- Примечание записи в карточке — цитатой первым блоком (`RecordInfo`)
- «Скрыть сумму» — переключатель в шапке карточки активной записи (`Record.sumHidden`, `PATCH /records/:id/sum-hidden`, менеджер и выше): запись не входит в суммы обоих столбцов расписания (`openSum` в `utils/records.ts`), в карточке списка сумма приглушена со значком. На кассу, выручку, ЗП и загрузку дня для бота не влияет
- «Готов к выдаче» — кнопка под номером в шапке карточки активной записи (`Record.readyAt`, `PATCH /records/:id/ready`, все роли): авто сделано, клиент ещё не приехал. Это отметка, а не статус: запись остаётся `ACTIVE`; показываемый статус — `recordStage` (`utils/records.ts`), цвет — янтарный `--color-status-ready` / `--color-ready`. Отмена записи отметку снимает
- Карточки расписания светятся цветом статуса (`--card-accent`, `--card-glow` в `RecordCard.module.scss`): активная — голубой, готова — янтарный, завершена — салатовый, отменена — красный. Цвета у категорий услуг нет (`Category.color` не используется)
- Услуга «По сторонам» (`Service.bySides`, галочка в окне услуги): в записи — переключатель Лево / Право / Пара (`RecordModal/parts/SideSwitch`), сторона при добавлении — `Service.defaultSide` (переключатель «Сторона по умолчанию» в окне услуги, появляется с галочкой; `initialSide`), сторона позиции — `RecordItem.side`, обязательна: без неё сделку не закрыть (сервер — `close` в `records.service.ts`, клиент — кнопка закрытия в карточке и шаг услуг записи, пустой переключатель подсвечен красным). У уже закрытых сделок сторона не обязательна — правка и пересохранение без неё проходят. Сторона по умолчанию «Лево»/«Право» — цена за сторону: «Пара» ставит количество 2, количество 2 — «Пара», обратно на 1 — «Лево». По умолчанию «Пара» (Bi-Led на две фары) — цена за пару, количество 1 и со стороной не связано: с пары на одну сторону цена обнуляется (вводят вручную), обратно на пару — стандартная (`patchItem` в `RecordModal/calc.ts`, `isPairPriced`). В документах, карточках и на странице для клиента — «Название — левая сторона / правая сторона / обе стороны» (`nameWithSide`, `utils/itemSide.ts` на клиенте и сервере). У пары в окне разделения — галочка «Разделить по сторонам»: два сотрудника, левая и правая, прибыль поровну с правкой сумм (у записи дележа `side`: LEFT/RIGHT); пара стала одной стороной — стороны из дележа убираются. В расчёте ЗП у сотрудника — его сторона (`sideForServiceman`), один сотрудник на обеих сторонах — доли складываются (`servicemanShare`)
- Закрытие сделки: над перечнем работ — «Основной сотрудник» (из записи или пустой), выбранный сохраняется в запись. Выбор проставляет его в услуги без сотрудника и в те, где стоял прежний основной; заполненные другими, разделённые и товары не меняются (`applyMainServiceman` в `closeDeal.utils.ts`). Окно у уже закрытой сделки (после «Редактировать») — кнопка «Сохранить», без анимации и печати акта. В карточке закрытой сделки слева от «Итого» — значок оплаты Н / Б / Р / В (`RecordItems/paymentMethod.ts`: валюта, в т.ч. в предоплате, — В; нал и безнал вместе, с учётом предоплат, — Р, рядом суммы наличными и безналом — `paymentParts`). В облегчённом режиме значок и суммы скрыты (`showPayment`)
- Предоплата в кассе (`services/prepayment.logic.ts`): приходы не пересоздаются — `syncPrepaymentTransactions` меняет только разницу, дата прихода — день, когда деньги взяли. Пересохранение закрытой сделки оставляет оплату в дне закрытия (`deal.closedAt`). Отмена записи: возврат наличных — расход «Возврат предоплаты при отмене записи» (`isPrepayment`, без `linkedIncomeId`), возврат безнала уменьшает приход по РС, валюта остаётся в капитале; предоплата позиций уменьшается до оставленной. Где отправляются позиции записи, валюта предоплаты (`prepaidCurrency*`, `prepaidRate`) обязательна — без неё она станет рублями
- Одинаковых машин у клиента может быть несколько (автопарк юрлица), их различает гос. номер (`pickClientCar`): другой номер — другая машина; в правке записи номер исправляется, только если у машины нет других визитов
- Примечание записи (`Record.notes`) и заметка о клиенте (`Client.notes`) — разные: в окне записи заметка клиента только показывается под полем. Номер выбранного клиента изменили — выбор снимается
- Перенос активной записи на другое время — `Record.scheduledChangedAt` и SMS `RESCHEDULED` (галочка на шаге «Итог», шаблон — `SmsSettings.rescheduleTemplate`). Напоминание — за сутки, на новую дату заново, при сбое до 3 попыток с шагом 30 минут (`smsReminder.logic.ts`)
- Рядом с телефоном клиента — иконки Telegram и Viber (`components/MessengerLinks`, ссылки и номер — `utils/messengers.ts`): карточка записи, клиенты (список и карточка клиента), заявки. Открывают чат по номеру; просто иконки без обводки цветом текста темы (белые в тёмной, тёмные в светлой), на телефоне кнопки 40 px, клик не всплывает в строку. Есть ли у номера мессенджер, проверить нельзя — показываются всегда. «Страница для клиента» — под «Открытыми возможностями» (`ClientPageLink`)
- Брейкпоинты: mobile < 768px, tablet 768–1199px, desktop ≥ 1200px
- Масштаб на компьютере — CSS `zoom` на `<html>` (`utils/uiScale.ts`, Настройки → «Основные»): «Авто» на мониторе уже 2560 px сжимает интерфейс (1920 → 75%). Под zoom `vh` тоже сжимается — полноэкранная высота пишется `calc(100dvh / var(--app-zoom, 1))`
- «Назад» (свайп на iPhone, кнопка Android и браузера) закрывает верхнее окно, а не уводит со страницы, — глобально в `utils/backClose.ts` (ставится в `main.tsx` до роутера, решения — `backClose.logic.ts`): под открытое окно в историю кладётся запись с пометкой, роутер её не видит. Modal, Drawer и просмотр фото antd подхватываются сами; своему окну не из antd — атрибут `data-back-close` на элемент, клик по которому его закрывает. Несохранённый ввод (`utils/unsavedInput.ts`) — вопрос «Закрыть без сохранения?»; форма прямо на странице с кнопкой «Сохранить» — обернуть в `data-unsaved-guard`; многошаговому окну — класс `UNSAVED_CLASS`. Выбор внутри страницы, который открывает «экран» (диалог, карточка вики), — в адрес новым шагом истории, а не `replace`
- Нижняя панель телефона — до 5 разделов на выбор пользователя (`utils/bottomNav.ts`, `store/navPrefsStore.ts`, хранится на устройстве), остальные — в «Ещё». Список разделов — `components/SideBar/navItems.tsx`

### Компоненты
- Один компонент = одна папка с файлами: `index.tsx`, `*.module.scss`
- Пропсы описываются интерфейсом прямо в файле компонента (не выносить в отдельный `types.ts` без необходимости)
- Shared-компоненты — только то, что используется в 3+ местах

### Backend
- Каждый роут регистрируется через отдельный router в `routes/`
- Все ошибки выбрасываются через единый `AppError`, ловятся в `errorHandler`
- Prisma-клиент — синглтон, импортируется из `src/prisma/client.ts`
- ENV-переменные — только через `process.env` (секреты — через `src/config/env.ts`, без значений по умолчанию), все перечислены в `.env.example`
- Тело и query каждого запроса разбираются Zod-схемой через `parse()` из `middleware/validate.ts`. `req.body` никогда не передаётся в Prisma как есть
- Права — на сервере, а не только в интерфейсе: `requireRole(ROLES.MANAGER)` на маршруте (`middleware/requireRole.ts`, роли в `utils/roles.ts`). Матрица прав повторяет клиентский `client/src/utils/roles.ts`
- Несколько связанных записей в базу (особенно деньги) — в одной `prisma.$transaction(async tx => …)`. Функции, которые вызываются внутри транзакции, принимают `db: DbClient`
- Деньги в базе — `Decimal @db.Decimal(14, 2)`. Расширение в `src/prisma/client.ts` отдаёт их числами. Новое денежное поле нужно добавить и туда, иначе оно придёт в JSON строкой
- Хеш пароля скрыт глобально (`omit`). Где он нужен (вход), его запрашивают явно: `omit: { password: false }`
- Логи — только через `utils/logger.ts` (в проде JSON-строки, `docker compose logs server`). Изменения денег пишутся автоматически в таблицу `AuditLog` (`src/prisma/audit.ts`), в интерфейсе журнал не показывается
- Загрузка фото/видео — только через `utils/mediaUpload.ts`: формат проверяется по содержимому файла, а не по расширению
- Фото/видео карточки записи сжимаются (`utils/recordMediaOptimize.ts`): фото — сразу (JPEG до 2560 px + превью WebP), видео — в фоне через ffmpeg (H.264 MP4 до 1920, +faststart, обложка). Пока видео сжимается — `RecordMedia.processing`. Service worker видео не кеширует (Range-запросы)
- HEIC → JPEG — только через `utils/heic.ts` (отдельный поток). Фото поколений — `carPhoto.service.ts` (таймаут 8 с, кеш 40 МБ в памяти)
- Пуши о сбоях — через `utils/pushThrottle.ts`: SMS (`smsFailure.logic.ts`) и нейросеть (`notifyAiFailure`)
- Баланс sms.by проверяется раз в час (`smsService.runBalanceCheck`, `smsBalance.logic.ts`): меньше `SmsSettings.lowBalanceLimit` (Настройки → SMS, 10 р., 0 — выключено) — SMS на номера работающих Создателей и пуш, один раз до пополнения (`lowBalanceNotifiedAt`)
- sms.by: таймаут 12 с, `SmsByNoResponseError` — SMS могло уйти, код входа принимается
- Тесты: `npm test` в `server/` и `client/` (vitest). Чистую логику выносить в отдельные функции и покрывать тестами

### База данных и миграции
- Схема меняется только миграциями: правка `schema.prisma` → `npx prisma migrate dev --name <что_меняем>` (нужна локальная база) или `npx prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma --script` и файл в новой папке `prisma/migrations/<дата>_<имя>/migration.sql`
- `prisma db push` в проде не используется. При старте контейнера `server/migrate.js` выполняет `prisma migrate deploy`, а базе без истории миграций один раз помечает применённой базовую миграцию `0_init`
- Миграцию, которая меняет данные, оборачивать в `BEGIN; … COMMIT;`
- Сотрудники связаны с записями и зарплатой по ФИО внешними ключами `ON UPDATE CASCADE`. Переименование переносит историю, удалить сотрудника с историей нельзя (только уволить)

### PWA
- Манифест и иконки — `client/public/` (копируются в сборку), service worker — `client/src/sw.ts` (workbox InjectManifest, только в продакшен-сборке; типы проверяет `tsconfig.sw.json`)
- Регистрация, обновление версии, установка и пуш-подписка — `client/src/pwa/index.ts`; настройки устройства — `components/AppDeviceSettings`
- Кеш: оболочка приложения — precache; `/api/uploads` — CacheFirst; GET `/api/*` — NetworkFirst (кеш только как запасной вариант без сети). При выходе из аккаунта кеш данных и пуш-подписка удаляются
- Пуши — `server/src/services/push.service.ts` (web-push, ключи VAPID в `.env`). Триггеры: новая запись → менеджерам, директорам, создателю и мастеру записи (кроме автора), сделка закрыта → каждому сотруднику его заработок с неё (`dealPayments` в `salaryCalc.ts`, кроме закрывшего), товар дошёл до порога → менеджерам, новое задание → исполнителю (кроме заданий себе), штраф или премия (в т.ч. за вики) → тому, кому назначены (`sendSalaryAdjustment`, кроме назначившего себе), новое письмо → сотрудникам с ролью «Создатель» (`mail.service.ts`), сообщение клиента в Instagram → менеджерам (`instagram.service.ts`), напоминания заметок (`noteReminders.ts`, раз в минуту)
- Нажатие на пуш ведёт по его `url`: service worker сначала всегда кладёт ссылку в кеш `prime-pending-nav`, затем открытому окну шлёт сообщение `NAVIGATE` (окно в фоне на iPhone сообщение теряет, а `openWindow()` лишь разворачивает запущенное приложение). Переход делает приложение (`hooks/useNotificationNavigation.ts`, общее — `pwa/notificationNavigation.ts`) — по сообщению или из кеша: после показа окна кеш проверяется ещё 10 секунд, service worker на iPhone просыпается позже окна. **iPhone, приложение в фоне:** service worker не получает notificationclick (WebKit bug 282935), а записанное им в кеш при приходе пуша приложению не видно — поэтому сервер помнит последние пуши каждого пользователя час в памяти (`utils/recentPushes.ts`, общий `id` с уведомлением), а приложение на iPhone после возврата из фона спрашивает `GET /api/push/recent?hiddenFor=`: пуш моложе 2 минут — сразу переход, старше — плашка «Открыть» (`resumeAction`). Журнал событий на устройстве — Настройки → устройство → «Журнал»; «Проверить» шлёт пуш через 5 секунд со ссылкой на расписание. Новая запись — `/schedule?record=<id>` (открывается карточка), заявка — `/leads`, сообщение в Instagram — `/direct?u=<id>`
- `client/nginx.conf`: `sw.js`, `index.html` и манифест отдаются с `no-cache`, иначе телефоны застрянут на старой версии

### Вход по номеру телефона
- Как в vdf.by: номер (маска `+375 (XX) XXX-XX-XX`, сразу с +375) → SMS с 6-значным кодом через sms.by (токен из Настроек → SMS, выключатель клиентских SMS не важен) → вход. `POST /api/auth/code` и `/api/auth/verify` → `services/phoneLogin.service.ts`, логика — `phoneLogin.logic.ts`. Входа по email и паролю нет
- Номер сотрудника — `Serviceman.phone` (375XXXXXXXXX, уникальный), задаётся в окне правки сотрудника, в списке без номера — красная пометка; без номера сотрудник не входит. Мастер-доступ — номер `MASTER_PHONE`, пусто — мастер-доступа нет (и его токены недействительны)
- Код живёт 10 минут, новый — не чаще раза в минуту, 5 в час на номер и 15 в час с IP (`LoginCode`, в базе только хеш). 3 неверных кода на номер — вход по нему закрыт на сутки, с одного IP — 20 (`LoginGuard`). Попытка засчитывается до проверки кода под блокировкой строки — параллельные запросы лимит не обходят. Удачный вход сбрасывает счётчик номера и не считается попыткой IP. Закрытый номер видно в карточке сотрудника, «⋯» → «Разблокировать вход»
- Резервный код вместо SMS — хеш в `LOGIN_BACKUP_CODE_HASH` (`npm run login:backup-code`), сам код в репозиторий и документацию не пишется. Он тоже тратит попытку; вход по нему — пуш создателям и `warn` в логе. SMS не ушло — шаг ввода кода всё равно открывается (с предупреждением)
- Токен с `via: 'phone'`; токены без него (старый вход по паролю) `auth.middleware` не принимает — все входят заново
- Последняя строка SMS — `@<домен CLIENT_URL> #код` (`loginSmsText`): iPhone подсказывает код над клавиатурой (`autocomplete="one-time-code"`), Android подставляет сам (WebOTP, `readSmsCode`); 6 цифр — вход без кнопки
- Удачный вход — сначала убирается клавиатура (`waitKeyboardClosed`), потом анимация закрытия сделки (`DealCelebration`): «Привет, Имя» / «Добро пожаловать в Prime» с переливом
- «Сменить пользователя» (Настройки → Базовые, рядом с «Выйти», только Создатель и мастер-доступ): `POST /api/auth/impersonate` → токен работающего сотрудника с `impersonatedBy` (`services/impersonation.service.ts`). Действует, пока вошедший — не уволенный Создатель; в журнале и логах — «Имя (вход: Создатель)». Свой вход хранится на устройстве (`authStore.originalAuth`), возврат — «Вернуться» на плашке (`ImpersonationBanner`) или в Базовых, 401 под сотрудником возвращает в свой аккаунт. Пуш-подписка устройства под сотрудником не переносится
- В разработке без токена sms.by код пишется в лог сервера; у демо-сотрудников номера +375 (29) 000-00-01…06

### Страница записи для клиента
- `https://zapis.prime-auto.by/<код>`: код — `Record.publicToken` (12 случайных символов, создаётся при записи), ссылка в SMS — переменная `{{link}}`, в карточке записи — «Страница для клиента»
- HTML без скриптов собирается сервером при каждом открытии (`routes/publicPage.routes.ts` → `services/publicRecord.service.ts` → `utils/publicRecordPage.ts`), упор на телефоны. Запись закрыта или отменена — «страница недоступна» (410), отдельно ничего не хранится и не копится
- Оформление — фирменный стиль prime-auto.by: логотип и шрифт Montserrat в `server/assets/record-page` (отдаются по `/zapis/assets/…`), контакты и мессенджеры — `BRAND` в `utils/publicRecordPage.ts`. Нажатие на дату — событие на 1 час `/zapis/<код>/calendar.ics` (`utils/recordCalendar.ts`), рядом ссылка на Google Календарь. Страница отзывов (Яндекс и Google, без данных клиента) — `zapis.prime-auto.by/otzyv`, ссылки в `BRAND`
- Блоки страницы — типы ремонта (Справочник → «Типы ремонта»: описание, фото, вопросы-ответы, ссылки), тип назначается услуге. Фото сжимаются в WebP 1280px (`UPLOADS_DIR/repair-types`)
- Nginx поддомена — `.deploy/nginx-zapis.conf`: наружу только `/<код>`, `/api/cars/photo/` и `/api/uploads/repair-types/`. Адрес — `PUBLIC_RECORD_URL`

### Заявки с сайта
- Форма prime-auto.by шлёт заявку только в CRM (в Telegram — нет): браузер → `/api/lead` сайта → `POST /api/integrations/site/leads` с `x-integration-key` (`SITE_LEADS_KEY` здесь = `CRM_LEADS_KEY` в `.env.local` сайта). Пусто — приём выключен
- Раздел «Заявки» (`/leads`, менеджер и выше, на телефоне — в «Ещё»), пуш менеджерам о новой заявке. «Выполнено» — обработана без записи; «Записать» — окно новой записи с именем и телефоном (`RecordModal.initialClient`), текстом заявки в примечании и источником «Сайт» (`leadFormData`). Заявка закрепляется за записью в той же транзакции (`siteLeadId` в `POST /api/records`, `siteLeadsService.claim`): второй менеджер получит отказ, а не вторую запись; фото заявки копируются в «Фото и видео» записи
- Фото — `UPLOADS_DIR/site-leads`, приходят data URL, формат проверяется по содержимому (`siteLeads.logic.ts`). Тело запроса до 12 МБ только на `/api/integrations/site`

### Согласование записей от ИИ-бота
- Бот (переписка в Instagram, в работе) сам называет клиенту день и время и кладёт предложение (`BookingProposal`) в «Согласование» (`/bookings`, раздел основного меню, менеджер и выше, в облегчённом режиме нет, на телефоне — в «Ещё»; ждущие — бейджем на пункте; старая ссылка `/settings?tab=bookings` ведёт туда), пуш менеджерам. «Записать» — окно новой записи с клиентом, датой, временем и услугами (`RecordModal.initialData`), предложение закрепляется в той же транзакции (`bookingProposalId` в `POST /api/records`, `bookingService.claim`); «Отклонить» — администратор сам договаривается в чате. Окно открывается заполненным: позиции с ценами, согласованными в переписке (`BookingProposal.items`, у бота — `propose_booking.items`: bi-led с надбавками одной позицией, стёкла — товар «Новые стёкла» × количество), машина из справочника (`carBrandId/carModelId/carGenerationId/carYear`, бот ищет её инструментом `car_lookup` → `carsService.findForBot`; у клиента такая уже есть — выбирается его машина, `selectSameCar`), источник по каналу (instagram → «Instagram»). Клиент с этим телефоном уже есть — берётся его ФИО
- День занят по сумме работ: записи дня (активные и закрытые, без товаров и `importKey`) + ждущие предложения против лимита `BookingSettings.dailyLimit` (правится на странице «Согласование»). Пустой день принимает и работу дороже лимита. Логика — `services/booking.logic.ts`, для бота — `bookingService.checkDay` и `propose`
- «Нерабочие дни» — `BookingSettings.closedDays` («ММ-ДД» — каждый год, «ГГГГ-ММ-ДД» — один раз), правятся на «Согласовании» (`BookingPage/ClosedDays`). Бот на них не записывает, логика — `isWorkingDay` в `booking.logic.ts`
- Записи бота сохраняются только через `submitBookings` (`instagramAi.service.ts`): по очереди, с повторной проверкой дня, все или ни одной. `BookingProposal.igUserId` — чьё предложение. Бот видит свои записи (`bookingService.clientBookings`) и меняет ждущие (`replaceId`), подтверждённые — нет. `aiDraftBooking` — список (`asDraftBookings`)

### Instagram Direct
- Вебхук приложения Meta (Instagram API с единым входом — вход через Instagram новым приложениям недоступен): `GET/POST /api/integrations/instagram/webhook`. GET — проверка адреса по `INSTAGRAM_VERIFY_TOKEN`; POST — тело сырое (`express.raw` в `index.ts`), подпись `X-Hub-Signature-256` сверяется с каждым секретом из `INSTAGRAM_APP_SECRET` (через запятую), ответ 200 сразу, потом разбор (`services/instagram.logic.ts`)
- Сообщения клиентов и наши ответы (echo, в т.ч. из приложения Instagram) — `InstagramMessage` (по `mid` без дублей, удалённые удаляются), диалог — по `igUserId`. Ссылки на вложения у Meta временные. В облегчённом режиме не сохраняются; таблицы `InstagramMessage` и `InstagramContact` — в `PANIC_WIPE_TABLES`
- Раздел «Директ» (`/direct`, менеджер и выше, в облегчённом режиме нет, на телефоне — в «Ещё»): диалоги и ответы (`routes/instagram.routes.ts`, страница `pages/DirectPage`). Ответ — `POST graph.facebook.com/{INSTAGRAM_ACCOUNT_ID}/messages` (оборвалось соединение — один повтор, `isRetryableFetchError`: POST Node сам не повторяет) с `INSTAGRAM_ACCESS_TOKEN` (маркер системного пользователя, бессрочный), сохраняется сразу с `sentByName` и `awaitingEcho`. В интерфейсе сообщение появляется в переписке сразу с крутилкой (очередь отправки по порядку), не ушло — «Повторить» / «Убрать». Быстрые ответы — иконка-молния в правом краю поля (`DirectPage/QuickReplies`, таблица `InstagramQuickReply`, `/api/instagram/quick-replies`): поиск, клик вставляет текст в поле, там же создать, изменить и удалить — общие для всех. Видео клиента — кадр с кнопкой, плеер в модалке поверх диалога (ссылки Meta временные). Мгновенное обновление: сервер шлёт открытым страницам событие «диалог изменился» (Server-Sent Events `GET /api/instagram/events`, шина в памяти — `utils/liveEvents.ts`, тем же потоком — событие «Согласование изменилось» для списка и бейджа, `X-Accel-Buffering: no`, пинг 25 с, поток живёт 15 мин) — новое сообщение, отправка, черновик, прочтение; клиент (`hooks/useInstagramLive.ts`, fetch с токеном, мимо service worker) перечитывает список, диалог и счётчик. Опрос (5 / 15 / 60 с) — запасной. Задержка самой Meta (вебхук) — около 4 с, быстрее не бывает. «Просмотрено» под последним нашим сообщением — по событию «прочитано» (поле вебхука `messaging_seen` в кабинете Meta, `read` в `parseWebhook`) → `InstagramContact.clientSeenAt` (только растёт), `seenMessageId`. Клиент, выключивший в Instagram отчёты о прочтении, их не шлёт. У эха от Meta другой `mid`, чем id отправки: эхо сопоставляется с ответом по собеседнику, тексту и времени (±2 мин, `matchSentEcho`) и забирает `mid` себе, а если эхо пришло раньше — ответ подписывает его, без дубля. Окно ответа — `replyWindow` в `instagram.logic.ts`: сутки после сообщения клиента, до 7 дней — с меткой `HUMAN_AGENT`, позже Instagram не даёт ответить. Имя и @username собеседника — `InstagramContact` (профиль из Graph API, раз в сутки), там же `readAt` — непрочитанные и бейдж меню. Пуш о сообщении клиента — менеджерам, `/direct?u=<igUserId>`, сообщения подряд заменяют одно уведомление. Уведомления из Instagram выключаются у своего аккаунта (Настройки → Базовые, `PushMute` с темой `instagram`, `sendToRoleTopic`): без пушей и без счётчика «Директа» в меню
- Нейросеть (`services/instagramAi.service.ts`, чистая логика — `instagramAi.logic.ts`): OpenRouter через официальный SDK Anthropic (`baseURL https://openrouter.ai/api`, ключ `OPENROUTER_API_KEY`, прокси не нужен), модель — Claude Sonnet 5.5 по умолчанию, effort `low`. Режим — `AiReplySettings` (раздел Настроек «Нейросеть» `?tab=ai&sub=settings`, группа «Руководителям», менеджер и выше, в облегчённом режиме нет; старый `/ai` ведёт туда; в Настройках → Базовые остался только личный выключатель уведомлений): «Выключено» (по умолчанию) / «Черновики» (ответ над полем ввода, отправляет менеджер; запись из черновика уходит в «Согласование» вместе с «Отправить и записать» — сначала запись, не легла — текст не уходит; или отдельной кнопкой «В согласование») / «Автоответ» (сам, только первые сутки после сообщения клиента; если в диалоге отвечал человек — молчит 12 часов). Там же модель, цены по сезону (`biledPrice` — bi-led под ключ, `ownModulesPrice` — модули клиента; надбавки считает инструкция), станции ТО (`inspectionStations`) и «Знания и правила» (цены работ, список расклейки) — дописываются к инструкции. Ход разговора и стиль — `buildSystemPrompt`, по переписке мастерской за год. Перед сообщением клиента после перерыва от 3 ч (и перед первым) бот видит метку «[11.12 17:03]» (`aiTimeMark`, `toClaudeMessages`): несколько машин за последние сутки — перед записью «Записать обе машины или одну?». Клиент написал → пауза: в «Автоответе» 25 с (как человек; сообщения подряд — один ответ), в «Черновиках» — 2 с, черновик нужен сразу (`aiReplyDelay`, таймеры в памяти) → переписка с последними 6 фото (JPEG до 1280 px) → инструменты `check_day` (загрузка дня, допуск +400 р. — `BOT_DAY_TOLERANCE`), `propose_booking` (в «Согласование», рабочие часы Пн–Пт 9–19, телефон обязателен, год авто (`isCarYear`) и слова клиента, которыми он согласился на день и время (`client_agreed`, идут в описание), — без них инструмент отказывает — после подтверждения уйдёт SMS; что проверить администратору — `admin_check` → «Проверить:» в описании; клиенту бот пишет «Записал вас», как человек), `shop_search` (розничные цены магазина vdf.by — стёкла, световоды, рамки, даже не в наличии; `vdfCatalogService.search`), `glass_price` (прайс стёкол поставщика `GlassPrice` — только стёкла и только если их нет в магазине; световоды — только из магазина, крышки не продаются, `isGlassRow`: (цена + `glassMarkupUsd`) $ за сторону по курсу НБ, целыми рублями; вкладка «Стёкла», таблица вставляется из Excel копированием, `parseGlassTable`), `save_question` (вопрос без ответа в инструкции → `AiQuestion`), `notify_visit` (регулировка, осмотр — без записи: в автоответе пуш менеджерам «приедет без записи», в черновике — пометка), `handoff_to_human` (в автоответе — пауза в диалоге `aiPaused` и пуш; клиенту — «Сейчас уточню этот момент», без слов «администратор»/«передам»), `skip_reply`. Пока думала, пришло новое — ответ выбрасывается. Бот пишет как администратор мастерской (мужской род) и не упоминает ИИ; на прямой вопрос «вы бот?» ничего не пишет и молча передаёт человеку. Первым сообщением — отдельное приветствие, с именем из профиля, только если оно настоящее (`aiContactText`). Коды кузова (A4B5, е60, т4) не переспрашивает, «цена» без услуги — bi-led; тип оптики и адаптив — до цены, цена одной суммой; на адаптив ответили «не знаю» — «если не адаптивные — X, если адаптивные — на 100 р. больше», без фото; фото — «Есть ли у вас возможность отправить фото фар?», нет — примерная оценка; до 2003 года — сам говорит, что нужны гладкие стёкла (цена из магазина или прайса, нет — «посмотрите на бампере»); допработы — отдельным сообщением с ценой каждой, «Вас записать?» — отдельным последним. Отдельные сообщения в ответе — через `<new_message/>`, `<pause/>` — следующее через 30 с («Вас записать?» после цены; `splitAiParts`). В автоответе отложенное не уходит, если за это время написал клиент или человек; черновик хранит части с теми же метками (`draftParts: {text, delayMs}`), «Отправить» шлёт части отдельными сообщениями, отложенную ставит на сервер (`services/draftDelayed.service.ts`, `InstagramContact.draftDelayed`): уходит от имени менеджера, даже если он открыл другой диалог или закрыл CRM, и после перезапуска; в диалоге — с отсчётом, «Сейчас» / «Отменить», клиент ответил — отменяется, не ушло — «Повторить»; «Вставить» — одним текстом. Стиль: «Понял» без пересказа, «Точно, извиняюсь», сначала вопрос — потом зачем, vdf.by клиенту не упоминается, допродажа только дешевле основной услуги, у ремонта ДХО — цены комплексов. Ответы бота в CRM — `byAi` (клиент пометки не видит). Каждый запуск — `InstagramAiLog` (стоимость из `usage.cost` OpenRouter, в Настройках — расход за 30 дней; таблица в `PANIC_WIPE_TABLES`). «Предложить ответ» в диалоге — черновик при любом режиме

- «Нейросеть» → «Вопросы» (`AiQuestion`, `services/aiKnowledge.service.ts`, логика — `aiKnowledge.logic.ts`): бот кладёт вопросы, на которые не нашёл ответа (`save_question`, в диалоге один открытый вопрос бота — повторный уточняет его), менеджер — диалог кнопкой «На разбор» в «Директе» (`ToReviewButton`). «Добавить в знания» дописывает ответ абзацем в конец «Знаний и правил» (`appendKnowledge`, до 50 000 знаков) и закрывает вопрос. Бейдж неразобранных — на «Нейросети» в Настройках и на «Настройках» в меню (бейдж «Настроек» — сумма счётчиков их разделов: склад на исходе + вопросы нейросети). Таблица `AiQuestion` — в `PANIC_WIPE_TABLES`
- Передача человеку — `InstagramContact.waitingHumanSince`: «Нужен ответ» и бейдж, пока человек не ответит или не нажмёт «Разобрано» (`POST /dialogs/:id/handled`). Ответ бота пометку не снимает
- `mayAutoSend` — перед каждым сообщением бота. Пауза диалога действует только в «Автоответе». Отложенная часть — `InstagramContact.aiDelayed`; после перезапуска `instagramAiService.recover()` отправляет её (опоздание до 10 минут) и отвечает на сообщения моложе 6 часов
- «Знания и правила» сохраняются с `baseInstructions`: изменил другой — 409, `mergeKnowledge` дописывает новое к своему тексту

### Виртуальная АТС (МТС)
- Настройки → «Виртуальная АТС» (только Создатель, `canManageTelephony`): выключатель, по умолчанию выключено. Выключена — у всех нет раздела «Звонки» (`/calls`), карточки звонка, кнопок и пушей: сервер — 404 (`requireEnabled` в `telephony.routes.ts`), клиент — `user.telephony` из `/auth/verify` и `/auth/me` (`canSeeCalls`), открытые страницы узнают по событию `telephony` в потоке `/api/instagram/events`. История при выключении остаётся. В облегчённом режиме АТС нет; `PhoneCall`, `TelephonyNumber`, `TelephonySettings` — в `PANIC_WIPE_TABLES`
- Подключение — в базе (`TelephonySettings`), а не в `.env`: адрес АТС и её ключ (наружу — только 4 последних символа) вводит Создатель, ключ CRM (`crmToken`) создаёт сервер. API — `https://<адрес>/crmapi/v1`, `services/mtsPbx.provider.ts`; ошибка АТС — всегда 502, её 401 не должен разлогинить пользователя
- АТС → CRM: `POST /api/integrations/mts/webhook` (`crm_token` в теле; команды `event`, `history`, `contact`, `rating`). Звонки «сейчас» — в памяти (`LiveCalls` в `telephony.logic.ts`), в базу звонок попадает из `history` и из сверки раз в 10 минут (`telephonyService.sync`, с запасом в сутки, не больше 30 дней). Один звонок из двух источников — по `callId` или номеру и времени ±5 с
- О пропущенных АТС вебхуком может не сообщать («history» — после успешного звонка), поэтому после каждого звонка идут две короткие сверки, через 10 и 60 с (`quickSync`). Полная сверка грузит историю частями по суткам; АТС не отвечает больше часа — пуш Создателям. Событие `call` без `saved` обновляет только карточку звонка, с `saved` — историю и счётчик
- `TelephonySettings` держится в памяти, менять её — только через `patchSettings` (по очереди). После тревожной кнопки память чистит `telephonyService.forgetAll`
- Клиент у звонка не хранится — ищется по цифрам номера при чтении. «Перезвонить» (`callbackList`, 14 дней, не раньше включения): один номер — одна строка, закрывается любым состоявшимся разговором или «Разобрано» (`handledAt`)
- Логин АТС сотрудника — `Serviceman.pbxLogin`, может быть общим. Карточку звонка (`components/CallPopup`) видит тот, у кого звонит; логин ни за кем не закреплён — все менеджеры. Кнопка звонка — в `MessengerLinks`
- Записи отдаёт сервер (`/telephony/calls/:id/recording`, на устройстве не кешируются), слушать — с роли `recordingsRole`; расшифровка и итог — тем же. Разбор нейросетью (`callAnalysis.service.ts`, Gemini через OpenRouter, звук напрямую) — отдельный выключатель, по умолчанию выключен
- «Нерабочие дни» из «Согласования» → особенные дни номера, если для него выбран маршрут (`planClosedDays`): CRM удаляет только дни, которые добавила сама (`syncedDays`)

### Визиты из старой программы
- Заявки и акты старой программы (JSON из папки «Клиенты») и документы юрлиц перенесены в историю клиентов обычными записями «Завершена» с `Record.importKey` (имя файла). Сделки у них нет — в кассу, зарплату и выручку не попадают; из статистики (дашборд, топ услуг, источники, число записей, календарь, популярность услуг, «Открытые возможности») исключены условием `importKey: null`. **Новый отчёт по записям — тоже с этим условием.** Правка, закрытие и отмена запрещены (`assertNotImported`), удалить можно
- Услуги — по тексту работ (`matchServices` в `services/legacyVisits.logic.ts`), сумма визита делится по стандартным ценам; всё, чему нет поля в CRM (цены, гарантия, обоснование, мастер не из справочника, юрлицо), — в примечании записи. Машина, которой нет в справочнике, заводится свободным текстом с id `legacy-*` (`freeTextCar`): в «Автомобилях клиента» она видна, но неактивна, новую запись на неё сервер не принимает (`isLegacyCar` в `recordCar.logic.ts`) — сначала авто заводят в «Справочнике авто»
- Подготовка на своём компьютере: `npx ts-node scripts/legacy-visits-prepare.ts <Клиенты> <тексты документов юрлиц> <результат>`. `legacy-visits.json` кладётся в `UPLOADS_DIR/.legacy-visits.json`, при старте его переносит `bootstrap/legacyVisitsImport.ts` и после успешного переноса удаляет
- Данные CRM главнее: клиент ищется по телефону, затем по УНП юрлица, без телефона — только по однозначному ФИО; имя, авто и записи найденного клиента не меняются. Визит, который уже есть в CRM записью на те же дни (±3), пропускается. Повторный импорт ничего не задваивает

### Почта
- Ящики по IMAP (`services/mail.service.ts`, imapflow + mailparser): постоянное соединение с IDLE, переподключение через минуту, контрольная проверка раз в 5 минут. Только «Входящие»: «прочитано» и удаление — только в CRM; ящик меняет лишь «В спам»
- Раздел «Почта» — только роль «Создатель» (и мастер-доступ), `requireRole(ROLES.CREATOR)`. Пуш о новом письме — только сотрудникам с ролью «Создатель» (`pushService.sendToCreators`), мастер-доступу не приходит
- Правила для входящих (`MailRule`, кнопка-фильтр на странице почты и в письме): отправитель (адрес или имя), тема и/или текст письма (`text`, у HTML-писем собран mailparser) содержат текст — все заданные условия сразу → «Сразу прочитано» или «В уведомления» (`MailMessage.isNotification` — вкладка «Уведомления», не в бейдже меню и счётчике ящика). Под правилом письмо приходит без пуша; совпадение — `matchMailRule`/`applyMailRules` в `utils/mail.ts`. Новое или изменённое правило сразу применяется к уже пришедшим письмам; удаление правила письма не возвращает. В ящике ничего не меняется
- «В спам» — перенос письма в папку \Junk ящика (у beget `INBOX.Junk`) отдельным коротким соединением с правом записи, затем удаление из CRM
- Отправка — «Написать» и «Ответить» (`MailComposeModal`) → `POST /api/mail/send` (multipart, вложения до 18 МБ) → nodemailer по SMTP от имени ящика (`MAIL_SMTP_HOST`/`MAIL_SMTP_PORT`, по умолчанию IMAP-сервер с `smtp.` и порт 465; имя — `MAIL_FROM_NAME`; у второго ящика — `MAIL2_*`). Копия кладётся по IMAP в «Отправленные» (\Sent); в CRM отправленные не хранятся
- Письмо, которое не разобралось дважды, — пометка «Письмо не разобрано», приём не останавливается; нулевой байт вырезает `stripNul`. Ответ — на `MailMessage.replyTo`. Копия в «Отправленные» — в фоне, при неудаче пуш Создателю
- Вложения открываются внутри приложения (`MailAttachmentViewer`), а не ссылкой download: в установленном приложении на iPhone она уводила окно на файл и оставляла белый экран. Сохранить там — через «Поделиться»
- Вложения — `UPLOADS_DIR/mail`, статикой `/api/uploads` не раздаются (`isMailAttachmentPath`), только через `/api/mail/attachments/:id`. HTML письма показывается в iframe с sandbox и CSP без скриптов
- Ящиков может быть два: `MAIL_*` и `MAIL2_*` в `.env` (сервер второго по умолчанию как у первого); без логина и пароля ящик не подключается. У каждого своё соединение, письма помечены адресом (`MailMessage.account`). На странице почты — выбор ящика с числом новых писем (`?box=<адрес>`, туда же ведёт пуш)

### Бэкапы
- `.deploy/backup.sh` в 03:30 по Минску (cron `/etc/cron.d/prime-crm-backup` ставит `deploy.sh`, перед деплоем копия не делается): дамп базы — каждую ночь, снимок `data/uploads` — раз в неделю, в ночь на понедельник (в другой день — `WITH_FILES=1`), в `/root/backups/prime-crm`
- Хранится 7 ежедневных, 5 еженедельных и 12 ежемесячных (первая копия месяца) копий базы, файлы — 7 снимков на жёстких ссылках
- Внешнее хранилище подключается переменной `BACKUP_RCLONE_REMOTE` в `.env`; `BACKUP_ENCRYPT_REMOTE=1` — копии там шифруются открытым ключом владельца (`src/cli/encryptBackup.ts`)
- Сбой копирования — пуш создателям (`src/cli/notifyCreators.ts`)
- `deploy.sh` ждёт, пока сервер ответит на проверку живости: не поднялся — ошибка и лог. Кеш сборок старше недели удаляется, логи контейнеров — до 100 МБ на каждый

### Тревожная кнопка
- Настройки → «Протокол AID» (Менеджер и выше): 3 подтверждения + PIN → `server/src/services/panic.service.ts`. Подробно и восстановление — `.deploy/README-panic.md`
- Сначала `pg_dump` и `data/uploads` шифруются открытым ключом владельца (`utils/panicCrypto.ts`, X25519 + AES-256-GCM) в `data/panic`. Затем `wipeForLiteMode` одной транзакцией выполняет `TRUNCATE` таблиц из `PANIC_WIPE_TABLES`, частично чистит записи, клиентов, кассу и сотрудников и включает облегчённый режим. После этого отзываются все сессии (`SecurityState`, `utils/sessionRevocation.ts`) и удаляются бэкапы. Не удалось зашифровать — ничего не удаляется
- **Облегчённый режим** (`SecurityState.liteMode`, `utils/liteMode.ts`, логика — `services/liteMode.logic.ts`) — CRM после кнопки остаётся рабочей. В расписании — активные записи с сегодняшнего дня и закрытые без наличных (РС, карта, юрлица). Входят только Создатель, Директор, Менеджер и мастер-доступ. Все приходы — по РС, вкладка «Приход». Скрытые разделы (включая сам «Протокол AID» — повторный запуск закрыт): сервер — `hiddenInLiteMode` на маршруте (404), клиент — `isLite`/`canSee*` в `utils/roles.ts` (`user.lite` из `/auth/verify` и `/auth/me`). Почта, долги, заявки (новые), заметки и справочники работают. **Новый раздел с клиентскими, денежными или кадровыми данными скрывается в этом режиме**
- **Новая таблица с клиентскими или денежными данными добавляется в `PANIC_WIPE_TABLES`** (или в частичную очистку `wipeForLiteMode`, если часть строк должна остаться). TRUNCATE идёт без CASCADE: забытая таблица со ссылкой на очищаемую уронит очистку, а не удалит лишнее
- Приватного ключа на сервере нет. Ключ и хеш PIN создаются у владельца: `npm run panic:keygen`, `npm run panic:pin`; расшифровка — `npm run panic:decrypt`
- Нажатие запускает протокол и в магазине vdf.by: `trigger(pin, user, { propagate })` при нажатии в CRM шлёт `VDF_URL/api/integrations/panic/` (общий `VDF_INTEGRATION_KEY` + тот же PIN). Приём из VDF (`routes/integrations.routes.ts` `/panic`) идёт с `propagate:false`, чтобы сервисы не дёргали друг друга по кругу. Ключ восстановления и PIN общие на оба сервиса

---

## Переменные окружения

- **Продакшен:** `.env` рядом с `docker-compose.yml`, не в git, образец — `/.env.example`. В нём `POSTGRES_PASSWORD`, `JWT_SECRET`, `MASTER_PHONE` (мастер-доступ — вход по этому номеру), `LOGIN_BACKUP_CODE_HASH` (резервный код входа), `CLIENT_URL`, `BACKUP_RCLONE_REMOTE`, `PANIC_PUBLIC_KEY`, `PANIC_PIN_HASH`, `VDF_INTEGRATION_KEY` (приём заказов сотрудников из магазина vdf.by: `POST /api/integrations/vdf/orders` с заголовком `x-integration-key`, вкладка «VDF» в бухгалтерии), `PUBLIC_RECORD_URL` (страница записи для клиента), `MAIL_IMAP_HOST`, `MAIL_IMAP_PORT`, `MAIL_USER`, `MAIL_PASSWORD` (почта beget), `SITE_LEADS_KEY` (заявки с сайта prime-auto.by), `INSTAGRAM_APP_SECRET`, `INSTAGRAM_VERIFY_TOKEN`, `INSTAGRAM_ACCESS_TOKEN`, `INSTAGRAM_ACCOUNT_ID` (Instagram Direct), `OPENROUTER_API_KEY` (нейросеть для ответов в Instagram). Compose подставляет их в контейнеры; без обязательных переменных сервер не стартует.
- **Разработка:** `server/.env.development`, образец — `server/.env.example`.

---

## Docker

```yaml
# docker-compose.yml (development)
services:
  postgres:
    image: postgres:16
    ports: ["5432:5432"]
    environment:
      POSTGRES_DB: prime_crm
      POSTGRES_USER: postgres
      POSTGRES_PASSWORD: postgres

  server:
    build: ./server
    ports: ["3001:3001"]
    depends_on: [postgres]

  client:
    build: ./client
    ports: ["3000:3000"]
```

В production — Nginx проксирует `/api/*` → сервер, всё остальное → статика клиента.

---

## Порядок разработки (этапы)

1. **База** — настройка Prisma + PostgreSQL, схема, сиды с тестовыми данными
2. **API** — все эндпоинты с валидацией
3. **Layout** — sidebar, роутинг, адаптив, темы
4. **Расписание** — главная страница, карточки записей
5. **Создание записи** — модал с 3 шагами, поиск клиента по телефону, выбор услуг
6. **Закрытие сделки** — модал, акт выполненных работ
7. **Печать** — шаблоны документов (заявка + акт)
8. **Клиенты** — список и детальная страница
9. **Дашборд** — аналитика и графики
10. **Услуги** — CRUD
11. **Настройки** — темы, мастера, реквизиты
12. **Тёмная тема** — финальная полировка
