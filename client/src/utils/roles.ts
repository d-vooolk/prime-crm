/**
 * Роли пользователей и права. Все проверки ролей — только через этот модуль,
 * чтобы строки ролей не расползались по компонентам.
 * isMaster — суперпользователь, ему разрешено всё.
 */

export const ROLES = {
  CREATOR: 'Создатель',
  DIRECTOR: 'Директор',
  MANAGER: 'Менеджер',
  EMPLOYEE: 'Сотрудник',
} as const;

export type Role = typeof ROLES[keyof typeof ROLES];

/** Порядок важен: используется в выпадающем списке ролей */
export const ALL_ROLES: string[] = [ROLES.CREATOR, ROLES.DIRECTOR, ROLES.MANAGER, ROLES.EMPLOYEE];
export const MANAGER_ROLES: string[] = [ROLES.CREATOR, ROLES.DIRECTOR, ROLES.MANAGER];
export const DIRECTOR_ROLES: string[] = [ROLES.CREATOR, ROLES.DIRECTOR];
export const CREATOR_ROLES: string[] = [ROLES.CREATOR];

/** Создателя нельзя уволить */
export const UNDISMISSABLE_ROLE: string = ROLES.CREATOR;

/** Минимум полей пользователя для проверки прав (подходит и AuthUser, и Serviceman) */
export interface RoleSubject {
  role?: string | null;
  isMaster?: boolean;
  /** Облегчённый режим после тревожной кнопки (AuthUser.lite) */
  lite?: boolean;
  /** Включена виртуальная АТС (AuthUser.telephony) */
  telephony?: boolean;
}

type Subject = RoleSubject | null | undefined;

const hasRole = (u: Subject, roles: string[]) => roles.includes(u?.role || '');

/** Облегчённый режим после тревожной кнопки: скрытые разделы не показываются никому */
export const isLite = (u: Subject) => !!u?.lite;

export const isEmployee = (u: Subject) => u?.role === ROLES.EMPLOYEE;
export const isManagerRole = (role?: string | null) => MANAGER_ROLES.includes(role || '');
export const isDirectorRole = (role?: string | null) => DIRECTOR_ROLES.includes(role || '');

/** Мастер, Создатель, Директор или Менеджер */
export const isManagerOrAbove = (u: Subject) => !!u?.isMaster || hasRole(u, MANAGER_ROLES);
/** Мастер, Создатель или Директор */
export const isDirectorOrAbove = (u: Subject) => !!u?.isMaster || hasRole(u, DIRECTOR_ROLES);
/** Мастер или Создатель */
export const isCreatorOrAbove = (u: Subject) => !!u?.isMaster || hasRole(u, CREATOR_ROLES);

// ─── Бухгалтерия ───────────────────────────────────
// В облегчённом режиме — только «Приход» (РС) и долги (canSeeIncomeRs, canSeeDebts)
export const canSeeCashflow = (u: Subject) => !isLite(u) && isManagerOrAbove(u);
export const canSeeCapital = (u: Subject) => !isLite(u) && isDirectorOrAbove(u);
export const canSeeIncomeRs = isManagerOrAbove;
export const canSeeDebts = isManagerOrAbove;
/** Расчёт ЗП, ЗП учредителей, статистика, VDF */
export const canSeeSalary = (u: Subject) => !isLite(u);
export const canEditTransactions = isCreatorOrAbove;
/** Правка и удаление сумм капитала */
export const canEditCapital = isCreatorOrAbove;
export const canSeeClientName = isManagerOrAbove;

// ─── Дашборд ───────────────────────────────────────
export const canSeeRevenue = isDirectorOrAbove;
/** «Цель месяца»: выручка месяца против того же месяца прошлого года. Графики выручки — canSeeRevenue */
export const canSeeMonthGoal = isManagerOrAbove;
export const canSeeExpenses = isCreatorOrAbove;
export const canSeeAvgCard = isManagerOrAbove;

// ─── Записи ────────────────────────────────────────
/** «Открытые возможности» в карточке записи (BETA) */
export const canSeeOpportunities = (u: Subject) => !isLite(u) && isManagerOrAbove(u);
/**
 * Сотрудник, мастер приёмщик и источник клиента в записи, наличные, раздельная и валютная оплата.
 * В облегчённом режиме их нет: сотрудников и источников не осталось, все приходы — по РС
 */
export const hasStaffAndCash = (u: Subject) => !isLite(u);

/** Удалять запись может только мастер или Создатель (не путать с canEditTransactions — совпадает случайно) */
export const canDeleteRecord = (u: Subject) => !!u?.isMaster || u?.role === ROLES.CREATOR;

// ─── Заметки ───────────────────────────────────────
export const canSeeNotes = isCreatorOrAbove;
/** Править заметку: Создатель/мастер, автор заметки или любой руководитель */
export const canEditNote = (u: (RoleSubject & { id?: string }) | null | undefined, authorId?: string | null) =>
  isCreatorOrAbove(u) || (!!authorId && authorId === u?.id) || hasRole(u, MANAGER_ROLES);

// ─── Вики ──────────────────────────────────────────
export const WIKI_REVIEWER_ROLES = MANAGER_ROLES;
// В облегчённом режиме вики нет — и счётчика правок тоже
export const isWikiReviewer = (u: Subject) => !!u && !isLite(u) && isManagerOrAbove(u);

// ─── Почта ─────────────────────────────────────────
/** Почту компании (ящик на beget) видит только создатель */
export const canSeeMail = isCreatorOrAbove;

// ─── Заявки с сайта ────────────────────────────────
/** Заявки из формы prime-auto.by разбирают те, кто создаёт записи (на сервере — routes/siteLeads.routes.ts) */
export const canSeeSiteLeads = isManagerOrAbove;

// ─── Согласование записей от ИИ-бота ───────────────
/** Те же, кто создаёт записи; клиентские данные — в облегчённом режиме раздела нет (routes/booking.routes.ts) */
export const canSeeBookings = (u: Subject) => !isLite(u) && isManagerOrAbove(u);

// ─── Директ (Instagram) ────────────────────────────
/** Переписка с клиентами — менеджер и выше; в облегчённом режиме раздела нет (routes/instagram.routes.ts) */
export const canSeeDirect = (u: Subject) => !isLite(u) && isManagerOrAbove(u);
/** «Нейросеть» в настройках (настройки бота, вопросы на разбор, прайс стёкол) — те же, кто видит «Директ» */
export const canSeeAi = canSeeDirect;

// ─── Звонки (виртуальная АТС) ──────────────────────
/** Раздел, карточка звонка и кнопки — пока АТС включена, менеджер и выше (routes/telephony.routes.ts) */
export const canSeeCalls = (u: Subject) => !!u?.telephony && !isLite(u) && isManagerOrAbove(u);
/** Подключить, включить и выключить АТС может только Создатель */
export const canManageTelephony = (u: Subject) => !isLite(u) && isCreatorOrAbove(u);

// ─── Задания и контакты ────────────────────────────
/**
 * Задания друг другу — у всех. Кому можно поставить, решает сервер (tasks.service assigneeRolesFor):
 * менеджер и выше — любому, сотрудник — сотрудникам и менеджерам
 */
export const canSeeTasks = (u: Subject) => !!u;
/** Полезные контакты компании (на сервере — routes/contacts.routes.ts) */
export const canSeeContacts = isManagerOrAbove;

// ─── Навигация ─────────────────────────────────────
/** Сотруднику доступны только эти разделы */
// Дашборд сотруднику — только пьедестал, своя карточка и упущенная прибыль (DashboardPage)
export const EMPLOYEE_ALLOWED_PATHS = ['/schedule', '/dashboard', '/wiki', '/accounting', '/settings'];
/** Разделов дашборда и вики в облегчённом режиме нет */
const LITE_HIDDEN_PATHS = ['/dashboard', '/wiki'];
export const canSeePath = (u: Subject, path: string) => {
  if (isLite(u) && LITE_HIDDEN_PATHS.includes(path)) return false;
  if (path === '/mail') return canSeeMail(u);
  if (path === '/notes') return canSeeNotes(u);
  if (path === '/leads') return canSeeSiteLeads(u);
  if (path === '/bookings') return canSeeBookings(u);
  if (path === '/direct') return canSeeDirect(u);
  if (path === '/calls') return canSeeCalls(u);
  if (path === '/tasks') return canSeeTasks(u);
  if (path === '/contacts') return canSeeContacts(u);
  return !isEmployee(u) || EMPLOYEE_ALLOWED_PATHS.includes(path);
};

// ─── Уровни ролей (справочник сотрудников) ─────────
const ROLE_LEVEL: Record<string, number> = {
  [ROLES.CREATOR]: 1, [ROLES.DIRECTOR]: 2, [ROLES.MANAGER]: 3, [ROLES.EMPLOYEE]: 4,
};

/** Чем меньше число, тем выше роль. Без роли — ниже всех. */
export function getRoleLevel(role?: string | null): number {
  if (!role) return 99;
  return ROLE_LEVEL[role] ?? 99;
}

/** Уровень текущего пользователя: мастер — 0, выше всех ролей */
export const getUserLevel = (u: Subject) => (u?.isMaster ? 0 : getRoleLevel(u?.role));

/** Редактировать сотрудника можно, если его роль не выше своей */
export const canEditServicemanRole = (u: Subject, targetRole?: string | null) => {
  const my = getUserLevel(u);
  return my === 0 || getRoleLevel(targetRole) >= my;
};

/** Роли, которые пользователь может назначать */
export const getAssignableRoles = (u: Subject) => {
  const my = getUserLevel(u);
  return my === 0 ? ALL_ROLES : ALL_ROLES.filter(r => ROLE_LEVEL[r] >= my);
};
